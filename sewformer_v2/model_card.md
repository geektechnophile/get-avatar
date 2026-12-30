---
license: apache-2.0
language:
- en
tags:
- sewing-pattern
- garment-reconstruction
- detr
- computer-vision
datasets:
- liulj/sewfactory
---

# SewFormer v2 — sewing-pattern reconstruction from a single image

Recover a garment's 2D sewing pattern (panels, Bézier edges, stitches,
3D panel rotation/translation) from one RGB photo of a clothed person.

> **Unofficial derivative.** Based on SewFormer by Liu et al., SIGGRAPH
> Asia 2023 (Sea AI Lab). See *Attribution & licensing* below — read it
> before redistributing weights.

## What's new in v2 (vs. the original release)

1. **Geometry-consistent post-processing** (`sewformer_v2` package):
   loop-closure projection, stitch-length harmonisation, and
   similarity+length stitch matching — the two hard constraints any real
   sewing pattern must satisfy, enforced deterministically on CPU.
2. **Clean inference API**: `SewFormerPredictor` loads the released
   checkpoint and returns panel/stitch dicts (no wandb, no dataset class
   required at inference time).
3. **8 GB-GPU fine-tune config** (`configs/finetune_8gb.yaml`) and a
   verified baseline-fix patch (`patches/0001-baseline-fixes.patch`):
   the upstream code shipped with a leftover `pdb` breakpoint in
   `train.py`, a broken `--unseen` flag in `inference.py`, ImageNet
   pretraining hard-disabled, and incomplete dependencies.
4. **Validity scoring / best-of-N selection** for test-time augmentation
   candidates.

[Fine-tuned v2 weights: TBD — pending 8 GB fine-tune runs and upstream
permission. Until then, this card describes the released baseline
checkpoint + v2 post-processing.]

## Results

Original paper results on the SewFactory test split (Liu et al. 2023,
Table 2) — **these are the upstream authors' numbers, not v2 measurements**:

| Model | Panel L2 ↓ | Rot L2 ↓ | Trans L2 ↓ | #Panel ↑ | Stitch F1 ↑ |
|---|---|---|---|---|---|
| SewFormer (paper) | 3.57 | 0.0205 | 0.693 | 88.7% | 95.7% |
| NeuralTailor (retained baseline) | 4.41 | 0.0300 | 1.050 | 83.6% | 84.5% |

v2 measured results (raw vs. post-processed, fine-tuned vs. baseline,
latency/VRAM on an 8 GB GPU): **TBD** — see the benchmark table in the
project docs; do not cite the paper row as a v2 result.

## Quickstart

```bash
# 1. Clone upstream + apply v2 baseline fixes
git clone https://github.com/sail-sg/sewformer && cd sewformer
git apply ../sewformer_v2/patches/0001-baseline-fixes.patch
# 2. Environment (Python 3.10/3.11, torch matching your CUDA), weights:
pip install -r ../sewformer_v2/requirements.txt
bash ../sewformer_v2/scripts/download_baseline.sh .
# 3. Smoke inference on a photo (expects PNG pattern sheets under outputs/)
cd Sewformer && python inference.py -c ../sewformer_v2/configs/inference.yaml \
    -d assets/data/deepfashion -t deepfashion -o outputs/deepfashion
```

Programmatic use (after smoke test passes):

```python
from sewformer_v2.inference_api import SewFormerPredictor

pred = SewFormerPredictor(
    upstream_root="../sewformer",
    config_path="configs/inference.yaml",
    checkpoint_path="../sewformer/Sewformer/assets/ckpts/Detr2d-V6-final-dif-ce-focal-schd-agp_checkpoint_37.pth",
)
pattern, stitches, report = pred.predict("photo.jpg")  # post-processed by default
print(report["before"], "->", report["after"])
```

## Limitations

- Garment zoo is template-locked (23 semantic panel classes; 19 SewFactory
  templates). Unseen garment types are out of scope.
- Trained on synthetic Maya/Qualoth renders; real-photo behaviour is
  validated qualitatively + by geometric validity, not pattern GT.
- Single-image ambiguity: occluded/back panels are inferred from pose
  priors and can be wrong.
- Post-processing enforces loop closure and stitch-length equality; it
  cannot recover panels the model missed entirely.

## Attribution & licensing

Original paper (please cite):

```bibtex
@article{liu2023sewformer,
  author  = {Liu, Lijuan and Xu, Xiangyu and Lin, Zhijie and Liang, Jiabin and Yan, Shuicheng},
  title   = {Towards Garment Sewing Pattern Reconstruction from a Single Image},
  journal = {ACM Transactions on Graphics (SIGGRAPH Asia)},
  year    = {2023}
}
```

v2 code is Apache-2.0. The upstream repository shipped **without a
license**; see `NOTICE.md`. Weight redistribution is pending upstream
permission — treat released checkpoints as research-use until confirmed.
