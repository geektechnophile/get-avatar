# Igloo Inc — reconstruction specification & QA report

Reference: <https://www.igloo.inc/> (Igloo Inc, by abeto + Bureaux, Awwwards Site of the Year).
This build is a from-scratch, real-time 3D reconstruction in React + TypeScript + Three.js
(WebGL 2) + GSAP + Lenis. **Every asset is procedural and original** — no models, textures,
audio or text were copied from the reference; behaviour was rebuilt from the documented
evidence below.

---

## 1. Phase 1 — what the reference actually does (evidence)

igloo.inc is a single-page, scroll-driven WebGL experience in a closed shadow root (direct
fetch returns HTTP 500; there is no DOM text). Behaviour was reconstructed from abeto's
Awwwards case study¹, the detailed teardown at rickcreates.com², and screenshots.

**Exact event sequence**

1. **Loading** — blue-grey field, tiny progress mark centre-screen (~0.2 s).
2. **Opening assembly** — thin lines join into a wire mesh outlining the igloo; a dome of
   white light glows in the middle; blocks fly into place (intro is real-time, code +
   custom shaders, flows seamlessly into the experience¹).
3. **Hero idle** — cursor near the igloo lifts nearby blocks: they spread, glow white one
   by one, small numbers pop up joined by thin lines; blocks trail the cursor with a soft
   wobble and drop back.
4. **Scroll wake** — seams light up through the igloo; upper blocks scatter outward as if
   something inside is waking.
5. **Transition 1→2** — a diagonal cut follows scroll progress up from the bottom, edge
   jagged like cracking ice; pixels shift/split into RGB fringes; UI text tears in the
   shader; old section slides up/out, new one rises in. Mix = **chromatic aberration +
   tech displacement + frost¹**; the original composites two offscreen scene textures.
6. **Inside the ice** — two ventures frozen in unique ice blocks (`PORTFOLIO_CO_01`
   PUDGY PENGUINS, `PORTFOLIO_CO_02` OVERPASS) with instrument labels (TEMP, date,
   leader lines, "CLICK TO EXPLORE")².
7. **Detail pages** — clicking a block routes to `/portfolio/pudgy-penguins` or
   `/portfolio/overpass`: summary, socials, website link, Close top-right returns to the
   block. Direct links **skip the opening** and run the same transition².
8. **Portal** — glowing broken ice ring; camera aligns and passes through the centre.
9. **Particle platform** — concentric glowing ring/disco over a crackled disc; 15k-class
   particles swirl, change colour with speed, glow while morphing between **three
   social-platform shapes**, one per hovered link¹².
10. **End** — idle drift; reverse scrolling rewinds the whole route continuously.

**Chrome** — `IGLOO` wordmark top-left with `// Copyright © 2026 / Igloo, Inc. / All Rights
Reserved.`; `////// Manifesto` + mission paragraph top-right²; `Scroll down to discover.`;
`Sound: Off` bottom-left (opt-in, never autostarts)¹².

¹ abeto, "Igloo Inc: Case Study", Awwwards, 31 Oct 2024.
² rickcreates.com, "Igloo Inc: a crypto company frozen into a scrolling ice world".

## 2. Phase 2 — visual/motion specification (as built)

| | Scene 01 Opening | Scene 02 Hero | Scene 03 Dive cut | Scene 04 Portfolio | Scene 05 Detail | Scene 06 Portal | Scene 07 Platform |
|---|---|---|---|---|---|---|---|
| Camera | (7.5,3.2,17)→hero key, fov 62→55 | (4.6,2.1,11.8)→(1.7,1.4,7.9), fov 55 | →(0.4,1.25,-6.5) fov 61 spike | path past blocks, fov 54–57 | block + (2.5,1.15,4.6), fov 46 | (0,1.9,-37.5)→through centre fov 60→63 | slow orbit (3.4,2.7,-54.5)→(-2.6,2.3,-53.5), fov 50 |
| Key light | wire dome + block edges | overcast dir (-14,22,10), hemi fill, igloo point (0,1.7,0) | cuts add CA/frost | per-block cool fill points | panel scrambles title | ring point light × assembly | disc rings + particle glow |
| Fog | linear 16→82 pale #dfe8ec everywhere (single continuous world) |||||||
| Motion | per-block delay by ring (bottom-up), 3.4 s | hover lift gaussian, wake flare p .05–.145 | cut windows .145/.525/.705, ±reversible | bob ±0.13, slow turn, inner counter-drift | 1.8 s blend in/out | fragments assemble p .56–.68 | morph 1.5 s seed-delayed, speed→white |

Scroll windows (normalised): hero 0–.145 · dive cut .145–.185 · portfolio .185–.525 ·
portal cut .525–.565 · portal .565–.705 · exit cut .705–.735 · platform .735–1.
Camera is a **pure function of progress** (`CAM_KEYS` in `src/engine/Experience.ts`) —
forward and reverse scrolling are the same curve, no state to desync.

## 3. Architecture (Phases 3–11)

- `src/engine/Experience.ts` — renderer, RT+post pipeline, camera timeline, all seven
  scenes, raycast interactions, adaptive DPR (fps EMA steps pixel ratio 1.0–2.0).
- `src/engine/builders.ts` — procedural terrain/mountains; igloo block layout (rings +
  cap + entrance tunnel) with per-block assembly delays; **seeded crystal-growth**
  clusters inside irregular transmission-ice containers; frozen penguin / licence-rings;
  portal fragment layout; crack-disc canvas texture; particle glyph samplers.
- `src/engine/shaders.ts` — post transition shader (CA + tech displacement + frost +
  diagonal crack cut + opening resolve), sky dome, particle morph shader
  (seed-delayed morph, speed colour, cursor repulsion), portal glow.
- `src/engine/audio.ts` — synthesized Web Audio: wind bed (filtered noise + gusts),
  ice chimes, transition whooshes, morph arpeggio. Opt-in, persisted, no assets.
- `src/App.tsx` — DOM chrome (real text, unlike the original's WebGL glyphs — deliberate
  accessibility trade, §8), detail/manifesto panels with scramble titles, hash routing
  (`#/portfolio/:id` mirrors `/portfolio/:id`), Lenis + GSAP ScrollTrigger supplying the
  single progress value. One animation driver for scroll (GSAP), one RAF for WebGL.
- Perf: instanced igloo (1 draw) + 1 edge LineSegments rebuilt only while animating,
  1 points draw, merged crystal geometry, half-float MSAA render target, particle count
  and DPR adapt to device, geometry disposed on unmount.

Interactions implemented: scroll (Lenis smooth + scrub, reverse-safe) · mouse hover
(igloo lift/glow/numbers, block lift + CLICK TO EXPLORE) · click/tap select · cursor
repulsion + velocity colour on particles · keyboard (↑↓ scroll native, ←/→ platform
shapes + portfolio choice, Enter open, Esc close) · touch swipe on platform · sound
toggle · direct portfolio links (skip opening) · reduced-motion (intro skipped, CA halved).

## 4. QA performed in this environment

- `npm run typecheck` — clean. `npm run build` — clean (813 kB JS / 238 kB gzip).
- Dev server: `/`, all modules return 200 with no transform errors.
- Logic pinned by code inspection against §1's sequence (opening order, cut windows,
  two blocks + routes, three platform shapes, chrome strings).

**Not verifiable here (documented, not faked):** this sandbox has no browser, so no
pixel screenshots of either site could be captured or diffed (Phase 12 visual diff), and
frame-by-frame motion comparison requires a human pass on the live preview. The igloo.inc
canvas itself refuses headless fetch (500, closed shadow root), so micro-timings are
reconstructed from the teardown's documented values rather than measured.

## 5. Known deviations (deliberate)

1. **Text is DOM, not WebGL glyphs** — the original's shader text costs screen-reader and
   find-in-page access; we keep the language and add scramble/tear effects in DOM.
2. **One continuous scene, not three offscreen composites** — the cut shader sweeps the
   live frame instead of cross-fading two render targets; visually equivalent at the cut,
   half the render cost.
3. **Audio is synthesized** (no licensed Bureaux mixes available) — wind/chime/whoosh
   equivalents, same triggers.
4. **Social URLs** — X is verified (`@IglooInc`²); Instagram/Discord point at the brands'
   public profiles. Portfolio facts limited to the companies' public one-liners²; no
   invented metrics, dates beyond the block readouts, or copy.

## 6. Side-by-side comparison vs the reference (2026-12-24)

First visual comparison (user screenshot of ours vs reference captures). Gaps found and fixed in `aee15a3`→this commit:

| Element | Reference | Ours (before) | Fix |
|---|---|---|---|
| UI text colour | White everywhere | Dark ink | White type + subtle dark shadow |
| Extra chrome | None bottom-right | Invented HUD (chapter/scroll%/keys) | Removed |
| Sound toggle | `Sound: Off` + speaker glyph, no brackets | `[ Sound: Off ]` | Plain label + SVG speaker icon |
| Scroll hint | Two lines, bottom-left | One line | Two lines |
| Wordmark | Rounded extra-bold | System sans 800 | ui-rounded stack, 900 |
| Igloo blocks | Chunky rounded rough dark stone, light leaks through gaps | Sharp pale glass boxes + wire edges | RoundedBox, rough bump material, fewer/taller rows, bright core dome in gaps, edges faded to 0.1 |
| Terrain | Dark rocky grey snow, rugged foreground hill | Near-white smooth | Darker high-contrast rock-snow texture + bump, less centre flattening, scattered rocks |
| Mountains | Smooth rolling fogged ridges | Flat-shaded cones | High-seg displaced smooth cones w/ rock texture |
| Hero framing | Igloo ≈55% of frame height | ≈30% | Camera keys moved ~25% closer |
| Scan readout | Crosshairs + polygon hairlines over lifted blocks | Single floating number | 5-point scan polygon (tags + SVG lines) |
| Portfolio ice | Rough dark irregular slab, object ghosting through | Smooth glass box, penguin clearly visible | Stronger displacement, faceted frosted transmission, ghostlier inner |
| Portfolio labels | Spread: code top-left, TEMP right, date+CTA bottom-right, elbow leaders | One stacked tag | Three projected labels with leader elbows, white |
| Portfolio depth | Faint neighbouring blocks in fog | Empty corridor | Distant ghost blocks |
| Particle glyphs | Large, readable | ~35% frame height | Scaled ×1.45, larger points |

Still knowingly approximate: opening duration/pacing, exact block counts, portal orientation
(the reference's ring reads as a ground ring over the disc; ours is a vertical ring the camera
passes through — flagged for the next visual pass), and all micro-timings from §1's teardown.

### Addendum — physical realism pass (2026-12-24, user gap list)
- **Cinematic pipeline**: ACES filmic tone mapping + exposure in the post shader (scene renders linear HDR into a float RT where supported), soft shadow-mapped sun over the hero, cold rim light, PMREM environment reflections generated from the procedural storm sky.
- **PBR textures**: per-pixel fbm rock-snow albedo/bump (dark crevices, frost ridges, rock flecks), ice-surface bump/roughness (cloudy depth, scratches, fracture stars); slope-based rock/snow vertex colour on terrain; height-tinted smooth mountain ridges.
- **Real snowfall physics**: per-flake terminal velocity ∝ cross-section (Stokes regime), exponential drag relaxation, gusting storm wind field with travelling turbulence, flutter; flakes fill the whole route volume in every scene.
- **Atmosphere**: drifting billboard fog sheets at six depths + animated ground-mist layer + storm-cloud sky shader (drifting fbm deck) over scene fog.
- **Foreground/midground inventory**: floating tumbling ice shards (130 instanced), terrain-rooted crystal clusters, portal ice teeth pointing inward, beveled platform disc with pulsing glow rings, plus a fourth particle glyph — a particle penguin — alongside X / Instagram / Discord.
