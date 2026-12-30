# NOTICE — attribution and upstream rights status

## Original work (not authored by this project)

SewFormer v2 builds on:

> Lijuan Liu, Xiangyu Xu, Zhijie Lin, Jiabin Liang, Shuicheng Yan.
> **Towards Garment Sewing Pattern Reconstruction from a Single Image.**
> *ACM Transactions on Graphics (SIGGRAPH Asia 2023)*.
> arXiv:2311.04218 · Project: https://sewformer.github.io/
> Code: https://github.com/sail-sg/sewformer · Dataset:
> https://huggingface.co/datasets/liulj/sewfactory · Weights:
> https://huggingface.co/liulj/sewformer

All upstream code, the released checkpoint, and the SewFactory dataset are
the work of the original authors (Sea AI Lab; Xi'an Jiaotong University).
**Please cite the paper above if you use SewFormer v2.**

## Upstream licensing status (as audited 2026-12-30)

The upstream repository at commit `281202a` ("attach_config") contains **no
LICENSE file**. In the absence of a license, upstream material is
all-rights-reserved by default. Consequences for this project:

- `sewformer_v2/` contains only **new** code written for v2 (geometry /
  post-processing package, configs, scripts, docs) under Apache-2.0
  (see `LICENSE`), plus a small compatibility **patch** to upstream files
  (`patches/0001-baseline-fixes.patch`) that users apply to their own clone.
- Upstream code and weights are **not vendored** in this repository.
- **Do not redistribute upstream checkpoints** (raw or fine-tuned) until
  upstream permission / terms are confirmed. The v2 release plan (Phase 2
  roadmap) targets Apache-2.0 for v2 artifacts contingent on that
  permission, with a CC-BY-NC research-only fallback for weights.

## Trademarks / affiliation

"SewFormer" and "SewFactory" refer to the original authors' work. This
project is an unofficial derivative and is not endorsed by Sea AI Lab or
the authors.
