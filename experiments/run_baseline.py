"""Run external comparison baselines (paper Sections 5.2/5.5) against SewFormer.

The comparison methods (NeuralTailor, SMPLicit, ECON, NSM) are independent
codebases with their own environments/licenses; this harness resolves them
from ``tools/dataset_manifest.json``, verifies the checkout and an
entrypoint, and invokes it with explicit data/output arguments. It never
fabricates results: missing checkouts/entrypoints fail loudly with the
exact resolver command to fix it.

Examples:
    python experiments/run_baseline.py neuraltailor --entrypoint test.py \
        --data external/sewfactory --out results/neuraltailor
    python experiments/run_baseline.py smplicit --dry-run
    python experiments/run_baseline.py econ --entrypoint inference.py -- --help
"""
import argparse
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, 'tools', 'dataset_manifest.json')

BASELINES = {
    'neuraltailor': 'neuraltailor-code',
    'smplicit': 'smplicit',
    'econ': 'econ',
}


def find_entrypoint_candidates(repo_root):
    """Discover plausible train/test entrypoints in an external checkout."""
    found = []
    for dirpath, dirs, files in os.walk(repo_root):
        # keep the scan shallow and skip vendored deps / checkpoints
        depth = os.path.relpath(dirpath, repo_root).count(os.sep)
        if depth > 2:
            dirs[:] = []
            continue
        dirs[:] = [d for d in dirs if d not in ('.git', '__pycache__', 'checkpoints', 'data')]
        for fn in files:
            low = fn.lower()
            if low in ('test.py', 'eval.py', 'inference.py', 'predict.py') or 'infer' in low:
                found.append(os.path.relpath(os.path.join(dirpath, fn), repo_root))
    return sorted(found)[:20]


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('baseline', choices=sorted(BASELINES))
    ap.add_argument('--entrypoint', default='',
                    help='entrypoint script relative to the baseline repo root')
    ap.add_argument('--data', default='', help='dataset root passed to the baseline')
    ap.add_argument('--out', default='', help='output root passed to the baseline')
    ap.add_argument('--repo-root', default='', help='override baseline checkout path')
    ap.add_argument('--dry-run', action='store_true', help='print the resolved plan, run nothing')
    ap.add_argument('extra', nargs=argparse.REMAINDER,
                    help='everything after -- is forwarded verbatim')
    args = ap.parse_args(argv)

    with open(MANIFEST) as f:
        manifest = {e['id']: e for e in json.load(f)['entries']}
    entry = manifest[BASELINES[args.baseline]]
    repo_root = args.repo_root or os.path.join(ROOT, entry.get('dest', ''))
    extra = list(args.extra)
    if extra and extra[0] == '--':
        extra = extra[1:]

    if not os.path.isdir(repo_root):
        print(f'baseline repo not found: {repo_root}\n'
              f'Fetch it with:\n  python tools/resolve_datasets.py fetch-github {entry["id"]}\n'
              f'(then resolve its dependencies: python tools/resolve_datasets.py plan {entry["id"]})',
              file=sys.stderr)
        return 2

    entrypoint = args.entrypoint
    if not entrypoint:
        candidates = find_entrypoint_candidates(repo_root)
        if not candidates:
            print(f'no entrypoint found under {repo_root}; pass --entrypoint explicitly.\n'
                  f'Checkout contents: {sorted(os.listdir(repo_root))[:20]}', file=sys.stderr)
            return 2
        print('candidate entrypoints (pass --entrypoint to select):')
        for c in candidates:
            print(f'  {c}')
        entrypoint = candidates[0]
        print(f'using first candidate: {entrypoint}')

    cmd = [sys.executable, os.path.join(repo_root, entrypoint)]
    if args.data:
        cmd += ['--data', args.data]
    if args.out:
        cmd += ['--out', args.out]
    cmd += extra

    print('[plan]', ' '.join(cmd), f'(cwd={repo_root})')
    if args.dry_run:
        return 0
    return subprocess.run(cmd, cwd=repo_root, check=False).returncode


if __name__ == '__main__':
    sys.exit(main())
