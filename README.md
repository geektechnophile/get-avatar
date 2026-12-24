# IGLOO — real-time 3D reconstruction

A from-scratch reconstruction of [igloo.inc](https://www.igloo.inc/) as a functional,
real-time WebGL experience: React + TypeScript + Three.js (WebGL 2) + GSAP + Lenis.
All geometry, materials, particles and audio are **procedural and original** — nothing
was copied from the reference site. See `docs/RECONSTRUCTION.md` for the full evidence
log, scene-by-scene specification, architecture and QA report.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
```

Production:

```bash
npm run build      # typechecks, then builds to dist/
npm run preview    # serves dist/ on :4173
npm run typecheck
```

## The journey

1. **Opening** — loading mark → the igloo assembles block-by-block in real 3D → dive in.
2. **Exterior** — glowing igloo in a foggy snowfield. Move your cursor over the blocks:
   they lift, glow, and show scan numbers. Scroll and the seams wake up.
3. **Inside the ice** — two portfolio blocks frozen in unique crystal ice:
   `PORTFOLIO_CO_01 — PUDGY PENGUINS` and `PORTFOLIO_CO_02 — OVERPASS`.
   Hover to highlight, click (or ←/→ + Enter) to open the detail page at
   `#/portfolio/pudgy-penguins` / `#/portfolio/overpass` — direct links skip the opening.
4. **Portal** — ice fragments assemble into a ring; the camera passes through.
5. **Particle platform** — ~15,000 particles morph between three social glyphs.
   Hover/click a platform link (or ←/→, or swipe) to morph; stir them with your cursor —
   they glow with speed.

Controls: scroll (smooth, reverse-safe) · `[ Sound: Off ]` bottom-left (opt-in, synthesized
wind/ice audio) · `Esc` closes detail pages · `////// Manifesto` top-right.

## Layout

```
src/App.tsx              DOM chrome, panels, routing, Lenis+GSAP scroll driver
src/data/portfolio.ts    the two portfolio companies + platform canon
src/engine/Experience.ts renderer, camera timeline, scenes, interactions, post
src/engine/builders.ts   procedural terrain, igloo, crystals, portal, glyphs
src/engine/shaders.ts    transition/particle/sky GLSL
src/engine/audio.ts      Web Audio wind, chimes, whooshes (opt-in)
docs/RECONSTRUCTION.md   evidence, visual spec, QA report, known deviations
```
