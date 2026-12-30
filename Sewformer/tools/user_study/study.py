"""User-study harness for the texture-effectiveness protocol (Section 5.6).

Paper protocol: 51 DeepFashion images, rendered under three training-data
variants (without synthesized texture / SURREAL scanned texture / SewFactory
synthesized texture), ranked 1 (best) .. 3 by 45 subjects, with 0 for
failed renderings; Table 4 reports the mean score per variant.

This tool generates a self-contained HTML questionnaire implementing that
protocol (randomized variant order per item, rank 1-3 or 0=fail per
variant, responses downloadable as JSON) and tallies responses into the
Table-4 statistics. Recruiting subjects and obtaining the variant renders
remain external steps; everything computable is implemented and tested.

Usage:
    python study.py make --items items.json --out study.html [--seed 0]
    python study.py tally responses.json

items.json: [{"id": "...", "image": "path.png",
              "variants": {"no_texture": "a.png", "surreal": "b.png", "ours": "c.png"}}]
responses.json: [{"item": "...", "variant": "...", "rank": 1..3|0}, ...]
"""
import argparse
import html
import json
import random
import sys
from collections import defaultdict


def build_questionnaire(items, seed=0):
    rng = random.Random(seed)
    blocks = []
    for item in items:
        variants = list(item['variants'].items())
        rng.shuffle(variants)  # blind, per-item randomized presentation order
        rows = []
        for name, path in variants:
            rows.append(
                f'<div class="variant"><img src="{html.escape(path)}" alt="">'
                f'<label>{html.escape(name)} '
                f'<input type="number" min="0" max="{len(variants)}" step="1" '
                f'data-item="{html.escape(str(item["id"]))}" '
                f'data-variant="{html.escape(name)}" value="1"></label></div>')
        blocks.append(
            f'<section><h3>Item {html.escape(str(item["id"]))}</h3>'
            f'<img class="source" src="{html.escape(item.get("image", ""))}" alt="">'
            + ''.join(rows) + '</section>')
    script = """
<script>
function collect(){
  var out=[];
  document.querySelectorAll('input[data-item]').forEach(function(inp){
    out.push({item: inp.dataset.item, variant: inp.dataset.variant,
              rank: parseInt(inp.value||'0',10)});
  });
  var blob = new Blob([JSON.stringify(out,null,2)], {type:'application/json'});
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'responses.json'; a.click();
}
</script>"""
    return ('<!DOCTYPE html><html><head><meta charset="utf-8">'
            '<title>SewFormer texture user study</title>'
            '<style>img{max-width:320px} .source{max-width:480px} '
            '.variant{display:inline-block;margin:8px;vertical-align:top}</style>'
            '</head><body><h1>Rank the garment renders (1=best .. 3, 0=failed)</h1>'
            + ''.join(blocks)
            + '<button onclick="collect()">Download responses.json</button>'
            + script + '</body></html>')


def tally(responses):
    """Table-4 statistics: mean rank (0 = failed rendering) per variant."""
    by_variant = defaultdict(list)
    for r in responses:
        by_variant[r['variant']].append(int(r['rank']))
    result = {}
    for variant, ranks in sorted(by_variant.items()):
        n = len(ranks)
        fails = sum(1 for x in ranks if x == 0)
        result[variant] = {
            'n': n,
            'mean_rank': sum(ranks) / n if n else 0.0,
            'fail_rate': fails / n if n else 0.0,
        }
    return result


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest='cmd', required=True)
    pm = sub.add_parser('make')
    pm.add_argument('--items', required=True)
    pm.add_argument('--out', required=True)
    pm.add_argument('--seed', type=int, default=0)
    pt = sub.add_parser('tally')
    pt.add_argument('responses')
    args = ap.parse_args(argv)

    if args.cmd == 'make':
        with open(args.items) as f:
            items = json.load(f)
        with open(args.out, 'w') as f:
            f.write(build_questionnaire(items, seed=args.seed))
        print(f'study: wrote {args.out} for {len(items)} items')
        return 0
    with open(args.responses) as f:
        responses = json.load(f)
    result = tally(responses)
    print(json.dumps(result, indent=2))
    return 0


if __name__ == '__main__':
    sys.exit(main())
