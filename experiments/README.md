# Comparison baselines & ablations (paper Sections 5.2 / 5.3 / 5.5)

All external codebases are resolved recursively by
`tools/resolve_datasets.py` (see `tools/dataset_manifest.json`).

## Baselines

| Method | Paper | Repo (manifest id) | Notes |
|---|---|---|---|
| NeuralTailor | §5.2 Table 2 | `neuraltailor-code` (maria-korosteleva/Garment-Pattern-Estimation, MIT) | Point-cloud input method; the paper's Table 2 also retrains it with SewFormer losses on SewFactory (*NeuralTailor\**). Run via `experiments/run_baseline.py neuraltailor`. |
| SMPLicit | §5.5 Fig. 14 | `smplicit` (enriccorona/SMPLicit) | Implicit clothed-human generative model; qualitative single-view comparison. |
| ECON | §5.5 Fig. 14 | `econ` (YuliangXiu/ECON) | Explicit clothed-human optimization; qualitative comparison. |
| NSM | §5.2 | external (authors' meshes) | Compared qualitatively in the paper using the original authors' geometry; no maintained public training entrypoint — treat as qualitative reference only. |

Fetch everything, then run:

```
python tools/resolve_datasets.py fetch-github neuraltailor-code smplicit econ
python experiments/run_baseline.py neuraltailor --dry-run
python experiments/run_baseline.py neuraltailor --entrypoint <script> --data <sewfactory> --out results/nt
```

## In-repo ablations (Section 5.3, Table 3 / Fig. 11-12)

Runnable with `python train.py -c configs/ablations/<name>.yaml`:

* `one_level.yaml` — Sewformer†: panel tokens + MLP predict edges, no
  second-level edge decoder (`NN.edge_decoder_mode: one_level`).
* `no_support_vector.yaml` — `L_shape-NT`: plain outline regression
  (`loss.shape_loss_mode: plain`, `dataset.provide_aug_outlines: false`).
* `no_smpl.yaml` — w/o `L_SMPL` (`dataset.use_smpl_loss: false`).
* `no_loop.yaml` — w/o `L_loop` (loop term removed from `loss_components`).

## Qualitative / real-world evaluation (Sections 5.2, 5.4, 5.6)

* Rendered panel sheets: `python Sewformer/tools/render_patterns.py SPEC.json --out sheet.svg --view front|back`
* Real photos / DeepFashion: `python Sewformer/inference.py -t real|deepfashion -d <imgs> -o <out>`
* Reproduction on an estimated body: `python Sewformer/tools/reproduce_pattern.py --pattern SPEC.json --body BODY.json --out SIM.json` (then `SewFactory/data_generator/deepfashion_sim.py` under Maya/Qualoth).
* Texture user study (Table 4 protocol): `python Sewformer/tools/user_study/study.py make|tally`.
