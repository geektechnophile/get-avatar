"""Training entry point.

Modes:
  * Multi-GPU (paper recipe, Section 5.1): launch with torchrun, e.g.
        torchrun --nproc_per_node=8 train.py -c configs/train.yaml
    DDP + SyncBatchNorm are engaged when WORLD_SIZE > 1.
  * Single GPU / CPU: plain ``python train.py -c configs/train_1gpu_8gb.yaml``
    (no process group is initialized; see configs/train_1gpu_8gb.yaml).
  * ``--no-wandb`` runs fully locally (WANDB_MODE=dryrun) without an account;
    config ``experiment.wandb_mode: disabled|offline`` also works.

Historical note: the shipped entry point imported ``distutils`` (removed in
Python 3.12) and dropped into ``pdb.set_trace()`` unconditionally, so no
training run could start as released. Both are fixed here.
"""
from pathlib import Path
import argparse
import numpy as np

import torch
import torch.nn as nn
import torch.distributed as dist

import yaml
from pprint import pprint

# My modules
import sys, os
_here = os.path.dirname(os.path.abspath(__file__))
# SewFactory/packages live in this repo (parent of Sewformer/); legacy
# checkouts kept SewFactory as a sibling of the parent dir. The old code
# always used the grandparent -> <parent>/SewFactory/packages, which does
# not exist here (ModuleNotFoundError: customconfig). Pick the first hit.
_pkg_candidates = [
    os.path.join(os.path.dirname(_here), "SewFactory", "packages"),
    os.path.join(os.path.dirname(os.path.dirname(_here)), "SewFactory", "packages"),
]
pkg_path = next((p for p in _pkg_candidates if os.path.isdir(p)), _pkg_candidates[0])
sys.path.insert(0, pkg_path)
print(pkg_path)


import customconfig
import data
import models
from metrics.eval_detr_metrics import eval_detr_metrics
from trainer import TrainerDetr
from experiment import ExperimentWrappper

def get_values_from_args():
    """command line arguments to control the run"""
    parser = argparse.ArgumentParser()
    parser.add_argument('--config', '-c', help='YAML configuration file', type=str, default='configs/train.yaml')
    parser.add_argument('--test-only', '-t', action='store_true', default=False)
    parser.add_argument('--local_rank', default=0)
    parser.add_argument('--no-wandb', action='store_true', default=False,
                        help='run fully locally without wandb sync (WANDB_MODE=dryrun)')
    parser.add_argument('--debug', action='store_true', default=False,
                        help='drop into pdb at startup (off by default)')
    args = parser.parse_args()

    with open(args.config, 'r') as f:
        config = yaml.safe_load(f)
    return config, args


if __name__ == '__main__':
    config, args = get_values_from_args()
    np.set_printoptions(precision=4, suppress=True)
    if args.debug:
        import pdb; pdb.set_trace()
    system_info = customconfig.Properties('./system.json')

    # --- distributed setup: only when launched via torchrun (WORLD_SIZE>1)
    world_size = int(os.environ.get('WORLD_SIZE', '1'))
    distributed = world_size > 1 and dist.is_available()
    if distributed:
        dist.init_process_group(backend='nccl')
        rank = dist.get_rank()
        local_rank = int(os.environ.get('LOCAL_RANK', args.local_rank))
        print(f"INFO::{__file__}::DDP run, rank={rank}/{world_size}, local_rank={local_rank}")
        config['trainer']['multiprocess'] = True
    else:
        rank = 0
        local_rank = 0
        config['trainer']['multiprocess'] = False
        _devices = config['trainer'].get('devices', [0])
        _dev0 = _devices[0] if isinstance(_devices, list) else _devices
        print(f"INFO::{__file__}::Single-process run on device {_dev0}")

    experiment = ExperimentWrappper(
        config,
        system_info['wandb_username'],
        no_sync=args.no_wandb)

    # Dataset Class
    data_class = getattr(data, config['dataset']['class'])
    dataset = data_class(system_info['datasets_path'], system_info["sim_root"], config['dataset'], gt_caching=True, feature_caching=False)

    trainer = TrainerDetr(
            config['trainer'], experiment, dataset, config['data_split'],
            with_norm=True, with_visualization=config['trainer']['with_visualization'])
    trainer.init_randomizer()

    # --- Model ---
    model, criterion = models.build_model(config)
    model_without_ddp = model

    if distributed:
        torch.cuda.set_device(local_rank)
        model.cuda(local_rank)
        criterion.cuda(local_rank)
        model = nn.parallel.DistributedDataParallel(model, device_ids=[local_rank], find_unused_parameters=True)
        model = torch.nn.SyncBatchNorm.convert_sync_batchnorm(model)
        device = f"cuda:{local_rank}"
    else:
        device = 'cuda:0' if torch.cuda.is_available() else 'cpu'
        model.to(device)
        criterion.to(device)

    _step_trained = config["NN"].get("step-trained")
    if _step_trained is not None and os.path.exists(_step_trained):
        model.load_state_dict(torch.load(_step_trained, map_location=device)["model_state_dict"])
        print("Train::Info::Load Pre-step-trained model: {}".format(_step_trained))

    n_parameters = sum(p.numel() for p in model.parameters() if p.requires_grad)
    print(f'Train::Info::Number of params: {n_parameters}')

    if not args.test_only:
        trainer.fit(model, model_without_ddp, criterion, rank if distributed else 0, config)
    else:
        if "loss" in config:
            config["loss"]["lepoch"] = -1
        config.setdefault("NN", {}).setdefault("loss", {})["lepoch"] = -1
        if config["NN"].get("pre-trained") is None or not os.path.exists(config["NN"]["pre-trained"]):
            print("Train::Error:Pre-trained model should be set for test only mode")
            raise ValueError("Pre-trained model should be set for test")

    # --- Final evaluation ----
    if rank == 0:
        try:
            model.load_state_dict(experiment.get_best_model()['model_state_dict'])
        except Exception as e:
            print(f'Train::Warning::could not load best checkpoint for final eval ({e}); evaluating current model')
        datawrapper = trainer.datawraper
        final_metrics = eval_detr_metrics(model, criterion, datawrapper, rank, 'validation')
        experiment.add_statistic('valid_on_best', final_metrics, log='Validation metrics')
        pprint(final_metrics)
        final_metrics = eval_detr_metrics(model, criterion, datawrapper, rank, 'test')
        experiment.add_statistic('test_on_best', final_metrics, log='Test metrics')
        pprint(final_metrics)
