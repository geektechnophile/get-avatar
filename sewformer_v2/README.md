# SewFormer v2 (unofficial derivative)

Fine-tune-ready, geometry-consistent upgrade of
[SewFormer](https://github.com/sail-sg/sewformer) (Liu et al., SIGGRAPH
Asia 2023) sized for a **single 8 GB GPU**: verified bug-fix patch for the
upstream release, a CPU post-processing package that enforces loop closure
+ stitch-length equality, a clean inference API, and an 8 GB fine-tune
config. See `../docs/SEWFORMER_V2_ROADMAP_PHASE2.md` for the full plan and
`NOTICE.md` for attribution / licensing status (upstream ships no LICENSE).

## Layout

```
sewformer_v2/
  sewformer_v2/            # importable package (numpy-only core)
    geometry.py            #   edges [dx,dy,cs0,cs1]: vertices, loop closure, area, self-intersections
    postprocess.py         #   tensor->pattern decode, stitch matching, harmonisation, validity scoring
    inference_api.py       #   SewFormerPredictor (torch; needs patched upstream clone)
  configs/
    inference.yaml         #   eval/inference on 8 GB (stitches ON, 384px)
    finetune_8gb.yaml      #   subset fine-tune from released checkpoint
  patches/
    0001-baseline-fixes.patch   # verified vs upstream commit 281202a
  scripts/
    download_baseline.sh   #   weights (+dataset) from HF + checksums
    benchmark_inference.py #   params / latency / peak VRAM
  tests/test_postprocess.py     # 10 CPU unit tests (numpy only)
  model_card.md            #   Hugging Face model-card draft
  LICENSE / NOTICE.md
```

## Quickstart (target machine, 8 GB GPU)

```bash
# 0. Post-processing tests (no GPU/torch needed)
pip install numpy scipy
python tests/test_postprocess.py        # expect: All 10 tests passed.

# 1. Upstream clone + v2 patch (fixes pdb breakpoint, --unseen flag,
#    backbone pretraining switch, sklearn optionality, img_size)
git clone https://github.com/sail-sg/sewformer ../sewformer
cd ../sewformer && git apply ../../sewformer_v2/patches/0001-baseline-fixes.patch

# 2. Environment: Python 3.10/3.11 + torch for your CUDA, then deps
pip install -r ../sewformer_v2/requirements.txt

# 3. Weights (confirm filename on the HF page first)
bash ../sewformer_v2/scripts/download_baseline.sh .

# 4. Smoke inference (bundled sample photos) + benchmark
cd Sewformer
python inference.py -c ../sewformer_v2/configs/inference.yaml \
    -d assets/data/deepfashion -t deepfashion -o outputs/deepfashion
python ../sewformer_v2/scripts/benchmark_inference.py \
    --upstream-root .. --config ../sewformer_v2/configs/inference.yaml \
    --checkpoint assets/ckpts/Detr2d-V6-final-dif-ce-focal-schd-agp_checkpoint_37.pth \
    --images assets/data/deepfashion --fp16
```

Fine-tuning (subset): download a SewFactory subset, point
`Sewformer/system.json` at it, then
`WANDB_MODE=offline torchrun --standalone --nnodes=1 --nproc_per_node=1 train.py -c ../sewformer_v2/configs/finetune_8gb.yaml`.
Full step-by-step: `../docs/SEWFORMER_V2_IMPLEMENTATION_PLAN_PHASE3.md`.

## Status (honest)

- ✅ Post-processing/geometry: unit-tested on CPU in the audit sandbox.
- ✅ Patch `0001`: applies cleanly to pristine upstream; files compile.
- ⚠️ `inference_api.py` / fine-tune config: written against audited
  upstream code, **not yet executed** (no GPU/torch in the audit sandbox).
  First GPU smoke run is Phase 3 step 1 — compare against upstream
  `inference.py` output before trusting API numbers.
- ❌ No v2 measurements yet: all benchmark cells are TBD until the 8 GB
  runs happen. Paper numbers in docs are labelled as upstream results.

## Citation

Please cite the original paper (see `model_card.md`) and credit Sea AI Lab.
