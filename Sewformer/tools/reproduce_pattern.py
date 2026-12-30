"""Build a simulation input from a predicted pattern + estimated body.

Paper Section 5.4 (reproduction/editing): a recovered sewing pattern is
simulated on the input body (SMPL shape/pose estimated externally, e.g.
with RSC-Net -- Xu et al. 2020) to reproduce the garment. This tool turns
a SewFormer prediction specification JSON plus a body-parameter JSON into
the simulation-ready document consumed by
``SewFactory/data_generator/deepfashion_sim.py`` (Maya/Qualoth), including
stitch-connectivity garment groups (Section 4.3). It also implements the
basic pattern edits of Section 5.4 (panel scaling, texture-map swap) as
pure JSON transforms so they are testable without Maya.

Body JSON formats accepted:
  * ``{"beta": [10 floats], "theta": [[3 floats] x 24]}`` (SMPL axis-angle)
  * ``{"shape": [...], "pose": [...]}`` aliases
  * RSC-Net style ``{"smpl": {"betas": ..., "poses": ...}}``

Usage:
    python reproduce_pattern.py --pattern SPEC.json --body BODY.json --out SIM.json
    python reproduce_pattern.py --pattern SPEC.json --body BODY.json --out SIM.json \
        --scale-panel front=1.05 --texture front=./fabric.png
"""
import argparse
import copy
import json
import sys


def _find(parent, keys):
    if isinstance(parent, dict):
        for k in keys:
            if k in parent:
                return parent[k]
        for v in parent.values():
            found = _find(v, keys)
            if found is not None:
                return found
    return None


def extract_body(body_json):
    beta = _find(body_json, ['beta', 'betas', 'shape', 'body_shape'])
    theta = _find(body_json, ['theta', 'poses', 'pose', 'body_pose'])
    if beta is None or theta is None:
        raise ValueError('body JSON must provide shape (beta[10]) and pose (theta[24x3])')
    beta = [float(x) for x in list(beta)[:10]]
    theta = [[float(x) for x in row] for row in list(theta)[:24]]
    if len(beta) != 10:
        raise ValueError(f'expected beta with 10 components, got {len(beta)}')
    if len(theta) != 24 or any(len(r) != 3 for r in theta):
        raise ValueError(f'expected theta with 24x3 axis-angle rows, got {len(theta)} rows')
    return {'beta': beta, 'theta': theta}


def garment_groups_from_spec(pattern):
    """Connected components over stitch graph (panel names), Section 4.3."""
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    panels = pattern.get('panels', {})
    for name in panels:
        find(name)
    for stitch in pattern.get('stitches', []) or []:
        try:
            a, b = stitch
            union(a['panel'], b['panel'])
        except Exception:
            continue
    groups = {}
    for name in panels:
        groups.setdefault(find(name), []).append(name)
    return sorted((sorted(g) for g in groups.values()), key=lambda g: g[0])


def apply_edits(spec, scale_panels=None, textures=None):
    spec = copy.deepcopy(spec)
    pattern = spec.get('pattern', spec)
    panels = pattern.get('panels', {})
    for item in scale_panels or []:
        name, factor = item.split('=')
        factor = float(factor)
        if name not in panels:
            raise ValueError(f'--scale-panel: unknown panel {name!r}')
        panel = panels[name]
        panel['vertices'] = [[x * factor, y * factor] for x, y in panel.get('vertices', [])]
        tr = panel.get('translation')
        if tr and len(tr) >= 2:
            panel['translation'] = [tr[0] * factor, tr[1] * factor] + list(tr[2:])
    for item in textures or []:
        name, path = item.split('=', 1)
        if name not in panels:
            raise ValueError(f'--texture: unknown panel {name!r}')
        panels[name]['texture'] = path
    return spec


def build_simulation_input(pattern_spec, body_json, scale_panels=None, textures=None):
    edited = apply_edits(pattern_spec, scale_panels, textures)
    pattern = edited.get('pattern', edited)
    return {
        'body': extract_body(body_json),
        'pattern': pattern,
        'garment_groups': garment_groups_from_spec(pattern),
        'source': 'SewFormer reproduction (Section 5.4): simulate with '
                  'SewFactory/data_generator/deepfashion_sim.py (Maya/Qualoth)',
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--pattern', required=True)
    ap.add_argument('--body', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--scale-panel', action='append', default=[],
                    help='PANEL=FACTOR (repeatable)')
    ap.add_argument('--texture', action='append', default=[],
                    help='PANEL=PATH (repeatable)')
    args = ap.parse_args(argv)
    with open(args.pattern) as f:
        pattern_spec = json.load(f)
    with open(args.body) as f:
        body_json = json.load(f)
    sim = build_simulation_input(pattern_spec, body_json,
                                 scale_panels=args.scale_panel,
                                 textures=args.texture)
    with open(args.out, 'w') as f:
        json.dump(sim, f, indent=2)
    print(f'reproduce_pattern: wrote {args.out}; garment groups: {sim["garment_groups"]}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
