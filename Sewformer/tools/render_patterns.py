"""Render sewing-pattern panels to SVG sheets (paper Fig. 9 style views).

Consumes pattern specification JSONs (``pattern.panels[name]`` with
``vertices`` and ``edges[].endpoints``/``curvature`` -- the format written
by ``NNSewingPanel.serialize`` and shipped in ``SewFactory/meta_infos``)
and lays panels out on a tiled sheet. Curved edges are sampled as
quadratic Beziers using the repository convention
(``control = start + cs0*(end-start) + cs1*perp(end-start)``).

Views: ``front`` / ``back`` filter panels by name (paper compares front
and back panel views); ``all`` renders everything.

Pure stdlib. Usage:
    python render_patterns.py SPEC.json --out sheet.svg [--view front|back|all]
"""
import argparse
import json
import math
import sys

PALETTE = ['#4e79a7', '#f28e2b', '#e15759', '#76b7b2', '#59a14f', '#edc949',
           '#af7aa1', '#ff9da7', '#9c755f', '#bab0ab', '#86bcb6', '#3366cc']


def _bezier_points(start, end, curvature, samples=14):
    sx, sy = start
    ex, ey = end
    if not curvature:
        return [(sx + (ex - sx) * t / samples, sy + (ey - sy) * t / samples)
                for t in range(1, samples + 1)]
    cs0, cs1 = float(curvature[0]), float(curvature[1])
    dx, dy = ex - sx, ey - sy
    cx, cy = sx + cs0 * dx - cs1 * dy, sy + cs0 * dy + cs1 * dx
    pts = []
    for i in range(1, samples + 1):
        t = i / samples
        x = (1 - t) ** 2 * sx + 2 * t * (1 - t) * cx + t ** 2 * ex
        y = (1 - t) ** 2 * sy + 2 * t * (1 - t) * cy + t ** 2 * ey
        pts.append((x, y))
    return pts


def panel_outline(panel):
    """Sampled outline points of one panel (vertices + Bezier curvature)."""
    verts = [tuple(map(float, v)) for v in panel.get('vertices', [])]
    edges = panel.get('edges', [])
    if not verts:
        return []
    pts = [verts[0]]
    for e in edges:
        ends = e.get('endpoints', [])
        if len(ends) != 2:
            continue
        s, t = verts[int(ends[0])], verts[int(ends[1])]
        pts.extend(_bezier_points(s, t, e.get('curvature')))
    return pts


def view_filter(name, view):
    if view == 'all':
        return True
    low = name.lower()
    if view == 'front':
        return 'back' not in low
    if view == 'back':
        return 'back' in low
    return True


def render_svg(spec, title='', view='all', tile=320, cols=4):
    pattern = spec.get('pattern', spec)
    panels = pattern.get('panels', {})
    names = [n for n in panels if view_filter(n, view) and panels[n].get('vertices')]
    if not names:
        names = [n for n in panels if panels[n].get('vertices')]
    outlines = {n: panel_outline(panels[n]) for n in names}
    rows = max(1, math.ceil(len(names) / cols)) if names else 1
    width, height = cols * tile, rows * tile + 40
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" '
           f'viewBox="0 0 {width} {height}">',
           f'<rect width="100%" height="100%" fill="white"/>']
    if title:
        out.append(f'<text x="10" y="24" font-family="sans-serif" font-size="16">{title}</text>')
    for k, name in enumerate(names):
        pts = outlines[name]
        if not pts:
            continue
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        minx, maxx, miny, maxy = min(xs), max(xs), min(ys), max(ys)
        span = max(maxx - minx, maxy - miny, 1e-6)
        ox = (k % cols) * tile
        oy = (k // cols) * tile + 40
        pad = 24
        scale = (tile - 2 * pad) / span
        path = []
        for (x, y) in pts:
            px = ox + pad + (x - minx) * scale + ((tile - 2 * pad) - (maxx - minx) * scale) / 2
            py = oy + pad + (y - miny) * scale + ((tile - 2 * pad) - (maxy - miny) * scale) / 2
            path.append(f'{px:.1f},{py:.1f}')
        color = PALETTE[k % len(PALETTE)]
        out.append(f'<polygon points="{" ".join(path)}" fill="{color}" fill-opacity="0.35" '
                   f'stroke="{color}" stroke-width="2"/>')
        label = name.replace('&', '&amp;').replace('<', '&lt;')
        out.append(f'<text x="{ox + pad}" y="{oy + tile - 8}" font-family="sans-serif" '
                   f'font-size="13">{label}</text>')
    out.append('</svg>')
    return '\n'.join(out)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('spec', help='pattern specification JSON')
    ap.add_argument('--out', required=True, help='output SVG path')
    ap.add_argument('--view', choices=['front', 'back', 'all'], default='all')
    ap.add_argument('--cols', type=int, default=4)
    args = ap.parse_args(argv)
    with open(args.spec) as f:
        spec = json.load(f)
    svg = render_svg(spec, title=args.spec, view=args.view, cols=args.cols)
    with open(args.out, 'w') as f:
        f.write(svg)
    print(f'render_patterns: wrote {args.out} (view={args.view})')
    return 0


if __name__ == '__main__':
    sys.exit(main())
