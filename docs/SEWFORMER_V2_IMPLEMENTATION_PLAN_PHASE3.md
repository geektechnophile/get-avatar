# SewFormer v2 — Phase 3: Implementation & Validation Plan (8 GB runbook)

Target machine: **8 GB GPU, i9, 32 GB RAM, 1 TB SSD**. Platform:
Windows or Linux with CUDA — note upstream training path assumes
`torchrun` + NCCL (`train.py` calls `dist.init_process_group(backend='nccl')`);
on Windows use WSL2 Ubuntu for training to avoid NCCL pain. Inference
(`inference.py`) is single-process and OS-agnostic.

**Status legend:** ✅ exists · ⚠️ written, unverified on GPU · ❌ to write
during Phase 3. Nothing in this plan invents measured numbers; every
benchmark cell starts as TBD and is filled by running the step.

---

## 0. Engineering layout (no big-bang rewrite)

```
sewformer/                      # YOUR clone of sail-sg/sewformer @ 281202a
  Sewformer/                    # upstream code (+ patch 0001 applied by you)
    assets/ckpts/               # downloaded checkpoint (gitignored upstream)
    system.json                 # YOU set datasets_path / sim_root / output
sewfactory_data/
  full/                         # HF download (optional, large)
  subset_v1/                    # symlinked/copied folders for fine-tuning
sewformer_v2/                   # this project (new code only)
  sewformer_v2/                 # geometry/postprocess/inference_api (✅)
  configs/                      # inference.yaml ✅ · finetune_8gb.yaml ✅
  patches/0001-baseline-fixes.patch ✅
  scripts/                      # download ✅ · benchmark ⚠️
  tests/                        # 10 CPU tests ✅
docs/                           # Phase 1-4 docs, CHANGELOG
```

Backward compatibility: v2 never edits upstream files in-place in this
repo; fixes ship as a patch you apply to your clone. The patch touches
7 files, ~60 lines, each hunk commented `v2 patch`. Rollback = fresh clone.

## Step 0 — Environment & data (your machine)

```bash
git clone https://github.com/sail-sg/sewformer ../sewformer
cd ../sewformer && git apply ../sewformer_v2/patches/0001-baseline-fixes.patch
# Python 3.10 or 3.11 (NOT 3.12+: upstream still has py<3.12 idioms beyond
# the patched distutils import). Conda env named garment per upstream README,
# or venv + pip. Install torch FIRST (cu121 wheel line for 8 GB cards):
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121
pip install -r ../sewformer_v2/requirements.txt
# wandb NOT required for inference; for training use offline mode (below).
bash ../sewformer_v2/scripts/download_baseline.sh .   # weights + SHA256SUMS
```

Dataset: download full SewFactory only if bandwidth/disk are comfortable
(≈1M images; check size on the HF page), else subset folders via
`--include`. Whatever you take, verify the loader's expected layout
(`data/dataset.py`): `<datasets_path>/<folder>/renders/*.png`,
`<datasets_path>/<folder>/static/…`, `<sim_root>/<folder>/<imgs>`.
Then fill `Sewformer/system.json` (`datasets_path`, `sim_root`, `output`,
`wandb_username: ""`) — shipped values are placeholders.

Build **subset_v1**: pick N garment folders *per template folder* for
fine-tuning (target 50–100k images) and **hold out disjoint folders**
(never overlapping files) as `eval_holdout` for raw-vs-v2 comparisons.
Record folder lists in `subset_v1/manifest.txt` — ablations are only
valid on a frozen split.

## Step 1 — Baseline reproduction (Gate G1/G2) ⚠️→measure

```bash
cd ../sewformer/Sewformer
# CPU-only sanity first (no GPU): post-processing tests
python ../../sewformer_v2/tests/test_postprocess.py   # expect 10 passed
# Upstream inference on bundled samples (3 DeepFashion + synth):
python inference.py -c ../../sewformer_v2/configs/inference.yaml \
    -d assets/data/deepfashion -t deepfashion -o outputs/deepfashion
# v2 API cross-check + cost measurement:
python ../../sewformer_v2/scripts/benchmark_inference.py \
    --upstream-root .. --config ../../sewformer_v2/configs/inference.yaml \
    --checkpoint assets/ckpts/Detr2d-V6-final-dif-ce-focal-schd-agp_checkpoint_37.pth \
    --images assets/data/deepfashion --fp16 --out benchmark_baseline.json
```

**Gate G1 pass criteria:** upstream run produces panel PNGs without error;
v2 `predict()` panels match upstream's for the same image (edge sets equal
up to the documented padding rule — if they diverge, G1 fails: fix
`inference_api.py` slicing before proceeding; do not paper over it).
Record params/latency/peak-VRAM from the benchmark JSON into the table (§5).
These measurements replace the Phase 2 VRAM estimates.

**Gate G2 (subset eval):** run upstream eval on `eval_holdout`:
`python inference.py -c ../../sewformer_v2/configs/inference.yaml -t sewfactory`
(now with `--unseen` parsed, patch 0001) or `train.py -t` with
`inference.yaml` (`pre-trained` set). Compare Panel/Rot/Trans L2,
#Panel/#Edges, stitch P/R/F1 against the paper row (§5). **Pass = same
ballpark** (subset differs from paper test split; expect ±10–20% relative,
not equality). If wildly off (>2× Panel L2), suspect checkpoint/config
mismatch — stop and debug before any post-processing claims.

⚠️ Known fragility: `eval_detr_metrics` computes stitch P/R/F1 through the
criterion's quality path. Our `inference.yaml` sets `return_stitches: true`
and `lepoch: -1` (upstream `test.yaml` had `return_stitches: false`, which
silently skips stitch decoding) — keep them consistent across all rows.

## Step 2 — Post-processing ablation, no retraining (Gate G3) ⚠️→measure

❌ **Work item:** `scripts/eval_postprocess.py` (write after G1 passes;
~150 lines). Interface: loads predictor + holdout loader (reuse upstream
`RealisticDatasetDetrWrapper` test split), for each sample computes
(a) raw metrics via upstream criterion tensors, (b) v2-repaired pattern
metrics: Panel L2 on repaired edges vs GT (same panel ordering), stitch
P/R/F1 for raw-match vs length-aware-match vs harmonised, plus validity
report. Prints one JSON row per configuration. Reuse — don't reimplement —
upstream stitch P/R (`SetCriterionWithOutMatcher.set_precision_recall`).

**Gate G3 pass criteria:** length-aware matching ≥ similarity-only stitch
F1 on holdout (or statistically indistinguishable with better
length-mismatch — then claim only the geometry result); harmonisation
does not degrade Panel L2 by more than its stitch gain (report both;
if Panel L2 degrades >5% relative, ship matching-only repair and say so).

## Step 3 — Fine-tune smoke (Gate G4) ⚠️→measure

```bash
cd ../sewformer/Sewformer   # system.json points at subset_v1
WANDB_MODE=offline torchrun --standalone --nnodes=1 --nproc_per_node=1 \
    train.py -c ../../sewformer_v2/configs/finetune_8gb.yaml
```
First: `dry_run`/tiny subset, 200 steps. Watch: peak VRAM (target <7.5 GB
at batch 8 fp32; if OOM, batch 4 + lr 3e-5), loss components decreasing,
images/s (extrapolate epoch time; if >3 h/epoch, cut subset or epochs —
do not silently shrink the eval). Note upstream quirks found in audit:
`clip_max_norm` config is **dead** (no `clip_grad` anywhere in code);
`trainer.py` `_fit_loop_without_matcher` (~L436) does
`zero_grad → backward → step → scheduler.step` per batch with **no AMP and
no accumulation** — if you want effective batch >8, patch exactly there:
accumulate `loss/accum_steps`, step optimizer+scheduler every K micro-
batches, and add `clip_grad_norm_` at that boundary (also finally wiring
`clip_max_norm`). Keep such a patch as `0002` with the same discipline as
0001 (applies cleanly, compiles, smoke-tested) — do not fold it into 0001.

**Gate G4:** 200-step smoke stable, VRAM/throughput measured, ~1 epoch ETA
≤3 h. Else adjust per above before committing to a full run.

## Step 4 — Fine-tune & selection (Gate G5)

Full run per `finetune_8gb.yaml` (6 epochs, subset_v1 train folders;
validation folders for checkpoint selection by Panel L2 — upstream saves
best-valid via wandb experiment tracking; with `WANDB_MODE=offline`
checkpoints land locally, verify the saved artifact path in the G4 smoke
before the long run). Then re-run Steps 1–2 evals for the fine-tuned
checkpoint: raw and +post-processing. **Gate G5:** fine-tuned > baseline
on holdout Panel L2 *or* stitch F1 beyond noise (report per-metric, don't
cherry-pick); else ship baseline+F2 with the negative result documented.

Real-photo harness (F4) runs here: fixed photo folder → validity reports
+ failure atlas counts for {baseline, baseline+post, finetuned,
finetuned+post}. Human rating optional, secondary.

## Step 5 — Optional stretch (only post-G5)

S1 DINOv2-heads / S3 agentic best-of-N TTA / S4 ONNX — per Phase 2 §4.
Each re-enters at Step 2's ablation table; no stretch item ships without
a table row.

## 5. Ablation & benchmark table (fill by measurement)

Paper row = upstream authors' SewFactory test results (Liu et al. 2023,
Table 2) — reference only, different split/hardware. All v2 rows: same
frozen `eval_holdout`, same metric code path.

| Configuration | Panel L2 ↓ | Rot L2 ↓ | Trans L2 ↓ | #Panel ↑ | #Edges ↑ | Stitch P/R/F1 ↑ | Latency ms ↓ | Peak VRAM GB ↓ |
|---|---|---|---|---|---|---|---|---|
| SewFormer (paper, 8×A100) | 3.57 | 0.0205 | 0.693 | 88.7% | 97.5% | 96.1/95.4/95.7% | — | — |
| Released ckpt, measured (G2) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |
| + v2 post-process (G3) | TBD | TBD | TBD | TBD | TBD | TBD | +CPU ms TBD | — |
| + v2 fine-tune raw (G5) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |
| + fine-tune + post (G5) | TBD | TBD | TBD | TBD | TBD | TBD | TBD | TBD |

Qualitative failure cases per row: ≥6 holdout + ≥6 real-photo examples in
the failure atlas (taxonomy in Phase 2 F4), raw-vs-repaired side-by-side.

## 6. Tests & definition of done

- CPU: `tests/test_postprocess.py` (10 tests ✅ — run in CI/locally anytime).
- GPU smoke (G1): upstream vs v2 API panel equality on bundled samples.
- Metric pinning: stitch P/R/F1 unit test vs brute-force on fixtures (Q4).
- Release done = G1–G5 rows filled, failure atlas attached, LICENSE/NOTICE
  consistent with permission outcome (Phase 2 §5), HF card + GitHub release
  notes from `docs/CHANGELOG.md`, upstream citation present everywhere.
