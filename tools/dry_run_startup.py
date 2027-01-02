#!/usr/bin/env python3
"""Startup dry-run for the 1-GPU training launch (stdlib-only, ~10s).

Exercises, without GPU/dataset/torch, every failure point that previously
surfaced only minutes into a real launch on the target machine:

  1. SewFactory/packages resolution in train.py / inference.py
     (customconfig import) + psutil availability
  2. train_1gpu_8gb.yaml key values (batch/accum/amp_init_scale/split)
     and the scheduler accounting derived from them
  3. system.json dataset paths (placeholders = WARN; use
     --strict-system on the target machine to make them FAIL)
  4. Extracted-method behaviour tests: get_item_infos data_props cache,
     get_data_lists directory creation, last_best_validation_loss
     offline guard, _is_offline upload-wait guard, single-process
     model unwrap logic
  5. Static crash-pattern scan of the TrainerDetr path (unguarded
     model.module, distutils/pdb leftovers, wb.Api call sites)

Run:  python3 tools/dry_run_startup.py [--datapoints N] [--strict-system]
Exit code 0 = no FAILs (WARNs allowed), 1 = at least one FAIL.
"""
import argparse
import ast
import importlib.util
import json
import math
import os
import re
import sys
import tempfile
import time
import types
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SEW = REPO / "Sewformer"

RESULTS = []  # (status, name, detail)


def report(status, name, detail=""):
    RESULTS.append((status, name, detail))
    suffix = (" — " + detail) if detail else ""
    print("[{:4s}] {}{}".format(status, name, suffix), flush=True)


def read(rel):
    return (REPO / rel).read_text(errors="replace")


def extract_method(relpath, name):
    src = read(relpath)
    tree = ast.parse(src)
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return ast.get_source_segment(src, node)
    raise AssertionError("method %s not found in %s" % (name, relpath))


# ---------------------------------------------------------------- 1. imports
def check_pkg_paths():
    for fname in ("train.py", "inference.py"):
        rel = "Sewformer/" + fname
        try:
            src = read(rel)
            start = src.index("_here =")
            end = src.index("print(pkg_path)", start) + len("print(pkg_path)")
            g = {"__file__": str(SEW / fname), "os": os, "sys": sys}
            exec(src[start:end], g)  # prints pkg_path like the real entry point
            pkg = g["pkg_path"]
            ok = os.path.isfile(os.path.join(pkg, "customconfig.py"))
            report("PASS" if ok else "FAIL", "%s packages path resolves" % fname,
                   "%s/customconfig.py %s" % (pkg, "found" if ok else "MISSING"))
        except Exception as e:
            report("FAIL", "%s packages path resolves" % fname, repr(e))
    if importlib.util.find_spec("psutil"):
        report("PASS", "psutil importable (customconfig dependency)")
    else:
        report("WARN", "psutil not importable in this env",
               "customconfig hard-imports it; wandb normally provides it — "
               "`pip install psutil` if train.py fails on it")


# ---------------------------------------------------------------- 2. config
def load_config_values():
    """Return dict of trainer/dataset values via yaml if available, else regex."""
    cfg_path = SEW / "configs" / "train_1gpu_8gb.yaml"
    text = cfg_path.read_text()
    vals = {}
    try:
        import yaml  # optional: present in the garment env, absent in sandbox
        cfg = yaml.safe_load(text)
        tr, ds, sp = cfg["trainer"], cfg["dataset"], cfg["data_split"]
        vals = {
            "batch_size": tr["batch_size"], "grad_accum_steps": tr["grad_accum_steps"],
            "amp_init_scale": tr.get("amp_init_scale"), "amp_dtype": tr.get("amp_dtype"), "lr": tr.get("lr"),
            "lr_backbone": tr.get("lr_backbone"), "epochs": tr.get("epochs"),
            "split_type": sp.get("type"), "valid_per_type": sp.get("valid_per_type"),
            "test_per_type": sp.get("test_per_type"),
            "panel_classification": ds.get("panel_classification"),
        }
        vals["_engine"] = "yaml"
        return vals
    except Exception:
        def grab(pat, cast=str, default=None):
            m = re.search(pat, text)
            return cast(m.group(1)) if m else default
        split_seg = text.split("data_split:")[1] if "data_split:" in text else ""
        def grab_split(pat, cast=str, default=None):
            m = re.search(pat, split_seg)
            return cast(m.group(1)) if m else default
        vals = {
            "batch_size": grab(r"batch_size:\s*(\d+)", int),
            "grad_accum_steps": grab(r"grad_accum_steps:\s*(\d+)", int),
            "amp_init_scale": grab(r"amp_init_scale:\s*([\d.]+)", float),
            "amp_dtype": grab(r"amp_dtype:\s*(\S+)"),
            "lr": grab(r"lr:\s*([\d.eE+-]+)"),
            "lr_backbone": grab(r"lr_backbone:\s*([\d.eE+-]+)"),
            "epochs": grab(r"epochs:\s*(\d+)", int),
            "split_type": grab_split(r"type:\s*(\w+)"),
            "valid_per_type": grab_split(r"valid_per_type:\s*(\d+)", float),
            "test_per_type": grab_split(r"test_per_type:\s*(\d+)", float),
            "panel_classification": grab(r"panel_classification:\s*(\S+)"),
            "_engine": "regex",
        }
        return vals


def check_config(datapoints):
    try:
        v = load_config_values()
    except Exception as e:
        report("FAIL", "config loads", repr(e))
        return
    def eq(name, got, want):
        report("PASS" if got == want else "FAIL", "config %s == %s" % (name, want),
               "got %r (via %s)" % (got, v["_engine"]))
    eq("batch_size", v["batch_size"], 8)
    eq("grad_accum_steps", v["grad_accum_steps"], 8)
    eq("amp_init_scale", v["amp_init_scale"], 32.0)
    _ad = str(v.get("amp_dtype") or "").lower()
    report("PASS" if _ad in ("bfloat16", "bf16") else "FAIL",
           "config amp_dtype == bfloat16 (GradScaler gated off)", "got %r" % v.get("amp_dtype"))
    eq("split_type", v["split_type"], "group_disjoint")
    panel = v["panel_classification"]
    panel_ok = bool(panel) and (SEW / panel).is_file()
    report("PASS" if panel_ok else "FAIL", "panel classification file exists",
           str(panel))
    # scheduler accounting (mirrors TrainerDetr.fit)
    try:
        frac = 1.0 - (float(v["valid_per_type"]) + float(v["test_per_type"])) / 100.0
        train_est = int(round(datapoints * frac))
        micro = math.ceil(train_est / int(v["batch_size"]))
        opt = math.ceil(micro / int(v["grad_accum_steps"]))
        report("PASS", "scheduler accounting sane",
               "~%d train datapoints -> %d micro/epoch -> %d optimizer steps/epoch "
               "(grouping granularity shifts exact counts slightly)"
               % (train_est, micro, opt))
    except Exception as e:
        report("FAIL", "scheduler accounting", repr(e))


# ---------------------------------------------------------------- 3. system.json
def check_system_json(strict):
    try:
        data = json.loads((SEW / "system.json").read_text())
    except Exception as e:
        report("FAIL", "system.json loads", repr(e))
        return
    for key in ("datasets_path", "sim_root"):
        val = str(data.get(key, ""))
        if not val or val.startswith("path to"):
            report("FAIL" if strict else "WARN", "system.json %s set" % key,
                   "placeholder %r — set the real /mnt/d path on the target machine" % val)
        elif os.path.isdir(val):
            report("PASS", "system.json %s exists" % key, val)
        else:
            report("FAIL" if strict else "WARN", "system.json %s exists" % key,
                   "%s not visible here (normal in sandbox; must exist on target)" % val)


# ---------------------------------------------------------------- 4. behaviour
def check_get_item_infos_cache():
    try:
        fn_src = extract_method("Sewformer/data/dataset.py", "get_item_infos")
        g = {"os": os, "json": json, "torch": types.SimpleNamespace(is_tensor=lambda x: False)}
        exec(fn_src, g)
        with tempfile.TemporaryDirectory() as td:
            garment = os.path.join(td, "g1")
            os.makedirs(os.path.join(garment, "static"))
            props = {"body": {"name": "walk_0007.fbx"}, "body_path": "C:\\poses\\",
                     "garments": {"config": {"pattern_specs": {"a": "tee_AB12.json"}}}}
            with open(os.path.join(garment, "data_props.json"), "w") as f:
                json.dump(props, f)
            gt = os.path.join(garment, "static")
            self = types.SimpleNamespace(
                datapoints_names=[(f"img{i}.png", None, gt) for i in range(3)])
            rs = [g["get_item_infos"](self, i) for i in range(3)]
            assert rs[0][:2] == rs[1][:2] == rs[2][:2] and len(self._data_props_cache) == 1
        report("PASS", "get_item_infos memoizes data_props per folder")
    except Exception as e:
        report("FAIL", "get_item_infos memoizes data_props per folder", repr(e))


def check_get_data_lists():
    try:
        fn_src = extract_method("Sewformer/data/wrapper.py", "get_data_lists")
        g = {"os": os, "json": json, "time": time}
        exec(fn_src, g)

        class FakeDS:
            def get_item_infos(self, idx):
                return ("pose.fbx", ["tee.json"], (f"img{idx}.png", f"/data/g{idx}/static"))

        class Split:
            def __init__(self, idxs): self.indices = idxs

        self = types.SimpleNamespace(dataset=FakeDS())
        with tempfile.TemporaryDirectory() as td:
            cwd = os.getcwd(); os.chdir(td)
            try:
                split_info = {}
                g["get_data_lists"](self, Split([0, 1]), Split([2]), Split([3]), split_info)
                path = os.path.join(td, "data_configs", "data_split.json")
                assert os.path.isfile(path)
                data = json.load(open(path))
                assert len(data["train"]) == 2 and len(data["validation"]) == 1 and len(data["test"]) == 1
            finally:
                os.chdir(cwd)
        report("PASS", "get_data_lists creates ./data_configs and writes split file")
    except Exception as e:
        report("FAIL", "get_data_lists creates ./data_configs and writes split file", repr(e))


def check_gzip_json():
    try:
        import gzip as _gzip
        fn_src = extract_method("Sewformer/data/dataset.py", "_load_json_file")
        g = {"json": json}
        exec(fn_src, g)
        with tempfile.TemporaryDirectory() as td:
            plain = os.path.join(td, "plain.json")
            zipped = os.path.join(td, "zipped.json")
            with open(plain, "w") as f:
                json.dump({"trans": [1, 2, 3]}, f)
            with _gzip.open(zipped, "wt") as f:
                json.dump({"trans": [4, 5, 6]}, f)
            assert g["_load_json_file"](plain)["trans"] == [1, 2, 3]
            assert g["_load_json_file"](zipped)["trans"] == [4, 5, 6]
        report("PASS", "_load_json_file handles plain + gzipped JSON (poison body_info)")
    except Exception as e:
        report("FAIL", "_load_json_file handles plain + gzipped JSON", repr(e))


def check_offline_wandb_guards():
    try:
        fn_src = extract_method("Sewformer/experiment.py", "last_best_validation_loss")
        g = {}
        exec(fn_src, g)
        f = g["last_best_validation_loss"]
        def boom(): raise AssertionError("cloud API called")
        assert f(types.SimpleNamespace(no_sync=True, run_id=None, _run_object=boom)) is None
        assert f(types.SimpleNamespace(no_sync=False, run_id=None, _run_object=boom)) is None
        run = types.SimpleNamespace(summary={"best_valid_loss": 1.25})
        assert f(types.SimpleNamespace(no_sync=False, run_id="x", _run_object=lambda: run)) == 1.25
        assert f(types.SimpleNamespace(no_sync=False, run_id="x", _run_object=boom)) is None
        report("PASS", "last_best_validation_loss offline-safe (never calls cloud API offline)")
    except Exception as e:
        report("FAIL", "last_best_validation_loss offline-safe", repr(e))
    try:
        fn_src = extract_method("Sewformer/experiment.py", "_is_offline")
        g = {"os": os}
        exec(fn_src, g)
        is_off = g["_is_offline"]
        old = os.environ.pop("WANDB_MODE", None)
        try:
            assert is_off(types.SimpleNamespace(no_sync=True)) is True
            assert is_off(types.SimpleNamespace(no_sync=False)) is False
            os.environ["WANDB_MODE"] = "offline"
            assert is_off(types.SimpleNamespace(no_sync=False)) is True
        finally:
            if old is None: os.environ.pop("WANDB_MODE", None)
            else: os.environ["WANDB_MODE"] = old
        exp_src = read("Sewformer/experiment.py")
        guarded = ("if wait_for_upload and not self._is_offline():" in exp_src
                   and "Offline run: skipping upload wait" in exp_src)
        report("PASS" if guarded else "FAIL", "checkpoint upload-wait skipped offline",
               "_is_offline + save_checkpoint/_wait_for_upload guards")
    except Exception as e:
        report("FAIL", "checkpoint upload-wait skipped offline", repr(e))


def check_single_process_unwrap():
    try:
        src = read("Sewformer/trainer.py")
        guarded_src = "_model_ref = model.module if hasattr(model, 'module') else model" in src
        class FakeModule:
            def __getattr__(self, name):
                raise AttributeError(name)
        class FakeDDP:
            module = FakeModule()
        for model in (FakeModule(), FakeDDP()):
            _model_ref = model.module if hasattr(model, 'module') else model
            _ = hasattr(_model_ref, 'config')  # must not raise
        report("PASS" if guarded_src else "FAIL",
               "single-process model unwrap guarded in _start_experiment")
    except Exception as e:
        report("FAIL", "single-process model unwrap guarded", repr(e))


# ---------------------------------------------------------------- 5. static scan
def check_static_patterns():
    trainer_src = read("Sewformer/trainer.py")
    idx_detr = trainer_src.find("class TrainerDetr")
    detr_tail = trainer_src[idx_detr:] if idx_detr >= 0 else ""
    unguarded = detr_tail.count("model.module")
    report("PASS" if unguarded == 0 else "FAIL",
           "no model.module derefs in TrainerDetr path",
           "%d occurrence(s) after class TrainerDetr (legacy base loop excluded)" % unguarded)

    # AST-precise: docstrings may *mention* the historical distutils/pdb bug.
    # distutils imports fail outright; pdb.set_trace is acceptable ONLY
    # inside an explicit `if args.debug:` guard (the shipped bug was an
    # unconditional drop into the debugger at startup).
    bad = []
    gated = []
    for rel in ("Sewformer/train.py", "Sewformer/inference.py"):
        tree = ast.parse(read(rel))
        parents = {}
        for node in ast.walk(tree):
            for child in ast.iter_child_nodes(node):
                parents[child] = node
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for a in node.names:
                    if a.name.split(".")[0] == "distutils":
                        bad.append("%s: import distutils" % rel)
            elif isinstance(node, ast.ImportFrom):
                if (node.module or "").split(".")[0] == "distutils":
                    bad.append("%s: from %s import" % (rel, node.module))
            elif isinstance(node, ast.Call):
                f = node.func
                if isinstance(f, ast.Attribute) and isinstance(f.value, ast.Name) \
                        and f.value.id == "pdb" and f.attr == "set_trace":
                    anc, is_gated = parents.get(node), False
                    while anc is not None:
                        if isinstance(anc, ast.If) and isinstance(anc.test, ast.Attribute) \
                                and anc.test.attr == "debug":
                            is_gated = True
                            break
                        anc = parents.get(anc)
                    (gated if is_gated else bad).append(
                        "%s: pdb.set_trace() %s" % (rel, "debug-gated" if is_gated else "UNGATED"))
    detail = "clean" if not bad else "found: %s" % bad
    if gated:
        detail += "; pdb only --debug-gated (off by default)"
    report("PASS" if not bad else "FAIL", "no distutils/unguarded-pdb leftovers in entry points", detail)

    wrapper_src = read("Sewformer/data/wrapper.py")
    ok = ("Split grouping" in wrapper_src and "Saving split lists" in wrapper_src
          and "os.makedirs(_save_dir, exist_ok=True)" in wrapper_src)
    report("PASS" if ok else "FAIL", "split phases have progress tickers + dir creation")

    # DataLoader collate: every train/valid/test loader must use the custom
    # collate_fn (variable-length stitch tensors + label offsets; default
    # collate dies on resize_() of shared-storage cached GT tensors).
    n_collate = wrapper_src.count("collate_fn=collate_fn")
    commented = "#collate_fn=collate_fn" in wrapper_src
    report("PASS" if n_collate >= 4 and not commented else "FAIL",
           "all loaders use custom collate_fn (train single-process too)",
           "%d active collate_fn=collate_fn, commented-out: %s" % (n_collate, commented))
    trn_src = read("Sewformer/trainer.py")
    ckpt_ok = ("local_checkpoint_every_opt_steps" in trn_src
               and "last_checkpoint.pt" in trn_src
               and "os.replace(_cktmp, _ckpath)" in trn_src)
    report("PASS" if ckpt_ok else "FAIL",
           "periodic local checkpoints wired (atomic save, resume-compatible format)")
    rng_ok = ("_collect_rng_state" in trn_src
              and "_restore_rng_state(checkpoint['rng_state'])" in trn_src
              and "'rng_state': _collect_rng_state()" in trn_src)
    report("PASS" if rng_ok else "FAIL",
           "full-state resume: RNG saved + restored (Milestone 1)")
    sched_ok = ("total_opt_steps={}" in trn_src and "N_train={}" in trn_src
                and "len(train_loader)" in trn_src)
    report("PASS" if sched_ok else "FAIL",
           "scheduler startup prints N_train/len(loader)/accum/total_opt_steps")
    scaler_gate = "(_amp_enabled and _amp_dtype == torch.float16)" in trn_src
    report("PASS" if scaler_gate else "FAIL",
           "GradScaler enabled for fp16 only (bf16-safe)")
    lw_ok = ("_kw" in wrapper_src and "persistent_workers" in wrapper_src
             and "prefetch_factor" in wrapper_src)
    report("PASS" if lw_ok else "FAIL",
           "DataLoader kwargs configurable (workers/pin/persistent/prefetch)")
    tr_src = read("Sewformer/data/transforms.py")
    copies = "torch.tensor(value)" in tr_src and "torch.from_numpy(value)" not in tr_src
    report("PASS" if copies else "FAIL",
           "_dict_to_tensors copies numpy arrays (no shared storage)")

    exp_src = read("Sewformer/experiment.py")
    api_lines = [ln.strip()[:60] for ln in exp_src.splitlines() if "wb.Api(" in ln]
    report("SKIP", "wb.Api call sites (manual review: all offline-guarded)",
           "; ".join(api_lines) if api_lines else "none")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--datapoints", type=int, default=657841,
                    help="indexed datapoints for scheduler estimate (default 657841)")
    ap.add_argument("--strict-system", action="store_true",
                    help="system.json placeholders/missing paths count as FAIL")
    args = ap.parse_args(argv)

    print("== Workstation startup dry-run ==", flush=True)
    print("repo: %s" % REPO, flush=True)
    check_pkg_paths()
    check_config(args.datapoints)
    check_system_json(args.strict_system)
    check_get_item_infos_cache()
    check_get_data_lists()
    check_gzip_json()
    check_offline_wandb_guards()
    check_single_process_unwrap()
    check_static_patterns()

    counts = {}
    for status, _, _ in RESULTS:
        counts[status] = counts.get(status, 0) + 1
    fails = [n for s, n, _ in RESULTS if s == "FAIL"]
    print("== dry-run summary: %s ==" % ", ".join(
        "%s=%d" % (k, counts[k]) for k in sorted(counts)), flush=True)
    if fails:
        print("FAILURES:")
        for n in fails:
            print("  - %s" % n)
        return 1
    print("DRY_RUN_STARTUP: PASS (warnings above are environment notes, not startup blockers)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
