"""Extract the 3D reconstruction spec: repo-root assets/fitme_mascot_3d_reconstruction_spec.html
holds 35 blocks (Sets A-E), each a transparent SVG (a raster wrapped in <svg>) plus notes.
Writes assets/reconstruction/<num>_<key>.svg and manifest.json (the notes, without the image
data, plus where each block is implemented in this app). Standard library only.

    python3 tools/assets/extract_reconstruction.py [--html PATH] [--out DIR]

The SVGs (~7.5 MB decoded) are a local reference, so they are gitignored; manifest.json is
committed. Block 06 (turnaround_360) is the source of the six 360° constructor angles in
src/core/view360.ts, and its picture already ships as assets/source/turnaround.png.
"""
import argparse, base64, json, pathlib, re, sys

APP = {  # spec block key -> where it lives in this app (kept in sync with docs/RECONSTRUCTION_360.md)
  'vol_mesh': 'tools/assets/build_volume.py + build_model.py: sphere proxy, marching cubes, one skeleton',
  'head_plume': 'build_volume.py crown cone; src/gl/smoke.ts curl field on the plume',
  'proportions': 'tools/assets/common.py sheet units; build_volume.py taper curves',
  'exploded_plumes': 'build_volume.py split Body/RightArm/LeftArm meshes, skinned separately',
  'density_shells': 'src/gl/smoke.ts coreMaterial (core) + shellMaterial layers; shell count per tier in src/gl/renderer.ts',
  'turnaround_360': 'assets/source/turnaround.png; src/core/view360.ts six angles; src/ui/View360.tsx constructor; Journey scroll stops',
  'shader_orbs': 'src/gl/smoke.ts curlAt/fogLight: curl noise, wrapped subsurface-style light, Fresnel edge dissolve',
  'motion_identity': 'tools/assets/build_model.py clips + src/core/presets.ts; grading locked by smoke.tint',
  'spine_rig': 'build_model.py SPINE chain (Tail1-12, Hips, Spine, Chest, Neck, Head, Flame1-3)',
  'core_rig': 'Chest bone; src/gl/smoke.ts CHEST voice swell in fogLight/coreMaterial',
  'arms_rig': 'build_model.py reach()/swing() two-bone arms; arm meshes skinned to them',
  'tendrils_rig': 'RightFinger/LeftFinger + Flame springs in src/gl/rig.ts',
  'tail_ik_rig': 'Tail1..Tail12 twelve-segment spring chain in src/gl/rig.ts',
  'tail_tip_rig': 'tail spring falloff (rig.ts) + shell erosion at loose ends (smoke.ts)',
  'root_buoyancy': 'src/core/presets.ts HOVER offsets; src/gl/Scene.tsx Air() light pool under the tail',
  'crown_expr': 'src/core/presets.ts MOODS head/energy; Flame springs in rig.ts',
  'gaze_pulse': 'src/core/engine.ts gaze, saccades; src/gl/face.ts mascot eye look + glow (core/mascotFace.ts)',
  'asym_billow': 'engine head roll + MOODS head tuples; asymmetric spring wave in rig.ts',
  'vocal_cavity': 'src/gl/face.ts mouth-cavity shader; engine voice drives smoke.voice chest/crown swell',
  'mood_glow': 'src/core/presets.ts MOODS tint/energy/pupil; smoke.tint in src/gl/smoke.ts',
  'morph_lattice': '52 ARKit morphs: tools/assets/face_mesh.py, src/core/engine.ts mid layer, src/core/arkit.ts',
  'layer_base': 'engine layer 1 clips (presets.ts CLIP) + HOVER postures',
  'layer_idle': 'IdleHover clip; breathing/drift in src/gl/smoke.ts',
  'layer_facial': 'engine layer 2 mood blend (MOODS)',
  'layer_speech': 'engine layer 3 visemes over the mouth; smoke.voice overlay',
  'layer_gestures': 'presets.ts GESTURE clips, layered as shots in src/gl/rig.ts',
  'layer_head': 'engine head pitch/yaw/roll; rig.ts Neck/Head split',
  'layer_secondary': 'spring wisps in src/gl/rig.ts (tail, flames, fingers)',
  'audio_freq': 'src/platform/WebAudioPlayer.ts + HeadAudio; measured visemes in engine (source "sound")',
  'fog_visemes': 'src/core/visemes.ts + textVisemes.ts mapped onto the mouth/eye shaders in src/gl/face.ts',
  'pred_vapor': 'engine viseme smoothing + closure lookahead (seal)',
  'exp_sync': 'rig.ts gap() -> face.open; mouth cavity/tongue brightness in face.ts',
  'pause_bloom': 'engine seal compression vs voice-driven swell (smoke.voice)',
  'timing_sync': 'src/core/controller.ts speech timing; presets.ts STROKE gesture peaks',
  'emotion_vocal': 'MOODS tint/pupil/energy per emotion; face.glow lifted by voice in rig.ts',
}

def main() -> int:
    here = pathlib.Path(__file__).resolve()
    app_root = here.parents[2]                      # genie-avatar/
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--html', default=str(app_root.parent / 'assets/fitme_mascot_3d_reconstruction_spec.html'))
    ap.add_argument('--out', default=str(app_root / 'assets/reconstruction'))
    args = ap.parse_args()
    html = pathlib.Path(args.html)
    if not html.is_file():
        print(f'spec not found: {html}', file=sys.stderr); return 1
    m = re.search(r'const BLOCKS = (\[.*?\]);', html.read_text(errors='ignore'), re.S)
    if not m:
        print('no BLOCKS array in the spec html', file=sys.stderr); return 1
    blocks = json.loads(m.group(1))
    missing = [b['key'] for b in blocks if b['key'] not in APP]
    if missing:
        print(f'blocks without an app mapping (update APP in this script): {missing}', file=sys.stderr); return 1
    out = pathlib.Path(args.out); out.mkdir(parents=True, exist_ok=True)
    manifest = []
    for b in blocks:
        name = f"{b['num']}_{b['key']}.svg"
        data = b['src'].split(',', 1)[1] if ',' in b['src'] else ''
        svg = base64.b64decode(data)
        if not svg.lstrip().startswith(b'<svg'):
            print(f"block {b['num']} is not an svg", file=sys.stderr); return 1
        (out / name).write_bytes(svg)
        manifest.append({k: b[k] for k in ('num', 'key', 'set', 'title', 'desc', 'bullets')} | {'file': name, 'app': APP[b['key']]})
    (out / 'manifest.json').write_text(json.dumps({'source': html.name, 'blocks': manifest}, indent=1, ensure_ascii=False) + '\n')
    print(f"{len(manifest)} blocks -> {out} ({sum((out / b['file']).stat().st_size for b in manifest) / 1e6:.1f} MB of svg, manifest.json written)")
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
