"""Recursive dependency & dataset resolver for SewFormer reproduction.

Reads ``tools/dataset_manifest.json`` and resolves the full transitive
closure of ``depends_on`` edges:

    python tools/resolve_datasets.py list
    python tools/resolve_datasets.py plan sewfactory densepose
    python tools/resolve_datasets.py fetch-github [ids...]     # git clone/pull
    python tools/resolve_datasets.py fetch-hf [ids...]         # needs huggingface_hub + network
    python tools/resolve_datasets.py fetch-manual [ids...]     # prints registration steps
    python tools/resolve_datasets.py verify [ids...]           # presence check
    python tools/resolve_datasets.py fetch-all                 # github + hf + manual guidance

GitHub entries are cloned into ``external/<name>`` (git-ignored). HF
entries require outbound access to huggingface.co and the
``huggingface_hub`` package; license-gated entries (SMPL, AMASS, Maya)
are reported with exact manual steps instead of being silently skipped.
Pure stdlib (plus optional huggingface_hub).
"""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST_PATH = os.path.join(HERE, 'dataset_manifest.json')
ROOT = os.path.dirname(HERE)


def load_manifest(path=MANIFEST_PATH):
    with open(path) as f:
        data = json.load(f)
    return {e['id']: e for e in data['entries']}


def resolve_closure(ids, manifest):
    """Transitive closure over depends_on, dependency-first order."""
    ordered, seen, visiting = [], set(), set()

    def visit(i):
        if i in seen:
            return
        if i in visiting:
            raise ValueError(f'dependency cycle involving {i}')
        if i not in manifest:
            raise KeyError(f'unknown manifest id: {i}')
        visiting.add(i)
        for dep in manifest[i].get('depends_on', []):
            visit(dep)
        visiting.discard(i)
        seen.add(i)
        ordered.append(manifest[i])

    for i in ids:
        visit(i)
    return ordered


def _dest(entry):
    d = entry.get('dest', '')
    return os.path.join(ROOT, d) if d else ''


def fetch_git(entry):
    dest = _dest(entry)
    url = entry['url']
    if os.path.isdir(os.path.join(dest, '.git')):
        print(f'[git] update {entry["id"]} ({dest})')
        subprocess.run(['git', '-C', dest, 'pull', '--ff-only'], check=False)
        return True
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    print(f'[git] clone {entry["id"]} <- {url} -> {dest}')
    return subprocess.run(['git', 'clone', '--depth', '30', url, dest], check=False).returncode == 0


def fetch_hf(entry):
    dest = _dest(entry)
    try:
        from huggingface_hub import snapshot_download, hf_hub_download
    except ImportError:
        print(f'[hf] {entry["id"]}: huggingface_hub not installed. '
              f'Install with `pip install huggingface_hub` or download manually from {entry["url"]}')
        return False
    os.makedirs(dest, exist_ok=True)
    _repo_type = entry.get('repo_type', 'model')  # sewfactory dataset needs 'dataset'
    if entry.get('file'):
        path = hf_hub_download(entry['repo'], entry['file'], repo_type=_repo_type, local_dir=dest)
        print(f'[hf] {entry["id"]}: {path}')
    else:
        path = snapshot_download(entry['repo'], repo_type=_repo_type, local_dir=dest)
        print(f'[hf] {entry["id"]}: {path}')
    return True


def manual_guidance(entry):
    print(f'[manual] {entry["id"]}: {entry["name"]}')
    if entry.get('url'):
        print(f'         url:     {entry["url"]}')
    if entry.get('dest'):
        print(f'         place:   {_dest(entry)}')
    print(f'         license: {entry.get("license", "?")}')
    if entry.get('notes'):
        print(f'         notes:   {entry["notes"]}')


def verify_entry(entry):
    dest = _dest(entry)
    if not dest:
        return ('external-only', entry['id'], 'no local dest (licensed tooling)')
    if entry.get('file'):
        ok = os.path.isfile(os.path.join(dest, entry['file']))
        return ('ok' if ok else 'missing', entry['id'], os.path.join(dest, entry['file']))
    if os.path.isdir(dest) and os.listdir(dest):
        return ('ok', entry['id'], dest)
    return ('missing', entry['id'], dest)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    sub = ap.add_subparsers(dest='cmd', required=True)
    for name in ['list', 'fetch-github', 'fetch-hf', 'fetch-manual', 'verify', 'fetch-all']:
        p = sub.add_parser(name)
        p.add_argument('ids', nargs='*', help='manifest ids (default: all)')
    p = sub.add_parser('plan')
    p.add_argument('ids', nargs='+')
    args = ap.parse_args(argv)

    manifest = load_manifest()
    if args.cmd == 'list':
        for e in manifest.values():
            print(f"{e['id']:20s} kind={e['kind']:7s} deps={','.join(e.get('depends_on', [])) or '-'}  {e['name']}")
        return 0

    ids = args.ids or list(manifest.keys())
    if args.cmd == 'plan':
        entries = resolve_closure(args.ids, manifest)
        print('Recursive resolution plan (dependencies first):')
        for e in entries:
            print(f"  {e['id']:20s} kind={e['kind']:7s} dest={e.get('dest','(none)')}")
        return 0

    entries = resolve_closure(ids, manifest)
    if args.cmd in ('fetch-github', 'fetch-all'):
        for e in entries:
            if e['kind'] == 'git':
                fetch_git(e)
    if args.cmd in ('fetch-hf', 'fetch-all'):
        for e in entries:
            if e['kind'] == 'hf':
                fetch_hf(e)
    if args.cmd in ('fetch-manual', 'fetch-all'):
        for e in entries:
            if e['kind'] == 'manual':
                manual_guidance(e)
    if args.cmd == 'verify':
        bad = 0
        for e in entries:
            status, eid, where = verify_entry(e)
            print(f'[{status:14s}] {eid:20s} {where}')
            if status == 'missing':
                bad += 1
        return 1 if bad else 0
    return 0


if __name__ == '__main__':
    sys.exit(main())
