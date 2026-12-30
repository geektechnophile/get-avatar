# SewFactory texture synthesis (paper Section 3.2)

Implementation of the network that produced the released SewFactory
textures — absent from the original repository release.

| Paper stage | Module | Content |
|---|---|---|
| 3.2.1 extraction | `texture_extractor.NeuralTextureExtractor` | shared CNN encoder `T_enc`, cross-attention over DensePose UV queries, bilinear warping (`grid_sample`) |
| 3.2.1 UV source | `texture_extractor.DensePoseUVEstimator` | adapter to facebookresearch DensePose/detectron2 (fetch via `tools/resolve_datasets.py fetch-github densepose`) |
| 3.2.2 synthesis | `human_synthesis.HumanTextureSynthesis` | U-Net with StyleGAN-style AdaNorm injection from the `R_head` guidance encoder; exact mask fusion `T_gen = T_human(1−Mask) + T_garment·Mask` |
| 3.2.2 losses | `losses.TextureSynthesisLoss` | pixel L1 + VGG perceptual (Johnson 2016) + feature-matching (Xu 2017) + adversarial (PatchGAN) |
| 3.2.3 post | `diffusion_refine.SDEditRefiner` | DDPM epsilon-UNet; SDEdit perturbation to `t0` + DDIM denoise to `T_out` |

Train: `python -m texture_synthesis.train --data-root <dir> --epochs 50`
(per-sample layout documented in `train.py`). Requires PyTorch and
network access once for VGG16 perceptual weights. The ~600 textile images
are a licensed external asset (see `tools/dataset_manifest.json`:
`textile-images`); any licensed texture folder can be substituted.
