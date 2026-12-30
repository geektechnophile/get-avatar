#!/usr/bin/env bash
# Download the released SewFormer weights (+ optionally SewFactory data)
# from Hugging Face and record checksums.
#
# BEFORE RUNNING:
#   1. Open https://huggingface.co/liulj/sewformer and confirm the exact
#      checkpoint filename (upstream configs expect
#      Detr2d-V6-final-dif-ce-focal-schd-agp_checkpoint_37.pth).
#   2. Open https://huggingface.co/datasets/liulj/sewfactory and check the
#      total size / folder layout. The full dataset is ~1M images — on a
#      1 TB SSD it fits, but downloading everything is slow. For v2
#      fine-tuning you only need a SUBSET (see Phase 3 plan): download
#      selected folders with --include patterns instead of the full repo.
#
# Requires: pip install huggingface_hub   (or use `hf` CLI on new versions)
set -euo pipefail

UPSTREAM_ROOT="${1:-./sewformer}"   # patched sail-sg/sewformer clone root
CKPT_DIR="${UPSTREAM_ROOT}/Sewformer/assets/ckpts"
DATA_DIR="${UPSTREAM_ROOT}/data/sewfactory"
mkdir -p "${CKPT_DIR}" "${DATA_DIR}"

echo "==> Downloading released checkpoint (liulj/sewformer) into ${CKPT_DIR}"
# Prefer the modern `hf` CLI; fall back to huggingface-cli.
if command -v hf >/dev/null 2>&1; then
  hf download liulj/sewformer --local-dir "${CKPT_DIR}"
else
  huggingface-cli download liulj/sewformer --local-dir "${CKPT_DIR}"
fi

echo "==> Recording checksums"
( cd "${CKPT_DIR}" && sha256sum ./*.pth | tee SHA256SUMS.txt )

cat <<'EOF'

==> Checkpoint done. SewFactory dataset: pick ONE of:
  # (a) Full dataset (slow, large — check size on the HF page first):
  hf download --repo-type dataset liulj/sewfactory --local-dir data/sewfactory
  # (b) Subset by folder/include patterns (recommended for 8 GB fine-tune):
  hf download --repo-type dataset liulj/sewfactory --local-dir data/sewfactory \
      --include "<folder-glob>"
  # (c) Python API with allow_patterns=... (same effect)

After download, verify the layout GarmentDetrDataset expects:
  <datasets_path>/<garment-folder>/renders/*.png   (sim images)
  <datasets_path>/<garment-folder>/static/...     (GT pattern JSONs)
  <sim_root>/<garment-folder>/<same filenames>    (sim2real images)
and point Sewformer/system.json datasets_path / sim_root at them.
EOF
