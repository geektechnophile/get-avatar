# SewFormer v2 — Phase 1 Primary Audit + Phase 2 Supplementary Mapping

**Date:** 2026-12-30 · **Primary model:** SewFormer (Liu et al., SIGGRAPH Asia 2023) ·
**Supplementary set:** Rags2Riches (SIGGRAPH 2025), AIpparel (CVPR 2025),
GarmentCodeData (ECCV 2024), GarmentCode (TOG 2023), Estimating Garment
Patterns from Static Scan Data (CGF 2021) — all five by/with
Maria Korosteleva et al.

**Method:** every link below was fetched/cloned during this audit
(publication pages, GitHub repos at HEAD, ETH dataset record + PDF docs,
Hugging Face API). Clone HEADs recorded in §3. No implementation code was
changed in this phase; the primary-model facts re-verify the earlier
`SEWFORMER_PHASE1_AUDIT.md` and the patched v2 workspace in `sewformer_v2/`.

**Bottom line:** the highest-value, license-clean, 8 GB-feasible borrows are
(1) GarmentCode's interface/stitching-rule validation and parametric body
logic (MIT, CPU), (2) GarmentCodeData's paired neutral/random-body data +
measurement schema (CC-BY, subset download), and (3) AIpparel's
variable-length pattern tokenizer + GCD-MM annotation schema (MIT code/HF
card) *as a schema* — not its 7B model, which cannot run on 8 GB.
Rags2Riches contributes a valuable quantization/CP-SAT *concept* but its
code is declared CC-BY-NC (clean-room or permission required). The scan
paper's segmentation/flattening code is **not publicly linked** — only its
stage-1 body-shape estimator (MIT C++, but SMPL-licensed assets missing).

---

## Phase 1 — Primary baseline audit (re-verified)

### 1.1 Paper in one screen

- **Task:** recover a garment's sewing pattern — 2D panels, Bézier edges,
  stitch graph, per-panel 3D rotation (quaternion) + translation — from a
  single RGB photo of a clothed person.
- **Architecture:** ResNet-50 (dilated, frozen BN) → transformer encoder
  (6L, d=256) → two-level DETR-style decoding: level 1 predicts 23
  semantic panel slots (quaternion rotation + translation, coarse layout),
  level 2 refines 23×14 edges (`[dx, dy, cs0, cs1]`, quadratic-Bézier
  control scale) + edge existence; stitches from edge-embedding similarity
  (greedy argmax). Auxiliary SMPL joint queries (`L_SMPL`). Fixed panel
  ordering, **no Hungarian matcher**.
- **Objective:** `10·L_panel + 0.5·L_stitch + 1·L_SMPL` (paper), with novel
  support-vector `L_shape`, loop-closure and rotation/translation losses.
- **Data:** SewFactory (~1M synthetic Maya/Qualoth image↔pattern pairs,
  19 templates, neural human-texture synthesis); training 384², AdamW
  (1e-4 / backbone 1e-5), 40 epochs, 8×A100, batch 512.
- **Claimed results (SewFactory test, paper Table 2):** Panel L2 3.57,
  Rot L2 0.0205, Trans L2 0.693, #Panel 88.7%, #Edges 97.5%, stitch
  P/R/F1 96.1/95.4/95.7% (vs NeuralTailor F1 84.5%). Real-photo results are
  qualitative only.

### 1.2 Repo status (upstream vs. this workspace)

Upstream `sail-sg/sewformer` (single commit `attach_config`) still ships:
an unconditional `pdb.set_trace()` in `train.py`, a Python-3.12-fatal
`distutils` import, an undefined `args.unseen` flag in `inference.py`,
ImageNet pretraining hard-disabled in `backbone.py` despite paper §5.1,
incomplete/unpinned requirements (missing torch/Pillow/YAML/sklearn),
dead `img_size: 1024` config (code resizes to 384), dead `clip_max_norm`,
**no LICENSE**, no tests, wandb-coupled training, and external-only
checkpoint (HF `liulj/sewformer`) + dataset (HF `liulj/sewfactory`).
Paper says 24 panel classes; shipped JSON defines 23.

This workspace already contains the remedies as *uncommitted-to-upstream*
artifacts: `sewformer_v2/patches/0001-baseline-fixes.patch` (verified to
apply + compile), 8 GB configs, and a tested CPU post-processing package
(10 unit tests). Phase 1 verdict unchanged: **baseline is scientifically
strong, release engineering is not runnable as-is; nothing GPU-side has
been executed yet** (audit sandbox: no torch/GPU).

### 1.3 Weakness register (the targets for Phase 2 mapping)

| ID | Concrete weakness | Evidence |
|---|---|---|
| W1 | Fixed 23 panel slots × 14 edges; fixed ordering, no matcher — unseen garment types / panel counts cannot be represented | `panel_classes_condenced.json` (23), `max_panel_len: 14` |
| W2 | Stitch decoding is pairwise greedy similarity only; no seam-interface abstraction, no T-junction subdivision, no gather/ruffle (length-ratio) stitches | `garment_detr_2d.py` quality path |
| W3 | Validity limited to loop loss at train time; inference can emit open loops, self-intersections, degenerate edges — no DSL/schema validator | metrics + inference path |
| W4 | No parametric editing or body-size retargeting; output is bound to the photographed body, no measurement/ease interface | API/outputs |
| W5 | Template-locked synthetic data (19 templates, Maya renders, single body family in examples); no text/edit annotations, no body measurements or design params; sim-to-real unquantified | SewFactory + paper §5 |
| W6 | No multimodal conditioning (text/image+text) or interactive editing workflow | model I/O |
| W7 | Fixed-slot tensor representation; only quadratic edges; no variable-length canonical serialization for tools/agents | model heads |
| W8 | No fabrication downstream: no seam/hem classification, reuse, cutting/nesting, or source→target upcycling logic | outputs |
| W9 | Single-image only; no static-scan input path (segmentation/flattening) or body-under-clothing estimation | scope |
| W10 | Evaluation blind spots: synthetic pattern metrics only — no fit-to-body (circumference/ease), drape-sim QA, validity rates, or real-photo quantitative protocol | paper §5, repo eval |

---

## Phase 2 — Supplementary verification ledger

All repos cloned `--depth 1` and inspected directly on 2026-12-30.

### 2.1 Rags2Riches — Computational Garment Reuse (SIGGRAPH 2025)
- **Links:** [publication](https://korosteleva.com/publication/rags2riches/) ·
  [project](https://anranqi.github.io/Rags2riches.github.io/) ·
  [code](https://github.com/AnranQi/Rags2riches) @ `47a42fb` (2025-05-26).
- **License:** *no LICENSE file*; README declares the work
  **CC BY-NC 4.0** ("for commercial uses or derivatives, contact us").
  Credits note the pattern classes were adapted from Garment-Pattern-Generator
  and `svgpathtools` is vendored/modified — third-party stack inside an
  NC declaration.
- **Code status:** research prototype, not a library. `demo_pants2bag.py`
  is a 500+ line script (hardcoded pants→bag demo, demo data *is* present:
  `data/pants_neuraltailor/specification.json` + target SVGs); global
  mutable state in `holders.py`; no tests, no packaging; setup requires
  compiling `pygco` (graph cuts) plus `ortools`, `skimage`, `igl`.
- **Reusable logic (verified in source):** boundary sampled → graph-cut
  turning points (`build_graph_cut`, `compute_turning_point`) → CP-SAT
  integer-grid quad proxy minimizing edge deformation + seam-length
  mismatch (`global_discrete_opt_quad_polygon`: axis-aligned directions,
  `Σ|target_len − seg_len|`, squared seam-diff) → sliding-window
  polyomino cycle extraction over source panels → CP-SAT assignment
  (exactly one source cycle per target panel) maximizing IoU + seam/hem
  reuse bonuses (seam–seam 4, seam–boundary 3, newcut–seam 2,
  newcut–boundary 1) minus deformation-gradient costs.
- **Constraints:** CPU-only (8 GB-friendly) but combinatorial runtimes;
  NC code license is the blocker for an Apache release.

### 2.2 AIpparel — Multimodal Foundation Model for Digital Garments (CVPR 2025)
- **Links:** [publication](https://korosteleva.com/publication/aipparell/) ·
  [arXiv:2412.03937](https://arxiv.org/abs/2412.03937) ·
  [code](https://github.com/georgeNakayama/AIpparel-Code) @ `c08e089`
  (2025-07-06) · [HF model+data](https://huggingface.co/georgeNakayama/AIpparel).
- **License:** code **MIT** (`LICENCE`, © Maria Korosteleva 2024); HF repo
  card/API declares **`license: mit`** (incl. the GCD-MM parquet/zips);
  base model is `llava-hf/llava-1.5-7b-hf` (separate terms — verify before
  redistributing anything derived from base weights). HF storage ≈29.3 GB.
- **Code status:** complete research system (Hydra configs, trainers,
  eval shell scripts). Env: Python 3.10, torch 2.3.1+cu121, DeepSpeed,
  flash-attn, transformers 4.31. Model = **LLaVA-1.5-7B, bf16**; released
  checkpoint excludes vision tower + mm-projector weights.
- **Reusable logic (verified in source):** variable-length garment
  tokenizer — `PATTERN_START`, per panel `PANEL_START + name +
  MOVE(translation+quaternion)`, typed edge commands
  (`LINE/CLOSURE_LINE/CURVE/CLOSURE_CURVE/CUBIC/CLOSURE_CUBIC/ARC/CLOSURE_ARC`,
  closure omits the final endpoint), coordinates standardized then
  discretized to 256 bins, stitches as random tag ids (108 + null)
  assigned per stitch; GCD variant uses universal (top-mid-bbox)
  translations, endpoint-first params, and `shift_specs.py` normalizes
  `vertices[0]` to origin with compensating 3D translation. GCD-MM schema
  (HF parquet): `idx, descriptive_text, speculative_text, keywords, title,
  original_pattern, edited_pattern, edit_instruction`. Panel taxonomy for
  GarmentCodeData: 75 classes (vs SewFormer's 23).
- **Constraints:** **full model cannot run on 8 GB** (7B bf16 ≈14 GB of
  weights alone, before KV cache/vision tower; no quantization path in
  repo). Value is the *schema/tokenizer/annotations*, which are CPU-cheap
  and MIT. Training data additionally requires GarmentCodeData itself.

### 2.3 GarmentCodeData (ECCV 2024) — dataset
- **Links:** [publication](https://korosteleva.com/publication/garmentcodedata/) ·
  [project](https://igl.ethz.ch/projects/GarmentCodeData/) ·
  [dataset v2 DOI 10.3929/ethz-b-000690432](https://doi.org/10.3929/ethz-b-000690432) ·
  code = GarmentCode repo (§2.4).
- **License:** **CC BY 4.0** (ETH Research Collection record, verified).
- **Data status:** 115k *paired* datapoints (same design on neutral +
  random body; docs: 132,662 neutral / 125,865 random successful drapes,
  115,191 both). Categories: upper 34,140 · skirts 29,648 · pants 10,177 ·
  jumpsuits 7,575 · dresses 44,333. Panel count min/avg/max = 2/10.9/37.
  Per element: `{name}_design_params.yaml`, `{name}_body_measurements.yaml`,
  `{name}_specification.json` (Korosteleva–Lee schema), `pattern.svg/png`,
  `boxmesh.ply`, `sim.ply` (+UV), texture, panel segmentation,
  vertex labels, front/back renders. Plus 5,000 body shapes
  (meshes×2 poses, measurement YAMLs, PCA meta), neutral body, official
  split JSON, 3 fabric materials assigned per batch. Distributed as
  tar.gz batches via ETH libdrive (large; subset downloads needed).
- **Reusable logic:** paired-body design gives *fit-consistency* supervision
  (same design, neutral vs random body ⇒ pattern-change attributable to
  body); measurement/design-param files enable measurement-conditioned
  training and circumference/ease evaluation; sim stats (failed drapes by
  error type, collisions, degenerate-triangle filtering) model a QA
  taxonomy; generated by sampling (`pattern_sampler.py`) + NVIDIA-Warp
  XPBD draping (`pattern_data_sim.py`, resumable/minibatch) in GarmentCode.
- **Constraints:** renders are front/back drapes on near-A-pose bodies —
  not diverse real photos/poses, so it *augments* SewFactory rather than
  replacing it; panel counts to 37 and richer edge types exceed SewFormer's
  fixed slots (needs schema/model work or filtered subsets); total volume
  is many-hundreds-of-GB scale — download batches selectively (1 TB SSD ok
  for subsets, not casually for everything).

### 2.4 GarmentCode (TOG 2023) — parametric DSL + dataset generator code
- **Links:** [publication](https://korosteleva.com/publication/garmentcode/) ·
  [arXiv:2306.03642](https://arxiv.org/abs/2306.03642) ·
  [code](https://github.com/maria-korosteleva/GarmentCode) @ `3b3c23c`
  (2026-12-22), `pygarment` 2.0.2.
- **License:** **MIT** (`LICENSE`, © Maria Korosteleva 2024). Caveat:
  `setup.cfg` pulls CGAL, libigl, pyrender, NiceGUI — the *package's*
  dependency set has its own licenses/weight; the core
  `garmentcode`/`pattern` modules need only numpy/scipy/svgpathtools.
- **Code status:** actively maintained (v2.0 dataset code, GUI, tests
  `test_garmentcode.py`/`test_garment_sim.py` — present, not run here).
  Docs target Python 3.9 (`numpy<2`); draping needs their manual NVIDIA
  Warp fork; legacy Maya/Qualoth path also documented. Body-measurement
  extraction lives in a *separate* repo (§2.5).
- **Reusable logic (verified in source):**
  - `Interface` = ordered, connectable edge sequence (possibly across
    panels) with per-section **ruffle coefficients** and `right_wrong`
    fabric-side flags; `projecting_lengths/fractions` define desired
    stitch lengths under gathering.
  - `StitchingRule` **auto-subdivides** both interfaces to matching
    relative fractions (T-junctions), warns when projected lengths differ
    by >0.3 cm, and `assembly()` emits spec stitches
    `{panel, edge: geometric_id}` (+ optional `right_wrong`).
  - `Edge/CircleEdge/CurveEdge/EdgeSequence`: `subdivide_len/param`,
    `isLoop/isChained`, `close_loop`, fractions/lengths; `Panel.add_dart`
    (cut_into_edge + dart stitch), `Panel.is_self_intersecting`,
    `autonorm`, `mirror`; `Component.assembly()` → `BasicPattern` JSON
    (`panels{vertices,edges,endpoints,curvature}, stitches, parameters`,
    cm units) — same schema lineage as SewFormer (files differ, adapter
    needed, both are the Korosteleva specification format).
  - `BodyParametrizationBase`: YAML body params with dependent/computed
    quantities; `DesignSampler`: parameter ranges + probabilities;
    garment programs (`assets/garment_programs/`: bodice, sleeves, pants,
    skirts, collars, bands…) are interchangeable components — the
    mechanism behind GarmentCodeData sampling and made-to-measure fitting
    (`pattern_fitter.py`: fixed design × many bodies).
- **Constraints:** CPU-cheap for DSL/validation; full sim (Warp fork) and
  GUI are out-of-core-path scope for an 8 GB inference release.

### 2.5 GarmentMeasurements (extraction tool behind GarmentCodeData)
- **Link:** [github.com/mbotsch/GarmentMeasurements](https://github.com/mbotsch/GarmentMeasurements) @ `04e9197` (2025-10-08), referenced from GarmentCode README.
- **License:** **GPLv3** (`LICENSE`). Requires CGAL + **Autodesk FBX SDK
  2020.3** (proprietary, separately licensed). C++/CMake; the Python
  `measure.py` is an `exec`-wrapper around the compiled binary.
- **Reusable logic:** tailor's-measure schema itself — YAML `body:` with
  height, head/neck/shoulder widths, bust/waist/hip circumferences and
  line positions, arm/crotch/leg quantities (see
  `scripts/example_measurements.yaml`) consumed by GarmentCode's
  `BodyParametrizationBase`. **Do not vendor this code** into an
  Apache-2.0 release (copyleft + FBX); consume *precomputed* measurement
  YAMLs (inside CC-BY GarmentCodeData) or clean-room reimplement measures
  from meshes you own.

### 2.6 Estimating Garment Patterns from Static Scan Data (CGF 2021)
- **Links:** [publication](https://korosteleva.com/publication/pattern_flattening_sb/) ·
  DOI `10.1111/cgf.14272` · linked code = [Body-Shape-Estimation](https://github.com/maria-korosteleva/Body-Shape-Estimation) @ `2e0f5a4` (2021-07-19).
- **Code availability (negative finding, verified):** the publication page
  links *only* the stage-1 body-shape estimator. Web/GitHub search
  (`scan2cloth`, title) finds the paper PDF + supplement video but **no
  public segmentation/flattening implementation**. Treat the full method
  as *paper-only* unless the authors provide code.
- **License/stack of what exists:** MIT code, but Windows/VS2017 C++,
  Ceres 1.14 / OpenPose 1.4 / Boost 1.68 / Eigen / libigl; SMPL shape+pose
  blendshapes are **excluded** (SMPL license: non-commercial, no
  redistribution) and required to run.
- **Reusable logic (from paper):** fit body template → project predefined
  spline/sign/labeled points → optimize *implicit* boundary curves
  (biharmonic/signed-geodesic fields driven by texture/color displacement)
  for upper↔skin, lower↔skin/shoes, upper↔lower boundaries → project
  predefined seam curves to segment garment pieces → rig pieces to nearest
  joint, unpose, 2D-parametrize (flatten) and align for simulation.
- **Constraints:** needs a 3D scan (different product surface than
  single-image); unavailable code + SMPL terms ⇒ concept-only borrow
  (boundary/seam priors, flattening QA) or a future optional scan branch.
  No VRAM relevance today.

---

## 3. Mapping table — borrowed logic → concrete SewFormer weaknesses

| # | Weakness | Borrowed logic (source) | Adaptation for SewFormer v2 | Expected effect | Flags |
|---|---|---|---|---|---|
| M1 | W1 fixed 23×14 slots | AIpparel variable-length tokenizer: typed edge commands + closure tokens + stitch tags; GCD 75-class taxonomy | Adopt as canonical serialization/QA schema now; variable-length head = later fine-tune variant. Convert preds ↔ tokens losslessly (quadratic→cubic exact) | Removes slot ceiling in data/QA tooling; enables >23-panel/>14-edge garments downstream | MIT schema; model itself no-go on 8 GB |
| M2 | W1/W5 template zoo | GarmentCodeData categories, panel counts to 37, design-param sampling | Fine-tune/eval subsets filtered or schema-lifted; per-category metrics | Broader generalization evidence; exposes fixed-slot failures quantitatively | CC-BY; huge download — batch subsets only |
| M3 | W4 no retargeting | GarmentCodeData paired neutral/random-body patterns + `body_measurements.yaml`; `BodyParametrizationBase` dependent params; `pattern_fitter.py` | Measurement-conditioned resize stage: predicted pattern + target body measurements → retargeted pattern; paired data trains/evaluates the mapper | Made-to-measure editing; fit-to-body metrics (circumference error) | GPL extractor: use precomputed YAMLs, clean-room only |
| M4 | W2 stitch decoding | GarmentCode `Interface` + `StitchingRule`: projected lengths/fractions, auto-subdivision, ruffle coefficients, `right_wrong` | Post-hoc seam-graph validator/repairer over predicted stitches: group edges into interfaces, subdivide T-junctions, enforce projected-length tolerance (0.3 cm warn) | Stitch validity beyond pairwise-equal-length; handles partial/gathered seams | MIT core modules; edge-index bookkeeping needed |
| M5 | W3 validity | GarmentCode `Panel.is_self_intersecting`, `EdgeSequence.isLoop/close_loop`, component `assembly()` to spec JSON | DSL validator gate between post-processing and best-of-N selection; reject/repair candidates | Manufacturable-output rate becomes measurable/gated | MIT; CPU; arcs need linearization |
| M6 | W6 no editing/multimodal | GCD-MM fields (descriptive/speculative text, keywords, edit instruction, original/edited pattern pairs); AIpparel editing tasks | Agent/QA tool schema: caption+validity report per prediction; edit-instruction dataset for a future small editor head | Interactive workflow + explainable QA without a 7B model in the loop | HF MIT declared; base-LLaVA terms n/a if model unused |
| M7 | W7 edge types | GarmentCode `CircleEdge/CurveEdge`; AIpparel `ARC/CUBIC` commands | Export conversion to specification JSON with circle/cubic curvature; optional arc-fitting snap for near-circular predicted edges | CLO/CAD-interoperable output beyond quadratic-only | Conversion exactness varies by type |
| M8 | W3 manufacturability | Rags2Riches quantization: graph-cut turning points → integer-grid CP-SAT minimizing deformation + seam mismatch | Clean-room "manufacturing snap": snap vertices to cm grid under length/seam objective as optional export stage | Fabrication-ready regularity; quantifies prediction noise | **CC-BY-NC code — permission/clean-room**; pygco build |
| M9 | W8 no reuse path | Rags2Riches cycle extraction + CP-SAT assignment with seam/hem-reuse costs & IoU | Downstream upcycling planner API (source = actual/predicted pattern, target = desired design) | New application surface; reuses SewFormer output directly | Same NC constraint; target pattern must be supplied |
| M10 | W9 scan path | Bang et al. implicit boundary optimization + seam-curve projection + flatten/unpose | Future optional scan-input branch; today: seam/boundary *priors* concept for edge classification QA | Scan→pattern without templates, if code ever available | **No public code found**; SMPL-licensed stack |
| M11 | W10 evaluation | GarmentCodeData sim-QA stats (fail-by-cause, collisions, degenerate tris) + paired-body design | Validity/fit/drape-QA metric suite: loop/stitch residuals, circumference error vs measurements, fail taxonomy counts | Honest v2-vs-baseline comparison beyond Panel L2 | Warp sim optional; precomputed data suffices first |
| M12 | W5 data quality | GarmentCodeData generation fixes (stitch-matching checks, degenerate-triangle filter, side-stitch matching) | Data-cleaning rules for SewFactory fine-tune subsets (drop degenerate/self-intersecting GT-adjacent cases, verify side stitches) | Cleaner fine-tune signal on 8 GB budget | Rules reimplemented from docs, MIT/CC-BY sources |

**Adoption tiers:** *Adopt (license-clean, CPU):* M4, M5, M11, M12 +
schema parts of M1/M6/M7 (GarmentCode MIT, GarmentCodeData CC-BY,
AIpparel MIT). *Concept-only / clean-room:* M8, M9 (Rags2Riches NC),
M10 (no code). *Defer:* AIpparel 7B model, GarmentMeasurements code
(GPLv3 + FBX SDK), Body-Shape C++/SMPL stack, full GarmentCode GUI/Warp
simulator in the inference path.

---

## 4. Open verifications before any adoption in code

1. GarmentCodeData libdrive: exact batch sizes/download limits; confirm
   per-file CC-BY coverage incl. body meshes.
2. AIpparel HF `mit` tag covers weights+data card-wise; base LLaVA terms
   required only if the 7B model is ever touched (not planned for 8 GB).
3. Rags2Riches: written permission required before copying any code;
   otherwise clean-room from the paper + measurements of solver behaviour.
4. Scan paper: ask authors whether segmentation/flattening code exists
   privately; until then M10 stays conceptual.
5. GarmentCode on Python 3.10/3.11 + `numpy<2`: import-test the minimal
   `garmentcode`/`pattern` subset before depending on it (docs say 3.9).

## 5. Sources

- SewFormer: https://sewformer.github.io/ · https://arxiv.org/abs/2311.04218 ·
  https://github.com/sail-sg/sewformer · dataset https://huggingface.co/datasets/liulj/sewfactory
- Rags2Riches: https://korosteleva.com/publication/rags2riches/ ·
  https://github.com/AnranQi/Rags2riches @47a42fb
- AIpparel: https://korosteleva.com/publication/aipparell/ ·
  https://arxiv.org/abs/2412.03937 ·
  https://github.com/georgeNakayama/AIpparel-Code @c08e089 ·
  https://huggingface.co/georgeNakayama/AIpparel (API: license mit, 29.3 GB)
- GarmentCodeData: https://korosteleva.com/publication/garmentcodedata/ ·
  DOI https://doi.org/10.3929/ethz-b-000690432 (CC BY 4.0) · docs PDF via ETH Research Collection
- GarmentCode: https://korosteleva.com/publication/garmentcode/ ·
  https://arxiv.org/abs/2306.03642 ·
  https://github.com/maria-korosteleva/GarmentCode @3b3c23c (MIT)
- GarmentMeasurements: https://github.com/mbotsch/GarmentMeasurements @04e9197 (GPLv3, FBX SDK dep.)
- Scan patterns: https://korosteleva.com/publication/pattern_flattening_sb/ ·
  DOI 10.1111/cgf.14272 · https://github.com/maria-korosteleva/Body-Shape-Estimation @2e0f5a4 (MIT code; SMPL assets excluded)
- Local primary audit: `SEWFORMER_PHASE1_AUDIT.md`; v2 workspace: `sewformer_v2/`, `docs/SEWFORMER_V2_ROADMAP_PHASE2.md`
