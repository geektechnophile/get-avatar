# SewFormer (arXiv:2311.04218v1) vs. Repository — Line-by-Line Architectural Audit

> **Status update:** all Partial/Missing items below have since been
> implemented — see `docs/PAPER_PARITY_STATUS.md` for the final per-feature
> status, file mappings, dataset sources, and verification results.

**Subject:** Liu et al., *Towards Garment Sewing Pattern Reconstruction from a
Single Image* (SIGGRAPH Asia 2023) vs. `sail-sg/sewformer` @ `281202a`
(current workspace tree, `Sewformer/` + `SewFactory/`).
**Protocol:** paper deconstructed into 50 numbered features (F-01…F-50);
each mapped to `file:line / symbol` and traced through the *executed* path
(`train.py → TrainerDetr.fit → GarmentDETRv6 + SetCriterionWithOutMatcher`;
`inference.py → ExperimentWrappper.load_detr_model → GarmentDETRv6 →
dataset.save_prediction_single`). Statuses: **Full** = formulation +
control flow match the paper; **Partial** = exists but deviates/simplified/
dead-config; **Missing** = absent, stubbed, or orphaned off the main path.
Sandbox has no torch/GPU: verification is static (symbol/call-graph/line
evidence), not execution — flagged where relevant.

> Terminology: **[T]** theoretical formulation in paper · **[E]** engineering
> implementation in repo · **[H]** heuristic with no paper counterpart ·
> **[S]** stub/dead code. The paper specifies **no agent/reflection loop** —
> inference is strictly feed-forward with a greedy stitch decoder; the repo
> is faithful there (absence of feedback is parity, not a gap).

---

## 1. Executive Summary Matrix

- **Total Features Identified in Paper:** `N = 50`
- **Fully Implemented:** `X = 20` (**40.0%**)
- **Partially Implemented:** `Y = 21` (**42.0%**)
- **Not Implemented:** `Z = 9` (**18.0%**)

Headline findings:

1. **The trained-model core is genuinely implemented** — two-level decoder,
   support-vector shape loss, loop/RT losses, stitch similarity + greedy
   decode, all six paper metrics. The checkpoint recipe, however, is not
   the paper recipe (F-12, F-24, F-32).
2. **The entire §3.2 human-texture-synthesis network is absent from the
   repo** (F-05…F-08): released data was produced by code that was never
   shipped. SewFactory generation here = Maya/Qualoth scripts only.
3. **Training cannot start as shipped** — `train.py:50` unconditional
   `pdb.set_trace()`, `train.py:1` `distutils` (fatal on Python ≥3.12),
   wandb hard-coupled loop. Inference `-t sewfactory` crashes on undefined
   `args.unseen`.
4. **Silent numeric deviations:** transformer LR is `config_lr/8`
   (`trainer.py:337`) = 2.5e-5 shipped, not the paper's 1e-4; stitch loss
   is split 0.5·focal + 0.01·CE, not λ₂=0.5 on a single term; L_SMPL uses
   22-joint 6D rotations, not θ∈ℝ²⁴ˣ³.
5. **Dead/orphaned code:** tag-based stitch loss (`epoch_with_stitches=10000`
   default ⇒ never active), `color_transform` never applied, `clip_max_norm`
   configured but never read, legacy `ComposedLoss`/`GarmentBackbone` paths.

---

## 2. Detailed Feature-by-Feature Audit Table

### 2.1 SewFactory dataset generation (Paper §3)

| ID | Paper § / Concept | Feature | Status | Repo Mapping | Technical Gap |
|---|---|---|---|---|---|
| F-01 | §3.1 sampling | Uniform template-parameter sampling (Korosteleva & Lee templates) | Partial | `SewFactory/data_generator/pattern_gen.py`; `meta_infos/Patterns/*.json` (10 specs); `meta_infos/configs/dataset_config.yaml` | Sampling code exists but assumes Maya-Python env + external body/pose/texture assets; only a subset of templates shipped as specs |
| F-02 | §3.1 simulation | Qualoth draping on SMPL bodies; β∼U[-1.5,1.5]; 13.7k AMASS poses interpolated in Maya; top/bottom pairing; manual removal of failed sims | Partial | `SewFactory/data_generator/data_sim.py`, `fbx_anime.py`, `packages/mayaqltools/qualothwrapper.py` | MayaPy/Python-2.7/l licensed-plugin path; no automated sim-QA equivalent of "manually removed" in the shipped flow |
| F-03 | §3.1 rendering | 24 Arnold views; 3 fabrics (cotton/silk/velvet) + perturbations; ~600 textile images **[T]** | Partial | `SewFactory/meta_infos/sim_configs/mtl_{cotton,silk,velvet,default}.json`; Maya scene `.mb` files | Material presets shipped; the 600-image textile corpus and Arnold render setup are external assets/code |
| F-04 | §3.1 scale/split | ~1M pairs; 85k test; **no garment or pose repeated across train/test** **[T]** | Partial | `Sewformer/data/wrapper.py` percent-by-folder split; HF `liulj/sewfactory` (external) | Dataset not in repo (by necessity); shipped split is random %-by-folder and does not encode the paper's garment/pose-disjoint protocol or any verifiable manifest |
| F-05 | §3.2.1 extraction | Neural texture extraction: shared learnable `T_enc`, CNN encoder, cross-attention → `T_tex`, DensePose bilinear warp **[T]** | **Missing** | — (grep: no DensePose/texture-NN code in `SewFactory/` or `Sewformer/`) | Entire module absent; dataset images are a precomputed artifact |
| F-06 | §3.2.2 synthesis | U-Net human synthesis w/ StyleGAN AdaNorm head guidance; mask-fusion `T_gen = T_human(1−M)+T_garment·M` **[T]** | **Missing** | — | Absent (same as F-05) |
| F-07 | §3.2.2 training | Pixel + perceptual + feature-matching + adversarial losses **[T]** | **Missing** | — | Absent |
| F-08 | §3.2.3 post | Diffusion SDEdit refinement (noise perturbation + progressive denoise) **[T]** | **Missing** | — | Absent |
| F-09 | §3, Fig.2 | Rich labels: pattern, seg, depth, normals, DensePose, garment/human meshes, SMPL **[T]** | Partial | Loader consumes spec JSONs + `smpl_pose` (`Sewformer/data/dataset.py:230-233`), pattern converter (`data/pattern_converter.py`) | Generation of most label channels lives in Maya scripts; training loader uses only pattern/stitch/SMPL subsets — rest unverifiable from repo |

### 2.2 SewFormer architecture (Paper §4.1)

| ID | Paper § / Concept | Feature | Status | Repo Mapping | Technical Gap |
|---|---|---|---|---|---|
| F-10 | §4.1.1 encoder | ResNet-50 map → serialize → Transformer encoder → visual tokens | Full | `Sewformer/models/backbone.py:Joiner/build_backbone`; `models/transformer.py:build_transformer:275`; forward `garment_detr_2d.py:81` (`panel_memory` reused as edge-decoder memory) | — |
| F-11 | §4.1.1 (DETR-style) | Sine positional encoding + 1×1 input projection 2048→256 **[E]** | Full | `models/position_encoding.py:11,78`; `garment_detr_2d.py:input_proj` | — |
| F-12 | §4.1.1 + §5.1 | ImageNet-pretrained backbone, FrozenBN, layers 2–4 trainable @1e-5 **[T]** | Partial | `backbone.py:19 FrozenBatchNorm2d`; `:62` layer gating; `:143` gating by `lr_backbone>0`; **`:98 pretrained=False`** ("for dummy running") | Pretraining hard-disabled contradicts paper §5.1; released checkpoint was therefore trained from scratch (or via unshipped code) |
| F-13 | §4.1.2 Eq.1 | Panel decoder: learned panel queries, cross-attention to visual tokens, 6L decoder | Full | `garment_detr_2d.py:38 nn.Embedding(45,256)` (default N(0,1) ≈ Gaussian init **[T]**), `panel_transformer(...,panel_pos)`, `transformer.py:275-287` | Panel+joint queries share one embedding table (23+22) — consistent with F-30 design |
| F-14 | §4.1.2 | RT heads: `R_i,T_i = MLP(F_P^i)`, quaternion(4)+translation(3) | Full | `garment_detr_2d.py:panel_rt_decoder` (MLP→7), split `[:4]/[4:]` in forward | No quaternion unit-norm constraint at output **[E]** (see F-28) |
| F-15 | §4.1.2 | Coarse-to-fine: panel MLP predicts all edges coarsely | Full | `garment_detr_2d.py:panel_decoder` (MLP→56/panel), `edge_output` view `(B,23,14,4)` | — |
| F-16 | §4.1.2 | Edge query = **element-wise sum**(panel feat, coarse edge) → MLP **[T]** | Partial | `garment_detr_2d.py:edge_query_mlp(MLP(260→256))` on `cat([panel_token, coarse_edge])` | Concatenation ⊃ sum expressively, but not the stated operation; query content then enters decoder only as `query_pos` with `tgt=0` |
| F-17 | §4.1.2 | Edge decoder cross-attention refinement vs visual tokens | Full | `garment_detr_2d.py:61-65 build_edge_decoder` (6L, `dec_layers` from NN config), `:98-102` cross-attn `query_pos=edge_query` | — |
| F-18 | §4.1.2 | Edge MLP regression `E=MLP(F_E)` | Full | `garment_detr_2d.py:edge_decoder` + residual `+ edge_output` (coarse) | Residual addition is **[E]** refinement of paper's direct MLP — benign |
| F-19 | §4.1.2 | Remove invalid (near-zero-length) edges at inference **[T]** | Partial | `data/pattern_converter.py:503` zero-row filter (atol=1.5cm, all components); plus code-only `edge_cls` head (focal BCE vs `free_edges_mask`) | Paper's length criterion implemented as all-component near-zero row test; `edge_cls` mechanism is **[E]** additions not in paper text |
| F-20 | §4.1.3 | Stitch similarity matrix from edge tokens | Full | `garment_detr_2d.py:135-140` cosine `bmm` over `edge_embed` (=MLP(edge tokens)); diag zeroed | Paper says tokens directly; code inserts learned `edge_embed` projection — equivalent role |
| F-21 | §4.1.3 | Greedy stitch decode: argmax upper-triangular, delete row/col, iterate | Full | **Duplicated:** `data/dataset.py:610 prediction_to_stitches` (inference path) and `models/garment_detr_2d.py:prediction_stitch_rp` (eval path) | Faithful algorithm; two copies with slightly different masking (`return_stitches` branch) — divergence risk **[E]** |
| F-22 | §5.1 + §4.3 | 24 semantic panel classes, fixed ordering; **separate garments by stitch-connected components** **[T]** | Partial | `assets/data_configs/panel_classes_condenced.json` (**23** classes); `data/panel_classes.py:PanelClasses`; `without_matcher: true` configs | Class count 23≠24; connected-component garment grouping **absent** (no graph-grouping code anywhere) |
| F-23 | §4.3 | Whole outfit (top+bottom) in a single forward pass | Full | `GarmentDETRv6.forward` predicts all 23 slots; `data/pattern_converter.py:multi_pattern_as_tensors` merges garment sets | — |

### 2.3 Objectives (Paper §4.2)

| ID | Paper § / Concept | Feature | Status | Repo Mapping | Technical Gap |
|---|---|---|---|---|---|
| F-24 | §4.2 Eq.2 | `L = 10·L_panel + 0.5·L_stitch + 1·L_SMPL` **[T]** | Partial | `garment_detr_2d.py:SetCriterionWithOutMatcher.forward:208-260`: `ce` branch `full_loss*10 + 0.5·focal + 0.01·CE`, SMPL `+1.0·MSE`; `simple` branch `*5 … 0.05·CE` | λ₂ split across two terms (0.5 focal + 0.01 CE) ≠ single 0.5 stitch term; panel multiplier differs by branch (×10/×5); SMPL added *after* panel scaling |
| F-25 | §4.2.1 Eq.3 | `L_panel = L_shape + L_loop + L_RT` | Full | `metrics/composed_loss.py:_main_losses:353-385`, gated by `loss_components:[shape,loop,rotation,translation]` | — |
| F-26 | §4.2.1 | `L_shape`: support vectors over endpoints+midpoints (all-pairs), Eq.4–5 **[T]** | Partial | `composed_loss.py:pred_to_aug_outlines:311-350` (cumsum verts + t=0.7 Bezier centers, all-pairs gather); GT side `pattern_converter.py:edge_augments_batch` | Support-vector *set* faithful; reduction is `nn.MSELoss` (:187) in standardized space vs paper's Σ‖Δv‖ in cm — norm/reduction deviation **[E]** |
| F-27 | §4.2.1 | `L_loop`: Σ edge displacements → 0 | Full | `metrics/losses.py:PanelLoopLoss:8-53` (pad-vector aware squared sum), weight 1.0 (`loop_loss_weight`) | — |
| F-28 | §4.2.1 | `L_RT`: rotation + translation error | Partial | `composed_loss.py:375-385` MSE on standardized quaternion/translation | Per-component standardization of quaternion entries **[E]** breaks SO(3) geometry (no unit-norm/geodesic loss); paper compares R,T directly |
| F-29 | §4.2 | `L_stitch` "similar to NeuralTailor" **[T]** | Partial | `garment_detr_2d.py:StitchLoss:157` (CE over sampled pos/neg `label_indices`, ÷0.01) + `StitchSimpleLoss:169`; focal `edge_cls`. Legacy `PatternStitchLoss` (`losses.py:54`) gated by `epoch_with_stitches=10000` default (`garment_detr_2d.py:194`) ⇒ **dead** in shipped configs | Operative stitch supervision is the ce/simple+ focal hybrid, not NeuralTailor's tag loss; two competing implementations coexist **[S]** |
| F-30 | §4.2.2 | `L_SMPL`: MSE between predicted/GT 3D joint rotations θ∈ℝ²⁴ˣ³, via extra pose queries **[T]** | Partial | Joint queries 22 (`build:359` `num_joints=22`); `joints_decoder`→6D (`garment_detr_2d.py:44,93`); GT `dataset.py:231` joints[1:23]→`euler_angle_to_rot_6d`; loss `F.mse_loss` ×1 (`:255-258`) | 22 joints × 6D-rotation vs paper 24×3 axis-angle; mechanism faithful, parameterization differs **[E]** |
| F-31 | §5.1 | Align all patterns by zero-padding; GT standardization **[T/E]** | Full | `data/pattern_converter.py:multi_pattern_as_tensors` padding; `data/dataset.py:standardize`; `data/transforms.py:73 GTtandartization`; stats in both configs | — |

### 2.4 Training recipe (Paper §5.1)

| ID | Paper § / Concept | Feature | Status | Repo Mapping | Technical Gap |
|---|---|---|---|---|---|
| F-32 | §5.1 | AdamW; lr 1e-4 (transformer) / 1e-5 (backbone); wd 1e-4 **[T]** | Partial | `trainer.py:_add_optimizer:328-339`: AdamW ✓, wd ✓, backbone group lr=1e-5 ✓, **transformer lr = `setup["lr"]/8` hard-coded**; shipped `lr: 2e-4` ⇒ effective **2.5e-5** | 4× below paper lr; the `/8` (presumed 8-GPU legacy) silently rescales any config value |
| F-33 | §5.1 | 40 epochs; batch 512; 8×A100; (code adds warmup×8/5ep + cosine) **[T/E]** | Partial | `configs/train.yaml: epochs:40 ✓, batch_size:64, devices:[0]`; `train.py` forces NCCL DDP + SyncBatchNorm; `trainer.py:341-358` GradualWarmupScheduler(multiplier=8, 5 epochs)→CosineAnnealingLR | Shipped defaults = single-GPU/64; paper scale only reachable by relaunching 8 procs; schedule itself is **[E]** (paper unspecified) with warmup length in steps tied to the `/8` convention |
| F-34 | §5.1 | Random rotation + affine + perspective augmentation | Full | `data/transforms.py:212-219` (Perspective p=0.8, Rotation 0–45°, Affine translate/scale, RandomApply); applied `dataset.py:235-236` iff `is_train && augment` | `color_transform` (ColorJitter) built at `dataset.py:77` but **never applied** — dead **[S]** (paper doesn't require color aug; noted for completeness) |
| F-35 | §5.1 | Resize to 384×384 | Full | `transforms.py:221-226` CenterCrop400→Resize384 (train); `inference.py:115-125` Resize(384,384) | Config `img_size:1024` is dead (never read) — cosmetic |

### 2.5 Evaluation (Paper §5.2–5.6)

| ID | Paper § / Concept | Feature | Status | Repo Mapping | Technical Gap |
|---|---|---|---|---|---|
| F-36 | §5.2 metric 1 | Panel L2 (vertex-space, denormalized) | Full | `metrics/metrics.py:PanelVertsL2:187-259` (un-std → cumsum verts → mean Euclidean), wired `composed_loss.py:444-450` | — |
| F-37 | §5.2 metric 2 | Rot L2 + Trans L2 | Full | `metrics/metrics.py:UniversalL2:286`; `composed_loss.py:454-461` | — |
| F-38 | §5.2 metric 3 | #Panel accuracy | Full | `metrics/metrics.py:NumbersInPanelsAccuracies:95`; `composed_loss.py:437-442` | — |
| F-39 | §5.2 metric 4 | #Edges accuracy (within correctly predicted panels) | Full | Same class/path as F-38 (`corr_num_edges_accuracy`) | — |
| F-40 | §5.2 metric 5 | Stitch precision/recall/F1 | Full | `garment_detr_2d.py:set_precision_recall:316` over greedy decode (F-21); plus `stitch_adj` P/R/F1 via sklearn `classification_report` string-split parsing (`:274-282`) | Adj-matrix metrics parsed from `classification_report` text — brittle **[E]**; core P/R/F1 sound |
| F-41 | §4.3/§5.2 | NeuralTailor baseline + NeuralTailor* (their losses) retrained on SewFactory | **Missing** | — | No baseline code/config in repo; Table 2 rows unverifiable from release |
| F-42 | §5.3 | One-level decoder ablation (Sewformer†) | **Missing** | — (grep: no variant switch; edge decoder always built) | Architecture ablation not reproducible from shipped code |
| F-43 | §5.3 Table 3 | Loss ablations: w/o `L_shape` (→`L_shape-NT`), w/o `L_SMPL` | Partial | Toggles exist: `loss_components` (`composed_loss.py:360` shape fallback to plain outlines when `aug_outlines` absent :368); `use_smpl_loss` (`dataset.py:230`, criterion presence-check `:255`) | No shipped ablation configs/scripts; `L_shape-NT` requires suppressing GT `aug_outlines` in data pipeline — not wired as a config switch |
| F-44 | §5.2 Fig.9 | Qualitative synthetic evaluation (front/back panel views) | Partial | `dataset.py:save_prediction_single:676` + `_pred_to_pattern:764` render panel PNGs; trainer visualization logging | Produces 2D panel sheets, not the paper's front/back *rendered* comparisons (needs external rendering) |
| F-45 | §5.2/§5.5 | Comparisons vs NSM, ECON, SMPLicit | **Missing** | — | External methods; paper itself used authors' NSM meshes — nothing in repo |
| F-46 | §5.6 | Real-photo generalization (DeepFashion) inference | Partial | `inference.py`: `real:156`, `deepfashion:170` modes; `DeepFashionDataset:52` (segm-mask convention, WOMEN filter) | `-t sewfactory` path crashes (`args.unseen` undefined, `:150,152` vs argparse `:36-39`); white-pad/square preprocessing has h/w swap in `load_source_appearance` |
| F-47 | §5.6 Table 4 | Texture-effectiveness study: 3 training-data variants × 51 images × 45 subjects user study | **Missing** | — | No variants, no study harness |
| F-48 | §5.4 | Reproduction/editing: predicted pattern → Qualoth sim on RSC-Net body; texture/pose/shape editing | Partial | `SewFactory/data_generator/deepfashion_sim.py` (MayaPy, Windows) | External RSC-Net outputs + Maya/Qualoth licenses required; no editing interface in model repo — **[E]** pipeline fragment only |
| F-49 | §5.6 | Unseen-topology generalization ("template-free") | Partial | Emergent property claim; architecture has template-free *queries* but fixed 23 template-derived class slots (F-22) | No held-out-topology eval protocol in repo; claim not testable as shipped |
| F-50 | §5.5 | Single-view mesh-reconstruction comparison (ECON/SMPLicit, Fig.14) | **Missing** | — | Qualitative external comparison; no code |

**Execution-path blockers (apply to F-33/F-46 ratings):** `train.py:1` distutils
+ `:50 pdb.set_trace()` ⇒ training entry dead on arrival; `trainer.py`
`_fit_loop_without_matcher:409ff` hard-uses `wb.run/wb.config/wb.log`
(wandb must be initialized — `WANDB_MODE=offline` is the workaround);
`requirements.txt` omits torch/torchvision/Pillow/PyYAML/scikit-learn
(sklearn imported unconditionally at `garment_detr_2d.py:8`,
`composed_loss.py:11`); `test.yaml:117 return_stitches:false` silently
disables stitch decoding in the shipped test config (`train.yaml:116`
true). None of these change feature *existence*, but all change *reachability*.

---

## 3. Deep-Dive Architectural Critique (Partial & Missing)

### F-01/F-02/F-03/F-04/F-09 — Dataset generation pipeline (Partial cluster)
- **Paper requirement:** end-to-end synthesis: template sampling → Qualoth
  simulation on sampled SMPL bodies (β∼U[-1.5,1.5], 13.7k AMASS poses) →
  24-view Arnold renders → texture synthesis; disjoint garment/pose split.
- **Repo behavior:** `pattern_gen.py` (sampling) + MayaPy `data_sim.py`/
  `fbx_anime.py` (Python-2.7-in-Maya, licensed Arnold/Qualoth) + material
  JSON presets. No automated failed-sim filtering (“manually removed”),
  no split manifest; wrapper split is random percent-by-folder.
- **Impact:** dataset is not reproducible from the repo; split leakage
  (same garment/pose across train/test) cannot be ruled out when reusing
  shipped split logic — inflates metrics vs. paper protocol.
- **Remediation:** publish generation manifests (design/pose IDs per split)
  enforced in `data/wrapper.py` split logic; add sim-QA filters
  (self-intersection, size sanity) in `mayaqltools`; document asset
  provenance (poses/textures) with licenses.

### F-05…F-08 — Human texture synthesis network (Missing)
- **Paper requirement:** three-stage network — DensePose-guided neural
  texture extraction (`T_enc`→cross-attention→`T_tex`→bilinear warp),
  U-Net+AdaNorm head synthesis with mask fusion (Eq. §3.2.2), trained with
  pixel+perceptual+feature-matching+adversarial losses, then SDEdit
  diffusion refinement.
- **Repo behavior:** zero implementing code (verified by grep); the repo
  consumes pre-rendered SewFactory images from HF.
- **Impact:** the paper's central data-realism claim (and F-47's study) is
  irreproducible; users cannot regenerate/augment data with new identities.
- **Remediation:** release training/inference code + checkpoints for the
  synthesis net (new `SewFactory/texture_synthesis/`), or explicitly scope
  the repo as “consumes released SewFactory” in README and cite the method
  as external. Interim: GarmentCodeData renders as alternative texture source.

### F-12 — Backbone pretraining (Partial)
- **Paper:** “backbone is initialized with pre-trained weights from
  ImageNet” (§5.1). **Repo:** `backbone.py:98 pretrained=False` with the
  pretrained call commented out (“for dummy running”); FrozenBN + layer2–4
  trainability themselves match.
- **Impact:** from-scratch ResNet-50 at 384²/batch512 materially changes
  optimization landscape vs. paper; released checkpoint's provenance is
  ambiguous (trained with unshipped code or from scratch).
- **Remediation:** `Backbone(..., pretrained: bool)` wired from
  `NN.backbone_pretrained` config (default true for training), log weight
  provenance at startup.

### F-16 — Edge-query construction (Partial)
- **Paper:** edge embedding **summed** with panel feature → MLP.
  **Repo:** concatenation `[F_P; coarse_edge(4)]` → MLP, then used as
  `query_pos` with zero decoder content (`tgt←0`).
- **Impact:** low (concat ⊇ sum in expressivity; pos-only queries are a
  known DETR variant) — but the conditioning path is weaker than stated:
  edge *content* never enters the decoder as values, only positions.
- **Remediation:** either restore additive fusion `MLP(F_P + W·coarse)` or
  amend paper/code docs to specify concatenation + pos-only queries; ablate.

### F-19/F-22 — Edge validity & panel semantics (Partial)
- **Paper:** drop near-zero-length edges at inference; 24 semantic classes;
  separate garments via stitch connectivity.
- **Repo:** zero-row filter (atol 1.5, all components) in
  `pattern_converter.py:503`; extra `edge_cls` head decides stitch
  candidates; 23 classes shipped; **no** connectivity grouping.
- **Impact:** `edge_cls` top-k (56) in forward (`return_stitches`) vs
  zero-row filtering at export can disagree on which edges exist —
  stitch graph may reference filtered edges; garment-level separation
  (needed for F-48 editing) unimplemented.
- **Remediation:** single source of truth: derive active edges once
  (prob>τ **and** length>ε), reuse for both stitch decode and export;
  add connected-components grouping over stitch graph; reconcile 23 vs 24.

### F-24/F-26/F-28/F-29/F-30 — Objective function fidelity (Partial cluster)
- **Paper:** Eq.2 `λ=(10, 0.5, 1)`; `L_shape` = Σ‖Δv‖ over support vectors;
  `L_RT` on R∈SO(3),T; `L_stitch` NeuralTailor-style; `L_SMPL` MSE on
  θ∈ℝ²⁴ˣ³.
- **Repo:** panel ×10/×5 by branch, stitch = 0.5·focal + 0.01·CE (or 0.05),
  SMPL +1.0 unscaled after; `L_shape` = MSE over standardized support
  vectors; `L_RT` = MSE over per-component-standardized quaternions;
  stitch supervision = sampled-pos/neg CE (`label_indices`, ÷0.01 temp) —
  the NeuralTailor tag loss exists but is gated off (`epoch_with_stitches=
  10000`); `L_SMPL` = MSE over 22×6D rotations.
- **Impact:** gradient balance differs from Eq.2 in every term's metric;
  quaternion standardization distorts rotation geometry (components no
  longer on S³); reported λs cannot reproduce paper training dynamics.
  The released checkpoint was trained under *some* of these variants —
  which one is config-dependent, not documented.
- **Remediation:** implement Eq.2 literally behind `loss.mode: paper`;
  geodesic/unit-norm rotation loss; norm-consistent support-vector loss
  (‖·‖₁ or Huber in cm space); delete or gate the dead tag-loss path;
  record effective weights in experiment config hash.

### F-32/F-33 — Optimization recipe (Partial)
- **Paper:** AdamW lr 1e-4/1e-5, wd 1e-4, 40 epochs, batch 512, 8×A100.
- **Repo:** `trainer.py:337 lr = config_lr/8` (shipped ⇒ 2.5e-5), warmup
  multiplier 8 × cosine **[E]**, shipped batch 64 on `[0]`, DDP forced.
- **Impact:** effective transformer LR is ¼× paper; warmup×8 conveniently
  re-inflates it toward ~2e-4 peak ramp end — net schedule neither matches
  paper nor config; batch/GPU defaults contradict §5.1 unless relaunched.
- **Remediation:** remove `/8` (make world-size scaling explicit if needed),
  set `lr:1e-4`, document schedule as deviation or drop warmup; ship
  `train_8xa100.yaml` matching §5.1 + `train_1x8gb.yaml` for small GPUs.

### F-41/F-42/F-43/F-45/F-47/F-50 — Comparative & ablation experiments (Missing/Partial)
- **Paper:** NeuralTailor & NeuralTailor*, one-level Sewformer†, loss
  ablations, NSM/ECON/SMPLicit comparisons, texture user study (Tables 2–4).
- **Repo:** none of the baseline/ablation code or configs shipped; loss
  toggles exist in principle (F-43) but no runnable ablation matrix.
- **Impact:** every comparative claim in Tables 2–4 is unverifiable from
  the release; reviewers cannot falsify the two-level or texture claims.
- **Remediation:** add `experiments/` configs: one-level switch
  (`edge_decoder.layers: 0` → MLP-only edges), `L_shape-NT` flag,
  `use_smpl_loss:false` run; vendor or adapter-wrap NeuralTailor baseline;
  user-study harness (fixed 51-image protocol) as eval script.

### F-44/F-46/F-48/F-49 — Real-world & downstream paths (Partial)
- **Paper:** real-photo generalization (Fig.15), unseen-topology claim,
  Qualoth reproduction/editing with RSC-Net bodies (Fig.13).
- **Repo:** `inference.py` real/deepfashion modes work modulo bugs
  (`args.unseen` crash on sewfactory mode; segm-mask dependency);
  `deepfashion_sim.py` fragment requires Maya + external RSC-Net;
  no topology-held-out eval; qualitative outputs are 2D panel sheets.
- **Impact:** §5.4–5.6 claims are demo-grade, not pipeline-grade;
  editing workflow (a headline application) has no usable entry point.
- **Remediation:** fix inference bugs; add optional OpenCLO/GarmentCode-style
  draping adapter so reproduction doesn't require Maya; define
  held-out-topology split + report; ship editing examples as scripts.

---

## 4. Prioritized Roadmap (Top 5 Leverage Gaps)

1. **Make the shipped recipe the paper recipe (F-12, F-24, F-32, F-33 + blockers).**
   Remove `pdb`/`distutils` blockers and `/8` LR scaling; enable ImageNet
   pretraining; pin deps; offline-wandb path. *Why first:* every other
   number (Tables 2–3) is meaningless until training from this repo trains
   the paper's model. Effort: days. Files: `train.py`, `trainer.py:337`,
   `models/backbone.py`, `configs/`, `requirements.txt`.
2. **Objective-function parity + ablation switches (F-26, F-28, F-29, F-30, F-43).**
   Literal Eq.2 weighting, metric-space support-vector norm, unit-norm
   rotation loss, single stitch-loss implementation; config flags for
   `L_shape-NT`, no-SMPL, one-level decoder. *Why:* converts unverifiable
   claims (§4.2, §5.3) into reproducible experiments. Files:
   `metrics/composed_loss.py`, `models/garment_detr_2d.py:SetCriterion…`.
3. **Unify stitch/edge-validity semantics (F-19, F-21, F-22).** One active-edge
   definition shared by training, decoding, export; deduplicate greedy
   decoders; add stitch-connectivity garment grouping; fix 23-vs-24 classes.
   *Why:* stitch F1 is a headline metric and currently path-dependent.
   Files: `data/dataset.py:prediction_to_stitches`, `pattern_converter.py:503`.
4. **Dataset-generation reproducibility (F-01…F-09).** Release texture-synthesis
   code/checkpoints or rescope claims; encode garment/pose-disjoint split
   manifest in `data/wrapper.py`; automate sim-QA. *Why:* §3 is half the
   paper's contribution and currently an external artifact. Files:
   `SewFactory/`, `Sewformer/data/wrapper.py`.
5. **Evaluation hardening (F-36…F-40 fragility, F-41, F-45–F-47, F-49).**
   Replace `classification_report` string parsing with direct P/R/F1;
   unit-test metrics against fixtures; add real-photo quantitative +
   held-out-topology protocols and external-baseline adapters.
   *Why:* prevents silent metric drift in all future comparisons.
   Files: `metrics/`, `models/garment_detr_2d.py:prediction_stitch_rp`.

**Parity criterion:** F-01…F-40 implemented as specified *and* Tables 2–3
regenerable end-to-end from shipped configs on documented hardware —
at which point the honest tally becomes 36 Full / 8 Partial (data-generation
externals) / 6 Missing (external-method comparisons & user study, by design).
