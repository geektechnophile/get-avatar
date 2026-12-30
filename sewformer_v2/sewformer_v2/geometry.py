"""Pure-numpy geometry utilities for SewFormer sewing-pattern edges.

Edge representation (verified against upstream ``sail-sg/sewformer``):

* ``data/pattern_converter.py`` (``panel_as_numeric`` / ``edge_augments_batch``):
  a panel is a sequence of edges; each edge is a 4-vector
  ``[dx, dy, control_scale_0, control_scale_1]`` where ``(dx, dy)`` is the
  displacement from the edge's start vertex to its end vertex (vertices are
  the cumulative sum of displacements, first vertex at the origin), and the
  last two entries parameterise the quadratic-Bezier control point as::

      ctrl = start + cs0 * (end - start) + cs1 * perp(end - start)

* ``data/pattern_converter.py`` (``pattern_from_tensors(..., padded=True)``):
  predicted edges that are (near-)zero in all components are padding and are
  dropped; a panel needs >= 3 edges to be valid. GT loop closure is checked
  with a 3-D-of-origin tolerance of 3 cm per coordinate
  (``np.allclose(fin_vert, 0, atol=3)``).

Everything in this module operates on *raw* (denormalised) edge arrays in
centimetres — the units SewFactory pattern JSONs use. No torch, no PIL:
this module (and ``postprocess``) can be unit-tested on CPU with numpy only.
"""

from __future__ import annotations

import numpy as np

# Upstream padding rule: rows with all components within atol of 0 are padding
# (data/pattern_converter.py, pattern_from_tensors with padded=True).
ZERO_EDGE_ATOL = 1.5


def as_edges(edges) -> np.ndarray:
    """Coerce input to a float ``(n, 4)`` edge array."""
    arr = np.asarray(edges, dtype=np.float64)
    if arr.ndim != 2 or arr.shape[1] != 4:
        raise ValueError(f"expected edges with shape (n, 4), got {arr.shape}")
    return arr


def vertices_from_edges(edges) -> np.ndarray:
    """Panel polygon vertices ``(n+1, 2)`` from edge displacements.

    First vertex is the origin, matching upstream cumulative-sum convention.
    For a perfectly closed loop the last vertex coincides with the first.
    """
    arr = as_edges(edges)
    verts = np.zeros((len(arr) + 1, 2), dtype=np.float64)
    if len(arr):
        verts[1:] = np.cumsum(arr[:, :2], axis=0)
    return verts


def loop_residual(edges) -> np.ndarray:
    """Loop-closure residual ``(2,)``: sum of displacements (0 iff closed)."""
    arr = as_edges(edges)
    if len(arr) == 0:
        return np.zeros(2)
    return arr[:, :2].sum(axis=0)


def close_loop(edges) -> np.ndarray:
    """Project edges onto the closed-loop constraint (least squares).

    Subtracts the mean residual from every edge displacement — the minimal
    L2 perturbation of the displacements that makes the panel close exactly.
    Control-scale entries are untouched (they are relative to each edge
    vector, so the curve shape is preserved under displacement changes).
    """
    arr = as_edges(edges).copy()
    if len(arr) == 0:
        return arr
    arr[:, :2] -= loop_residual(arr) / len(arr)
    return arr


def edge_lengths(edges) -> np.ndarray:
    """Euclidean length of every edge displacement, shape ``(n,)``."""
    arr = as_edges(edges)
    return np.linalg.norm(arr[:, :2], axis=1)


def control_point(start, end, control_scale) -> np.ndarray:
    """Absolute Bezier control point for one edge (mirrors upstream formula).

    ``ctrl = start + cs0 * edge + cs1 * perp(edge)`` with
    ``perp(x, y) = (-y, x)`` — see ``_control_to_abs_coord_batch``.
    """
    start = np.asarray(start, dtype=np.float64)
    end = np.asarray(end, dtype=np.float64)
    cs0, cs1 = float(control_scale[0]), float(control_scale[1])
    edge = end - start
    perp = np.array([-edge[1], edge[0]])
    return start + cs0 * edge + cs1 * perp


def curve_center(start, end, control_scale, t: float = 0.7) -> np.ndarray:
    """Point on the quadratic Bezier at parameter ``t`` (upstream uses 0.7)."""
    ctrl = control_point(start, end, control_scale)
    start = np.asarray(start, dtype=np.float64)
    end = np.asarray(end, dtype=np.float64)
    return (1 - t) ** 2 * start + 2 * t * (1 - t) * ctrl + t**2 * end


def polygon_area(vertices) -> float:
    """Absolute shoelace area of a polygon given by ``(n, 2)`` vertices."""
    v = np.asarray(vertices, dtype=np.float64)
    if len(v) < 3:
        return 0.0
    x, y = v[:, 0], v[:, 1]
    return 0.5 * abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))


def _segments_properly_intersect(p1, p2, p3, p4) -> bool:
    """True iff open segments p1p2 and p3p4 cross at an interior point."""
    def cross(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    d1 = cross(p3, p4, p1)
    d2 = cross(p3, p4, p2)
    d3 = cross(p1, p2, p3)
    d4 = cross(p1, p2, p4)
    return ((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)) and d1 != 0 and d2 != 0 and d3 != 0 and d4 != 0


def count_self_intersections(edges) -> int:
    """Number of proper crossings between non-adjacent edges of a panel."""
    verts = vertices_from_edges(edges)
    n = len(verts) - 1
    if n < 4:
        return 0
    count = 0
    for i in range(n):
        for j in range(i + 1, n):
            if j == i + 1 or (i == 0 and j == n - 1):
                continue  # adjacent edges share a vertex by construction
            if _segments_properly_intersect(verts[i], verts[i + 1], verts[j], verts[j + 1]):
                count += 1
    return count


def is_padding_row(edge_row, atol: float = ZERO_EDGE_ATOL) -> bool:
    """Upstream padding test: all |components| <= atol."""
    return bool(np.all(np.abs(np.asarray(edge_row, dtype=np.float64)) <= atol))


def active_edge_mask(edges, atol: float = ZERO_EDGE_ATOL) -> np.ndarray:
    """Boolean mask of non-padding rows, shape ``(n,)``."""
    arr = as_edges(edges)
    return ~np.all(np.abs(arr) <= atol, axis=1)
