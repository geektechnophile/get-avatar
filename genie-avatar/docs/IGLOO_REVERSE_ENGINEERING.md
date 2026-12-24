# Igloo.inc reverse-engineered — the Ice-Elemental Genie, exact replica

Reference site: <https://www.igloo.inc/> (Igloo Inc, parent of Pudgy Penguins;
built by abeto + Bureaux, Awwwards Site of the Year). The Genie page is now a
scene-for-scene replica of that UI and background, with the **Ice-Elemental Genie from
the 35-block 3D master sheet** (`fitme_mascot_3d_reconstruction_spec.html`,
upload re-verified byte-identical, md5 `c8beb91d…`) standing where Igloo's
ice structure stands. The previous mascot faces are scrapped: the cartoon
tracing presentation and the human-beauty face (one commit, `8162048`) were
both removed at the user's request. What remains is one mascot, made of ice.

## 1. Igloo.inc, dissected

A corporate page with no menus, no cards and **no DOM text at all** — one
WebGL canvas in a closed shadow root, scroll driving a single camera through
three scenes:

1. **Exterior** — matte-black night, a glowing igloo of ice blocks in snow.
   Rounded wordmark top-left, "Manifesto" top-right, a single instruction
   ("Scroll down to discover"), and **Sound: Off** bottom-left (opt-in;
   audio never starts itself).
2. **Inside the ice** — each venture is an object **frozen in its own unique
   ice block** (`PORTFOLIO_CO_01 — PUDGY PENGUINS`): a diagonal ice-crack
   transition (chromatic aberration + frost displacement) composites two
   offscreen scene textures; the UI text tears in the shader with the picture
   because the whole interface is drawn in WebGL (MSDF glyphs — glitch is one
   shader, letter-scramble is an SDF offset, neither touches DOM layout).
3. **Particle platform** — a glowing ring where particles swirl, change
   colour with speed, glow while morphing, and settle into a new shape per
   hovered social link; the selector is bracketed links with dimmed
   neighbours and thin line arrows.

Supporting systems worth naming: a **procedural crystal-growth algorithm**
(each block grows inside a container shape — new content costs a seed, not
modelling), a custom **VDB-to-browser exporter** compressed smaller than a
typical image, KTX2 textures, background shader compilation (~1 s first
paint), and cursor physics — every frame a displacement texture lifts and
glows the blocks under the pointer over an idle travelling wave.

**Palette:** near-monochrome. Matte-black void `#050708`, frost-white task
light `#eef4f3`, glacier `#b7cdd2`, slate shadows, and colour only as aurora
iridescence (teal `#86cbb8`, violet `#9aa8cc`) at edges. **Type:** small
white monospace (IBM Plex Mono) like a lab instrument — `PORTFOLIO_CO_03`,
`TEMP 26.60`, dates, hairline leader lines to the objects; the rounded
wordmark is the only loud element. **Controls:** brackets, slashes,
hairlines — `[ X ]`, `[IG]`, bracketed-corner frames.

Deliberate non-copy: Igloo's all-text-in-WebGL costs accessibility (no
screen-reader text, no find/selection). Genie keeps real DOM text and
replicates the layout, palette and chrome instead. The crack-wipe composite
is replicated perceptually, not literally: Igloo composites two offscreen
scene textures in a transition shader, we run one continuous scene and sweep
the same cut through the post pass while the DOM section tears in above it
(see §2.1).

## 2. The replica, scene by scene (`src/ui/Journey.tsx`, `src/app/globals.css`)

| Igloo | Genie (this build) |
|---|---|
| Wordmark top-left + `// Copyright © 2026` lines below | Assistant name + `// Copyright © 2026 / {name}, Inc. / All Rights Reserved.` (`.bar .brand`) |
| `////// Manifesto` + mission paragraph, top-right | Same block; the heading links to the inside-the-ice scene |
| `Sound: Off` bottom-left | `[ Sound: Off ]` toggle, bottom-left, opt-in (`SoundToggle`) |
| "Scroll down to discover" | Same, with an animated hairline, on the exterior scene |
| Scene 1: igloo in snow | **Ice-Elemental Genie over snow terrain**: pale fog sky + two hazy mountain ridges + textured snowfield with frost sparkles (`Scene.tsx` `Air`, exact exterior replica) |
| Scene 2: ventures in ice blocks | **GENIE_CO_01 Emotion / _02 Body / _03 Orbit** — capability panels frozen in frosted, corner-bracketed ice blocks with code + readout metas |
| Scene 3: particle ring + link selector | Scatter chapter (`STOPS` scatter stop) + bracketed platform links `← [ Master Sheet ] [ Conversation ] [ Settings ] →` and the mono footline |

### 2.1 Opening + transitions — Igloo's exact sequence (`src/ui/Opening.tsx`, `src/gl/post.ts`, `src/ui/Journey.tsx`)

**Opening** (abeto: a real-time intro so the outdoor scene doesn't greet
visitors before the brand's tech tone does):

1. Blue-grey loading field, tiny progress mark in the middle (`Opening`
   counts while the model loads; the poster sits under the field).
2. Thin lines join into a wire mesh in mid-air outlining the structure —
   here concentric dome arcs + radials over the figure, stroke-drawn.
3. Scan points pop with numbers (`25 29 61 63 64`, as on Igloo's blocks),
   leader-lined to the mesh.
4. A dome of white light glows in the middle; the overlay frost-dissolves
   while the WebGL frame finishes the same beat in-shader: pixel-blocks
   resolve, tech-displacement cells stiffen into place, RGB fringes
   collapse, frost retreats from the edges (`fx.intro`, 2.4 s). The camera
   pushes in off a slight offset azimuth over the same window, and the
   pinned chrome tears in staggered (wordmark → manifesto → sound → scroll
   hint). The figure's own `smoke.appear` gather-in runs underneath.

**Every scene transition** (Exterior ↔ Inside ↔ Platform, both directions):
a diagonal ice-crack cut follows the change bottom→top (`fx.cut` band in
the post pass), pixels at the crack split into RGB fringes and shift in
tech blocks, a frost sheet lays down behind the edge, and the DOM side
tears in above it — headings RGB-split and settle (`.tearing`), blocks
rise through blur, the old section slides up out as the new one comes in.
Scroll velocity feeds the same aberration (`live.kick`, from ScrollTrigger
velocity), and the first scroll out of the exterior fires Igloo's wake
scatter (`live.wake` → `smoke.scatter`) as the figure "wakes up".

The scroll still scrubs one GSAP camera route through all three scenes
(`STOPS` unchanged); when the camera is inside the ice, the blocks pass like
Igloo's. Chips everywhere are bracketed mono selectors; pressed = frost
fill. DOM text, focus outlines and AA-contrast soft type (`#a9bcc2` on
`#050708`) are kept.

## 3. The Ice-Elemental Genie — burly, shirtless, pointy-eared, mist tail

**Body** is the master sheet's figure verbatim: the featureless fog spirit
of `assets/source/fit_me_mascot.png` (spec blocks 01–15: volumetric proxy,
plume flow-field, density shells, spline spine, tail IK), baked KTX2s,
52-ARKit morphs, 13 clips. Nothing about the body changed.

**The being is a burly ice-elemental**: massive bare crystal torso and
thick fog arms (shell reach widened in `smoke.ts` for the bulky frame),
**pointy ice ears** (crystal shard cones parented to the Head bone in
`Scene.tsx`, following every head turn), clean jaw — **no beard** — bare
wrists — **no gold cuffs** anywhere — and below the waist its legs
**dissolve into a misty spiral tail** (the master sheet's own topology,
blocks 01–15). There is no clothing: the torso is bare translucent ice.

**Whole body is glacier ice fog.** The baked painting is remapped by
luminance to an ice ramp in `src/gl/smoke.ts` (core and shells: slate
shadow → glacier → frost core, painting detail kept at ~1/3), lit as
Igloo's ice (glacier rim, faint aurora-violet edge), with the +50% fog
density (`FOG_DENSITY = 1.5`) retained. Particles are glacier wisps
with frost motes.

**Face** (`src/gl/face.ts`, palette `ICE_SKIN`/`ICE_EYE` in
`src/core/igloo.ts`, sizes in `src/core/mascotFace.ts`): glacier-ice
skin (frost core, glacier mid-tones, slate folds, facet sparkles) —
shard-cluster eyes around glowing frost cores that drift with gaze
(spec block 17), a faceted crystal nose ridge, and a frost-rimed smile
over pointed shard teeth. Rest = the master's friendly open smile
(`mouthSmile .48`, `jawOpen .14`).

The new concept master `assets/source/ice_elemental_genie_master.png` is the burly
being itself — bare crystal torso, both pointy ears front-facing, clean
jaw, mist tail — over the pale foggy mountain background, and doubles
as the login poster (`public/genie/poster.webp`, opaque, built by
`build_poster.py` from it; the earlier steam close-up and the cartoon
poster both mismatched the animated figure and were discarded). The
face *texture* on rebake still comes from the traced
`genie_face_master.png` (aligned to the traced outlines); the elemental
look is painted in-shader and augmented with the ear shards. The
human-beauty master from `8162048`, the ice master and the steam master
were deleted ("scrap") as superseded.

## 4. Rig behaviour, Igloo-style

Igloo's rig is per-frame shader displacement: an idle travelling wave plus
cursor push, written to a data texture, blocks glowing as they lift, the
whole igloo revealed layer-by-layer in the intro. The map onto Genie is
exact, and already shipped:

| Igloo | Genie |
|---|---|
| Idle wave over blocks | `drift()` swell in `smoke.ts`, energy-scaled |
| Cursor lift + glow | Pointer/scroll **scatter + push** (`smoke.push` from chest velocity, lagging wisps — the `rig.ts` spring chains) |
| Layer-by-layer reveal | `smoke.appear` gather-in on load |
| Single `multi_draw` igloo | One skinned core + shells + one compute particle draw; live call/triangle readout in Settings (budget <100 calls) |
| Particles morph per link, colour by speed | GPU puffs: curl flow left behind by motion, scatter on the platform chapter; colour cools to slate/frost |

Plus the master sheet's own layer stack (blocks 22–28), unchanged: base
clip → mood morphs → visemes → gaze/head → secondary curl physics, with
blinks every 2–4 s. Nothing in the engine changed this build — only what
the layers paint.

## 5. Tokens & canon (`src/core/igloo.ts`, asserted in `tests/igloo.test.ts`)

`IGLOO` palette (void/deep/raise/hairline/frost/glacier/ice/aurora/violet),
`ICE_SKIN` ramp, `ICE_EYE` colours, `ICE_FACE` (9 eye shards, 3
bands, core ratio 0.48, 6 upper teeth, 5 nose facets). CSS variables in
`globals.css` mirror the palette hexes; tests pin both.

## 6. Rebake (local machine)

`npm run assets` as before (NumPy/SciPy/OpenCV + `ktx`): keep the traced master-sheet face texture (`genie_face_master.png`,
aligned to `X0,Y0,SZ` in `face_mesh.py`) — the shader paints the
ice face over it; `ice_elemental_genie_master.png` is the poster/concept. The sandbox still lacks the
`ktx`/imaging stack, so shipped GLB/KTX2 are untouched and this build's
face/UI/smoke changes are all runtime code.

## Change history

- `2cb4a40` — mascot eyes/mouth + 360° constructor (cartoon tracing build).
- `c925f41`/`1c5160a` — agent_turn wiring, smoke_energy, master albedo.
- `d3819ae` — uploaded mascot as body albedo source.
- `8162048` — human-beauty face in Igloo tonality. **Scrapped** by the
  user in favour of this build.
- `fd271af` — UI regenerated from scratch as an Igloo replica;
  Ice Genie with an ice-elements-only face.
- `3b920f4`/`d892675` — fog density +50%.
- `87a0fd8`/`928fbf2` — whole body to water steam fog; master/poster
  matched to the animated figure.
- This build — **Igloo's opening + all transitions**: loading mark →
  wire-mesh dome build with numbered scan points → dome light → frost
  dissolve/tech-resolve; diagonal ice-crack cuts (shader band + DOM tear)
  between all scenes both directions, velocity aberration, wake scatter.
- Previous — **exact Igloo replica**: light fog/mountain/snow exterior,
  exact foreground chrome; Genie transformed into a burly, shirtless,
  pointy-eared ice-elemental (no beard, no gold cuffs, mist tail);
  steam material replaced by glacier ice. Everything else unchanged.
