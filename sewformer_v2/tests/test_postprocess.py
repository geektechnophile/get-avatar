"""Unit tests for sewformer_v2 geometry/post-processing (numpy only).

Runnable two ways:
    python tests/test_postprocess.py     # plain asserts, no pytest needed
    pytest tests/test_postprocess.py     # if pytest is installed

All fixtures are synthetic panels built in the upstream edge format
[dx, dy, control_scale_0, control_scale_1], so they exercise exactly the
representations the real model emits (after denormalisation).
"""

import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from sewformer_v2.geometry import (  # noqa: E402
    close_loop,
    edge_lengths,
    loop_residual,
    vertices_from_edges,
)
from sewformer_v2.postprocess import (  # noqa: E402
    MAX_EDGES_PER_PANEL,
    PANEL_CLASS_NAMES,
    apply_postprocess,
    match_stitches,
    pattern_from_tensors,
    pattern_to_svg,
    pattern_validity,
    select_best_pattern,
    validity_score,
)


def _panel(class_name, displacements, score=(0.5, 0.0)):
    edges = np.array([[dx, dy, score[0], score[1]] for dx, dy in displacements], dtype=np.float64)
    return {
        "class_name": class_name,
        "edges": edges,
        "rotation": np.array([0.0, 0.0, 0.0, 1.0]),
        "translation": np.zeros(3),
        "edge_prob": None,
    }


def _clean_pattern():
    """Two closed panels whose edge lengths line up as stitch pairs."""
    # panel A: 20x10 rectangle (bottom/top len 20, sides len 10)
    a = _panel("top_front", [(20, 0), (0, 10), (-20, 0), (0, -10)])
    # panel B: 20x30 rectangle (bottom/top len 20, sides len 30)
    b = _panel("top_back", [(20, 0), (0, 30), (-20, 0), (0, -30)])
    return {"panels": [a, b], "image": None}


def test_loop_closure_projection():
    edges = np.array([[20.0, 1.0, 0.5, 0.0], [0.0, 10.0, 0.5, 0.0],
                      [-19.0, 2.0, 0.5, 0.0], [0.0, -10.0, 0.5, 0.0]])
    assert np.linalg.norm(loop_residual(edges)) > 1.0
    fixed = close_loop(edges)
    assert np.linalg.norm(loop_residual(fixed)) < 1e-9
    # control scales untouched by the projection
    assert np.allclose(fixed[:, 2:], edges[:, 2:])


def test_vertices_cumsum():
    pattern = _clean_pattern()
    verts = vertices_from_edges(pattern["panels"][0]["edges"])
    assert verts.shape == (5, 2)
    assert np.allclose(verts[0], [0, 0]) and np.allclose(verts[-1], [0, 0])


def test_pattern_from_tensors_roundtrip_and_padding():
    # Build raw panels, standardise with the inverse of the decoding rule
    # (std = (raw - shift) / scale), then decode and compare.
    from sewformer_v2.postprocess import (
        OUTLINES_SCALE, OUTLINES_SHIFT, ROTATIONS_SCALE, ROTATIONS_SHIFT,
        TRANSLATIONS_SCALE, TRANSLATIONS_SHIFT,
    )

    n_panels = len(PANEL_CLASS_NAMES)
    outlines_raw = np.zeros((n_panels, MAX_EDGES_PER_PANEL, 4))
    # panel 0 ("top_front"): closed square-ish loop, then padding zeros
    outlines_raw[0, :4] = [[20, 0, 0.5, 0.1], [0, 10, 0.5, 0.0], [-20, 0, 0.4, -0.1], [0, -10, 0.5, 0.0]]
    # panel 1: only 2 nonzero rows -> must be dropped (<3 edges)
    outlines_raw[1, :2] = [[5, 0, 0.5, 0.0], [-5, 0, 0.5, 0.0]]
    outlines_std = (outlines_raw - OUTLINES_SHIFT) / OUTLINES_SCALE

    rotations_raw = np.tile(np.array([[0.0, 0.0, 0.0, 2.0]]), (n_panels, 1))
    translations_raw = np.tile(np.array([[10.0, 20.0, 30.0]]), (n_panels, 1))
    rotations_std = (rotations_raw - ROTATIONS_SHIFT) / ROTATIONS_SCALE
    translations_std = (translations_raw - TRANSLATIONS_SHIFT) / TRANSLATIONS_SCALE

    pattern = pattern_from_tensors(
        outlines_std.reshape(-1, 4), rotations_std, translations_std
    )
    assert len(pattern["panels"]) == 1, pattern["panels"]
    panel = pattern["panels"][0]
    assert panel["class_name"] == "top_front"
    assert np.allclose(panel["edges"], outlines_raw[0, :4])
    assert np.allclose(panel["rotation"], [0, 0, 0, 2])
    assert np.allclose(panel["translation"], [10, 20, 30])


def test_stitch_matching_uses_length_compatibility():
    # Two identical 20x10 rectangles: a fully length-consistent pairing exists
    # (A0-B0, A2-B2 len 20; A1-B1, A3-B3 len 10).
    a = _panel("top_front", [(20, 0), (0, 10), (-20, 0), (0, -10)])
    b = _panel("top_back", [(20, 0), (0, 10), (-20, 0), (0, -10)])
    pattern = {"panels": [a, b], "image": None}
    # Flattened: A0(20) A1(10) A2(20) A3(10) B0(20) B1(10) B2(20) B3(10)
    n = 8
    sim = np.zeros((n, n))

    def link(i, j, v):
        sim[i, j] = sim[j, i] = v

    link(1, 4, 1.0)    # decoy: highest similarity, but len10 vs len20
    link(0, 4, 0.9)    # correct len-20 pairs
    link(2, 6, 0.9)
    link(1, 5, 0.85)   # correct len-10 pairs
    link(3, 7, 0.85)

    expected = {((0, 0), (1, 0)), ((0, 2), (1, 2)), ((0, 1), (1, 1)), ((0, 3), (1, 3))}

    # Control: similarity-only matching (upstream behaviour) takes the decoy.
    stitches0 = match_stitches(pattern, sim, length_weight=0.0, matcher="greedy")
    pairs0 = {tuple(sorted([(pi, ei), (pj, ej)])) for pi, ei, pj, ej in stitches0}
    assert ((0, 1), (1, 0)) in pairs0

    # v2: length compatibility must override the decoy.
    stitches = match_stitches(pattern, sim, length_weight=2.0, matcher="greedy")
    pairs = {tuple(sorted([(pi, ei), (pj, ej)])) for pi, ei, pj, ej in stitches}
    assert pairs == expected
    # No edge reused, no intra-panel stitch.
    seen = [x for s in stitches for x in [(s[0], s[1]), (s[2], s[3])]]
    assert len(seen) == len(set(seen))
    assert all(s[0] != s[2] for s in stitches)


def test_hungarian_matcher_agrees_on_clean_case():
    # Identical panels -> a fully length-consistent pairing exists.
    a = _panel("top_front", [(20, 0), (0, 10), (-20, 0), (0, -10)])
    b = _panel("top_back", [(20, 0), (0, 10), (-20, 0), (0, -10)])
    pattern = {"panels": [a, b], "image": None}
    stitches = match_stitches(pattern, None, length_weight=1.0, matcher="hungarian")
    assert len(stitches) == 4
    for pi, ei, pj, ej in stitches:
        li = edge_lengths(pattern["panels"][pi]["edges"])[ei]
        lj = edge_lengths(pattern["panels"][pj]["edges"])[ej]
        assert abs(li - lj) < 1e-9, (li, lj)


def test_harmonize_equalizes_stitch_lengths_and_closes_loops():
    # Panel B bottom edge is 24 long but stitched to panel A's 20-long bottom.
    a = _panel("top_front", [(20, 0), (0, 10), (-20, 0), (0, -10)])
    b = _panel("top_back", [(24, 0), (0, 30), (-24, 0), (0, -30)])
    pattern = {"panels": [a, b], "image": None}
    repaired, stitches, report = apply_postprocess(pattern, None, length_weight=1.0)
    assert (0, 0, 1, 0) in [(s[0], s[1], s[2], s[3]) for s in stitches] or \
           (1, 0, 0, 0) in [(s[0], s[1], s[2], s[3]) for s in stitches]
    assert report["after"]["mean_loop_residual_cm"] < 1e-9
    assert report["after"]["mean_stitch_length_mismatch"] < report["before"]["mean_stitch_length_mismatch"]


def test_validity_score_ranks_broken_pattern_worse():
    clean = _clean_pattern()
    broken = _clean_pattern()
    broken["panels"][0]["edges"][0, 0] += 8.0  # break loop closure badly
    s_clean = validity_score(clean, match_stitches(clean, None))
    s_broken = validity_score(broken, match_stitches(broken, None))
    assert s_broken > s_clean
    rep = pattern_validity(broken, [])
    assert rep["max_loop_residual_cm"] > 5.0


def test_select_best_pattern():
    clean = _clean_pattern()
    broken = _clean_pattern()
    broken["panels"][1]["edges"][1, 1] += 15.0
    cands = [
        (broken, match_stitches(broken, None)),
        (clean, match_stitches(clean, None)),
    ]
    idx, _p, _s, report = select_best_pattern(cands)
    assert idx == 1
    assert report["mean_loop_residual_cm"] < 1e-9


def test_self_intersection_detected():
    # Bow-tie panel: vertices (0,0)->(10,10)->(10,0)->(0,10)->(0,0);
    # edge 0 (diagonal up) and edge 2 (diagonal down) cross at (5, 5).
    bowtie = _panel("skirt_front", [(10, 10), (0, -10), (-10, 10), (0, -10)])
    pattern = {"panels": [bowtie], "image": None}
    rep = pattern_validity(pattern, [])
    assert rep["self_intersections"] >= 1


def test_pattern_to_svg():
    pattern = _clean_pattern()
    stitches = match_stitches(pattern, None)
    svg = pattern_to_svg(pattern, stitches)
    assert svg.startswith("<svg") and svg.endswith("</svg>")
    assert svg.count("<path") == 2
    assert svg.count("<line") == len(stitches)
    assert "Z" in svg


ALL_TESTS = [
    test_pattern_to_svg,
    test_loop_closure_projection,
    test_vertices_cumsum,
    test_pattern_from_tensors_roundtrip_and_padding,
    test_stitch_matching_uses_length_compatibility,
    test_hungarian_matcher_agrees_on_clean_case,
    test_harmonize_equalizes_stitch_lengths_and_closes_loops,
    test_validity_score_ranks_broken_pattern_worse,
    test_select_best_pattern,
    test_self_intersection_detected,
]

if __name__ == "__main__":
    for fn in ALL_TESTS:
        fn()
        print(f"PASS {fn.__name__}")
    print(f"\nAll {len(ALL_TESTS)} tests passed.")
