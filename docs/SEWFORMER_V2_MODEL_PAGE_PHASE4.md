# SewFormer v2 — Phase 4: Updated Project / Model Page (draft)

> Draft for the Hugging Face model card + GitHub project page. The
> HF-ready short version lives at `sewformer_v2/model_card.md` — keep the
> two in sync. Bracketed items `[TBD]` are filled only after Phase 3
> gates G1–G5 measure them. Paper numbers are labelled as the upstream
> authors' results everywhere they appear.

---

# SewFormer v2: Sewing-Pattern Reconstruction from a Single Image — Geometry-Consistent, 8 GB-Ready

**Given one photo of a clothed person, recover the garment's sewing
pattern** — the flat 2D panels, Bézier edges and stitch graph that a
tailor sews into the garment — plus each panel's 3D rotation/translation.

*Unofficial derivative of SewFormer (Liu et al., SIGGRAPH Asia 2023,
Sea AI Lab). Attribution & licensing: see §7 — the original must be cited.*

## 1. Why v2 exists

The 2023 release proved single-image sewing-pattern recovery on synthetic
data, but as shipped it cannot be run: training dies on a leftover
debugger breakpoint, the SewFactory eval flag is undefined, ImageNet
backbone pretraining (stated in the paper) is hard-disabled in code,
dependencies are incomplete/unpinned, stitch decoding ignores edge-length
compatibility, and there is no license. v2 fixes the engineering, adds a
deterministic geometry-repair stage, fine-tunes efficiently on a single
8 GB GPU, and measures everything against the frozen baseline.

## 2. Key innovations over the original release

1. **Geometry-consistent post-processing (new).** Predicted panels are
   projected to exact loop closure; stitched edge pairs are matched by
   embedding similarity *and* rest-length compatibility, then harmonised
   to equal length — the two constraints every physical sewing pattern
   must satisfy. A validity scorer (loop residual, stitch mismatch,
   self-intersections) enables best-of-N selection over candidates.
2. **Reproducibility pack (new).** Verified patch (`0001-baseline-fixes`)
   for the upstream blockers above; complete pinned dependencies;
   checkpoint download with SHA-256 verification; offline-mode training.
3. **Single-GPU fine-tune recipe (new).** Frozen-backbone subset
   fine-tune from the released checkpoint, sized and measured for 8 GB
   VRAM (paper recipe: 8×A100). `[TBD: measured gain after G5]`
4. **Clean inference API + SVG export (new).** One `predict()` call returns
   panel/stitch dicts and a renderable pattern sheet — no wandb, dataset
   class, or Maya required downstream.

Inherited unchanged from the original (credit where due): the SewFactory
dataset and human-texture synthesis, the two-level transformer (panel →
edge decoding), `L_shape` support-vector loss, `L_SMPL` pose regulariser,
and stitch-similarity decoding.

## 3. Architecture overview

```
photo ─▶ white-pad + resize 384² ─▶ ResNet-50 (dilated, frozen BN)
      ─▶ Transformer encoder (6L, d=256)
      ─▶ Panel decoder (6L): 23 semantic panel queries + SMPL joint queries
             ├─ per-panel rotation (quaternion) + translation
             └─ coarse edges ─▶ Edge decoder (6L): 322 edge queries
                    ├─ Bézier edge params [dx, dy, cs0, cs1] + existence
                    └─ edge embeddings ─▶ similarity matrix
      ─▶ v2 post-process: length-aware stitch matching
             → length harmonisation → loop-closure projection → validity score
      ─▶ panels + stitches (dict / SVG)
```
(Full detail: original paper §4; v2 additions are the bottom stage —
everything above the similarity matrix is the frozen upstream model
unless fine-tuned per §2.3.)

## 4. Comparison layout (visual results)

`[TBD after G1/G5: columns = Input photo | Baseline pattern | v2 pattern | Validity report; rows = success, occlusion, real-photo failure cases. Use SVG sheets from pattern_to_svg — no Maya needed. Upstream teaser/results images at sewformer.github.io may be reused with credit for the "original paper" column.]`

## 5. Quickstart

```bash
git clone https://github.com/sail-sg/sewformer && cd sewformer
git apply ../sewformer_v2/patches/0001-baseline-fixes.patch
pip install torch torchvision --index-url https://download.pytorch.org/whl/cu121
pip install -r ../sewformer_v2/requirements.txt
bash ../sewformer_v2/scripts/download_baseline.sh .
cd Sewformer
python inference.py -c ../sewformer_v2/configs/inference.yaml \
    -d assets/data/deepfashion -t deepfashion -o outputs/deepfashion
```
Programmatic: `SewFormerPredictor(...).predict("photo.jpg")` →
`(pattern, stitches, validity_report)`. See `sewformer_v2/README.md`.

## 6. Benchmark summary

Original paper, SewFactory test (upstream authors' numbers):

| Model | Panel L2 ↓ | Rot L2 ↓ | Trans L2 ↓ | #Panel ↑ | #Edges ↑ | Stitch F1 ↑ |
|---|---|---|---|---|---|---|
| SewFormer (2023) | 3.57 | 0.0205 | 0.693 | 88.7% | 97.5% | 95.7% |
| NeuralTailor (2022 baseline) | 4.41 | 0.0300 | 1.050 | 83.6% | 97.8% | 84.5% |

v2 measurements on a frozen held-out split (8 GB GPU): `[TBD — table in
docs/SEWFORMER_V2_IMPLEMENTATION_PLAN_PHASE3.md §5; raw vs +postprocess vs
fine-tuned, with latency/VRAM]`. Do not compare v2 rows to the paper row
as if same-split.

## 7. Limitations, attribution, citation

**Limitations.** Template-locked garment zoo (23 panel classes);
synthetic-trained (real photos: validity/human-rated, no pattern GT);
occluded/back panels are prior-driven inferences; post-processing cannot
create panels the model missed; single-image scale ambiguity remains.

**Attribution & license.** Code written for v2 is Apache-2.0. The
upstream repository shipped without a license — upstream code/checkpoint/
dataset remain the original authors' work (Sea AI Lab); weight
redistribution follows the permission outcome in
`docs/SEWFORMER_V2_ROADMAP_PHASE2.md §5` `[update before publishing]`.
SewFormer v2 is an unofficial derivative, not endorsed by the authors.

**Please cite the original paper for any use:**
```bibtex
@article{liu2023sewformer,
  author  = {Liu, Lijuan and Xu, Xiangyu and Lin, Zhijie and Liang, Jiabin and Yan, Shuicheng},
  title   = {Towards Garment Sewing Pattern Reconstruction from a Single Image},
  journal = {ACM Transactions on Graphics (SIGGRAPH Asia)},
  year    = {2023}
}
```
