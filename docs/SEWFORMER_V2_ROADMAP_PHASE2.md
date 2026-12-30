# SewFormer v2 — Phase 2: Feature & Architecture Upgrade Roadmap

**Decisions locked (from Phase 1 gates):** hardware = single **8 GB GPU** +
i9 + 32 GB RAM + 1 TB SSD · venue = **Hugging Face model page + GitHub
release** · artifacts = released checkpoint + SewFactory dataset
(downloadable on your machine) · license = **to recommend** (§5).

**Design consequence of 8 GB:** no from-scratch retraining (paper used
8×A100, batch 512, 40 epochs ≈ 40M sample-passes). v2 = *released
checkpoint + deterministic geometry repair + subset fine-tune*, which is
also the honest scientific framing: we improve the *system* around a
strong baseline and measure each layer's contribution. Everything below is
costed for 8 GB; estimates are flagged and Phase 3 verifies them by
measurement before any training run.

---

## 1. 8 GB feasibility envelope (estimates — verify in Phase 3 step 1)

Model scale from audited code: ResNet-50 backbone (25.6M params) + panel
transformer (6 enc / 6 dec, d=256, ff=2048) + edge decoder (6 layers) +
heads ≈ **~50M params total** (~200 MB fp32 weights). Edge queries =
23 panels × 14 edges = 322 — the transformer activations at 384² are small;
the ResNet feature extractor dominates memory.

| Operation | Est. VRAM | Est. throughput | Verdict |
|---|---|---|---|
| Inference, batch 1, fp16 autocast | 1–2 GB | 20–80 ms/img | ✅ trivial |
| Inference/eval, batch 16, fp32 | 3–5 GB | — | ✅ `configs/inference.yaml` |
| Fine-tune, backbone frozen, batch 8, fp32 | 4–6 GB | dataloader-bound, ~5–20 img/s (12 workers, wrapper.py:128) | ✅ `configs/finetune_8gb.yaml` |
| Fine-tune, batch 16, fp32 | 6–8+ GB | borderline | ⚠️ only after smoke measurement |
| Full-dataset epoch (1M imgs) | — | 14–55 h/epoch | ❌ rejected |
| Subset epoch (60k imgs × 6 epochs) | — | ~5–20 h total | ✅ planned fine-tune |

Rejected alternatives, explicitly: from-scratch training (compute),
regenerating data (needs licensed Maya 2020 + Arnold + Qualoth on
Windows), and full fine-tune including backbone at batch ≥16 (VRAM risk
with no AMP/accumulation support upstream — see Phase 3 §4).

## 2. Core v2 must-haves

### F1 — Reproducibility & 8 GB runnability pack
- **Hypothesis:** the paper's Table 2 ballpark is reproducible from the
  released checkpoint once the shipped blockers are removed; currently
  *no one* can run the release as-is.
- **Scope (done in this workspace, pending your GPU smoke test):**
  `patches/0001-baseline-fixes.patch` — removes `pdb` breakpoints
  (`train.py:50`, `data/dataset.py:812`), the Python-3.12-fatal `distutils`
  import, defines the missing `--unseen` flag (`inference.py:150`),
  makes ImageNet backbone pretraining a config switch (paper §5.1 vs
  shipped `pretrained=False`), makes scikit-learn optional, fixes the
  dead `img_size: 1024` (code hard-resizes to 384). Plus complete
  `requirements.txt`, HF download script with checksums, `WANDB_MODE=offline`
  training route (upstream trainer hard-uses `wb.run`/`wb.log`).
- **Expected gain:** baseline becomes runnable/verifiable at all; enables
  every other feature. UX: README quickstart that terminates.
- **Cost:** hours; no training. **Risk:** low — patch verified to apply to
  pristine upstream `281202a` and compile; runtime behaviour still needs
  your GPU smoke test (Phase 3 step 1).

### F2 — Geometry-consistent post-processing (implemented, CPU-tested)
- **Hypothesis:** enforcing the two hard constraints of a real sewing
  pattern — panel loop closure (Σ displacements = 0) and stitch-length
  equality between sewn edges — improves stitch F1 and downstream
  usability *without retraining*, and fixes a class of errors the greedy
  similarity-only decoder (upstream `garment_detr_2d.py` quality path)
  cannot see: it happily stitches edges of very different lengths.
- **Scope:** `sewformer_v2/sewformer_v2/{geometry,postprocess}.py` —
  tensor→pattern decode mirroring upstream denormalisation exactly
  (`pred·scale+shift`, padding-row rule, ≥3-edge rule); stitch matching
  with combined cost `-similarity + w·relative-length-gap` (greedy
  default, scipy-Hungarian optional); iterative harmonise+re-close repair;
  validity scoring (loop residual, stitch mismatch, self-intersections)
  for best-of-N selection; SVG pattern-sheet export.
- **Expected gain:** loop residual → 0 by construction (report *pre-repair*
  residual to avoid metric gaming); stitch precision/F1 ↑ where
  similarity-only matching picks length-incompatible decoys (unit test
  demonstrates the failure mode); Panel L2 may move ± (harmonisation
  trades shape fidelity for sewability) — **must be measured raw-vs-post**
  on a held-out subset (Phase 3 step 3). No number is claimed until then.
- **Cost:** CPU-only, milliseconds/image. **Risk:** low-medium — forced
  perfect matching can hallucinate stitches on wrongly-detected edges;
  mitigated by reporting raw and repaired side-by-side and keeping the
  length weight configurable.

### F3 — Subset fine-tune on 8 GB (config ready, run pending)
- **Hypothesis:** fine-tuning the transformer stack (backbone frozen) on a
  stratified 50–100k SewFactory subset with the paper's augmentation plus
  stronger photometric/background jitter recovers/improves Panel L2 and
  stitch F1 vs. the frozen released checkpoint *on held-out folders*, and
  transfers better to real photos than the synthetic-only baseline.
- **Scope:** `configs/finetune_8gb.yaml` — init from released
  `checkpoint_37` (`step-trained`), batch 8, lr 5e-5 transformer /
  backbone frozen, 6 epochs, warm-cosine, grad-clip note: upstream
  `clip_max_norm` is **dead config** (never read in code — verified by
  grep), so stability relies on LR schedule; selection by validation
  Panel L2, not train loss.
- **Expected gain:** Panel L2 −5–15% relative on held-out subset is the
  *target to falsify*, not a promise; real-photo gain assessed by validity
  rate + human rating (no real pattern GT exists). Fallback if no gain:
  ship baseline+F2 with honest negative result table.
- **Cost:** ~5–20 GPU-hours (est.; measure step 1). **Risk:** medium —
  subset fine-tune can overfit/catastrophically drift; mitigations: low
  LR, frozen backbone, early checkpoint selection, before/after eval on
  the *same* held-out folders with F2 toggled.

### F4 — Real-photo evaluation harness + failure atlas
- **Hypothesis:** sim-to-real failure is currently unmeasurable (paper is
  qualitative-only on real photos); a small, fixed real-photo set with
  geometry-validity + human-preference scoring makes v2 claims testable.
- **Scope:** fixed folder of 100–300 real photos (DeepFashion-style +
  phone photos, licence-clean); per-image validity report (F2 metrics),
  latency/VRAM (`scripts/benchmark_inference.py`), side-by-side raw/post
  and baseline/fine-tuned pattern sheets (SVG→PNG), failure taxonomy
  (missed panel / wrong stitch / open loop / self-intersecting / implausible
  area) with counts.
- **Expected gain:** reviewers/users can see exactly where v2 helps or
  hurts off-distribution; prevents synthetic-only overclaiming.
- **Cost:** 1–2 days, mostly curation. **Risk:** low; human rating is
  subjective — keep it secondary to geometric metrics.

## 3. Quick wins (days, no/minimal training)

| ID | Item | Gain | Cost/risk |
|---|---|---|---|
| Q1 | Checkpoint auto-download + SHA256 verify (`scripts/download_baseline.sh`) | one-command baseline | trivial |
| Q2 | Benchmark script (params/latency/peak VRAM, fp16 flag) | numbers for the model card; replaces VRAM estimates here with measurements | trivial |
| Q3 | SVG pattern export (`pattern_to_svg`) | downstream-usable output without Maya; visual debugging | done, tested |
| Q4 | Metric unit tests (stitch P/R/F1 vs brute force; tensor round-trip) | pins eval correctness before ablation claims | done for v2 modules; upstream-metric tests = Phase 3 item |

## 4. Stretch research ideas (post-v2.0, only if F3 lands)

- **S1 — Frozen DINOv2 backbone (ViT-S/B) + trained heads.** Hypothesis:
  self-supervised features generalise to real photos better than
  ImageNet ResNet-50. Scope: feature-grid adapter into the existing
  DETR interface; train heads only (8 GB-feasible). Risk: medium
  (positional/grid plumbing); gain measured via F4 harness.
- **S2 — Order-invariant panel prediction (restore matcher).** Upstream
  fixed class ordering (`without_matcher`) breaks unseen garment types.
  Research risk high, needs retraining; defer.
- **S3 — Agentic repair loop (advisory, deterministic core).** Validity
  scorer triggers TTA candidates (h-flip with L/R panel-class swap,
  multi-crop), selects best-of-N (F2 `select_best_pattern`), and emits a
  structured failure report. An LLM/VLM may *explain* the report for
  humans but never edits geometry — all repairs stay in tested code.
  This is the honest form of "agentic orchestration" for this task:
  perceive→score→resample→select, with verifiable intermediate state.
- **S4 — ONNX/TensorRT export.** Nice-to-have packaging; DETR wrapper
  export is fiddly (NestedTensor masks, dual decoders). fp16 autocast
  likely suffices on 8 GB; attempt only after F3.

## 5. License recommendation (decision needed from you)

Facts: upstream repo has **no license** (all rights reserved by default);
paper is ACM TOG (© authors/ACM); SewFactory on HF under dataset terms.
We cannot grant rights we do not hold over upstream code/weights.

**Recommendation — two-track:**
1. **v2-originated code/docs: Apache-2.0** (already applied in
   `sewformer_v2/LICENSE`, with an explicit scope limitation + NOTICE).
   Patent-safe, HF/GitHub-friendly, standard for model releases.
2. **Weights: Apache-2.0 only after written permission** from the
   corresponding author (Prof. Shuicheng Yan, Sea AI Lab) — a short
   email asking to (a) release checkpoint terms, (b) bless derivative
   fine-tunes for redistribution with attribution. **Fallback if no
   reply/denied: CC-BY-NC-4.0 (research/non-commercial) for weights**
   with code staying Apache-2.0, and the HF card stating research-only
   for weights. MIT is also acceptable for code but Apache-2.0 is the
   better default for a model release (explicit patent grant).

Until permission lands: release code + configs + post-processing and link
to the *upstream* HF checkpoint rather than re-hosting it; fine-tuned
weights stay local/private. The model card draft
(`sewformer_v2/model_card.md`) already encodes this posture — update its
front-matter `license:` once permission is resolved.

## 6. Release shape (HF + GitHub)

- GitHub repo: this workspace's `sewformer_v2/` (+ docs) as the v2 repo;
  upstream clone step documented, patch applied by user (no vendored
  upstream code). Tag `v2.0.0` only after Phase 3 gates pass.
- Hugging Face model repo: card from `model_card.md`, weights (post-
  permission), `SHA256SUMS`, config YAMLs, sample input→SVG outputs.
- Release notes: `docs/CHANGELOG.md` — upstream-inherited vs v2-new
  contributions separated line by line (draft ready).

## 7. Gates to Phase 3 (in order)

G1 smoke inference matches upstream output on bundled samples →
G2 baseline subset eval in paper ballpark → G3 post-processing ablation
(raw vs repaired, same checkpoint) → G4 fine-tune smoke (200 steps, VRAM)
→ G5 full fine-tune + selection → G6 real-photo harness + failure atlas →
release. Each gate has a kill/continue criterion in the Phase 3 plan.
