# Master images, reconstruction spec, and the 360° constructor

Everything the figure is drawn from, and where the spec lands in code.

## Source of truth (master images)

| File | What it is | Used by |
|---|---|---|
| `assets/source/fit_me_mascot.png` (1664×2496) | The featureless fog body: shoulders, arms, curling tail, **no face**. The clean body master. Replaced 2026-12-24 with the user's upload (md5 `29d2b544…`, byte-identical to the file it replaced). | The mascot image. `master_albedo.png` below now holds these same bytes because that is the filename the pipeline reads for body painting; if you upload a new mascot, replace both (keep them in sync). |
| `assets/source/master_albedo.png` (1664×2496) | Colour albedo read by the pipeline. Replaced 2026-12-24 with the user's `fit_me_mascot.png` upload (byte-identical to it, md5 `29d2b544…`), superseding the earlier *Master Albedo.png* variant (mean Δ≈2/255, same framing; still in git history at `c925f41`). | **The body/arm painting source**: `build_textures.py` (step 1) and `build_volume.py` (step 2) read it; the faced master below is only for the face texture and poster. Re-bake with `npm run assets` to bake it into the shipped KTX2. |
| `assets/source/genie_face_master.png` (1024×1536, = repo-root `assets/Whimsical Blue Smoke Genie.png`) | The same body **with the original cartoon mascot face**: tall cyan oval eyes, arched brows, wide open smile. Superseded as the face reference by the beauty master below (kept for poster/body lineage). | `build_volume.py` paints the body/arms from it; `build_poster.py` makes the loading picture. `face_mesh.py` falls back to it only if the beauty master is absent. |
| `assets/source/ice_elemental_genie_master.png` | **The Ice-Elemental Genie master**: burly shirtless ice being, pointy ears, clean jaw (no beard), bare wrists (no gold cuffs), legs dissolving into a misty tail, over pale foggy snow mountains — the same being as the animated figure and the login poster. | `tools/assets/build_poster.py` makes the opaque `public/genie/poster.webp` from it. NOT a face-texture source: `face_mesh.py` keeps the traced `genie_face_master.png`; the elemental look is painted live (`src/gl/face.ts`, `src/gl/smoke.ts`) plus pointy ear shards on the Head bone (`src/gl/Scene.tsx`). The steam master was superseded and deleted. |
| `assets/source/turnaround.png` (1493×640) | Six-angle turnaround (0°, 45°, 90°, 135°, 180°, 270°) — spec block 06 below. | `build_volume.py` side paintings, so the figure reads from every side. |
| `assets/source/view_back.png` | Back view painting. | `build_volume.py` back painting. |
| `assets/source/depth.png` (= repo-root `assets/Depth Map.png`, byte-identical to the uploaded *Depth Map.png*) | Depth/relief map. | `build_volume.py` relief and arm placement in depth. |
| `assets/source/curl.png` (= repo-root `assets/Tileable Curl.png`, byte-identical to the uploaded *Tileable Curl.png*) | Tileable curl-noise field. | `build_textures.py` → `curl.ktx2`, sampled by every smoke shader (`src/gl/smoke.ts`). |

Rebuild the shipped model/textures from these with `npm run assets` (needs Python
NumPy/SciPy/OpenCV/scikit-image/xatlas and the KTX-Software `ktx` tool). The runtime
changes described below are shader/preset/camera code and do **not** need a rebuild.

## The 35-block reconstruction spec

`../../assets/fitme_mascot_3d_reconstruction_spec.html` (repo root) contains 35
transparent SVG blocks in five sets (A Mesh, B Rig, C Morph, D Layers, E Sync).
Extract them any time with:

    python3 tools/assets/extract_reconstruction.py

That writes `assets/reconstruction/<num>_<key>.svg` (gitignored, ~7.5 MB) and
`assets/reconstruction/manifest.json` (tracked: titles, notes, bullets, and the
implementation file for each block). The per-block mapping is in `APP` in the
script and summarised here by set:

- **Set A · Mesh (01–08)** — `tools/assets/build_volume.py` (sphere proxy → marching
  cubes, split body/arms, tapered tail) and `build_model.py` (one skeleton).
  Density shells are `src/gl/smoke.ts`: an opaque-painted core plus up to ten
  translucent shells by detail tier (`src/gl/renderer.ts`).
- **Set B · Rig (09–15)** — the 30-bone skeleton in `build_model.py` (spine spline,
  chest core, two-bone arms, 12-segment tail) driven by spring wisps in
  `src/gl/rig.ts`; hover/buoyancy is the `HOVER` offsets in `src/core/presets.ts`.
- **Set C · Morph (16–21)** — expressions are `MOODS` in `src/core/presets.ts` over
  the 52 ARKit morphs traced in `tools/assets/face_mesh.py`; gaze and the vocal
  cavity are painted in `src/gl/face.ts` (see below).
- **Set D · Layers (22–28)** — the engine's layer order in `src/core/engine.ts`:
  base clip → mood → speech visemes → head/gaze, with secondary spring motion in
  `rig.ts` on top.
- **Set E · Sync (29–35)** — `src/core/controller.ts` timing, `src/core/visemes.ts`
  plus measured HeadAudio visemes, and gesture strokes landing on their words
  (`STROKE` in `presets.ts`).

## Mascot eyes and mouth — the Ice-Elemental Genie

Superseding both the traced-cartoon presentation and the scrapped
human-beauty build (`8162048`): the face is the master sheet's own traced
geometry (46×50px eye openings, wide smile) painted entirely as ice in
`src/gl/face.ts` — crystal shard-cluster eyes with glowing gaze cores
(`src/core/mascotFace.ts`, `src/core/igloo.ts`), faceted crystal nose
ridge, frost-rimed shard teeth, glacier-ramp skin with facet sparkles.
Resting smile `mouthSmile .48` / `jawOpen .14`; speech still owns the
mouth, blinks still close real lid geometry. Full anatomy in
`docs/IGLOO_REVERSE_ENGINEERING.md`.

## 3D cinematic 360° view constructor

`src/ui/View360.tsx` (in the "Look at it from any side" chapter), with its rules in
`src/core/view360.ts` and the camera work in the `Rail` component of
`src/gl/Scene.tsx`:

- **Six spec angles** from block 06 — Front 0°, Front-left 45°, Left side 90°,
  Back-left 135°, Back 180°, Right side 270° — each gliding the camera the short
  way round on top of the scroll azimuth. Plus free drag-orbit (mouse/touch) and
  the existing scroll-driven cinematic stops.
- **Cinematic turntable**: 20°/s at full motion (a revolution in 18 s), scaled by
  the Motion setting so Calm/Reduced turn slower; dragging or gliding to a preset
  pauses it, and changing chapter stops it.
- **Zoom**: 62–155 % of the chapter distance, damped in the Rail.
- **Inspection behaviour**: while speaking, the genie turns to face the camera
  only near the front (`HOME_ARC`); from the side or back it keeps its authored
  front so the back/side views stay inspectable.
- **Cinematic grade** (`src/gl/post.ts`): stronger bloom for the luminous eyes and
  chest glow, deeper vignette, film grain.

The angle readout is polled from `live.orbit` a few times a second, so it never
re-renders React per frame.
