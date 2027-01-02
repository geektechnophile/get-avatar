"""Static verification for the pre-training audit patches (7 items).

Asserts source-level properties that cannot be executed without torch/GPU:
LR-group independence, eps-clamped S^3 projection + antipodal handling,
Bezier B(0.5) midpoints in pred AND GT, per-panel N_i normalization,
fp32 casts before stitch temperature/log_softmax, diffusers pretrained
loading in SDEdit, AMP/accumulation config + clip-after-unscale ordering,
and color-aug gating. Run: python tests/verify_audit_patches.py
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(rel):
    with open(os.path.join(ROOT, rel)) as f:
        return f.read()


CHECKS = []


def check(name, cond):
    assert cond, f'FAILED: {name}'
    CHECKS.append(name)
    print(f'  ok {name}')


def main():
    trainer = read('Sewformer/trainer.py')
    composed = read('Sewformer/metrics/composed_loss.py')
    converter = read('Sewformer/data/pattern_converter.py')
    detr = read('Sewformer/models/garment_detr_2d.py')
    diffusion = read('SewFactory/texture_synthesis/diffusion_refine.py')
    dataset = read('Sewformer/data/dataset.py')

    # 1) LR groups: no /8 rescale; backbone group independent; groups printed
    check('no hidden lr/8 rescale', 'self.setup["lr"] / 8' not in trainer
          and "self.setup['lr'] / 8" not in trainer)
    check('backbone group lr = lr_backbone (independent of setup lr)',
          '"lr": float(self.setup["lr_backbone"])' in trainer)
    check('param groups printed at optimizer creation',
          "param_group[{}]" in trainer)

    # 2) rotation eps + antipodal; SMPL loss present
    check('quaternion norm eps-clamped', 'clamp(min=1e-8)' in composed)
    check('antipodal 1-|dot| form', '(1.0 - dot).mean()' in composed
          and '.abs().clamp(max=1.0)' in composed)
    check('L_SMPL mse present', 'F.mse_loss(outputs["smpl_joints"]' in detr)

    # 3) Bezier B(0.5) in pred and GT; no t=0.7 centers left; per-panel norm
    check('pred centers use B(0.5)', '2 * 0.5 * (1 - 0.5) * control_point' in composed)
    check('GT centers use B(0.5)', '2 * 0.5 * (1 - 0.5) * control_point' in converter)
    check('no t=0.7 centers remain', '(1 - 0.7)' not in composed and '(1 - 0.7)' not in converter)
    check('per-panel N_i normalization',
          'valid_points = (2 * gt_num_edges' in composed
          and 'panel_mean[active].mean()' in composed)

    # 4) fp32 before temperature scaling / log_softmax
    seg = detr[detr.index('class StitchLoss'):detr.index('class SetCriterionWithOutMatcher')]
    check('StitchLoss casts fp32 before /tau', '.float()' in seg and '/ self.temperature' in seg)
    check('StitchSimpleLoss casts fp32 before log_softmax',
          'similarity_matrix.float()' in seg and 'F.log_softmax' in seg)

    # 5) SDEdit: real diffusers pretrained path exists
    check('SDEdit loads diffusers UNet2DModel', 'from diffusers import UNet2DModel' in diffusion
          and 'pretrained_model_id' in diffusion)
    check('untrained-path documented honestly', 'UNTRAINED until fit' in diffusion)

    # 6) AMP/accum/clip order in trainer loop
    loop_seg = trainer[trainer.index('_scaler.scale(loss / _accum).backward()'):]
    check('clip runs AFTER scaler.unscale_',
          loop_seg.index('_scaler.unscale_(self.optimizer)')
          < loop_seg.index('clip_grad_norm_'))
    check('scaler.step after clip',
          loop_seg.index('clip_grad_norm_') < loop_seg.index('_scaler.step(self.optimizer)'))

    # 7) color aug gated (default off)
    check('color aug gated by augment_color flag',
          'self.config.get("augment_color", False)' in dataset)

    # 8) 1-GPU patch set: sqrt LR scaling, fp32 ComposedPatternLoss,
    #    triu offset 1 + eps-safe norms, fp16-only GradScaler, set_to_none,
    #    panel-class derivation (no 23/24 truncation), GPU smoke tool
    cfg1 = read('Sewformer/configs/train_1gpu_8gb.yaml')
    smoke = read('Sewformer/tools/gpu_smoke.py')
    check('1gpu sqrt-scaled lr 3.5e-5 / backbone 3.5e-6',
          'lr: 3.5e-05' in cfg1 and 'lr_backbone: 3.5e-06' in cfg1)
    check('ComposedPatternLoss runs fp32 (autocast disabled)',
          'torch.autocast(device_type=_dev_type, enabled=False)' in composed)
    check('triu offset 1 (i<j enumeration)', 'triu_indices(_POINTS_FROM_PAIRS[n_pairs], 1)' in composed)
    check('pair-count map P*(P-1)/2', '(pt * (pt - 1)) // 2' in composed)
    check('eps-safe norms sqrt(sum(sq)+1e-12)', composed.count('+ 1e-12') >= 2)
    check('GradScaler fp16-only', '_scaler_enabled = (_amp_enabled and _amp_dtype == torch.float16)' in trainer)
    check('zero_grad(set_to_none=True) everywhere',
          'zero_grad(set_to_none=True)' in trainer and 'zero_grad()' not in trainer)
    check('build() derives panel classes (no truncation)',
          'overriding stale max_pattern_len' in detr)
    check('gpu_smoke logs peak VRAM + all loss components',
          'max_memory_allocated' in smoke and 'L_shape' in smoke and 'L_SMPL' in smoke)

    check('scheduler counts optimizer steps (ceil(micro/accum))',
          '_opt_steps = math.ceil(_loader_len / _accum_now)' in trainer
          and 'warmup_optimizer_steps=' in trainer)
    check('gpu_smoke: no silent CPU fallback + query grad norms',
          '--allow-cpu' in smoke and '_query_grad_norms' in smoke and 'q_panel' in smoke)

    check('dataset scan is parallel with terminal progress',
          'ThreadPoolExecutor' in dataset and 'SEW_DATASET_SCAN_WORKERS' in dataset
          and 'GarmentDetrDataset::Scan {' in dataset and 'ETA' in dataset)

    check('dataset scan: scandir enumeration + 5s timer progress thread',
          'os.scandir(self.root_path)' in dataset and '_progress_thread' in dataset
          and 'Scan starting: listing' in dataset)

    check('model forward moves GT stitch tensors to model device before gather',
          'gt_stitches.to(output_edge_embed.device)' in detr
          and 'gt_edge_mask.to(output_edge_embed.device)' in detr)

    check('SMPL GT: euler-degrees -> axis-angle radians conversion',
          'euler_deg_to_axis_angle_rad' in dataset)
    check('edge normalize eps floor 1e-6 (no zero-row NaN backward)',
          'F.normalize(edge_node_features, dim=-1, eps=1e-6)' in detr)
    check('gpu_smoke fails on any non-finite-grad step',
          '_nonfinite_grad_steps' in smoke and 'NON-FINITE GRADS' in smoke)

    check('no zero-row features into F.normalize (similarity masked instead)',
          'edge_node_features.masked_fill' not in detr
          and '~_stitch_valid.unsqueeze(1)' in detr)

    # workstation web terminal (separate folder, stdlib-only)
    wterm = read('workstation/server.py')
    check('web terminal server: stats + jobs endpoints present',
          '/api/stats' in wterm and '/api/jobs' in wterm
          and 'ThreadingHTTPServer' in wterm)
    check('web terminal frontend: live stats + streaming poll wired',
          '/api/stats' in read('workstation/static/app.js')
          and '?since=' in read('workstation/static/app.js'))

    _appjs = read('workstation/static/app.js')
    check('web terminal: multi-line paste queued sequentially + cd tracked',
          'addEventListener("paste"' in _appjs and 'commandQueue' in _appjs
          and 'handleCdOnly' in _appjs)

    _whtml = read('workstation/static/index.html')
    check('copy-logs chip after OVERFIT 200 + typewriter cursor/CSS/engine',
          _whtml.index('OVERFIT 200') < _whtml.index('btn-copy-logs')
          and '.tw-cursor' in read('workstation/static/style.css')
          and 'typeQueue' in _appjs and 'collectLogs' in _appjs)

    check('GradScaler init_scale=32 from config amp_init_scale (65536 default overflows fp16 at loss~1100)',
          'init_scale=_amp_init_scale' in trainer and 'amp_init_scale' in trainer
          and 'init_scale=_cfg_init_scale(cfg)' in smoke and 'scale={:.0f}' in smoke
          and '_allowed_nonfinite' in smoke)
    check('typewriter HUMAN default + TYPE toggle button wired',
          'btn-type-speed' in _whtml and 'TYPE_MODES' in _appjs
          and 'cycleTypeSpeed' in _appjs and 'minCps' in _appjs)

    check('completion alerts: transform sound + tab flash + Look-at-me voice',
          'btn-alerts' in _whtml and 'Look at me' in _appjs
          and 'notifyExecutionDone' in _appjs and 'document.title' in _appjs
          and 'playTransformSound' in _appjs)

    check('train/inference entry points resolve SewFactory/packages in-repo',
          '_pkg_candidates' in read('Sewformer/train.py')
          and '_pkg_candidates' in read('Sewformer/inference.py'))
    check('web terminal ENTER button + capture-Enter refocus/submit',
          'btn-enter' in _whtml and 'btn-enter' in _appjs
          and 'document.addEventListener("keydown"' in _appjs)

    check('split grouping: data_props memoized per folder + progress ticker',
          '_data_props_cache' in dataset
          and 'Split grouping' in read('Sewformer/data/wrapper.py'))

    _wrapper = read('Sewformer/data/wrapper.py')
    check('split save: data_configs dir created + list progress ticker',
          'os.makedirs(_save_dir, exist_ok=True)' in _wrapper and 'Saving split lists' in _wrapper)

    check('single-process fit: _start_experiment unwraps model.module only if present',
          '_model_ref = model.module if hasattr(model' in trainer)

    check('offline wandb: last_best_validation_loss returns None without cloud API',
          'no_sync' in read('Sewformer/experiment.py').split('def last_best_validation_loss')[1].split('def ')[0])

    # ==== experiment offline upload-wait guard (dry-run audit) ====
    check('experiment _is_offline helper guards cloud calls',
          'def _is_offline(self):' in read('Sewformer/experiment.py'))
    check('save_checkpoint skips upload wait offline',
          'if wait_for_upload and not self._is_offline():' in read('Sewformer/experiment.py'))
    check('dry-run startup tool exists', os.path.isfile(os.path.join(ROOT, 'tools', 'dry_run_startup.py')))
    check('dry-run tool referenced in machine profile',
          'dry_run_startup.py' in read('docs/MACHINE_PROFILE.md'))

    # ==== DataLoader collate (dry-run audit: shared-storage resize crash) ====
    check('train/valid/test loaders all use custom collate_fn',
          read('Sewformer/data/wrapper.py').count('collate_fn=collate_fn') >= 4
          and '#collate_fn=collate_fn' not in read('Sewformer/data/wrapper.py'))
    check('_dict_to_tensors copies numpy (torch.tensor, not from_numpy)',
          'torch.tensor(value)' in read('Sewformer/data/transforms.py')
          and 'torch.from_numpy(value)' not in read('Sewformer/data/transforms.py'))

    # ==== trainer progress ETA ====
    check('trainer periodic print includes elapsed + epoch ETA',
          'eta_epoch=' in read('Sewformer/trainer.py') and '_epoch_t0 = time.time()' in read('Sewformer/trainer.py'))

    # ==== periodic local checkpoints (multi-day run insurance) ====
    check('trainer saves periodic local checkpoints atomically',
          'os.replace(_cktmp, _ckpath)' in read('Sewformer/trainer.py')
          and 'local_checkpoint_every_opt_steps' in read('Sewformer/trainer.py'))
    check('1-GPU config enables local checkpoints every 250 opt steps',
          'local_checkpoint_every_opt_steps: 250' in read('Sewformer/configs/train_1gpu_8gb.yaml'))

    # ==== Milestone 1: bf16 + full-state resume + loader knobs ====
    check('config amp_dtype is bfloat16',
          'amp_dtype: bfloat16' in read('Sewformer/configs/train_1gpu_8gb.yaml'))
    check('GradScaler gated to fp16 only',
          '(_amp_enabled and _amp_dtype == torch.float16)' in read('Sewformer/trainer.py'))
    check('resume checkpoint builder saves RNG state',
          "'rng_state': _collect_rng_state()" in read('Sewformer/trainer.py'))
    check('resume restores RNG state',
          "_restore_rng_state(checkpoint['rng_state'])" in read('Sewformer/trainer.py'))
    check('scheduler startup prints total_opt_steps',
          'total_opt_steps={}' in read('Sewformer/trainer.py'))
    check('loaders use configurable kwargs (persistent/prefetch)',
          'persistent_workers' in read('Sewformer/data/wrapper.py')
          and 'prefetch_factor' in read('Sewformer/data/wrapper.py'))
    check('resume continuity test exists',
          os.path.isfile(os.path.join(ROOT, 'tests', 'test_resume_continuity.py')))
    check('gpu_smoke benchmark flag', '--benchmark' in read('Sewformer/tools/gpu_smoke.py'))

    check('warmup scheduler rebinds after_scheduler optimizer on load',
          'after.optimizer = self.optimizer' in read('Sewformer/warm_cosine_scheduler.py'))

    # ==== poison-sample guard (gzipped body_info crashed long run) ====
    check('dataset JSON loads handle gzipped .json files',
          '_load_json_file' in read('Sewformer/data/dataset.py')
          and 'gzip.decompress' in read('Sewformer/data/dataset.py'))
    check('__getitem__ falls forward past poison samples',
          'falling back to idx=' in read('Sewformer/data/dataset.py')
          and 'def _getitem_impl(self, idx):' in read('Sewformer/data/dataset.py'))

    check('trainer progress + checkpoint prints carry wall-clock timestamps',
          "time.strftime('%Y-%m-%d %H:%M:%S')" in read('Sewformer/trainer.py'))

    print(f'All {len(CHECKS)} audit checks passed.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
