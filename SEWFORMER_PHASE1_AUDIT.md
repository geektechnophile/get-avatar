# SewFormer — Phase 1 Technical Audit & Gap Analysis

**Inputs verified:** paper (arXiv HTML v1) · project page (sewformer.github.io) · upstream repo
`github.com/sail-sg/sewformer` (cloned locally to `sewformer_repo/`, HEAD `281202a "attach_config"`,
single commit, no tags/releases) · dataset page `liulj/sewfactory` (HF)

**Verdict up front:** The paper is strong and the core model code is present, but the release is
**not runnable as-is** — training crashes on a leftover debug breakpoint, inference has a broken
flag, dependencies are unpinned and incomplete, the backbone ships with ImageNet pretraining
disabled (contrary to the paper), there is **no LICENSE**, and the pretrained checkpoint/dataset
must be fetched from Hugging Face. Nothing in this sandbox can run it (no GPU, no torch, HF
blocked) — see §4. Phase 2/3 need your hardware + licensing decisions before any code is written.

---

## 1. Paper summary (Liu et al., SIGGRAPH Asia 2023, TOG)

**Task.** Recover a garment's *sewing pattern* (2D panels + edges + stitches, plus 3D rotation/
translation per panel) from a single RGB photo of a clothed person — disentangling intrinsic
rest shape from pose/physics. Prior work required 3D scans/point clouds or was optimization-based
and slow; NeuralTailor (Korosteleva & Lee 2022) was the first learned method but is T-pose-only
and handles one garment at a time.

**Contribution 1 — SewFactory dataset (~1M pairs).** Synthetic image↔sewing-pattern pairs built in
Autodesk Maya 2020 + Qualoth cloth sim: 19.1k garment designs × diverse poses/shapes/textures.
Key trick: a **human texture-synthesis network** (DensePose-guided neural texture extraction +
U-Net head synthesis + diffusion edit) replaces flat SURREAL scans so skin/hair look realistic.
Extra labels: depth, normals, segmentation, DensePose, garment/human meshes.

**Contribution 2 — SewFormer model.** Two-level DETR-style transformer:
- ResNet-50 backbone (dilated, ImageNet-init per paper) → visual tokens.
- **Level 1 (panel decoder):** 25 panel queries (+ SMPL joint queries) predict per-panel
  rotation (quaternion, 4) + translation (3), and a coarse edge layout.
- **Level 2 (edge decoder):** panel tokens + coarse edges form edge queries (25×56);
  cross-attention refinement predicts cubic Bézier edges (4 params each) + edge existence.
- **Stitch module:** edge-token cosine-similarity matrix → greedy max matching (NeuralTailor-style).
- Panels are assigned to **23 semantic classes** (paper text says 24 — see §3 discrepancy #6);
  ordering is fixed by class, *no Hungarian matcher* ("without_matcher").

**Training objective (paper Eq. 2–3):** `L = 10·L_panel + 0.5·L_stitch + 1·L_SMPL`, where
`L_panel = L_shape + L_loop + L_RT`.
- Novel **`L_shape`**: densified shape loss over support vectors between edge endpoints/midpoints —
  approximates a 2D mask loss, penalizes unevenly-distributed edge error.
- Novel **`L_SMPL`**: MSE on predicted 3D joint rotations (auxiliary pose queries); helps under
  occlusion. Shape β unsupervised.
- Training: 384×384 input, AdamW (transformer lr 1e-4, backbone lr 1e-5, wd 1e-4),
  40 epochs, **8×A100, batch 512**, rotation/affine/perspective augmentation.

**Claimed results (SewFactory test, paper Table 2):**

| Model | Panel L2 ↓ | Rot L2 ↓ | Trans L2 ↓ | #Panel ↑ | #Edges ↑ | Stitch P/R/F1 ↑ |
|---|---|---|---|---|---|---|
| **SewFormer** | **3.57** | **0.0205** | **0.693** | **88.7%** | 97.5% | 96.1 / 95.4 / **95.7%** |
| SewFormer† (1-level) | 3.91 | 0.0322 | 0.979 | 87.5% | 95.6% | 82.8 / 98.9 / 90.1% |
| NeuralTailor* (their losses) | 4.15 | 0.0347 | 0.995 | 83.8% | **97.5%** | 76.8 / 99.6 / 86.7% |
| NeuralTailor (orig) | 4.41 | 0.0300 | 1.050 | 83.6% | 97.8% | 81.5 / 87.8 / 84.5% |

Ablations (Table 3): removing `L_shape` → Panel L2 3.71, Trans L2 0.966; removing `L_SMPL` →
Trans L2 0.897, #Panel 86.1%. Real-photo generalization is shown **qualitatively only**
(DeepFashion-style images + Maya/Qualoth re-simulation).

---

## 2. Repository audit

Layout (87 files, ~6,200 LOC in `Sewformer/`): `models/` (DETR backbone+transformer+`GarmentDETRv6`),
`data/` (dataset, pattern converter, panel classes), `metrics/` (composed loss, eval),
`train.py`/`trainer.py`/`experiment.py` (wandb-coupled training loop), `inference.py`,
`configs/{train,test}.yaml`, plus `SewFactory/` (Maya/Qualoth generation pipeline — Windows-only).

### Completeness
| Item | Status |
|---|---|
| Model + loss + data code | ✅ Present (`GarmentDETRv6`, `SetCriterionWithOutMatcher`, `ComposedPatternLoss`) |
| Train / eval / inference scripts | ⚠️ Present but broken (§3 blockers B1–B3) |
| Pretrained checkpoint | ❌ Not in repo. External: HF `liulj/sewformer`, expected at `assets/ckpts/Detr2d-V6-final-dif-ce-focal-schd-agp_checkpoint_37.pth` (`configs/test.yaml:55`). **Could not verify/download from this sandbox (HF not in outbound allowlist).** |
| SewFactory dataset | ❌ External: HF `liulj/sewfactory` (~1M images). Not vendored. |
| Sample images for smoke test | ✅ 3 DeepFashion + 2 synth images in `assets/data/` |
| Tests | ❌ None. Zero unit/smoke tests in repo. |
| LICENSE | ❌ **Missing entirely.** No legal basis to redistribute weights/code derivative as a "new model" until resolved. |
| CI / pins / lockfile | ❌ None. `environment.yaml` unpinned (`pytorch`, `pytorch-cuda=12.1`); `requirements.txt` incomplete (below). |
| Git history | ⚠️ Single squashed commit `attach_config`; no releases/tags. |

### Environment health
- `requirements.txt` lists only: matplotlib, sparsemax, numpy, requests, scipy, wandb, protobuf,
  svglib, svgwrite, entmax, numba, pytz, cairosvg. **Missing:** `torch`, `torchvision`, `Pillow`,
  `PyYAML`, `scikit-learn` (imported in `models/garment_detr_2d.py:8`, `metrics/composed_loss.py:11`),
  `opencv` (only via conda env, also unpinned). A fresh `pip install -r requirements.txt` cannot import the model.
- Python: env pins 3.10 (good), but `train.py:1` does `from distutils import dir_util` — deprecated
  on 3.10, **removed in 3.12**. Code also uses legacy `torchvision.models` `pretrained=` API.
- Heavy wandb coupling: `experiment.py` + `trainer.py` hard-import wandb and route checkpoint
  save/resume through wandb runs/artifacts; `system.json` ships placeholder paths
  (`"path to put the training logs"`). Offline/anonymous runs are fragile.
- This sandbox: Python 3.11.2, **no torch/Pillow installed, no GPU (`nvidia-smi` absent), 2 CPUs,
  3.8 GB RAM, 20 GB disk**. All `.py` files pass `py_compile` (syntax OK) but **no import/execution
  test was possible here**. Baseline reproduction must happen on your GPU machine/cloud.

---

## 3. Blockers & paper↔code discrepancies (evidence-driven)

### Hard blockers (run nothing until fixed)
- **B1 — Training entry point dead:** `Sewformer/train.py:50` contains an unconditional
  `import pdb; pdb.set_trace()` at the top of `__main__`. Every `train.py` run drops into a debugger.
  (Same pattern at `data/dataset.py:812`, presumably under `__main__`.)
- **B2 — Inference sewfactory path crashes:** `inference.py:150,152` references `args.unseen`,
  but the argparse defines only `--config/--data-root/--test-type/--save-root` → `AttributeError`
  for `-t sewfactory`. The `-t real` / `-t deepfashion` paths avoid it.
- **B3 — Checkpoint absent:** `configs/test.yaml:55` points to a file that must be downloaded from
  HF into `assets/ckpts/` (dir doesn't exist in repo). Unverified from here (network allowlist:
  github/pypi/npm only).

### Discrepancies (paper vs released code/configs)
1. **Backbone pretraining:** paper §5.1 says backbone is ImageNet-pretrained; `models/backbone.py:98`
   sets `pretrained=False` ("for dummy running" comment at :94). Released code trains ResNet-50 from scratch.
2. **Input resolution confusion:** paper trains at 384×384; configs declare `img_size: 1024`;
   `inference.py` hard-resizes to 384×384 (:65, :121). The 1024 config value is misleading/dead.
3. **Loss weighting:** paper `λ = (10, 0.5, 1)`. Code (`garment_detr_2d.py:230–258`, `stitches: ce`
   branch): panel ×10, stitch-cls 0.5×BCE, stitch-ce **0.01×** (paper formula implies the stitch term
   as a whole at 0.5), SMPL MSE ×1 added unscaled. The alternate branch uses ×5 / 0.05. Close but not
   the paper's equation — the released checkpoint's exact recipe is ambiguous.
4. **Stitch supervision at eval:** `test.yaml` sets `lepoch: -1` and `return_stitches: false`, while
   `train.yaml` uses `return_stitches: true`. Stitch metrics in `eval_detr_metrics.py` therefore depend
   on which path you run; easy to silently evaluate without stitches.
5. **`without_matcher: true` + fixed class ordering** (`order_by: shape_translation`): correctness
   hinges on panel-class ordering matching exactly; brittle to any new garment type.
6. **Panel-class count:** paper says 24 semantic classes; shipped `panel_classes_condenced.json`
   defines **23**. `num_queries: 25` (23 classes + slack). Either the paper rounds or a class was dropped.
7. **Unused imports/deps:** `sklearn` confusion-matrix imports in model/loss files; `distutils` in train.
8. **Dataset regeneration impossible without licenses:** SewFactory pipeline needs Windows +
   Maya 2020 + Arnold (paid) + Qualoth (paid). Anyone wanting new data is blocked; only the static
   HF dataset is usable.

---

## 4. Hardware / access blockers for reproduction

| Need | Reality |
|---|---|
| Paper training | 8×A100, batch 512, 40 epochs over ~1M images at 384². Single-GPU reproduction needs gradient accumulation + many hours/days; exact numbers unlikely bit-reproducible. |
| Inference | Cheap (single image, ResNet-50 DETR) — any 8–16 GB GPU, even CPU is feasible for smoke tests. |
| This sandbox | ❌ No GPU, 2 CPU / 3.8 GB RAM / 20 GB disk, torch not installed, HF unreachable. **No baseline run, no checkpoint verification possible here.** |
| Data | ~1M-image HF dataset must be downloaded on your machine; spec/GT JSONs + renders + sim images layout expected by `GarmentDetrDataset` (folder-per-garment under `datasets_path` + `sim_root`). |

**Implication:** Phase 3 (implementation + benchmarks) must target your hardware. The sandbox is
fine for code edits, docs, configs, and lightweight CPU unit tests of pure-Python utilities
(pattern conversion, metrics) once torch CPU wheel is installed — but not for training.

---

## 5. Bottleneck analysis (what a v2 must fix)

1. **Compute/VRAM & scale:** ResNet-50 + 6+6 transformer layers, 384², batch 512×40 epochs on 8×A100.
   No AMP/grad-checkpointing/quantization story; no ONNX/TensorRT export; inference resize inconsistency (384 vs 1024).
2. **Generalization ceiling:** trained only on synthetic Maya renders (single female SMPLH body model
   in examples, template-limited garment zoo: 19 templates). Real-photo claims are qualitative;
   no real-image quantitative benchmark ships with the repo. Template-locked panel classes (23) block
   unseen garment types (e.g. shorts, coats with collars, asymmetric designs).
3. **Failure modes (paper + code):** occluded/heavily-posed limbs; back-side panels hallucinated from
   SMPL prior; stitch greedy matching errors propagate (edge-similarity threshold-free argmax);
   fixed ordering breaks when panel count differs; non-T-pose real photos with backgrounds/clutter
   (inference pads to square + white bg — crude preprocessing, segmentation only for DeepFashion mode).
4. **Evaluation blind spots:** metrics are synthetic-only; no sim-to-real gap measurement, no per-garment-type
   breakdown in released eval, no latency/VRAM reporting, stitch PRF computed through loss path (fragile, see §3.4),
   no tests pinning metric correctness.
5. **Usability/API gaps:** no `pip install`, no single-image Python API, no Gradio/demo, output is
   internal tensors + PNG panels via dataset class; wandb mandatory-ish; placeholder `system.json`;
   no LICENSE; no model card; simulation-to-3D-mesh requires Maya/Qualoth again.

---

## 6. Recommended Phase 2 direction (preview — details after your decisions)

**Core v2 must-haves (justifies a new release):**
- Reproducibility pack: pinned env, fixed B1/B2, ImageNet-pretrained backbone option, config hygiene
  (single source of resolution/loss weights), offline (non-wandb) training path, LICENSE + model card.
- Modern backbone option (e.g. ConvNeXt/Swin or DINOv2-frozen features) + proper augmentation
  (background replacement, color jitter) for sim-to-real; keep ResNet-50 as baseline config.
- Clean inference API: `SewFormerV2.from_pretrained()` → panels/stitches JSON+SVG, batch + single image,
  CPU/GPU, ONNX export; real-photo quantitative eval on a small annotated real set.

**Quick wins:** fix pdb/distutils/sklearn-imports, `args.unseen`, checkpoint auto-download from HF,
README quickstart that actually runs, stitch-threshold + visualization tooling, metric unit tests.

**Stretch:** open-vocabulary panel handling (drop fixed 23-class ordering → set prediction with matcher),
text/pose-conditioned editing, diffusion-based texture/domain adaptation instead of Maya renders,
agentic post-hoc refinement (LLM/tool loop that checks stitch closure + loop consistency and re-prompts/repairs).

---

## 7. Decisions needed before Phase 2/3 (gating)

1. **GPU hardware** for training/eval (cloud 8×A100? single 24 GB? inference-only?) — determines
   whether we retrain, fine-tune, or inference-benchmark only.
2. **Target venue/platform:** HF model repo + GitHub release vs workshop/conference paper vs both —
   determines deliverable format (model card vs paper draft).
3. **Checkpoint access:** can you download `liulj/sewformer` weights + `liulj/sewfactory` data on your
   machine (HF reachable there)? Needed for baseline reproduction.
4. **License for v2:** upstream has none — pick Apache-2.0 / MIT / CC-BY-NC(research) and how to credit
   Liu et al. 2023. Do not redistribute weights before resolving.

*Next step: answer the four decisions above; Phase 2 roadmap will then be costed against your hardware.*
