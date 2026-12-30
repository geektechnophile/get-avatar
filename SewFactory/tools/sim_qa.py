"""Simulation QA for SewFactory pattern specifications.

Automated replacement for the paper's "simulations that fail are manually
removed" step (Section 3.1): validates every panel of a specification JSON
(``pattern.panels``) for

* loop closure      -- the last edge must return to vertex 0;
* self-intersection -- non-adjacent edges (chords through vertices) must
  not cross;
* degenerate edges  -- zero-length chords or repeated vertices;
* stitch validity   -- every stitch must reference an existing panel/edge.

Usage:
    python sim_qa.py SPEC.json [SPEC.json ...]
    python sim_qa.py --root PATH_TO_DATASET [--out report.json]

Exit code 0 iff all checked patterns pass. Pure stdlib.
"""
import argparse
import json
import os
import sys


def _sub(a, b):
    return (a[0] - b[0], a[1] - b[1])


def _cross(o, a, b):
    return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])


def _segments_intersect(p1, p2, p3, p4):
    d1 = _cross(p3, p4, p1)
    d2 = _cross(p3, p4, p2)
    d3 = _cross(p1, p2, p3)
    d4 = _cross(p1, p2, p4)
    return (((d1 > 0) != (d2 > 0)) and ((d3 > 0) != (d4 > 0)))


def _forms_cycle(edges, n_verts):
    pairs = []
    for e in edges:
        ends = e.get('endpoints', [])
        if len(ends) != 2:
            return False
        pairs.append((int(ends[0]), int(ends[1])))
    if len(pairs) != n_verts:
        return False
    unused = set(pairs)
    current = pairs[0][0]
    start = current
    for _ in range(len(pairs)):
        nxt = None
        for p in list(unused):
            if p[0] == current:
                nxt = p[1]
            elif p[1] == current:
                nxt = p[0]
            if nxt is not None:
                unused.discard(p)
                break
        if nxt is None:
            return False
        current = nxt
    return current == start and not unused


def check_panel(panel, eps=1e-6):
    verts = [tuple(map(float, v)) for v in panel.get('vertices', [])]
    edges = panel.get('edges', [])
    issues = []
    if len(verts) < 3:
        issues.append('panel has fewer than 3 vertices')
        return issues
    # Panels may be wound CW or CCW; closure means the edges form a single
    # cycle through all vertices (checked by traversal, orientation-free).
    if not edges or not _forms_cycle(edges, len(verts)):
        issues.append('loop not closed: edges do not form a single cycle')
    # degenerate edges / repeated vertices
    for i in range(len(verts)):
        a, b = verts[i], verts[(i + 1) % len(verts)]
        if abs(a[0] - b[0]) <= eps and abs(a[1] - b[1]) <= eps:
            issues.append(f'degenerate edge {i} (repeated vertex)')
    # self-intersection over chords (curved edges approximated by chords;
    # conservative pre-filter for the expensive Maya simulation step)
    n = len(verts)
    for i in range(n):
        a1, a2 = verts[i], verts[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue  # adjacent through closure
            b1, b2 = verts[j], verts[(j + 1) % n]
            if _segments_intersect(a1, a2, b1, b2):
                issues.append(f'self-intersection between edges {i} and {j}')
    return issues


def check_spec(spec):
    """Return {panel_name: [issues]} plus '__stitches__' issues if any."""
    pattern = spec.get('pattern', spec)
    panels = pattern.get('panels', {})
    report = {}
    for name, panel in panels.items():
        issues = check_panel(panel)
        if issues:
            report[name] = issues
    stitch_issues = []
    for si, stitch in enumerate(pattern.get('stitches', [])):
        try:
            (p_a, p_b) = stitch
        except Exception:
            stitch_issues.append(f'stitch {si}: malformed entry {stitch!r}')
            continue
        for side in (p_a, p_b):
            pname = side.get('panel')
            eidx = side.get('edge')
            if pname not in panels:
                stitch_issues.append(f'stitch {si}: unknown panel {pname!r}')
            elif not isinstance(eidx, int) or not (0 <= eidx < len(panels[pname].get('edges', []))):
                stitch_issues.append(f'stitch {si}: edge index {eidx!r} out of range for panel {pname!r}')
    if stitch_issues:
        report['__stitches__'] = stitch_issues
    return report


def collect_specs(paths, root):
    files = list(paths)
    if root:
        for dirpath, _dirs, fnames in os.walk(root):
            for fn in fnames:
                if fn.endswith('.json') and 'spec' in fn.lower():
                    files.append(os.path.join(dirpath, fn))
    return files


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('specs', nargs='*', help='specification JSON files')
    ap.add_argument('--root', default='', help='dataset root; all *spec*.json below it are checked')
    ap.add_argument('--out', default='', help='write full JSON report here')
    args = ap.parse_args(argv)

    files = collect_specs(args.specs, args.root)
    if not files:
        print('sim_qa: no specification files found', file=sys.stderr)
        return 2
    full_report, failures = {}, 0
    for fn in files:
        try:
            with open(fn) as f:
                spec = json.load(f)
        except Exception as e:
            full_report[fn] = {'__parse_error__': [str(e)]}
            failures += 1
            continue
        rep = check_spec(spec)
        full_report[fn] = rep
        if rep:
            failures += 1
            print(f'FAIL {fn}')
            for panel, issues in rep.items():
                for issue in issues:
                    print(f'  [{panel}] {issue}')
    print(f'sim_qa: checked {len(files)} files, {failures} failing')
    if args.out:
        with open(args.out, 'w') as f:
            json.dump(full_report, f, indent=2)
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
