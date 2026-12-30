# Changelog — SewFormer v2

Format: [Keep a Changelog](https://keepachangelog.com/).  
**Attribution rule for every release:** entries under *Inherited from
upstream* are the original authors' work (Liu et al., SIGGRAPH Asia 2023);
entries under *Added/Changed by v2* are this project's contributions.
Conflating the two would misattribute the baseline — keep them separate.

## [Unreleased] v2.0.0-dev

### Inherited from upstream (not v2 work)
- SewFormer two-level transformer model, training/eval code, SewFactory
  dataset generation pipeline (Maya/Qualoth), released checkpoint
  `Detr2d-V6-final-dif-ce-focal-schd-agp_checkpoint_37.pth`.
- Paper results (SewFactory test): Panel L2 3.57, Rot L2 0.0205,
  Trans L2 0.693, #Panel 88.7%, stitch F1 95.7% (Liu et al. 2023, Table 2).

### Added by v2
- `sewformer_v2` package: geometry utilities (loop closure, control
  points, self-intersections), deterministic post-processing
  (length-aware stitch matching, stitch-length harmonisation,
  validity scoring/best-of-N), SVG pattern-sheet export — CPU unit-tested
  (10 tests).
- `SewFormerPredictor` inference API (⚠️ pending first GPU verification,
  Phase 3 gate G1).
- `configs/finetune_8gb.yaml` (single-8GB subset fine-tune recipe) and
  `configs/inference.yaml` (stitch decoding on, 384px).
- `scripts/download_baseline.sh` (HF weights + SHA-256) and
  `scripts/benchmark_inference.py` (params/latency/peak VRAM).
- Docs: Phase 1 audit, Phase 2 roadmap, Phase 3 runbook/ablation plan,
  Phase 4 model-page draft, HF model-card draft.

### Fixed by v2 (via patches/0001-baseline-fixes.patch, applied to your clone)
- `train.py` unconditional `pdb.set_trace()` removed (training could not start).
- `train.py` Python-3.12-fatal `from distutils import dir_util` removed.
- `inference.py` undefined `args.unseen` — flag now defined.
- Backbone ImageNet pretraining hard-disabled upstream
  (`pretrained=False`, "for dummy running") despite paper §5.1 —
  now configurable (`backbone_pretrained`, default per paper).
- scikit-learn import no longer breaks model import when absent.
- Config `img_size: 1024` (never read by code) → `384` (actual resize).
- `data/dataset.py` `__main__` pdb breakpoint removed.

### Known issues / pending
- No v2 benchmark numbers yet — all gated on 8 GB runs (Phase 3 G1–G5).
- Upstream `clip_max_norm` config is dead (no gradient clipping in code);
  noted for the Phase 3 accumulation patch, not yet implemented.
- Upstream `test.yaml` evaluated with `return_stitches: false` (stitch
  metrics silently skipped) — v2 `inference.yaml` sets it `true`.
- Licensing: upstream has no LICENSE; v2 code Apache-2.0, weights pending
  upstream permission (see `sewformer_v2/NOTICE.md`).
