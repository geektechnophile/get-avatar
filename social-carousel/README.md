# Igloo Inc — Social Particle Carousel

The social-link finale of [igloo.inc](https://www.igloo.inc/) (screenshots 8–10
in `../ux-screenshots/`), rebuilt as a real-time WebGL experience:
**Three.js (WebGL2) + custom GLSL + GSAP + Web Audio**, in a Vite app.

```bash
npm install
npm run dev        # http://localhost:4173 (binds 0.0.0.0, strictPort)
npm run build      # production bundle in dist/
```

## What's in the scene

- **Stage** — arctic-grey chamber (`#d8dfe8` haze → `#8f97a4` → `#58616f` floor via CSS
  gradient behind a transparent canvas), overhead glowing halo ring with a fake volumetric
  light cone, concentric recessed plinth with a procedural frost-ring texture, drifting
  plexus threads, and ambient dust.
- **Particles** — one GPU `Points` cloud, **45,000** on desktop / 24,000 on mobile.
  Each particle carries its current position, a target position (`aTarget`) and seeds.
  The vertex shader mixes position → target (`uMorph`, GSAP-eased), adds a curl-flavoured
  swirl + radial burst spray (`uBurst`), a pointer-stir displacement, and velocity glow.
  Fragment shading fakes matte granular snow: slate-blue undersides → icy-white tops by
  height + seed, flashing cyan-white with speed (`vGlow`). `UnrealBloomPass` finishes it.
- **Three baked volumes** (procedural samplers, no assets shipped):
  LinkedIn = penguin mascot (body/belly/head/beak/feet/earmuffs + headphone band),
  X / Twitter = two extruded bars, Medium = stems + diagonals + slab serifs.
- **Interaction** — drag rotates the sculpture with inertia and stirs nearby particles;
  swipe (or flick) past ~110px, tap left/right half, ←/→ keys, hairline side arrows, or
  the neighbour labels morph to the next/previous shape with a burst dispersion and a
  2.6 s platform slide-settle.
- **HUD** — bloomed `IGLOO` wordmark top-left; hairline ←/→ hints mid-edge; bottom-centre
  selector with dimmed neighbours and the active label framed by a 4-corner bracket
  reticle that **character-scrambles** on every switch (`Medbwq → Medium`); the framed
  label is a real link to Igloo's profile on that network. `Sound: Off/On` bottom-left
  (or press `M`): Web Audio wind + pad chord, burst whooshes on morph, and a stir hiss
  driven by drag/rotation velocity.
- **Performance** — DPR capped at 2 with adaptive step-down/up (max 4 flips) to hold
  frame rate; all morph math on the GPU; `prefers-reduced-motion` softens burst/scramble.

## Files

| File | Holds |
|---|---|
| `index.html` | stage, HUD (wordmark, arrows, selector, sound toggle), loader |
| `src/style.css` | chamber gradient, bracket reticle, glitch animation, responsive HUD |
| `src/main.js` | shape samplers, Three.js stage, GLSL morph particles, bloom, drag physics, audio engine |
| `vite.config.js` | dev/preview server on `0.0.0.0:4173`, all hosts allowed (preview proxy) |

## v2 — alignment fixes vs. the first build

Compared side-by-side with igloo.inc (see `../ux-screenshots/08–10`):

| Gap in v1 | v2 fix |
|---|---|
| Flat emissive white particles, no depth | Lit shader: wrap-diffuse pseudo-normal lighting, radial/height AO approximation, slate→mid→frost three-stop grading |
| Straight-line morphs clumping into a vertical column | Spring-integrated morph (k=26, ζ=1.05, no overshoot), per-particle staggered smootherstep, curl-noise advection + Y-swirl mid-flight, correspondence-sorted targets (height/angle) |
| Point-based pointer repulsion | Radial distance to the pointer **ray** in sculpture-local space |
| No collision boundary | Reactive spider-web cylinder (r=1.58): grid shader glows and ripples only where sampled particles reach it |
| Visible rectangular background/floor edges | Gradient sky dome + `FogExp2` matched to the horizon colour; oversized floor with radial alpha falloff into fog |
| Hard plinth seams, harsh shadow | Per-ring roughness variation, bump/roughness-mapped top, softer contact shadow |
| Bloom washing out the whole body | `UnrealBloomPass` threshold 0.9, strength 0.34 — only the HDR halo core and hot highlights bloom |
| Weak overhead halo | HDR-white torus core (colour ×2.4) + additive glow torus + flat glow disc, synced with the shader's top light vector |
| Abrupt HUD label swaps | Scramble progress is driven by the morph spring value each frame; selector shifts with rotation/morph momentum |
| Audio not reacting | Whoosh intensity ∝ drag velocity, settle chime on spring landing, master lowpass brightness follows burst/stir energy |

## v3 — pedestal gloss, atmosphere, in-scene HUD

- **Pedestal** — clearcoat physical material + PMREM room environment for reflective gloss,
  per-ring roughness/metalness variation, soft-blurred frost rings, glossy rim torus,
  and a fog skirt + fog pool disc melting the base into the floor.
- **Atmosphere** — stronger `FogExp2` (0.058) matched to a widened dome horizon band,
  plus three layered fog-bank cards at increasing depth; floor edge dissolves into fog.
- **Halo** — lowered into frame, HDR core ×3.2, brighter glow torus/disc and key light,
  so the ring visibly motivates the particle top-down lighting.
- **In-scene HUD** — the Medium / LinkedIn / X labels and the bracket reticle now live
  **on the plinth in 3D** (canvas-texture planes with fog + depth blending), riding a
  carousel arc locked to the morph-spring progress. The active label scrambles with
  RGB-split glitch by the same spring value; brackets breathe with spring velocity.
  The old DOM selector is retained only as a visually-hidden accessible equivalent
  (revealed on focus).
