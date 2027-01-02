# Machine Profile — Development / Test / Deployment Target

Recorded 2026-12-31. This is the sole hardware target for model
development, testing, and deployment sizing. The paper's 8×A100
(B=512) recipe in `Sewformer/configs/train.yaml` is reference-only.

## Hardware

| Component | Detail |
|---|---|
| GPU | NVIDIA GeForce RTX 4070 Laptop GPU, 8188 MiB (per `nvidia-smi`) |
| VRAM budget | 8 GB total; keep training peak ≲ 7,800 MB |
| RAM | 32 GB |
| CPU | Intel i9 |
| Internal storage | 1 TB SSD (code, checkpoints, logs) |
| External storage | Datasets on external SSD, `D:\hf-dataset` (Windows) |

## Software environment (WSL2, `garment` conda env)

- Miniconda at `~/miniconda3`; activate with
  `source ~/miniconda3/etc/profile.d/conda.sh && conda activate garment`
  (env defined by `Sewformer/environment.yaml`, python 3.10).
- Torch must be the CUDA build. If `torch.cuda.is_available()` is False
  with "Torch not compiled with CUDA enabled", reinstall:
  `pip install --force-reinstall torch==2.4.1 torchvision==0.19.1 torchaudio==2.4.1 --index-url https://download.pytorch.org/whl/cu121`
  and verify `2.4.1+cu121 / 12.1 / True / RTX 4070 Laptop GPU`.
- Use `python3` (bare `python` is not on PATH in this WSL shell).

## Dataset location (external SSD)

Downloaded from HF `liulj/sewfactory` as split tarballs
(`sewfactory.tar.gz.aa-af` ≈188 GB + `simimages.tar.gz.aa-ac` ≈103 GB),
stream-extracted on Windows (no reassembled copies):

```
D:\hf-dataset\sewfactory.tar.gz.*        (parts, keep until verified)
D:\hf-dataset\simimages.tar.gz.*         (parts)
D:\hf-dataset\sewfactory_data\sewfactory\<garment>\{renders\,static\}
D:\hf-dataset\simimages_data\simimages\<garment>\*.png
```

WSL paths: `/mnt/d/hf-dataset/sewfactory_data/sewfactory` (datasets_path)
and `/mnt/d/hf-dataset/simimages_data/simimages` (sim_root). These match
`GarmentDetrDataset` expectations: per garment folder, `renders/` +
`static/{spec_config.json, static__body_info.json, …}`, images resolved
as `sim_root/<folder>/<render>.png`. WSL `/mnt/d` (9p) reads are slower
than native files — expect I/O-bound full epochs; the i9 + 32 GB RAM
cover loader workers and caching of smoke-test batches, not the full
~290 GB corpus.

Smoke / training commands:

```bash
cd ~/ai-space/workstation/Sewformer
python3 tools/gpu_smoke.py --synthetic-only
python3 tools/gpu_smoke.py --overfit-only --steps 200 \
  --datasets-path /mnt/d/hf-dataset/sewfactory_data/sewfactory \
  --sim-root /mnt/d/hf-dataset/simimages_data/simimages
python3 ../tools/dry_run_startup.py              # startup dry-run (stdlib-only, ~10s): imports/paths/split/scheduler/offline guards
python3 train.py -c configs/train_1gpu_8gb.yaml   # full scaled run
```

## Sizing decisions that follow from this profile

- **Training:** `configs/train_1gpu_8gb.yaml` only — micro-batch 4 ×
  `grad_accum_steps` 16 = B64, AMP fp16 + GradScaler, sqrt-scaled
  AdamW lr 3.5e-5 / backbone 3.5e-6, warmup 1 epoch in *optimizer*
  steps (`ceil(micro_batches/16)`).
- **Testing gates:** synthetic batch-1 peak VRAM 734 MB (measured);
  overfit batch-4 PASS 2026-12-30 — measured peak 2428 MB (gate was
  ≲7,800 MB), all five losses decreasing, healthy finite
  `q_panel/q_pose` grad norms at `scale=32`.
- **Deployment:** inference batch-1 at 384² fits in a fraction of
  8 GB; checkpoints live on the internal SSD; external SSD is a data
  store only. Any ONNX/TensorRT/fp16 inference optimization is sized
  for this GPU, not the paper's A100s.

## Stage tracker (paper feature plan)

| Stage | Feature (paper §) | Gate |
|---|---|---|
| 0 | Prerequisites, data, machine profile (§3, §5.1) | dataset layout verified; synthetic PASS |
| 1 | ResNet-50 + encoder tokens (§4.1.1) | grads reach backbone |
| 2 | Two-level panel→edge decoding (§4.1.2) | panel/pose/edge query grads nonzero |
| 3 | RT + Bézier edge heads (§4.1.2) | output shapes correct |
| 4 | Eq. (2) losses: shape/loop/RT/stitch/SMPL (§4.2) | overfit: 5 terms decrease |
| 5 | Stitch decode + garment grouping (§4.1.3) | stitch P/R/F1 on validation |
| 6 | Training recipe 384²/AdamW/AMP/accum (§5.1) | full 1-GPU run logs; VRAM ≤ ~7.8 GB — **overfit gate PASS 2026-12-30** (below); full-run gate pending |
| 7 | Inference export + reproduction (§5.4) | pattern JSON + `sim_qa` clean |
| 8 | Table 2 evaluation + baselines (§5.2, §5.5) | metrics in paper ranges |
| 9 | Ablations (§5.3) | 4 ablation configs run unchanged |
| 10 | Texture synthesis + user study (§3.2, §5.6) | externally gated (DensePose/textiles/subjects) |

## Stage verification log (2026-12-31, sandbox pass)

Sandbox execution limits: no GPU/torch in CI sandbox, dataset lives on
the target machine's external SSD. "Verified" = code present + pure
tests + compile; "GPU gate" = must run on the RTX 4070 target.

| Stage | Sandbox verification | GPU / external gate |
|---|---|---|
| 1 Backbone/encoder | `backbone_pretrained` wired (`models/backbone.py`, train.yaml) | synthetic PASS on target (grads reach backbone) |
| 2 Two-level decoding | `edge_query_fusion: sum` + `edge_proj` (garment_detr_2d.py:64-65,115) | synthetic PASS (panel/pose/edge grads nonzero) |
| 3 RT/Bézier heads | output shapes via smoke tests | overfit log shape/loss sanity |
| 4 Eq. (2) losses | fp32 wrapper, `triu offset 1`, B(0.5) — verify_audit_patches 28/28 | overfit: L_shape/L_loop/L_RT/L_stitch/L_SMPL all decrease |
| 5 Stitch decode/grouping | single `greedy_stitch_decode` shared by dataset + criterion; pure tests 32/32 | validation stitch F1 |
| 6 Training recipe | configs assert B=512 paper / B=64 1-GPU (lr 3.5e-5, accum 16, AMP fp16); scheduler counts optimizer steps | **overfit PASS on RTX 4070 Laptop (2026-12-30)**: 200 steps on one real batch of 4 — `first10_mean=674.8 → last10_mean=160.3`, `L_RT 70.1→6.2`, `L_shape 42.2→8.4` (step 199), `L_SMPL≈0.076`, scaler `scale=32` held with `nonfinite_grad_steps=0`, peak VRAM 2428.2 MB, scan 13,707 folders / 657,841 datapoints in 315.2s. Full-run VRAM ≲7,800 MB gate still pending. **Trainer smoke PASS**: real run reached training steps (batch 499+, loss 1157→624, wandb run `20270101_133517`) after collate fix — startup scan 239s + grouping 42s (OS cache warm); epoch ETA measurement pending (trainer print now emits elapsed/eta). **bf16 overfit PASS**: loss 1056.9→208.4 (first10 657.7 → last10 216.7), `scale=1` (scaler disabled), `nonfinite_grad_steps=0`, peak 2440.3 MB. Synthetic throughput (bf16, 384²): B4 median 940.7ms/step (2433 MB), B16 median 1568.9ms/step (7739 MB — too close to 8 GB for training), B8 median 303.5ms/step (4205 MB) → recipe switched to batch 8 × accum 8 (effective 64, schedule unchanged) vs real fp16 ~2060ms/batch incl. data+GT loss → roughly half compute / half data+loss. Resume-contract bug found+fixed post-Milestone-1: GradualWarmupScheduler after_scheduler stale-optimizer binding froze LR on post-warmup resume (`f70ba50`) |
| 7 Inference/export | `--unseen` + `--no-wandb` defined (inference.py:40-41); render/reproduce tools tested | export + sim_qa on target predictions |
| 8 Table 2 metrics | PanelVertsL2/UniversalL2/numbers accuracy + direct P/R/F1 (pure-tested) | validation vs Table 2 ranges; baselines in own envs |
| 9 Ablations | 4 configs parse; one_level/plain-shape switches verified | each ablation trains unchanged |
| 10 Texture/study | texture_synthesis compiles; diffusers UNet2DModel path present | DensePose + licensed textiles + human subjects |

Test suite: `tests/test_paper_parity_pure.py` 32/32, `tests/verify_audit_patches.py`
54/54, repo-wide `py_compile` clean. Stage 6 overfit gate PASSED on the target
machine 2026-12-30 (see Stage 6 row above; scaler init_scale comes from config
`amp_init_scale: 32.0` — the 65536 default overflowed fp16 at loss ~1100).
Milestone 1 implemented (throughput/bf16/resume): full-state periodic
checkpoints (model/optimizer/scheduler/GradScaler-fp16-only/RNG, atomic;
resume via `NN.pre-trained` restores RNG + counters without resetting AdamW
moments or restarting LR warmup; exact-continuity unit test
`tests/test_resume_continuity.py`), scheduler startup prints
N_train/len(train_loader)/grad_accum/total_opt_steps, AMP switched to
bfloat16 (GradScaler gated off — re-gate with the gpu_smoke overfit plus
`--benchmark` before the long run), configurable DataLoader knobs
(num_workers=4/pin_memory/persistent_workers/prefetch_factor=2 in the
1-GPU config; custom collate unchanged). Next target-machine gate: full 1-GPU training run
(`train.py -c configs/train_1gpu_8gb.yaml --no-wandb`, after setting the two
paths in `Sewformer/system.json`), then Stage 7 inference export.
