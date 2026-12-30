"""Measure SewFormer inference cost on the local machine (latency/VRAM/params).

Run on the 8 GB target machine after a successful smoke inference:

    python scripts/benchmark_inference.py \
        --upstream-root ../sewformer \
        --config configs/inference.yaml \
        --checkpoint ../sewformer/Sewformer/assets/ckpts/Detr2d-V6-final-dif-ce-focal-schd-agp_checkpoint_37.pth \
        --images ../sewformer/Sewformer/assets/data/deepfashion \
        --runs 30 --out benchmark_8gb.json

Reports parameter count, per-image latency (mean/median, batch 1), and peak
CUDA memory. Works on CPU too (latency only, much slower).
"""

import argparse
import json
import os
import statistics
import sys
import time


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--upstream-root", required=True, help="patched sail-sg/sewformer clone root")
    ap.add_argument("--config", required=True)
    ap.add_argument("--checkpoint", required=True)
    ap.add_argument("--images", required=True, help="folder with .jpg/.png images")
    ap.add_argument("--runs", type=int, default=30)
    ap.add_argument("--warmup", type=int, default=3)
    ap.add_argument("--fp16", action="store_true", help="use fp16 autocast on CUDA")
    ap.add_argument("--out", default="")
    args = ap.parse_args()

    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
    import torch  # noqa: E402

    from sewformer_v2.inference_api import SewFormerPredictor  # noqa: E402

    predictor = SewFormerPredictor(
        upstream_root=args.upstream_root,
        config_path=args.config,
        checkpoint_path=args.checkpoint,
        fp16=args.fp16,
    )
    device = predictor.device
    n_params = sum(p.numel() for p in predictor.model.parameters())

    img_files = sorted(
        f for f in os.listdir(args.images)
        if f.lower().endswith((".jpg", ".jpeg", ".png"))
    )
    if not img_files:
        raise SystemExit(f"no images found in {args.images}")
    img = os.path.join(args.images, img_files[0])

    if device.startswith("cuda"):
        torch.cuda.reset_peak_memory_stats()

    times = []
    for i in range(args.warmup + args.runs):
        t0 = time.perf_counter()
        raw = predictor.predict_raw(img)
        if device.startswith("cuda"):
            torch.cuda.synchronize()
        dt = (time.perf_counter() - t0) * 1000.0
        if i >= args.warmup:
            times.append(dt)

    result = {
        "device": device,
        "fp16": predictor.fp16,
        "n_params": n_params,
        "n_params_M": round(n_params / 1e6, 2),
        "image": img,
        "runs": len(times),
        "latency_ms_mean": round(statistics.mean(times), 2),
        "latency_ms_median": round(statistics.median(times), 2),
        "latency_ms_min": round(min(times), 2),
        "peak_vram_MB": (
            round(torch.cuda.max_memory_allocated() / 1e6, 1) if device.startswith("cuda") else None
        ),
        "output_shapes": {k: list(v.shape) for k, v in raw.items()},
    }
    print(json.dumps(result, indent=2))
    if args.out:
        with open(args.out, "w") as f:
            json.dump(result, f, indent=2)
        print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
