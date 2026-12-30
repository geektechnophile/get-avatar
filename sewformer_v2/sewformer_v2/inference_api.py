"""Thin, torch-facing inference wrapper for the upstream SewFormer model.

STATUS: written against the upstream code inspected in the Phase 1 audit;
**not yet executed** (the audit sandbox has no torch/GPU). First run on the
target 8 GB machine must follow ``scripts/`` smoke steps in
``docs/SEWFORMER_V2_IMPLEMENTATION_PLAN_PHASE3.md`` and compare outputs
against upstream ``inference.py -t real`` on the bundled sample images.

Design notes (all grounded in upstream code):

* Preprocessing mirrors ``inference.py: load_source_appearance`` — white
  square padding, resize to 384x384, ``ToTensor`` (no colour normalisation;
  training transforms in ``data/transforms.py`` likewise only resize to 384
  and tensorise). One deliberate fix: upstream swaps h/w when computing pad
  amounts (``h, w = img.size``); here padding is computed from true (w, h).
* The model is built through upstream ``models.build_model(config)`` so the
  checkpoint layout matches ``configs/test.yaml`` exactly.
* Outputs are decoded with ``postprocess.pattern_from_tensors`` using the
  standardisation stats from the config — the same inverse transform as
  upstream ``GarmentDetrDataset._pred_to_pattern``.
* Stitches use the v2 matcher (similarity + length compatibility) on the
  kept edges; edge-similarity rows/cols are re-indexed to kept edges only.
"""

from __future__ import annotations

import os
import sys

import numpy as np


def _add_upstream_to_path(upstream_root: str) -> str:
    """upstream_root = directory containing Sewformer/ (the cloned repo root,
    or the Sewformer/ dir itself). Returns the Sewformer/ dir."""
    cand = os.path.join(upstream_root, "Sewformer")
    sewformer_dir = cand if os.path.isdir(cand) else upstream_root
    if sewformer_dir not in sys.path:
        sys.path.insert(0, sewformer_dir)
    # Upstream modules also expect SewFactory/packages on sys.path
    # (customconfig). Its location depends on the clone layout; add
    # candidates and let the import below fail loudly if missing.
    for p in (
        os.path.join(os.path.dirname(sewformer_dir.rstrip(os.sep)), "SewFactory", "packages"),
        os.path.join(sewformer_dir, "..", "SewFactory", "packages"),
        os.path.join(sewformer_dir, "SewFactory", "packages"),
    ):
        p = os.path.normpath(p)
        if os.path.isdir(p) and p not in sys.path:
            sys.path.insert(0, p)
    return sewformer_dir


def preprocess_image(image_path: str, size: int = 384):
    """Load image -> white-padded square -> ``(1, 3, size, size)`` float tensor."""
    import torch
    import torchvision.transforms as T
    from PIL import Image

    img = Image.open(image_path).convert("RGB")
    w, h = img.size
    side = max(w, h)
    pad_left = (side - w) // 2
    pad_right = side - w - pad_left
    pad_top = (side - h) // 2
    pad_bottom = side - h - pad_top
    padded = T.Pad((pad_left, pad_top, pad_right, pad_bottom), fill=255)(img)
    tensor = T.Compose([T.Resize((size, size)), T.ToTensor()])(padded)
    return tensor.unsqueeze(0)


class SewFormerPredictor:
    """Load an upstream SewFormer checkpoint once; predict patterns per image."""

    def __init__(self, upstream_root: str, config_path: str, checkpoint_path: str,
                 device: str | None = None, fp16: bool = True):
        import torch
        import yaml

        self._torch = torch
        sewformer_dir = _add_upstream_to_path(upstream_root)
        self.sewformer_dir = sewformer_dir

        import models as upstream_models  # noqa: WPS433 (path set above)

        with open(config_path, "r") as f:
            self.config = yaml.safe_load(f)
        self.device = device or ("cuda" if torch.cuda.is_available() else "cpu")
        self.fp16 = bool(fp16 and self.device.startswith("cuda"))

        model, _criterion = upstream_models.build_model(self.config)
        state = torch.load(checkpoint_path, map_location=self.device)
        if isinstance(state, dict) and "model_state_dict" in state:
            state = state["model_state_dict"]
        model.load_state_dict(state, strict=True)
        self.model = model.to(self.device).eval()

        std = self.config["dataset"]["standardize"]
        self._stats = {
            "outlines_scale": np.array(std["gt_scale"]["outlines"], dtype=np.float64),
            "outlines_shift": np.array(std["gt_shift"]["outlines"], dtype=np.float64),
            "rotations_scale": np.array(std["gt_scale"]["rotations"], dtype=np.float64),
            "rotations_shift": np.array(std["gt_shift"]["rotations"], dtype=np.float64),
            "translations_scale": np.array(std["gt_scale"]["translations"], dtype=np.float64),
            "translations_shift": np.array(std["gt_shift"]["translations"], dtype=np.float64),
        }

    def predict_raw(self, image_path: str) -> dict:
        """Raw (standardised-space) model outputs as numpy arrays, batch 1."""
        torch = self._torch
        from contextlib import nullcontext

        x = preprocess_image(image_path).to(self.device)
        ctx = torch.autocast("cuda", dtype=torch.float16) if self.fp16 else nullcontext()
        with torch.inference_mode(), ctx:
            out = self.model(x, return_stitches=True)
        return {k: v.detach().float().cpu().numpy() for k, v in out.items() if isinstance(v, torch.Tensor)}

    def predict(self, image_path: str, *, postprocess: bool = True, matcher: str = "greedy",
                length_weight: float = 1.0):
        """Predict a pattern dict for one image. Optionally apply v2 repair.

        Returns ``(pattern, stitches, report_or_None)``.
        """
        from .postprocess import apply_postprocess, match_stitches, pattern_from_tensors

        raw = self.predict_raw(image_path)
        edge_probs = None
        if "edge_cls" in raw:
            logits = np.asarray(raw.pop("edge_cls"))[0, :, 0]
            edge_probs = 1.0 / (1.0 + np.exp(-logits))

        pattern = pattern_from_tensors(
            raw["outlines"][0],
            raw["rotations"][0],
            raw["translations"][0],
            edge_probs=edge_probs,
            **self._stats,
        )
        pattern["image"] = os.path.basename(image_path)

        similarity = None
        if "edge_similarity" in raw:
            similarity = np.asarray(raw["edge_similarity"])[0]
            # Re-index similarity to kept edges: pattern_from_tensors kept
            # rows whose raw values are non-zero (panels with <3 kept edges
            # dropped); rebuild the same keep-mask over the flattened
            # (panel, edge) grid to slice the matrix. Kept-edge order ==
            # flatten_active_edges order.
            from .postprocess import MAX_EDGES_PER_PANEL

            outlines_flat = (
                np.asarray(raw["outlines"][0]).reshape(-1, 4) * self._stats["outlines_scale"]
                + self._stats["outlines_shift"]
            )
            grid = outlines_flat.reshape(-1, MAX_EDGES_PER_PANEL, 4)
            flat_of_kept = []
            for p in range(grid.shape[0]):
                rows = np.where(~np.all(np.abs(grid[p]) <= 1.5, axis=1))[0]
                if len(rows) < 3:
                    continue
                for r in rows:
                    flat_of_kept.append(p * MAX_EDGES_PER_PANEL + int(r))
            flat_of_kept = np.asarray(flat_of_kept, dtype=int)
            if len(flat_of_kept) != sum(len(pn["edges"]) for pn in pattern["panels"]):
                raise RuntimeError(
                    "kept-edge mismatch between pattern_from_tensors and similarity slicing; "
                    "refusing to guess — please file the raw shapes from predict_raw()."
                )
            similarity = similarity[np.ix_(flat_of_kept, flat_of_kept)]

        if postprocess:
            return apply_postprocess(
                pattern, similarity, matcher=matcher, length_weight=length_weight
            )
        stitches = match_stitches(pattern, similarity, length_weight=length_weight, matcher=matcher)
        return pattern, stitches, None
