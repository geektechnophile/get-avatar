"""8 GB GPU smoke checks (run on the training machine, NOT in CI sandboxes).

1. Synthetic 1-batch forward+backward: asserts loss/grads are finite
   (no NaN/Inf) and that gradients reach the panel queries, pose/SMPL
   joint queries, edge queries (2nd-level decoder) and the backbone.
2. 200-step overfit on ONE real batch of 4 samples: logs L_shape
   (pattern_loss), L_loop, L_RT (rotation+translation), L_stitch
   (stitch_ce_loss, Eq.(2)-weighted), L_SMPL, grad_norm and peak VRAM
   (torch.cuda.max_memory_allocated()). Asserts the loss decreases.

Usage (from the Sewformer/ directory, paths in system.json edited first
for the real-data mode):

    python tools/gpu_smoke.py                       # both checks (GPU)
    python tools/gpu_smoke.py --synthetic-only
    python tools/gpu_smoke.py --overfit-only --steps 200
    python tools/gpu_smoke.py --datasets-path /data/sewfactory \
        --sim-root /data/sim2real --overfit-only

The training loop mirrors trainer.py AMP accounting: GradScaler enabled
only for fp16, clip AFTER scaler.unscale_, zero_grad(set_to_none=True).
"""
import argparse
import json
import contextlib
import os
import time
import sys

import torch
import yaml

# train.py-style sys.path setup (run from anywhere; cwd switched to Sewformer/
# so config-relative paths like ./assets/data_configs/... resolve as in train.py)
_THIS = os.path.dirname(os.path.abspath(__file__))
SEW_ROOT = os.path.dirname(_THIS)
_REPO_ROOT = os.path.dirname(SEW_ROOT)
sys.path.insert(0, os.path.join(_REPO_ROOT, "SewFactory", "packages"))
sys.path.insert(0, SEW_ROOT)
os.chdir(SEW_ROOT)

import models  # noqa: E402



def _cfg_init_scale(cfg):
    try:
        return float(cfg["trainer"].get("amp_init_scale", 32.0))
    except Exception:
        return 32.0


def _make_scaler(device, enabled, init_scale=32.0):
    """GradScaler factory mirroring trainer.py (fp16-only enablement is
    decided by the caller); CPU GradScaler takes device positionally.
    init_scale defaults to 32, not PyTorch's 65536: the real first-step
    loss (~1100) overflows fp16 scaled activation grads at any larger
    scale (65536 wastes 10 steps halving to 64; 64 still spiked on 1/200
    steps and backed off to 32 — RTX 4070 overfit logs)."""
    if device.type == "cuda":
        try:
            return torch.amp.GradScaler(device_type="cuda", init_scale=init_scale, enabled=enabled)
        except (AttributeError, TypeError):
            return torch.GradScaler(init_scale=init_scale, enabled=enabled)
    try:
        return torch.amp.GradScaler(device.type, init_scale=init_scale, enabled=enabled)
    except (AttributeError, TypeError):
        return torch.GradScaler(init_scale=init_scale, enabled=enabled)

def _peak_mb(device):
    return torch.cuda.max_memory_allocated(device) / (1024.0 * 1024.0) if device.type == "cuda" else float("nan")


def _query_grad_norms(model):
    """(panel-query, pose/SMPL-query) grad norms from the shared query embedding."""
    g = model.panel_joints_query_embed.weight.grad
    if g is None:
        return float("nan"), float("nan")
    n = model.num_panel_queries
    return float(g[:n].detach().float().norm()), float(g[n:].detach().float().norm())


def _finite(name, tensor):
    ok = bool(torch.is_tensor(tensor) and torch.isfinite(tensor).all().item())
    print("  {} finite={} value={}".format(name, ok, float(tensor.detach().float().mean()) if torch.is_tensor(tensor) else tensor))
    return ok


def _grad_norm(param):
    if param.grad is None:
        return 0.0
    return float(param.grad.detach().float().norm().item())


def synthetic_check(model, criterion, device, cfg):
    print("== [1/2] synthetic 1-batch forward+backward ==")
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats(device)
    model.train()
    img_size = int(cfg["dataset"].get("img_size", 384) or 384)
    img_size = 384 if img_size > 512 else img_size
    x = torch.rand(1, 3, img_size, img_size, device=device)
    amp_dtype = torch.float16 if str(cfg["trainer"].get("amp_dtype", "float16")).lower() in ("float16", "fp16") else torch.bfloat16
    use_amp = device.type == "cuda" and bool(cfg["trainer"].get("amp", True))
    ctx = torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=use_amp) \
        if device.type in ("cuda", "cpu") else contextlib.nullcontext()
    with ctx:
        out = model(x, return_stitches=False)
        loss = (out["outlines"].float() ** 2).mean() \
            + (out["rotations"].float() ** 2).mean() \
            + (out["translations"].float() ** 2).mean() \
            + (out["smpl_joints"].float() ** 2).mean() \
            + (out["edge_cls"].float() ** 2).mean() \
            + (out["edge_similarity"].float() ** 2).mean()
    all_ok = _finite("synthetic loss", loss)
    scaler = _make_scaler(device, bool(use_amp and amp_dtype == torch.float16), init_scale=_cfg_init_scale(cfg))
    scaler.scale(loss).backward()
    # Report UNSCALED grad norms: with fp16 GradScaler the raw .grad buffers
    # carry the dynamic loss scale (initially 65536), which inflates norms
    # by that factor vs the CPU/disabled-scaler path. A dummy lr=0 optimizer
    # exists only so scaler.unscale_ has param groups to unscale.
    _dummy_opt = torch.optim.SGD(model.parameters(), lr=0.0)
    print("  gradscaler scale={:.1f} (norms below are unscaled)".format(float(scaler.get_scale())))
    scaler.unscale_(_dummy_opt)
    del _dummy_opt

    n_panel_q = model.num_panel_queries
    q_grad = model.panel_joints_query_embed.weight.grad
    checks = {
        "panel queries (rows <{})".format(n_panel_q):
            float(q_grad[:n_panel_q].detach().float().norm()) if q_grad is not None else 0.0,
        "pose/SMPL queries (rows >={})".format(n_panel_q):
            float(q_grad[n_panel_q:].detach().float().norm()) if q_grad is not None else 0.0,
        "edge queries (edge_query_mlp)":
            sum(_grad_norm(p) for n, p in model.named_parameters() if n.startswith("edge_query_mlp")),
        "edge queries (2nd-level decoder)":
            sum(_grad_norm(p) for n, p in model.named_parameters() if n.startswith("edge_trans_decoder")),
        "backbone":
            sum(_grad_norm(p) for n, p in model.named_parameters() if n.startswith("backbone.")),
    }
    nan_grads = [n for n, p in model.named_parameters() if p.grad is not None and not torch.isfinite(p.grad).all().item()]
    for k, v in checks.items():
        print("  grad_norm {:38s} = {:.6g}  nonzero={}".format(k, v, v > 0))
        all_ok = all_ok and v > 0
    print("  params with non-finite grads: {}".format(nan_grads or "none"))
    all_ok = all_ok and not nan_grads
    for p in model.parameters():
        p.grad = None
    _qp, _qs = checks["panel queries (rows <{})".format(n_panel_q)], checks["pose/SMPL queries (rows >={})".format(n_panel_q)]
    if min(_qp, _qs) < 1e-3:
        print("  WARN query grad norm < 1e-3 in this SYNTHETIC objective (panel={:.3g} pose={:.3g}); "
              "the synthetic sum-of-squares loss dilutes query grads -- judge vanishing on the "
              "overfit run\'s q_panel/q_pose with the real criterion loss".format(_qp, _qs))
    print("  peak_vram_mb={:.1f}".format(_peak_mb(device)))
    print("SYNTHETIC:", "PASS" if all_ok else "FAIL")
    return all_ok


def _suggest_dataset_roots(limit=8):
    """Scan likely locations for a GarmentDetrDataset-compatible root:
    a directory whose immediate subfolders contain renders/, or
    static/spec_config.json, or spec_config.json directly."""
    roots = []
    for cand in (os.path.dirname(_REPO_ROOT), _REPO_ROOT, os.path.expanduser("~/ai-space"),
                 os.path.dirname(SEW_ROOT), os.getcwd(),
                 "/mnt/d/hf-dataset", "/mnt/d"):  # WSL: dataset processed on Windows D: drive
        if cand and os.path.isdir(cand) and cand not in roots:
            roots.append(cand)
    # also scan immediate subdirectories as roots (tarball top-level folder)
    _extra = []
    for _r in roots:
        try:
            for _n in sorted(os.listdir(_r))[:50]:
                _sub = os.path.join(_r, _n)
                if os.path.isdir(_sub):
                    _extra.append(_sub)
        except OSError:
            pass
    roots = roots + [r for r in _extra if r not in roots]
    hits = []
    for root in roots:
        try:
            entries = sorted(os.listdir(root))[:300]
        except OSError:
            continue
        for name in entries:
            sub = os.path.join(root, name)
            if not os.path.isdir(sub):
                continue
            for marker in (os.path.join(sub, "renders"),
                           os.path.join(sub, "static", "spec_config.json"),
                           os.path.join(sub, "spec_config.json")):
                if os.path.exists(marker):
                    hits.append((root, name, marker))
                    break
        # the root itself may be a single-garment GT folder
        if os.path.exists(os.path.join(root, "spec_config.json")):
            hits.append((os.path.dirname(root), os.path.basename(root), os.path.join(root, "spec_config.json")))
    return hits[:limit]


def overfit_check(cfg, device, steps, batch_n, datasets_path, sim_root):
    print("== [2/2] {}-step overfit on one real batch of {} ==".format(steps, batch_n))
    import data as data_pkg
    from data.wrapper import collate_fn

    system = json.load(open(os.path.join(SEW_ROOT, "system.json")))
    datasets_path = datasets_path or system.get("datasets_path", "")
    sim_root = sim_root or system.get("sim_root", "")
    if "path to" in datasets_path or not os.path.isdir(datasets_path):
        print("OVERFIT: FAIL-setup -- datasets_path {!r} is not a real directory; "
              "edit Sewformer/system.json or pass --datasets-path/--sim-root".format(datasets_path))
        print("  scanned for SewFactory-style roots (subfolder with renders/ or spec_config.json):")
        _hits = _suggest_dataset_roots()
        if _hits:
            for _root, _name, _marker in _hits:
                print("    candidate root: {} (via {}/{})".format(_root, _name, os.path.basename(_marker)))
            print("  -> try: --datasets-path <candidate root> --sim-root <sim2real root with <folder>/<img>.png>")
        else:
            print("    none found under {} -- dataset not downloaded/generated yet; "
                  "see ../tools/resolve_datasets.py plan for dataset sources".format(
                      ", ".join(sorted({os.path.dirname(_REPO_ROOT), _REPO_ROOT, os.path.expanduser("~/ai-space")}))))
        return False

    ds_cfg = dict(cfg["dataset"])
    dataset = data_pkg.GarmentDetrDataset(datasets_path, sim_root, ds_cfg,
                                          gt_caching=True, feature_caching=False)
    dataset.standardize()  # config carries standardize stats
    dataset.set_training(True)
    if len(dataset) < batch_n:
        print("OVERFIT: FAIL-setup -- dataset has {} samples, need >= {}".format(len(dataset), batch_n))
        return False
    samples = [dataset[i] for i in range(batch_n)]
    batch = collate_fn(samples)
    images = batch["image"].to(device)
    gt = batch["ground_truth"]
    print("  real batch images {} gt keys {}".format(tuple(images.shape), sorted(gt.keys())))

    model, criterion = models.build_model(cfg)
    model.to(device)
    criterion.to(device)
    model.train()
    criterion.train()

    tcfg = cfg["trainer"]
    backbone_params = list(model.backbone.parameters())
    backbone_ids = {id(p) for p in backbone_params}
    other_params = [p for p in model.parameters() if id(p) not in backbone_ids]
    optimizer = torch.optim.AdamW([
        {"params": other_params, "lr": float(tcfg["lr"]), "weight_decay": float(tcfg.get("weight_decay", 1e-4))},
        {"params": backbone_params, "lr": float(tcfg.get("lr_backbone", 0.0)), "weight_decay": float(tcfg.get("weight_decay", 1e-4))},
    ])
    print("  param groups: lr={} lr_backbone={}".format(float(tcfg["lr"]), float(tcfg.get("lr_backbone", 0.0))))

    amp_dtype = torch.float16 if str(tcfg.get("amp_dtype", "float16")).lower() in ("float16", "fp16") else torch.bfloat16
    use_amp = device.type == "cuda" and bool(tcfg.get("amp", True))
    scaler = _make_scaler(device, bool(use_amp and amp_dtype == torch.float16), init_scale=_cfg_init_scale(cfg))
    clip = float(tcfg.get("clip_max_norm", 0.0) or 0.0)
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats(device)

    def _vram_mb():
        return torch.cuda.max_memory_allocated(device) / (1024.0 * 1024.0) if device.type == "cuda" else float("nan")

    history = []
    _nonfinite_grad_steps = []
    for step in range(steps):
        optimizer.zero_grad(set_to_none=True)
        ctx = torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=use_amp) \
            if device.type in ("cuda", "cpu") else contextlib.nullcontext()
        with ctx:
            outputs = model(images, gt_stitches=gt["masked_stitches"],
                            gt_edge_mask=gt["stitch_edge_mask"], return_stitches=True)
            loss, loss_dict = criterion(outputs, gt, epoch=0)
        if not torch.isfinite(loss).all().item():
            print("  step {} NON-FINITE loss {}".format(step, float(loss)))
            return False
        scaler.scale(loss).backward()
        scaler.unscale_(optimizer)  # true (unscaled) grad norms; also required before clip
        _q_panel, _q_pose = _query_grad_norms(model)
        _grads_finite = all(p.grad is None or bool(torch.isfinite(p.grad).all().item())
                            for p in model.parameters())
        if not _grads_finite:
            _nonfinite_grad_steps.append(step)
            print("  step {} NON-FINITE GRADS (scaler will skip this step)".format(step), flush=True)
        if clip > 0:
            grad_norm = float(torch.nn.utils.clip_grad_norm_(model.parameters(), clip).item())
        else:
            grad_norm = float("inf")
        scaler.step(optimizer)
        scaler.update()
        vals = {
            "L_total": float(loss.detach().float()),
            "L_shape": float(loss_dict.get("pattern_loss", torch.tensor(float("nan")))),
            "L_loop": float(loss_dict.get("loop_loss", torch.tensor(float("nan")))),
            "L_RT": float(loss_dict.get("rotation_loss", 0.0)) + float(loss_dict.get("translation_loss", 0.0)),
            "L_stitch": float(loss_dict.get("stitch_ce_loss", torch.tensor(float("nan")))),
            "L_SMPL": float(loss_dict.get("smpl_joint_loss", torch.tensor(float("nan")))),
            "grad_norm": grad_norm,
            "q_panel_grad": _q_panel,
            "q_pose_grad": _q_pose,
            "peak_vram_mb": _vram_mb(),
        }
        history.append(vals)
        if step in (0, 1, 2, steps // 2, steps - 1) or (step + 1) % 25 == 0:
            print("  step {:4d} L_total={:.4f} L_shape={:.4f} L_loop={:.4f} L_RT={:.4f} "
                  "L_stitch={:.4f} L_SMPL={:.4f} grad_norm={:.4f} q_panel={:.3g} q_pose={:.3g} scale={:.0f} peak_vram_mb={:.1f}".format(
                      step, vals["L_total"], vals["L_shape"], vals["L_loop"], vals["L_RT"],
                      vals["L_stitch"], vals["L_SMPL"], vals["grad_norm"], vals["q_panel_grad"],
                      vals["q_pose_grad"], float(scaler.get_scale()), vals["peak_vram_mb"]))
    first = sum(h["L_total"] for h in history[:10]) / min(10, len(history))
    last = sum(h["L_total"] for h in history[-10:]) / min(10, len(history))
    print("  first10_mean={:.4f} last10_mean={:.4f} peak_vram_mb={:.1f}".format(first, last, _vram_mb()))
    # Rare non-finite steps are normal GradScaler behavior: on a grad-norm
    # spike the scaler skips one step, halves its scale, and recovers —
    # that is what it is FOR. Fail only on persistent overflow (broken
    # training), not on <=1% (min 2) backoffs with a healthy loss curve.
    _allowed_nonfinite = max(2, int(0.01 * steps))
    print("  nonfinite_grad_steps={} {} (allowed <={} rare scaler backoffs)".format(
        len(_nonfinite_grad_steps), _nonfinite_grad_steps[:10], _allowed_nonfinite))
    ok = (last < first) and len(_nonfinite_grad_steps) <= _allowed_nonfinite
    if ok:
        print("OVERFIT: PASS")
    elif _nonfinite_grad_steps:
        print("OVERFIT: FAIL (non-finite grads on {} steps, allowed {})".format(
            len(_nonfinite_grad_steps), _allowed_nonfinite))
    else:
        print("OVERFIT: FAIL (loss did not decrease)")
    return ok


def benchmark_check(model, device, cfg, steps, batch_n):
    """Throughput of synthetic-objective fwd/bwd (no data loading, no GT loss).

    Median ms/step over `steps` steps (1 warmup step first, excluded from
    timing) at the config batch size / AMP dtype. Use --steps 50 for a
    stable read; compare float16 vs bfloat16 by flipping amp_dtype."""
    print("== benchmark: synthetic fwd/bwd throughput ==")
    if device.type == "cuda":
        torch.cuda.reset_peak_memory_stats(device)
    model.train()
    img_size = int(cfg["dataset"].get("img_size", 384) or 384)
    img_size = 384 if img_size > 512 else img_size
    amp_dtype = torch.float16 if str(cfg["trainer"].get("amp_dtype", "float16")).lower() in ("float16", "fp16") else torch.bfloat16
    use_amp = device.type == "cuda" and bool(cfg["trainer"].get("amp", True))
    scaler = _make_scaler(device, bool(use_amp and amp_dtype == torch.float16), init_scale=_cfg_init_scale(cfg))
    opt = torch.optim.AdamW(model.parameters(), lr=1e-4)
    x = torch.rand(batch_n, 3, img_size, img_size, device=device)
    ctx = torch.autocast(device_type=device.type, dtype=amp_dtype, enabled=use_amp) \
        if device.type in ("cuda", "cpu") else contextlib.nullcontext()

    def _step():
        opt.zero_grad(set_to_none=True)
        with ctx:
            out = model(x, return_stitches=False)
            loss = (out["outlines"].float() ** 2).mean() + (out["rotations"].float() ** 2).mean() \
                + (out["translations"].float() ** 2).mean() + (out["smpl_joints"].float() ** 2).mean() \
                + (out["edge_cls"].float() ** 2).mean() + (out["edge_similarity"].float() ** 2).mean()
        scaler.scale(loss).backward()
        scaler.step(opt)
        scaler.update()
        return float(loss.detach())

    ok = _finite("benchmark loss", torch.tensor(_step()))
    times = []
    for _ in range(max(1, int(steps))):
        if device.type == "cuda":
            torch.cuda.synchronize(device)
        _t0 = time.perf_counter()
        _step()
        if device.type == "cuda":
            torch.cuda.synchronize(device)
        times.append(time.perf_counter() - _t0)
    times.sort()
    med = times[len(times) // 2]
    print("  steps={} batch={} img={} dtype={} scaler_enabled={} median={:.1f}ms/step mean={:.1f}ms/step".format(
        len(times), batch_n, img_size, amp_dtype,
        bool(use_amp and amp_dtype == torch.float16),
        med * 1e3, (sum(times) / len(times)) * 1e3))
    print("  peak_vram_mb={:.1f}".format(_peak_mb(device)))
    print("BENCHMARK:", "PASS" if ok else "FAIL")
    return ok


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--config", default="configs/train_1gpu_8gb.yaml")
    ap.add_argument("--steps", type=int, default=200)
    ap.add_argument("--batch", type=int, default=4)
    ap.add_argument("--device", default=None,
                    help="default: cuda:0 when CUDA is available; CPU only with --allow-cpu (no silent fallback)")
    ap.add_argument("--allow-cpu", action="store_true",
                    help="permit CPU execution when CUDA is unavailable (CI/sandbox smoke only)")
    ap.add_argument("--synthetic-only", action="store_true")
    ap.add_argument("--overfit-only", action="store_true")
    ap.add_argument("--benchmark", action="store_true",
                    help="time synthetic fwd/bwd steps (--steps/--batch); no data loading or GT loss")
    ap.add_argument("--datasets-path", default=None)
    ap.add_argument("--sim-root", default=None)
    args = ap.parse_args(argv)

    cfg_path = args.config if os.path.isabs(args.config) else os.path.join(SEW_ROOT, args.config)
    with open(cfg_path) as f:
        cfg = yaml.safe_load(f)
    if args.device is None:
        if torch.cuda.is_available():
            args.device = "cuda:0"
        elif args.allow_cpu:
            args.device = "cpu"
        else:
            print("GPU_SMOKE: FAIL-setup -- CUDA not available and --allow-cpu not passed; "
                  "refusing silent CPU fallback (pass --allow-cpu for a CPU smoke run)")
            return 2
    device = torch.device(args.device)
    if device.type == "cuda" and not torch.cuda.is_available():
        print("GPU_SMOKE: FAIL-setup -- requested {} but CUDA is unavailable".format(device))
        return 2
    print("device={} cuda_available={} config={}".format(device, torch.cuda.is_available(), cfg_path))
    if device.type == "cuda":
        print("  GPU: {}".format(torch.cuda.get_device_name(device)))
        torch.cuda.reset_peak_memory_stats(device)

    ok = True
    if args.benchmark:
        model, criterion = models.build_model(cfg)
        model.to(device)
        criterion.to(device)
        ok = benchmark_check(model, device, cfg, args.steps, args.batch) and ok
        print("GPU_SMOKE:", "PASS" if ok else "FAIL")
        return 0 if ok else 1
    if not args.overfit_only:
        model, criterion = models.build_model(cfg)
        model.to(device)
        criterion.to(device)
        ok = synthetic_check(model, criterion, device, cfg) and ok
        del model, criterion
        if device.type == "cuda":
            torch.cuda.empty_cache()
    if not args.synthetic_only:
        ok = overfit_check(cfg, device, args.steps, args.batch, args.datasets_path, args.sim_root) and ok
    print("GPU_SMOKE:", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
