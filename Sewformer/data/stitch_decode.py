"""Unified stitch decoding + garment grouping (paper Section 4.1.3 / 4.3).

Single source of truth used by BOTH the training-eval path
(``models/garment_detr_2d.SetCriterionWithOutMatcher.prediction_stitch_rp``)
and the export path (``data/dataset.GarmentDetrDataset.prediction_to_stitches``
/ ``_pred_to_pattern``), replacing the two historical near-duplicate greedy
implementations whose masking semantics could silently diverge.

Pure NumPy: importable and unit-testable without torch.

Paper algorithm (Section 4.1.3): given the edge-pair similarity matrix,
iteratively select the maximum-similarity pair in the upper triangle,
record it as a stitch, delete its row and column, and repeat until the
requested number of stitches is reached. Candidate edges are restricted to
the active (valid) edge set: an edge is valid when it is not a near-zero
padding row (paper Section 4.1.2 "invalid predictions are removed at
inference" -- implemented by length in centimetre space) and, when the
auxiliary edge-classification head is used, when its probability exceeds
the threshold (repository engineering for candidate restriction).
"""
import numpy as np


def active_edges_by_length(edge_vectors, eps_cm=1.5):
    """Paper validity: keep edges that are not near-zero rows.

    Args:
        edge_vectors: array ``(..., 4)`` of ``[dx, dy, cs0, cs1]`` in
            centimetre (de-standardized) space.
        eps_cm: an edge is invalid iff every component satisfies
            ``|component| <= eps_cm`` (same convention as
            ``pattern_converter.panel_from_numeric``).

    Returns:
        Boolean array ``edge_vectors.shape[:-1]``; True = active edge.
    """
    ev = np.asarray(edge_vectors, dtype=np.float64)
    return ~np.all(np.abs(ev) <= eps_cm, axis=-1)


def active_edges_by_prob(edge_prob, threshold=0.5):
    """Auxiliary-head validity: probability of being a stitched (non-free) edge."""
    return np.asarray(edge_prob) > threshold


def combine_active_masks(length_mask=None, prob_mask=None):
    """Intersect the available validity criteria (None = criterion unused)."""
    if length_mask is None and prob_mask is None:
        raise ValueError('combine_active_masks: at least one validity criterion is required')
    if length_mask is None:
        return np.asarray(prob_mask, dtype=bool).reshape(-1)
    if prob_mask is None:
        return np.asarray(length_mask, dtype=bool).reshape(-1)
    return (np.asarray(length_mask, dtype=bool).reshape(-1)
            & np.asarray(prob_mask, dtype=bool).reshape(-1))


def greedy_stitch_decode(similarity, active_mask=None, num_stitches=None,
                         symmetrize=False):
    """Greedy maximum-similarity matching over the upper triangle.

    Args:
        similarity: ``(N, N)`` edge-similarity matrix.
        active_mask: optional boolean ``(N,)``; inactive edges can never be
            selected (their rows/columns are excluded from the argmax).
        num_stitches: number of pairs to extract. Defaults to
            ``active_count // 2`` when a mask is given (every active edge is
            stitched exactly once -- the paper setting), else ``N // 2``.
        symmetrize: if True, use ``S + S.T`` first (legacy eval behaviour
            for the 'simple' loss configuration).

    Returns:
        ``(K, 2)`` int array of edge-index pairs; shape ``(0, 2)`` when no
        stitch can be formed.
    """
    S = np.asarray(similarity, dtype=np.float64).copy()
    if S.ndim != 2 or S.shape[0] != S.shape[1]:
        raise ValueError(f'greedy_stitch_decode: similarity must be square, got {S.shape}')
    n = S.shape[0]
    if symmetrize:
        S = S + S.T
    if active_mask is not None:
        active_mask = np.asarray(active_mask, dtype=bool).reshape(-1)
        if active_mask.shape[0] != n:
            raise ValueError(f'greedy_stitch_decode: mask length {active_mask.shape[0]} != N {n}')
        S[~active_mask, :] = -np.inf
        S[:, ~active_mask] = -np.inf
        default_k = int(active_mask.sum()) // 2
    else:
        default_k = n // 2
    k = default_k if num_stitches is None else int(num_stitches)
    k = max(0, min(k, n // 2))
    S[np.tril_indices(n, 0)] = -np.inf  # upper triangle only (diagonal excluded)

    stitches = []
    for _ in range(k):
        flat = int(np.argmax(S))
        i, j = divmod(flat, n)
        if not np.isfinite(S[i, j]):
            break
        stitches.append((i, j))
        S[i, :] = -np.inf
        S[j, :] = -np.inf
        S[:, i] = -np.inf
        S[:, j] = -np.inf
    if not stitches:
        return np.zeros((0, 2), dtype=np.int64)
    return np.array(stitches, dtype=np.int64)


class _UnionFind:
    def __init__(self, n):
        self.parent = list(range(n))

    def find(self, x):
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra


def group_panels_by_stitches(num_panels, stitches, edges_per_panel=14,
                             active_panels=None):
    """Separate garments (paper Section 4.3) via stitch connectivity.

    Panels are nodes; a stitch between flat edge ids
    ``panel_i * edges_per_panel + edge_i`` and ``panel_j * edges_per_panel
    + edge_j`` unions the two panels. Connected components are the garments
    of the outfit (e.g. top+bottom in a single forward pass).

    Args:
        num_panels: total panel slots.
        stitches: ``(K, 2)`` array of flat edge-index pairs (or None).
        active_panels: optional boolean ``(num_panels,)``; when given, only
            active panels appear in the output (singleton groups included
            for active panels without stitches).

    Returns:
        List of sorted panel-index lists, ordered by smallest member.
    """
    uf = _UnionFind(int(num_panels))
    if stitches is not None:
        st = np.asarray(stitches, dtype=np.int64).reshape(-1, 2) if len(np.atleast_1d(stitches)) else np.zeros((0, 2), dtype=np.int64)
        for a, b in st:
            pa, pb = int(a) // int(edges_per_panel), int(b) // int(edges_per_panel)
            if 0 <= pa < num_panels and 0 <= pb < num_panels:
                uf.union(pa, pb)
    groups = {}
    panels = range(int(num_panels)) if active_panels is None else \
        [i for i, act in enumerate(active_panels) if act]
    for p in panels:
        groups.setdefault(uf.find(p), []).append(int(p))
    return sorted((sorted(m) for m in groups.values()), key=lambda g: g[0])


def binary_precision_recall_f1(y_true, y_pred):
    """Direct precision/recall/F1 for binary arrays (no string parsing).

    Returns (precision, recall, f1) with 0.0 on empty denominators.
    """
    yt = np.asarray(y_true).reshape(-1).astype(bool)
    yp = np.asarray(y_pred).reshape(-1).astype(bool)
    tp = float(np.sum(yt & yp))
    fp = float(np.sum(~yt & yp))
    fn = float(np.sum(yt & ~yp))
    precision = tp / (tp + fp) if (tp + fp) > 0 else 0.0
    recall = tp / (tp + fn) if (tp + fn) > 0 else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) > 0 else 0.0
    return precision, recall, f1


def stitch_precision_recall_f1(pred_stitches, gt_stitches):
    """Set-based P/R/F1 over unordered edge pairs.

    GT pairs containing the padding id ``-1`` are ignored (the historical
    implementation subtracted ``count(-1)/2``, which miscounts when a pair
    has exactly one -1; here padded pairs are filtered explicitly).
    """
    def norm_pairs(stitches):
        if stitches is None:
            return set()
        arr = np.asarray(stitches, dtype=np.int64)
        if arr.size == 0:
            return set()
        arr = arr.reshape(-1, arr.shape[-1]) if arr.ndim > 1 else arr.reshape(1, -1)
        pairs = set()
        for a, b in arr:
            a, b = int(a), int(b)
            if a < 0 or b < 0 or a == b:
                continue
            pairs.add((min(a, b), max(a, b)))
        return pairs

    pred = norm_pairs(pred_stitches)
    gt = norm_pairs(gt_stitches)
    tp = len(pred & gt)
    precision = tp / len(pred) if pred else 0.0
    recall = tp / len(gt) if gt else 0.0
    f1 = 2 * precision * recall / (precision + recall) if (precision + recall) > 0 else 0.0
    return precision, recall, f1
