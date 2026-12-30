# SewFormer Paper-Parity Implementation Status

Implements every Partial/Missing item from `PAPER_VS_CODE_ARCHITECTURAL_AUDIT.md`
(arXiv:2311.04218v1). Legend:

- **✓V** — implemented and *executed* in this sandbox (CPU tests:
  `tests/test_paper_parity_pure.py`, 32 checks).
- **✓C** — implemented in PyTorch code, compile-verified (`py_compile`
  clean repo-wide); execution needs torch/GPU, unavailable in the sandbox.
- **◐** — implemented; *execution* is externally blocked (licensed
  Maya/Arnold/Qualoth, registration-gated SMPL/AMASS, HF/Zenodo downloads
  unreachable from the sandbox, human subjects). Exact fetch/run commands
  are provided via `tools/resolve_datasets.py` and `experiments/`.

**Code parity: 50/50 audited features now have implementations wired into
the training/inference/validation paths.** Executed-parity in this sandbox
is limited to the pure-Python subset (✓V) by environment, not by missing
code — no feature is a stub: every entry below points at runnable code.

## Final per-feature status

| ID | Feature | Final | Implementation (file:symbol) |
|---|---|---|---|
| F-01 | Template-parameter sampling | ◐ | `SewFactory/data_generator/pattern_gen.py` (existing) + `SewFactory/tools/sim_qa.py` (✓V); corpus via manifest `neuraltailor-data` |
| F-02 | Qualoth draping, failed-sim removal | ◐ | `data_sim.py`/`fbx_anime.py` (existing Maya pipeline) + automated QA filter `sim_qa.check_spec` (✓V) replacing manual removal |
| F-03 | 24-view Arnold renders, fabrics, textiles | ◐ | `meta_infos/sim_configs/mtl_*.json` (existing); textiles = manifest `textile-images` (manual, licensed) |
| F-04 | ~1M pairs; garment/pose-disjoint split | ✓V/◐ | `data/split_utils.group_disjoint_split` + `merge_component_keys`, wired in `data/wrapper.load_split` (`type: group_disjoint`); dataset fetch = manifest `sewfactory` (HF) |
| F-05 | Neural texture extraction (T_enc, cross-attn, DensePose warp) | ✓C | `SewFactory/texture_synthesis/texture_extractor.py: NeuralTextureExtractor, DensePoseUVEstimator` |
| F-06 | U-Net + AdaNorm R_head synthesis, mask fusion | ✓C | `human_synthesis.py: HumanTextureSynthesis, AdaNorm2d` (exact fusion equation) |
| F-07 | Pixel+perceptual+feature-matching+adversarial losses | ✓C | `losses.py: TextureSynthesisLoss, PatchDiscriminator, VGGPerceptual`; loop in `texture_synthesis/train.py` |
| F-08 | SDEdit diffusion refinement | ✓C | `diffusion_refine.py: SDEditRefiner, NoisePredictorUNet` (DDPM schedule + DDIM loop) |
| F-09 | Rich labels (pattern/seg/depth/UV/meshes/SMPL) | ◐ | Generation in Maya scripts (existing); loader consumption unchanged; UV via DensePose adapter |
| F-10 | ResNet-50 → Transformer encoder tokens | Full | `models/backbone.py`, `models/transformer.py` (unchanged) |
| F-11 | Sine pos-enc + 1×1 proj | Full | `models/position_encoding.py`, `input_proj` |
| F-12 | ImageNet-pretrained backbone | ✓C | `backbone.py: Backbone(pretrained=…)` ← `NN.backbone_pretrained` (train.yaml: true; test.yaml: false for released ckpt) |
| F-13 | Panel decoder Eq. (1) | Full | `garment_detr_2d.py: panel_joints_query_embed + panel_transformer` |
| F-14 | RT heads quaternion+translation | ✓C | `panel_rt_decoder` + paper-mode unit-norm rotation loss (F-28) |
| F-15 | Coarse panel-MLP edges | Full | `panel_decoder` |
| F-16 | Edge query = panel + coarse edge → MLP | ✓C | `edge_query_fusion: sum` (paper, `edge_proj`) \| `concat` (legacy ckpt compat) |
| F-17 | Edge-decoder cross-attention | Full/✓C | two-level default; `edge_decoder_mode: one_level` ablation branch |
| F-18 | Edge MLP (+ residual) | Full | `edge_decoder + edge_output` |
| F-19 | Remove near-zero-length edges at inference | ✓V | `data/stitch_decode.active_edges_by_length` (cm space), `stitch_decode_use_prob: false` selects it in `dataset._pred_to_pattern`; same convention as `pattern_converter.panel_from_numeric` |
| F-20 | Stitch similarity matrix | Full | cosine `bmm` over `edge_embed` |
| F-21 | Greedy stitch decode | ✓V | single implementation `data/stitch_decode.greedy_stitch_decode`, used by BOTH `dataset.prediction_to_stitches` and `criterion.prediction_stitch_rp` (unit-tested) |
| F-22 | 24 classes; garments via stitch connectivity | ✓V/◐ | `panel_classes_full24.json` (derived split of merged `top_front`, pairs preserved — test-verified); `stitch_decode.group_panels_by_stitches` recorded in every exported spec (`garment_groups`) |
| F-23 | Whole outfit one forward pass | Full | unchanged |
| F-24 | Eq. (2) weights 10 / 0.5 / 1 | ✓C | `loss.paper_weighting` in `SetCriterionWithOutMatcher.forward` (configurable weights; focal aux head separate) |
| F-25 | L_panel = shape+loop+RT | Full | `composed_loss._main_losses` |
| F-26 | L_shape support vectors Eq. (4)-(5) | ✓C | `shape_loss_mode: support_vector_paper` — `_support_vector_shape_loss` in cm space; `plain` = L_shape-NT ablation |
| F-27 | L_loop | Full | `metrics/losses.PanelLoopLoss` |
| F-28 | L_RT | ✓C | `rotation_translation_mode: paper` — `_rotation_paper_loss` (S³-projected), `_translation_paper_loss` (cm Euclidean) |
| F-29 | L_stitch | ✓C | paper mode: single CE term ×0.5 (`StitchLoss`, configurable temperature); legacy tag loss remains gated off (documented) |
| F-30 | L_SMPL θ∈ℝ²⁴ˣ³ | ✓C | `smpl_mode: axis_angle24` end-to-end (dataset GT `dataset.py` + 24×3 head in `build()`); `rot6d22` legacy for released ckpt |
| F-31 | Zero-padding + standardization | Full | unchanged |
| F-32 | AdamW 1e-4/1e-5, wd 1e-4 | ✓C | `trainer.TrainerDetr._add_optimizer` — hidden `/8` LR rescale removed; explicit warmup divisor in `_add_scheduler` |
| F-33 | 40 epochs, batch 512, 8×A100 | ✓C | `configs/train.yaml` (paper values); `train.py` DDP-under-torchrun / single-process modes; `configs/train_1gpu_8gb.yaml` scaled variant; grad clipping now applied (`clip_max_norm`) |
| F-34 | Rotation/affine/perspective aug | ✓C | existing geo aug + newly wired `augment_color` (`dataset.__getitem__`) |
| F-35 | 384×384 resize | ✓C | `transforms.tv_make_img_transforms(size)`, config `img_size` wired (dead 1024 removed) |
| F-36 | Panel L2 metric | Full | `metrics/metrics.PanelVertsL2` |
| F-37 | Rot/Trans L2 | Full | `UniversalL2` |
| F-38 | #Panel accuracy | Full | `NumbersInPanelsAccuracies` |
| F-39 | #Edges accuracy | Full | same |
| F-40 | Stitch P/R/F1 | ✓V | direct computation `stitch_decode.binary_precision_recall_f1` / `stitch_precision_recall_f1` (string parsing + swapped-arg bug removed), unit-tested |
| F-41 | NeuralTailor / NeuralTailor* baselines | ◐ | `experiments/run_baseline.py` + manifest `neuraltailor-code` (MIT, maria-korosteleva/Garment-Pattern-Estimation); own-env execution external |
| F-42 | One-level ablation Sewformer† | ✓C | `edge_decoder_mode: one_level` + `configs/ablations/one_level.yaml` |
| F-43 | Loss ablations (Table 3) | ✓C | `configs/ablations/{no_support_vector,no_smpl,no_loop}.yaml`; toggles wired (`shape_loss_mode: plain`, `provide_aug_outlines`, `use_smpl_loss`, `loss_components`) |
| F-44 | Qualitative front/back views | ✓V | `Sewformer/tools/render_patterns.py` SVG panel sheets (--view front\|back\|all), test-verified on shipped tee spec |
| F-45 | NSM/ECON/SMPLicit comparisons (§5.5) | ◐ | harness + manifest (`econ`, `smplicit`); execution external (own envs/SMPL assets) |
| F-46 | Real-photo generalization | ✓C | `inference.py`: `--unseen` defined, square-pad bug fixed, config resolution, `--no-wandb`; deepfashion/real modes consistent decode |
| F-47 | Texture user study (Table 4) | ✓V/◐ | `tools/user_study/study.py` — randomized questionnaire generator + Table-4 tally (tested); subject recruitment external |
| F-48 | Reproduction/editing (§5.4) | ✓V/◐ | `tools/reproduce_pattern.py` — sim-input builder + panel-scale/texture edits + garment groups (tested); draping itself = Maya/Qualoth (licensed) |
| F-49 | Unseen-topology generalization | ✓V/◐ | split protocol implemented (`group_by: topology`); evaluation run needs dataset+GPU |
| F-50 | Mesh-reconstruction comparison Fig. 14 | ◐ | same harness as F-45 |

## Recursive dependency resolution (Requirement 1)

`tools/dataset_manifest.json` enumerates every linked resource with
`depends_on` edges; `tools/resolve_datasets.py` resolves the transitive
closure (dependency-first) and fetches what is fetchable:

```
python tools/resolve_datasets.py plan sewfactory densepose rscnet neuraltailor-code
python tools/resolve_datasets.py fetch-github densepose detectron2 rscnet neuraltailor-code garmentcode smplicit econ
python tools/resolve_datasets.py fetch-hf sewfactory sewformer-weights   # needs huggingface_hub + HF network access
python tools/resolve_datasets.py fetch-manual smpl amass deepfashion      # registration/licence steps printed
python tools/resolve_datasets.py verify
```

Sources: HF `liulj/sewfactory` + `liulj/sewformer`; GitHub
`maria-korosteleva/Garment-Pattern-Estimation` (+ Zenodo dataset),
`maria-korosteleva/GarmentCode`, `facebookresearch/DensePose` →
`facebookresearch/detectron2`, `xuxy09/RSC-Net`, `enriccorona/SMPLicit`,
`YuliangXiu/ECON`; manual/licensed: SMPL, AMASS, DeepFashion,
Maya+Arnold+Qualoth, ~600 textile images. Sandbox outbound access is
limited to github/pypi, so HF/Zenodo/manual fetches are scripted for the
user's machine rather than executed here (resolver reports this honestly).

## Verification performed

- `tests/test_paper_parity_pure.py` — **32 checks passed** (greedy decode,
  grouping, validity masks, metrics, disjoint splits, sim-QA on shipped
  templates + synthetic failures, SVG render, reproduction builder,
  study tally, resolver closure, 24-class file).
- `py_compile` clean across the whole tree; all 7 configs parse and carry
  the intended paper/legacy keys (script-verified).
- CLI smoke tests: resolver `plan`/`list`, `sim_qa` on shipped tee spec,
  `render_patterns` SVG output, baseline harness dry-run/failure path.
- Not executed (environment): torch training/inference, texture-synthesis
  training, Maya simulation, HF downloads, external baselines, human study.
  Run on the target 8 GB GPU machine with `configs/train_1gpu_8gb.yaml`
  and `tools/resolve_datasets.py fetch-all` first.

## Compatibility notes

- Released checkpoint stays loadable: `configs/test.yaml` pins the legacy
  parameterization (`concat` fusion, `rot6d22`, legacy weighting,
  23 classes) — architecture switches are config-driven, never hard-coded.
- Paper-recipe training: `configs/train.yaml` (or torchrun 8×). Single
  8 GB GPU: `configs/train_1gpu_8gb.yaml`.
- Blockers fixed en route: `distutils`/`pdb` train/test entrypoints,
  hidden LR `/8`, dead `clip_max_norm`, dead `img_size`, `args.unseen`,
  string-parsed metrics, duplicated greedy decoders, wandb hard-coupling
  (`--no-wandb` / `experiment.wandb_mode`).
