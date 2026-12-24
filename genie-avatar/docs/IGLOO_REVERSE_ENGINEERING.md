# Igloo.inc, reverse-engineered — and the mascot rebuilt in its tonality

Reference site: <https://www.igloo.inc/> (Igloo Inc, parent of Pudgy Penguins;
site by abeto + Bureaux, Awwwards Site of the Year). This document dissects the
site's UI/tonality and records exactly how the Genie mascot borrows it — with
one deliberate replacement: **the mascot's cartoon face is gone.** In its place,
a real human woman's face at pageant ("Miss World") beauty standards, with
porcelain skin graded to Igloo's icy palette. Tokens live in
`src/core/igloo.ts`; face proportions in `src/core/mascotFace.ts`.

## 1. What igloo.inc actually is

A corporate landing page with **no menus, no cards, no DOM text at all** — the
whole page is one WebGL canvas inside a closed shadow root. Scrolling drives a
single camera down through a frozen landscape in three scenes:

1. **The igloo exterior** — matte-black night, a glowing ice-block igloo in
   snow. Logo top-left, "Manifesto" top-right, one instruction ("Scroll down
   to discover"), and a **Sound: Off** toggle bottom-left. Sound never starts
   on its own; it is opt-in.
2. **Inside the ice** — each portfolio company is an object **frozen inside
   its own unique ice block** (`PORTFOLIO_CO_01 — PUDGY PENGUINS`,
   `PORTFOLIO_CO_02 — OVERPASS`), reached through a diagonal "ice crack"
   transition: chromatic aberration + frost displacement, and the UI text
   tears in the shader along with the picture.
3. **The particle platform** — a glowing ring where thousands of particles
   swirl and **morph into a new shape for each social link you hover**,
   changing colour with their speed and glowing while they transform,
   synced to designed audio.

## 2. The UI language (the part worth stealing)

- **Palette:** near-zero colour. Matte-black void (`#050708`), frost-white
  task light (`#eef4f3`), glacier blue (`#b7cdd2`), slate shadows, and colour
  only as faint aurora iridescence (teal `#86cbb8`, violet `#9aa8cc`) at
  edges. Screenshots are almost monochrome; the glow inside the ice is the
  only saturated thing.
- **Type:** small white **monospace** (IBM Plex Mono) everywhere, reading
  like a lab instrument: `PORTFOLIO_CO_03`, `TEMP 26.60`, dates, leader lines
  running from the labels to the objects. The rounded IGLOO wordmark is the
  single loud element.
- **Controls are built from brackets, slashes and hairlines.** `[ X ]`,
  `[IG]`, bracketed-corner frames around the current selector, dimmed
  neighbours, thin line arrows.
- **All of it is drawn in WebGL**, even the text (MSDF glyphs), for two
  effects that are expensive in HTML: text **glitch** (one shader) and text
  **scramble** (a texture offset, no layout recalculation). Scene changes are
  a fullscreen composite of two offscreen textures cut by a crack-shaped data
  texture the shader pushes with scroll progress.
- **Procedural, not modelled:** each ice block grows via a custom crystal-
  growth algorithm inside a container shape, so new portfolio pieces cost a
  seed, not a modelling session. Volume (VDB) data for the particle shapes is
  exported by a custom compressor smaller than a typical image; KTX2
  textures; shaders compiled in the background so first paint stays ~1 s.
- **Cursor as force:** the igloo blocks lift and glow under the pointer (a
  per-frame displacement texture), so hovering feels physical.
- Mobile is the same three scenes reframed to portrait; sound stays opt-in.

## 3. What we deliberately did *not* copy

Igloo puts every word in the canvas: zero DOM text, zero accessibility tree.
For a talking assistant that would trade away screen readers, find-in-page,
selection and translation. Genie keeps **real DOM text** and borrows only the
visual language — bracketed mono chips, hairline rules, instrument readouts,
matte-black frost palette, opt-in sound label. Same reasoning for the
transition: our scroll chapters already scrub the camera with GSAP; the crack
wipe is noted as a future post pass, not faked with CSS.

## 4. The mascot rebuild

### Skin — porcelain matched to Igloo (`IGLOO_SKIN`)
| Stop | Hex | Used for |
|---|---|---|
| Porcelain | `#e9ebe4` | Lit skin: forehead, nose bridge, cheekbone tops, chin |
| Mid | `#ddd5c9` | Painting detail kept at 30 % |
| Shadow | `#aebfc7` | Slate-cool folds, socket, jaw underside |
| Blush | `#c98f8f` | Natural cheek rose (was neon `#ff86d8`) |
| Lip / deep / light | `#b5767e` / `#8f4f5c` / `#cb9098` | Muted-rose lips, lower lighter |
| Teeth | `#f7f1e6` on `#c9b8a6` | Warm pearl against the cool scene |

The baked face texture is remapped in `src/gl/face.ts`: luminance drives a
shadow→mid→porcelain ramp, then the nose is **contoured in-shader** (bridge
highlight, tip light, nostril and side shadows at the traced sheet
coordinates), cheekbones are picked out with a highlight over a soft
under-cheek shadow, the eye sockets get a cool shade, and the lip rings are
tinted with a cupid's-bow (upper peaks darker, lower lip lighter/full).

### Eyes — human almond, glacial iris (`MASCOT_EYE`, `IGLOO_EYE`)
The old face was a tall cyan oval (iris Ø38px in a 46×50px opening, pupil
half the iris). A human eye on the same face (canon §5) is: opening 46px
wide, visible height ≈ 21px (ratio 0.45), iris Ø19.2px, pupil Ø7.2px
(ratio 0.37, canon 4.2/11.8 mm). The shader now:

- masks the tall eyeball caps to an **almond visible area**, painting the
  covered top/bottom as lid skin;
- paints warm-white sclera with cool corners and a shaded inner corner;
- paints a **glacial iris**: slate centre `#2e4a63` → steel `#5f87a3`,
  lighter collarette ring, radial fibres, and a near-black **limbal ring**;
- lays a soft upper-lid shade, a **lash line with an outer flick**, and a
  pale lower waterline over it;
- keeps two catchlights (key window + faint bounce) so gaze reading works.

Gaze travel shrinks to 7×4px so the iris moves *within* the visible white,
like a real eye. Blinks, saccades and head-follow are unchanged (engine
micro-life layer).

### Nose and mouth — canon geometry (rebake) + shader contour (live)
`tools/assets/face_mesh.py` is updated for the next `npm run assets`:
almond lid outlines (upper lid lowered, lower raised, outer corner lifted),
a straighter higher bridge, defined tip and alar wings, higher cheekbones,
cupid's-bow ridge + 1.3× lower lip, gentler brow arch. The face texture step
now prefers **`assets/source/igloo_mascot_face_master.png`** (the generated
beauty master: glacial almond eyes, straight nose, cupid's-bow rose lips,
porcelain ice skin, smoke dissolving from the hair) and falls back to the
traced cartoon master if it is absent. Align that image into the 280px face
square (`X0,Y0,SZ` in `face_mesh.py`) before rebaking; the sandbox here has
no `ktx`/imaging stack, so the shipped GLB/KTX2 are untouched and the live
preview gets the new face from the shader remap above.

Resting expression (`MASCOT_SMILE`): mouthSmile .62 → **.38**, jawOpen .2 →
**.07** — a serene pageant smile, lips nearly closed; speech layers open the
mouth over it as before, and the 200 ms settle test now settles to the new
rest.

### Smoke, air and particles — cooled to the Igloo register
- `fogLight` shadows: saturated violet-blue → slate `#485e75`-register
  (`vec3(.30,.38,.46)` / fold `vec3(.55,.64,.72)`); rims become glacier
  (`vec3(.45,.72,.88)`) and desaturated aurora violet — iridescence at the
  edges only, exactly Igloo's rule.
- Shells mix toward glacier slate, not `#3464ff`; chest glow is pale ice.
- Particles: glacier wisps + frost-white motes + slate grey (was electric
  blue). The morph-with-speed behaviour Igloo uses in its footer is already
  our compute puffs' scatter/flow behaviour.
- Air: matte-black void with a pale frost halo behind the figure and a
  desaturated pool under the tail (was night-blue `#060818`).
- Post: bloom threshold raised (.72 → .80), radius tightened — frost glow,
  not neon.

### UI chrome — instrument style (`globals.css`, `Journey`, `Dock`, `View360`)
- Palette variables now mirror `core/igloo.ts`; corners square up (16px →
  4–6px), surfaces go matte black under hairline borders.
- Chips are **bracketed mono uppercase** (`[ Calm ]`), pressed = frost fill.
- Wordmark and status are mono instrument type; the sound button carries a
  visible `SOUND ON/OFF` label (Igloo's opt-in toggle, as real text).
- Each scroll chapter gains an eyebrow leader line: `[ Scene_01 · First
  contact ]` … `[ Scene_06 · Command ]` — the `PORTFOLIO_CO_xx` tell,
  adapted to scenes.
- The 360° readout is an instrument line (`AZ 045°`); the composer, chat and
  settings use hairlines and slate instead of the old indigo/lilac.

## 5. The beauty canon used (`BEAUTY_CANON`)
Neoclassical fifths: the face is **five eye-widths** across; the interspace
between the eyes is **one eye-width**; nose (alar) width equals that
interspace; iris Ø11.8 mm, pupil Ø4.2 mm on a ~140 mm face; almond visible
height/width ≈ 0.45; lower lip ≈ 1.3× the upper. These are the numbers in
`src/core/igloo.ts`, asserted in `tests/igloo.test.ts` against the shader's
`MASCOT_EYE`, with the resting-expression expectations updated in
`tests/view360.test.ts`.

## 6. To bake the new master into the shipped model (local machine)
1. Align `assets/source/igloo_mascot_face_master.png` to the face square
   traced in `face_mesh.py` (`X0=400, Y0=165, SZ=280` in the 1024px master),
   or retrace `EYES/MU/ML/BROW` to the new artwork and update `MASCOT_EYE`
   sheet-pixel numbers to match.
2. `npm run assets` (needs NumPy/SciPy/OpenCV + the `ktx` tool). This
   regenerates the face geometry (almond lids, canon surface), `genie_face`
   texture from the new master, and KTX2s.
3. The shader contouring in `face.ts` is a safety net: with a correctly
   traced almond geometry it still agrees (same centres), but the visible
   mask can then be widened to the traced opening.
