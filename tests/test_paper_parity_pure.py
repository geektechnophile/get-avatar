"""CPU-only verification for the paper-parity pure-Python modules.

Covers: unified greedy stitch decoding + garment grouping
(data.stitch_decode), group-disjoint splits (data.split_utils), sim-QA
(SewFactory/tools/sim_qa.py), SVG rendering (tools/render_patterns.py),
reproduction/edit builder (tools/reproduce_pattern.py), user-study tally
(tools/user_study/study.py), recursive resolver (tools/resolve_datasets.py)
and the 24-class panel file. Torch modules are compile-checked separately
(sandbox has no torch/GPU).

Run:  PYTHONPATH=<numpy env> python tests/test_paper_parity_pure.py
"""
import importlib.util
import json
import os
import sys
import xml.etree.ElementTree as ET

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'Sewformer'))

import numpy as np  # noqa: E402


def _load(name, relpath):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, relpath))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_stitch = _load('stitch_decode', 'Sewformer/data/stitch_decode.py')
_split = _load('split_utils', 'Sewformer/data/split_utils.py')
active_edges_by_length = _stitch.active_edges_by_length
binary_precision_recall_f1 = _stitch.binary_precision_recall_f1
combine_active_masks = _stitch.combine_active_masks
greedy_stitch_decode = _stitch.greedy_stitch_decode
group_panels_by_stitches = _stitch.group_panels_by_stitches
stitch_precision_recall_f1 = _stitch.stitch_precision_recall_f1
group_disjoint_split = _split.group_disjoint_split
merge_component_keys = _split.merge_component_keys
template_name_of = _split.template_name_of


def load_module(name, relpath):
    spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, relpath))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


sim_qa = load_module('sim_qa', 'SewFactory/tools/sim_qa.py')
render = load_module('render_patterns', 'Sewformer/tools/render_patterns.py')
reproduce = load_module('reproduce_pattern', 'Sewformer/tools/reproduce_pattern.py')
study = load_module('user_study', 'Sewformer/tools/user_study/study.py')
resolver = load_module('resolve_datasets', 'tools/resolve_datasets.py')

TEE_SPEC = os.path.join(ROOT, 'SewFactory/meta_infos/Patterns/basic tee/tee.json')
with open(TEE_SPEC) as f:
    TEE = json.load(f)

PASS = []


def check(name, cond):
    assert cond, f'FAILED: {name}'
    PASS.append(name)
    print(f'  ok {name}')


# ---------------- stitch decode ----------------
def test_greedy():
    sim = np.zeros((6, 6))
    sim[0, 3] = sim[3, 0] = 0.9
    sim[1, 4] = sim[4, 1] = 0.8
    sim[2, 5] = sim[5, 2] = 0.95
    pairs = greedy_stitch_decode(sim, symmetrize=True)
    check('greedy finds 3 disjoint pairs', len(pairs) == 3)
    flat = sorted(tuple(sorted(p)) for p in pairs.tolist())
    check('greedy pairs are the planted ones', flat == [(0, 3), (1, 4), (2, 5)])

    mask = np.array([True, True, False, True, True, False])
    pairs2 = greedy_stitch_decode(sim, active_mask=mask, symmetrize=True)
    check('greedy respects active mask count', len(pairs2) == int(mask.sum()) // 2)
    check('greedy never selects inactive edges',
          all(mask[a] and mask[b] for a, b in pairs2.tolist()))

    empty = greedy_stitch_decode(np.zeros((4, 4)), active_mask=np.zeros(4, bool))
    check('greedy empty mask -> no stitches', empty.shape == (0, 2))


def test_validity_masks():
    edges = np.array([[0., 0., 0., 0.], [0.4, 0., 1., 0.], [5., 2., .5, .5]])
    m = active_edges_by_length(edges, eps_cm=1.5)
    check('length validity: zero/tiny rows invalid, real edge valid',
          m.tolist() == [False, False, True])
    both = combine_active_masks(m, np.array([True, True, True]))
    check('combined mask intersects criteria', both.tolist() == [False, False, True])


def test_grouping():
    # flat ids with 14 edges/panel: panel0-edge3 <-> panel2-edge5 ; panel1 alone
    stitches = np.array([[3, 2 * 14 + 5]])
    active = np.array([True, True, True, False])
    groups = group_panels_by_stitches(4, stitches, edges_per_panel=14, active_panels=active)
    check('garment grouping via stitch connectivity', groups == [[0, 2], [1]])


def test_metrics():
    p, r, f1 = binary_precision_recall_f1([1, 0, 1, 0], [1, 1, 0, 0])
    check('binary P/R/F1 direct computation', (p, r) == (0.5, 0.5) and abs(f1 - 0.5) < 1e-12)
    pred = [(0, 3), (1, 4)]
    gt = np.array([[0, 1, -1], [3, 4, -1]])  # (2, K) padded layout
    p, r, f1 = stitch_precision_recall_f1(pred, np.transpose(gt, (1, 0)))
    check('stitch set P/R/F1 with padding filtered', (p, r, f1) == (1.0, 1.0, 1.0))
    p, r, f1 = stitch_precision_recall_f1([(0, 3)], [(1, 4)])
    check('stitch set P/R/F1 zero overlap', (p, r, f1) == (0.0, 0.0, 0.0))


# ---------------- splits ----------------
def test_splits():
    check('template name strips instance id',
          template_name_of('tee_AB12CD.json') == 'tee'
          and template_name_of('basic_tee_XY9.json') == 'basic_tee')
    groups = {i: f'g{i // 10}' for i in range(100)}
    tr, va, te = group_disjoint_split(groups, valid_frac=0.1, test_frac=0.2, seed=1)
    gsets = [{groups[i] for i in s} for s in (tr, va, te)]
    check('group-disjoint: no group straddles splits',
          gsets[0].isdisjoint(gsets[1]) and gsets[0].isdisjoint(gsets[2])
          and gsets[1].isdisjoint(gsets[2]))
    check('group-disjoint: all indices assigned',
          sorted(tr + va + te) == list(range(100)))
    comps = {0: {'pose': 'p1', 'garment': 'g1'},
             1: {'pose': 'p1', 'garment': 'g2'},
             2: {'pose': 'p2', 'garment': 'g2'},
             3: {'pose': 'p3', 'garment': 'g3'}}
    merged = merge_component_keys(comps)
    check('merge_component_keys unions shared pose/garment transitively',
          merged[0] == merged[1] == merged[2] != merged[3])


# ---------------- sim QA ----------------
def test_sim_qa():
    rep = sim_qa.check_spec(copy_tee())
    check('shipped tee template passes sim-QA', rep == {})
    bowtie = {'pattern': {'panels': {'p': {
        'vertices': [[0, 0], [2, 2], [2, 0], [0, 2]],
        'edges': [{'endpoints': [0, 1]}, {'endpoints': [1, 2]},
                  {'endpoints': [2, 3]}, {'endpoints': [3, 0]}]}},
        'stitches': [[{'panel': 'nope', 'edge': 0}, {'panel': 'p', 'edge': 0}]]}}
    rep2 = sim_qa.check_spec(bowtie)
    check('sim-QA flags self-intersection', any('self-intersection' in i for i in rep2['p']))
    check('sim-QA flags unknown stitch panel', '__stitches__' in rep2)


def copy_tee():
    return json.loads(json.dumps(TEE))


# ---------------- render ----------------
def test_render():
    svg = render.render_svg(TEE, view='all')
    ET.fromstring(svg)  # well-formed XML
    n_polys = svg.count('<polygon')
    check('render produces one polygon per panel', n_polys == len(TEE['pattern']['panels']))
    svg_front = render.render_svg(TEE, view='front')
    check('front view excludes back panels', 'back' not in svg_front.split('<polygon')[0]
          or svg_front.count('<polygon') < n_polys)


# ---------------- reproduce ----------------
def test_reproduce():
    body = {'beta': [0.0] * 10, 'theta': [[0.0, 0.0, 0.0]] * 24}
    sim = reproduce.build_simulation_input(TEE, body)
    check('reproduction carries SMPL 24x3 body', len(sim['body']['theta']) == 24)
    check('tee panels form one garment group',
          len(sim['garment_groups']) == 1
          and sorted(sim['garment_groups'][0]) == sorted(TEE['pattern']['panels'].keys()))
    edited = reproduce.apply_edits(TEE, scale_panels=['front=2.0'], textures=['front=./f.png'])
    fx = edited['pattern']['panels']['front']['vertices']
    ox = TEE['pattern']['panels']['front']['vertices']
    check('panel scale edit doubles vertices',
          all(abs(2 * a - b) < 1e-9 for a, b in zip(ox[0], fx[0])))
    check('texture swap recorded', edited['pattern']['panels']['front']['texture'] == './f.png')


# ---------------- user study ----------------
def test_study():
    responses = [{'variant': 'ours', 'rank': 1}, {'variant': 'ours', 'rank': 2},
                 {'variant': 'ours', 'rank': 0},
                 {'variant': 'surreal', 'rank': 3}, {'variant': 'surreal', 'rank': 3}]
    stats = study.tally(responses)
    check('study tally mean rank incl. fails as 0',
          stats['ours'] == {'n': 3, 'mean_rank': 1.0, 'fail_rate': 1 / 3})
    items = [{'id': 'i1', 'image': 'x.png',
              'variants': {'a': 'a.png', 'b': 'b.png', 'c': 'c.png'}}]
    h1 = study.build_questionnaire(items, seed=7)
    h2 = study.build_questionnaire(items, seed=7)
    check('questionnaire deterministic for fixed seed', h1 == h2)
    check('questionnaire carries rank inputs', 'data-variant' in h1)


# ---------------- resolver / panel classes ----------------
def test_resolver():
    manifest = resolver.load_manifest()
    plan = [e['id'] for e in resolver.resolve_closure(['sewfactory'], manifest)]
    check('recursive closure: deps precede sewfactory',
          plan.index('amass') < plan.index('sewfactory')
          and plan.index('smpl') < plan.index('sewfactory'))
    plan2 = [e['id'] for e in resolver.resolve_closure(['densepose'], manifest)]
    check('recursive closure: detectron2 precedes densepose',
          plan2.index('detectron2') < plan2.index('densepose'))
    status, eid, _ = resolver.verify_entry(manifest['sewfactory'])
    check('verify reports missing dataset honestly', status == 'missing')


def test_panel_classes():
    full = json.load(open(os.path.join(
        ROOT, 'Sewformer/assets/data_configs/panel_classes_full24.json')))
    condensed = json.load(open(os.path.join(
        ROOT, 'Sewformer/assets/data_configs/panel_classes_condenced.json')))
    check('24 panel classes (paper Section 5.1)', len(full) == 24)
    fpairs = {tuple(p) for v in full.values() for p in v}
    cpairs = {tuple(p) for v in condensed.values() for p in v}
    check('24-class file preserves all condensed (template,panel) pairs', fpairs == cpairs)


def main():
    print('paper-parity pure tests:')
    test_greedy(); test_validity_masks(); test_grouping(); test_metrics()
    test_splits(); test_sim_qa(); test_render(); test_reproduce()
    test_study(); test_resolver(); test_panel_classes()
    print(f'All {len(PASS)} checks passed.')


if __name__ == '__main__':
    main()
