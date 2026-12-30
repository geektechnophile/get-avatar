"""Geometry-consistent post-processing for SewFormer predictions (v2).

The upstream model emits, per image: standardised outlines ``(23*14, 4)``,
per-panel rotations/translations, an edge-existence logit and an all-pairs
edge-similarity matrix. Its stitch decoding (see
``models/garment_detr_2d.py`` quality metrics and ``data/dataset.py``
``prediction_to_stitches``) greedily pairs edges by similarity alone, and
predicted panels are exported without enforcing the two hard geometric
constraints that any real sewing pattern must satisfy:

1. **Loop closure** — a panel's edge displacements must sum to zero.
2. **Stitch length equality** — two edges sewn together have equal length
   in the garment's rest shape.

This module adds a deterministic, CPU-only repair stage on top of the raw
predictions:

* ``pattern_from_tensors`` — tensor outputs -> pattern dict (mirrors the
  upstream ``_pred_to_pattern`` denormalisation exactly).
* ``match_stitches`` — pair edges using edge similarity *and* length
  compatibility (greedy by default; optional scipy assignment matcher).
* ``harmonize_stitch_lengths`` — rescale stitched edge pairs to a common
  length, then re-close every panel loop (iterated).
* ``pattern_validity`` / ``validity_score`` / ``select_best_pattern`` —
  scalar quality score used for best-of-N selection over TTA / ensemble
  candidates (lower is better).

Pattern dict schema used throughout v2::

    {
      "panels": [
        {
          "class_name": str,            # e.g. "top_front"
          "edges":      np.ndarray (n, 4) float64,  # raw [dx, dy, cs0, cs1]
          "rotation":   np.ndarray (4,),             # quaternion xyzw
          "translation":np.ndarray (3,),
          "edge_prob":  np.ndarray (n,) or None,     # sigmoid(edge_cls)
        }, ...
      ],
      "image": str or None,
    }

Stitches are tuples ``(panel_i, edge_i, panel_j, edge_j)`` indexing into
``pattern["panels"][p]["edges"]``.

Nothing here needs torch. The torch-facing wrapper lives in
``inference_api.py``.
"""

from __future__ import annotations

import copy

import numpy as np

from .geometry import (
    ZERO_EDGE_ATOL,
    as_edges,
    close_loop,
    control_point,
    count_self_intersections,
    edge_lengths,
    loop_residual,
    polygon_area,
    vertices_from_edges,
)

try:  # optional; greedy matcher is the default and needs no scipy
    from scipy.optimize import linear_sum_assignment
except Exception:  # pragma: no cover - exercised only without scipy
    linear_sum_assignment = None

# --------------------------------------------------------------------------
# Constants copied from upstream configs (Sewformer/configs/train.yaml) and
# assets/data_configs/panel_classes_condenced.json (23 classes, in order).
# Standardisation is (raw - shift) / scale during training
# (data/transforms.py GTtandartization), so decoding is raw = std * scale + shift
# (data/dataset.py _pred_to_pattern does exactly pred * gt_scales + gt_shifts).
# --------------------------------------------------------------------------
PANEL_CLASS_NAMES = [
    "top_front", "top_front_left", "top_back",
    "sleeve_lf", "sleeve_lb", "sleeve_rf", "sleeve_rb",
    "hood_left", "hood_right",
    "skirt_front", "skirt_back", "skirt_left", "skirt_right",
    "skirt_front_left", "skirt_front_right", "skirt_back_left", "skirt_back_right",
    "wb_front", "wb_back",
    "pant_front_left", "pant_front_right", "pant_back_left", "pant_back_right",
]
MAX_PANELS = 23        # len(PANEL_CLASS_NAMES); config max_pattern_len after override
MAX_EDGES_PER_PANEL = 14  # config max_panel_len

OUTLINES_SCALE = np.array([26.674109, 29.560705, 1.0, 1.0])
OUTLINES_SHIFT = np.array([0.0, 0.0, 0.0, 0.0])
ROTATIONS_SCALE = np.array([1.3826834, 1.9238795, 1.2877939, 1.0])
ROTATIONS_SHIFT = np.array([-0.38268343, -0.9238795, -1.0, 0.0])
TRANSLATIONS_SCALE = np.array([109.58753, 51.449017, 37.846794])
TRANSLATIONS_SHIFT = np.array([-55.25636, -20.001333, -17.086796])


# --------------------------------------------------------------------------
# Tensor -> pattern
# --------------------------------------------------------------------------
def pattern_from_tensors(
    outlines_std,
    rotations_std,
    translations_std,
    panel_class_names=None,
    *,
    outlines_scale=OUTLINES_SCALE,
    outlines_shift=OUTLINES_SHIFT,
    rotations_scale=ROTATIONS_SCALE,
    rotations_shift=ROTATIONS_SHIFT,
    translations_scale=TRANSLATIONS_SCALE,
    translations_shift=TRANSLATIONS_SHIFT,
    edge_probs=None,
    zero_atol: float = ZERO_EDGE_ATOL,
) -> dict:
    """Rebuild a pattern dict from raw model outputs (single sample).

    Parameters mirror upstream ``GarmentDETRv6.forward`` outputs for batch 1:
    ``outlines`` ``(23*14, 4)`` or ``(23, 14, 4)`` in *standardised* space,
    ``rotations`` ``(23, 4)``, ``translations`` ``(23, 3)``, and optional
    per-edge existence probabilities ``(23*14,)`` / ``(23, 14)``.

    Denormalisation, padding-row removal and the >=3-edge panel rule follow
    upstream ``_pred_to_pattern`` / ``pattern_from_tensors(padded=True)``.
    """
    names = list(panel_class_names) if panel_class_names is not None else list(PANEL_CLASS_NAMES)
    n_panels = len(names)

    outlines = np.asarray(outlines_std, dtype=np.float64)
    if outlines.ndim == 2:
        outlines = outlines.reshape(n_panels, MAX_EDGES_PER_PANEL, 4)
    if outlines.shape != (n_panels, MAX_EDGES_PER_PANEL, 4):
        raise ValueError(
            f"outlines must reshape to ({n_panels}, {MAX_EDGES_PER_PANEL}, 4), got {outlines.shape}"
        )
    outlines_raw = outlines * np.asarray(outlines_scale) + np.asarray(outlines_shift)

    rotations_raw = (
        np.asarray(rotations_std, dtype=np.float64) * np.asarray(rotations_scale) + np.asarray(rotations_shift)
    )
    translations_raw = (
        np.asarray(translations_std, dtype=np.float64) * np.asarray(translations_scale)
        + np.asarray(translations_shift)
    )

    probs = None
    if edge_probs is not None:
        probs = np.asarray(edge_probs, dtype=np.float64).reshape(n_panels, MAX_EDGES_PER_PANEL)

    panels = []
    for p in range(n_panels):
        rows = outlines_raw[p]
        keep = ~np.all(np.abs(rows) <= zero_atol, axis=1)
        if int(keep.sum()) < 3:
            continue  # upstream: EmptyPanelError -> panel skipped
        panels.append(
            {
                "class_name": names[p],
                "edges": rows[keep].copy(),
                "rotation": rotations_raw[p].copy(),
                "translation": translations_raw[p].copy(),
                "edge_prob": (probs[p][keep].copy() if probs is not None else None),
            }
        )
    return {"panels": panels, "image": None}


def flatten_active_edges(pattern: dict):
    """Flatten pattern edges.

    Returns ``(refs, lengths, panel_ids)`` where ``refs[k] = (panel, edge)``.
    """
    refs, lengths, panel_ids = [], [], []
    for pi, panel in enumerate(pattern["panels"]):
        lens = edge_lengths(panel["edges"])
        for ei in range(len(panel["edges"])):
            refs.append((pi, ei))
            lengths.append(lens[ei])
            panel_ids.append(pi)
    return refs, np.asarray(lengths), np.asarray(panel_ids)


# --------------------------------------------------------------------------
# Stitch matching
# --------------------------------------------------------------------------
def _pair_cost(sim: float, len_i: float, len_j: float, length_weight: float) -> float:
    """Cost of stitching edges i,j (lower better).

    ``-similarity`` rewards the model's edge-embedding match;
    ``length_weight * relative length gap`` penalises pairs that cannot
    physically be sewn (rest-shape stitch lengths must be equal).
    """
    denom = len_i + len_j + 1e-9
    return -float(sim) + length_weight * abs(len_i - len_j) / denom


def match_stitches(
    pattern: dict,
    similarity=None,
    *,
    length_weight: float = 1.0,
    matcher: str = "greedy",
    max_pairs: int | None = None,
):
    """Pair up edges into stitches.

    ``similarity`` is the optional ``(N, N)`` edge-similarity matrix over the
    flattened active edges (``flatten_active_edges`` order) — upstream's
    ``edge_similarity`` restricted to kept edges. If ``None``, matching is by
    length compatibility only (weaker; prefer passing similarity).

    Constraints enforced: the two edges of a stitch belong to *different*
    panels (paper §3.1/4.1.3) and every edge is used at most once.

    ``matcher="greedy"`` sorts all admissible pairs by combined cost — this
    is upstream's iterative-argmax decoding with the length term added, so
    raw-vs-v2 stitch scores stay directly comparable.
    ``matcher="hungarian"`` uses scipy's assignment solver as an approximate
    perfect matching (2-cycles accepted, longer cycles broken greedily);
    requires scipy.
    """
    refs, lengths, panel_ids = flatten_active_edges(pattern)
    n = len(refs)
    if n < 2:
        return []
    if similarity is not None:
        similarity = np.asarray(similarity, dtype=np.float64)
        if similarity.shape != (n, n):
            raise ValueError(f"similarity must be ({n}, {n}) for this pattern, got {similarity.shape}")

    def sim(i, j):
        return 0.0 if similarity is None else float(similarity[i, j])

    if max_pairs is None:
        max_pairs = n // 2

    pairs: list[tuple[int, int]] = []

    if matcher == "greedy":
        cand = []
        for i in range(n):
            for j in range(i + 1, n):
                if panel_ids[i] == panel_ids[j]:
                    continue
                cand.append((_pair_cost(sim(i, j), lengths[i], lengths[j], length_weight), i, j))
        cand.sort(key=lambda t: t[0])
        used = np.zeros(n, dtype=bool)
        for _cost, i, j in cand:
            if used[i] or used[j]:
                continue
            used[i] = used[j] = True
            pairs.append((i, j))
            if len(pairs) >= max_pairs:
                break
    elif matcher == "hungarian":
        if linear_sum_assignment is None:
            raise ImportError("matcher='hungarian' requires scipy (pip install scipy)")
        cost = np.full((n, n), 1e6)
        for i in range(n):
            for j in range(n):
                if panel_ids[i] == panel_ids[j]:
                    continue
                c = _pair_cost(sim(i, j), lengths[i], lengths[j], length_weight)
                cost[i, j] = cost[j, i] = c
        np.fill_diagonal(cost, 1e6)
        row, col = linear_sum_assignment(cost)
        used = np.zeros(n, dtype=bool)
        # accept assignment 2-cycles first (i<->j)
        for i, j in zip(row, col):
            if i < j and col[j] == i and not used[i] and not used[j] and cost[i, j] < 1e5:
                used[i] = used[j] = True
                pairs.append((int(i), int(j)))
        # greedily fill whatever the assignment left over
        rest = []
        for i in range(n):
            for j in range(i + 1, n):
                if panel_ids[i] == panel_ids[j]:
                    continue
                rest.append((_pair_cost(sim(i, j), lengths[i], lengths[j], length_weight), i, j))
        rest.sort(key=lambda t: t[0])
        for _c, i, j in rest:
            if used[i] or used[j]:
                continue
            used[i] = used[j] = True
            pairs.append((i, j))
            if len(pairs) >= max_pairs:
                break
    else:
        raise ValueError(f"unknown matcher {matcher!r} (expected 'greedy' or 'hungarian')")

    return [(refs[i][0], refs[i][1], refs[j][0], refs[j][1]) for i, j in pairs[:max_pairs]]


# --------------------------------------------------------------------------
# Repair: stitch-length harmonisation + loop closure
# --------------------------------------------------------------------------
def harmonize_stitch_lengths(pattern: dict, stitches, iterations: int = 2) -> dict:
    """Return a repaired copy of ``pattern``.

    Each stitched pair is rescaled (displacement direction preserved, so the
    relative Bezier control scales stay valid) to the pair's mean length;
    afterwards every panel is projected onto exact loop closure. Iterating
    the two steps lets loop closure absorb the length changes.
    """
    out = copy.deepcopy(pattern)
    for _ in range(max(1, iterations)):
        for (pi, ei, pj, ej) in stitches:
            e_i = out["panels"][pi]["edges"][ei]
            e_j = out["panels"][pj]["edges"][ej]
            li = float(np.linalg.norm(e_i[:2]))
            lj = float(np.linalg.norm(e_j[:2]))
            if li < 1e-9 or lj < 1e-9:
                continue
            target = 0.5 * (li + lj)
            e_i[:2] *= target / li
            e_j[:2] *= target / lj
        for panel in out["panels"]:
            panel["edges"] = close_loop(panel["edges"])
    return out


# --------------------------------------------------------------------------
# Validity scoring / best-of-N selection
# --------------------------------------------------------------------------
def pattern_validity(pattern: dict, stitches) -> dict:
    """Geometric validity report for one predicted pattern."""
    loop_resids, self_x, degenerate, areas = [], 0, 0, []
    for panel in pattern["panels"]:
        edges = panel["edges"]
        loop_resids.append(float(np.linalg.norm(loop_residual(edges))))
        self_x += count_self_intersections(edges)
        degenerate += int((edge_lengths(edges) < 1e-6).sum())
        areas.append(polygon_area(vertices_from_edges(edges)))

    mismatches = []
    for (pi, ei, pj, ej) in stitches:
        li = float(np.linalg.norm(pattern["panels"][pi]["edges"][ei][:2]))
        lj = float(np.linalg.norm(pattern["panels"][pj]["edges"][ej][:2]))
        mismatches.append(abs(li - lj) / (li + lj + 1e-9))

    return {
        "n_panels": len(pattern["panels"]),
        "n_edges": int(sum(len(p["edges"]) for p in pattern["panels"])),
        "n_stitches": len(stitches),
        "mean_loop_residual_cm": float(np.mean(loop_resids)) if loop_resids else 0.0,
        "max_loop_residual_cm": float(np.max(loop_resids)) if loop_resids else 0.0,
        "mean_stitch_length_mismatch": float(np.mean(mismatches)) if mismatches else 0.0,
        "self_intersections": int(self_x),
        "degenerate_edges": int(degenerate),
        "min_panel_area_cm2": float(np.min(areas)) if areas else 0.0,
    }


def validity_score(pattern: dict, stitches, *, w_loop: float = 1.0, w_stitch: float = 1.0,
                   w_self: float = 0.25) -> float:
    """Scalar badness score (lower = more valid). For ranking candidates only.

    Loop residual is measured in cm and divided by 10 so a 10 cm mean gap
    costs about the same as a 100% stitch-length mismatch.
    """
    rep = pattern_validity(pattern, stitches)
    return (
        w_loop * rep["mean_loop_residual_cm"] / 10.0
        + w_stitch * rep["mean_stitch_length_mismatch"]
        + w_self * rep["self_intersections"]
        + 0.1 * rep["degenerate_edges"]
    )


def select_best_pattern(candidates):
    """Pick the most geometrically valid candidate.

    ``candidates`` is a list of ``(pattern, stitches)``. Returns
    ``(best_index, best_pattern, best_stitches, best_report)``.
    """
    if not candidates:
        raise ValueError("no candidates to select from")
    scored = [(validity_score(p, s), idx) for idx, (p, s) in enumerate(candidates)]
    scored.sort(key=lambda t: t[0])
    best_idx = scored[0][1]
    best_pattern, best_stitches = candidates[best_idx]
    return best_idx, best_pattern, best_stitches, pattern_validity(best_pattern, best_stitches)


def pattern_to_svg(pattern: dict, stitches=(), *, margin_cm: float = 2.0,
                   panel_fill: str = "#dbeafe", panel_stroke: str = "#111827") -> str:
    """Render a pattern sheet as a standalone SVG string (units: cm).

    Panels are laid out left-to-right in pattern order, each drawn as a
    closed path through its vertices with quadratic Bézier segments routed
    via the absolute control points (``geometry.control_point``). Stitched
    edge pairs are drawn as dashed connectors between edge midpoints.
    This is the downstream-friendly export upstream lacks (it only renders
    PNGs through its dataset class, and 3D sim needs Maya/Qualoth).
    """
    panels = pattern["panels"]
    if not panels:
        return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>'

    layout = []  # (verts, ctrls, offset_x, offset_y)
    cursor_x = 0.0
    total_h = 0.0
    for panel in panels:
        edges = as_edges(panel["edges"])
        verts = vertices_from_edges(edges)
        ctrls = np.array(
            [control_point(verts[i], verts[i + 1], edges[i][2:]) for i in range(len(edges))]
        )
        min_xy = np.minimum(verts.min(axis=0), ctrls.min(axis=0))
        max_xy = np.maximum(verts.max(axis=0), ctrls.max(axis=0))
        w = float(max_xy[0] - min_xy[0])
        h = float(max_xy[1] - min_xy[1])
        total_h = max(total_h, h)
        layout.append((verts, ctrls, cursor_x - float(min_xy[0]) + margin_cm,
                       margin_cm - float(min_xy[1])))
        cursor_x += w + 2 * margin_cm

    def xform(pt, ox, oy):
        return f"{pt[0] + ox:.3f} {pt[1] + oy:.3f}"

    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" '
        f'viewBox="0 0 {cursor_x:.3f} {total_h + 2 * margin_cm:.3f}">'
    ]
    # SVG y-axis points down; flip panel y so shapes render upright.
    flip_y = total_h + 2 * margin_cm

    def place(pt, ox, oy):
        return f"{pt[0] + ox:.3f} {flip_y - (pt[1] + oy):.3f}"

    for verts, ctrls, ox, oy in layout:
        d = [f"M {place(verts[0], ox, oy)}"]
        for i in range(len(ctrls)):
            d.append(f"Q {place(ctrls[i], ox, oy)} {place(verts[i + 1], ox, oy)}")
        d.append("Z")
        parts.append(
            f'<path d="{" ".join(d)}" fill="{panel_fill}" stroke="{panel_stroke}" '
            f'stroke-width="0.35"/>'
        )

    def edge_mid(panel_idx, edge_idx):
        verts, _ctrls, ox, oy = layout[panel_idx]
        mid = 0.5 * (verts[edge_idx] + verts[edge_idx + 1])
        return place(mid, ox, oy)

    for (pi, ei, pj, ej) in stitches:
        parts.append(
            f'<line x1="{edge_mid(pi, ei).split()[0]}" y1="{edge_mid(pi, ei).split()[1]}" '
            f'x2="{edge_mid(pj, ej).split()[0]}" y2="{edge_mid(pj, ej).split()[1]}" '
            f'stroke="#dc2626" stroke-width="0.25" stroke-dasharray="1.2 0.8"/>'
        )
    parts.append("</svg>")
    return "\n".join(parts)


def apply_postprocess(pattern: dict, similarity=None, *, matcher: str = "greedy",
                      length_weight: float = 1.0, harmonize_iterations: int = 2):
    """Full v2 repair pipeline: match stitches -> harmonize -> re-close loops.

    Returns ``(repaired_pattern, stitches, report)`` where ``report`` has
    ``before`` / ``after`` validity dicts so gains are auditable.
    """
    stitches = match_stitches(pattern, similarity, length_weight=length_weight, matcher=matcher)
    before = pattern_validity(pattern, stitches)
    repaired = harmonize_stitch_lengths(pattern, stitches, iterations=harmonize_iterations)
    after = pattern_validity(repaired, stitches)
    return repaired, stitches, {"before": before, "after": after}
