"""SewFormer v2: geometry-consistent post-processing + clean inference API.

Unofficial derivative of SewFormer (Liu et al., SIGGRAPH Asia 2023).
See NOTICE.md at the project root for attribution and licensing status.
"""

from .geometry import (  # noqa: F401
    close_loop,
    count_self_intersections,
    edge_lengths,
    loop_residual,
    polygon_area,
    vertices_from_edges,
)
from .postprocess import (  # noqa: F401
    PANEL_CLASS_NAMES,
    apply_postprocess,
    flatten_active_edges,
    harmonize_stitch_lengths,
    match_stitches,
    pattern_from_tensors,
    pattern_to_svg,
    pattern_validity,
    select_best_pattern,
    validity_score,
)

__all__ = [
    "PANEL_CLASS_NAMES",
    "apply_postprocess",
    "close_loop",
    "count_self_intersections",
    "edge_lengths",
    "flatten_active_edges",
    "harmonize_stitch_lengths",
    "loop_residual",
    "match_stitches",
    "pattern_from_tensors",
    "pattern_validity",
    "polygon_area",
    "select_best_pattern",
    "validity_score",
    "vertices_from_edges",
]

__version__ = "0.1.0.dev0"
