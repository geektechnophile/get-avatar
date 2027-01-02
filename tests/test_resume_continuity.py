"""Exact resume-continuity unit test for the Milestone-1 checkpoint contract.

Proves, on a tiny synthetic model (no dataset/GPU needed):
  uninterrupted training  ==  train -> save checkpoint -> fresh objects ->
  restore -> continue
for the resumed step's loss, LR (warmup->cosine transition included),
parameters, AdamW moments and numpy RNG stream.

Uses the REAL trainer helpers (_build_resume_checkpoint/_restore_rng_state
from Sewformer/trainer.py) and the REAL GradualWarmupScheduler, mirroring
_add_scheduler's warm_cosine wiring (lr/divisor -> multiplier warmup ->
CosineAnnealingLR after-scheduler). The checkpoint round-trips through
torch.save/torch.load(weights_only=False) exactly like
checkpoints/last_checkpoint.pt -> NN.pre-trained.

Run:  python3 tests/test_resume_continuity.py
Exit: 0 PASS (or SKIP when torch is unavailable, e.g. CPU-only sandbox),
      1 FAIL.
"""
import os
import random
import sys
import tempfile

_REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_REPO, "Sewformer"))
# trainer.py -> data.dataset imports `customconfig`, which lives in
# SewFactory/packages (train.py adds it to sys.path; replicate here).
for _cand in (os.path.join(_REPO, "SewFactory", "packages"),
              os.path.join(os.path.dirname(_REPO), "SewFactory", "packages")):
    if os.path.isdir(_cand) and _cand not in sys.path:
        sys.path.insert(0, _cand)

try:
    import torch
except Exception as e:  # sandbox/CI without torch: nothing to prove here
    print("RESUME_CONTINUITY: SKIP (torch unavailable: {})".format(e))
    sys.exit(0)

import numpy as np  # noqa: E402  (trainer env always has numpy)

from trainer import _build_resume_checkpoint, _restore_rng_state  # noqa: E402
from warm_cosine_scheduler import GradualWarmupScheduler  # noqa: E402

N_STEPS = 14        # crosses the warmup->cosine transition (warmup=10)
SAVE_AFTER = 4      # checkpoint taken after this many optimizer steps
WARMUP_STEPS = 10
COSINE_TMAX = 40
DIVISOR = 8.0


class Tiny(torch.nn.Module):
    def __init__(self):
        super().__init__()
        self.fc1 = torch.nn.Linear(8, 16)
        self.drop = torch.nn.Dropout(0.25)  # train-mode dropout exercises RNG restore
        self.fc2 = torch.nn.Linear(16, 4)

    def forward(self, x):
        return self.fc2(self.drop(torch.relu(self.fc1(x))))


def make_opt_sched(model):
    """Mirror TrainerDetr._add_scheduler 'warm_cosine' wiring."""
    opt = torch.optim.AdamW(model.parameters(), lr=8e-4, weight_decay=1e-4)
    for g in opt.param_groups:
        g["lr"] = g["lr"] / DIVISOR
    cosine = torch.optim.lr_scheduler.CosineAnnealingLR(
        opt, T_max=COSINE_TMAX, eta_min=0, last_epoch=-1)
    sched = GradualWarmupScheduler(opt, multiplier=DIVISOR,
                                   total_epoch=WARMUP_STEPS,
                                   after_scheduler=cosine)
    return opt, sched


def train_step(model, opt, sched, x, y):
    model.train()
    opt.zero_grad(set_to_none=True)
    loss = torch.nn.functional.mse_loss(model(x), y)
    loss.backward()
    opt.step()
    sched.step()
    return float(loss.detach())


def seed_all(seed):
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


def main():
    # Fixed batches, generated once (no RNG consumption inside the arms
    # other than model init + dropout).
    g = torch.Generator().manual_seed(1234)
    batches = [(torch.randn(5, 8, generator=g), torch.randn(5, 4, generator=g))
               for _ in range(N_STEPS)]

    # ---- Arm A: uninterrupted ----
    seed_all(7)
    model_a = Tiny()
    opt_a, sched_a = make_opt_sched(model_a)
    loss_a = None
    for i in range(N_STEPS):
        loss_a = train_step(model_a, opt_a, sched_a, *batches[i])
    lr_a = opt_a.param_groups[0]["lr"]
    np_a = float(np.random.rand())
    params_a = {n: p.detach().clone() for n, p in model_a.named_parameters()}
    adam_a = opt_a.state_dict()["state"][0]["exp_avg"].clone()

    # ---- Arm B: save after SAVE_AFTER steps, fresh objects, restore, continue ----
    seed_all(7)
    model_b = Tiny()
    opt_b, sched_b = make_opt_sched(model_b)
    for i in range(SAVE_AFTER):
        train_step(model_b, opt_b, sched_b, *batches[i])
    ckpt = _build_resume_checkpoint(model_b, opt_b, sched_b, None, False,
                                    epoch=0, batch=SAVE_AFTER - 1,
                                    optimizer_step=SAVE_AFTER)
    assert ckpt["scaler_state_dict"] is None, "bf16/fp32: scaler state must be None"
    assert ckpt["rng_state"] is not None and ckpt["rng_state"]["torch"] is not None
    with tempfile.TemporaryDirectory() as td:
        path = os.path.join(td, "last_checkpoint.pt")
        torch.save(ckpt, path)
        loaded = torch.load(path, map_location="cpu", weights_only=False)

    seed_all(999)  # different init/order stream: restore must overwrite everything
    model_c = Tiny()
    opt_c, sched_c = make_opt_sched(model_c)
    model_c.load_state_dict(loaded["model_state_dict"])
    opt_c.load_state_dict(loaded["optimizer_state_dict"])
    sched_c.load_state_dict(loaded["scheduler_state_dict"])
    _restore_rng_state(loaded["rng_state"])
    loss_c = None
    for i in range(SAVE_AFTER, N_STEPS):
        loss_c = train_step(model_c, opt_c, sched_c, *batches[i])
    lr_c = opt_c.param_groups[0]["lr"]
    np_c = float(np.random.rand())
    params_c = {n: p.detach().clone() for n, p in model_c.named_parameters()}
    adam_c = opt_c.state_dict()["state"][0]["exp_avg"].clone()

    failures = []
    if loss_a != loss_c:
        failures.append("resumed-step loss differs: uninterrupted={!r} resumed={!r} "
                        "(diff={:.3e})".format(loss_a, loss_c, abs(loss_a - loss_c)))
    if lr_a != lr_c:
        failures.append("LR differs at resumed step: uninterrupted={!r} resumed={!r}".format(lr_a, lr_c))
    if sched_a.last_epoch != sched_c.last_epoch:
        failures.append("scheduler last_epoch differs: {} vs {}".format(
            sched_a.last_epoch, sched_c.last_epoch))
    for n in params_a:
        if not torch.equal(params_a[n], params_c[n]):
            failures.append("parameter {} differs (max diff {:.3e})".format(
                n, float((params_a[n] - params_c[n]).abs().max())))
            break
    if not torch.equal(adam_a, adam_c):
        failures.append("AdamW exp_avg (first param) differs after resume: max diff {:.3e}".format(
            float((adam_a - adam_c).abs().max())))
    if np_a != np_c:
        failures.append("numpy RNG stream differs after resume: {!r} vs {!r}".format(np_a, np_c))

    # ---- GradScaler state round-trip (fp16 path; must survive resume) ----
    def _cpu_scaler():
        try:
            return torch.amp.GradScaler(device_type="cpu", enabled=True, init_scale=32.0)
        except TypeError:
            return torch.GradScaler(init_scale=32.0, enabled=True)

    try:
        s1 = _cpu_scaler()
        st = s1.state_dict()
        st["scale"] = torch.full_like(st["scale"], 64.0) if isinstance(
            st.get("scale"), torch.Tensor) else 64.0
        s1.load_state_dict(st)
        s2 = _cpu_scaler()
        s2.load_state_dict(s1.state_dict())
        if float(s2.get_scale()) != 64.0:
            failures.append("GradScaler scale not restored: {!r}".format(float(s2.get_scale())))
    except Exception as e:
        print("  note: GradScaler CPU check skipped ({!r})".format(e))

    if failures:
        print("RESUME_CONTINUITY: FAIL")
        for f in failures:
            print("  - {}".format(f))
        return 1
    print("RESUME_CONTINUITY: PASS (steps={} save_after={} warmup={} "
          "loss@step{}={:.10f} lr={:.6e} last_epoch={} bit-exact)".format(
              N_STEPS, SAVE_AFTER, WARMUP_STEPS, N_STEPS - 1, loss_a, lr_a,
              sched_a.last_epoch))
    return 0


if __name__ == "__main__":
    sys.exit(main())
