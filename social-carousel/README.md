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
