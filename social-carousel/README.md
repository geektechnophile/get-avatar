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

## v4 — scene-layer pass (seam, halo, pedestal melt, proximity cage, SDF HUD, framing)

| Gap | Fix |
|---|---|
| Hard vertical seam at the right edge; no depth to hide world bounds | Backdrop is now a large inverted sphere (r=70, far plane 160) shaded from the 3D view direction — no UVs, so no azimuth seam. `FogExp2(color, 0.045)` matches the dome's horizon band (locked in-shader); floor radius grew to 60 so its edge is fully fogged before it can show. The vertical atmosphere cards were removed (they were plane edges) and replaced with horizontal fog-depth rings. |
| Halo missing/dim; lighting unmotivated | Halo ring lowered to y=2.52 (previously cropped by the top of frame) and rebuilt as a custom shader torus: soft radial falloff from the centreline + Fresnel, HDR core that only the bloom catches. A `SpotLight` from the ring height plus a world-normal top-light term in the particle shader (`uHaloLift`, pulsed on switch) tie the visible ring to the top-down shading. Light cone fades at its silhouette. |
| Pedestal rings flat/disconnected | `radialFogFade()` (`onBeforeCompile`) mixes floor/plinth materials toward the fog colour by `smoothstep(innerR, outerR, length(worldPos.xz))`; metalness lowered (0.04–0.22) with env/clearcoat sheen retained; a low-opacity mirrored halo sheen + reflection ring fakes the planar reflection on the floor. |
| Cage grid statically visible | Base web alpha is now exactly 0. Alpha comes only from (a) real sampled particle contacts and (b) a pointer ray-vs-cylinder intersection uniform. Also fixed an azimuth bug — impact `u` used `atan2(z,x)` but `CylinderGeometry` UVs follow `x=sinθ, z=cosθ`, so glows previously landed at the wrong place on the cage. |
| Labels flat HTML / raster, clipped, unsynced | Floor labels are now **SDF text in-scene**: a chamfer distance transform builds a signed-distance atlas per label; the shader reconstructs edges with `fwidth()`, does the RGB-split glitch by triple-sampling the field, and depth-blends into fog — same scene/post chain as the particles. Scramble remains locked to the morph spring (and the glitch offset resets cleanly on settle). |
| UI crowding edges / colliding with the mesh | Camera framing is responsive: portrait FOV widens (≤58°) and distance fits the cage+labels bounding radius inside the middle ~60% of width (halo-to-floor span inside the vertical safe zone). DOM HUD edges use `padding-inline: clamp(16px, 4vw, 64px)` safe insets. |

## v5 — halo/fog depth, living pedestal, fluid particles, node cage, SVG/gallery hardening

1. **Halo & volumetric depth** — halo core/glow/disc strengthened (HDR ×5.2 core,
   thicker tube); four animated FBM fog-bank layers drift behind the sculpture
   (radial falloff → no edges) on top of `FogExp2(…, 0.045)`; snow motes now
   fill the light cone volume (1,200 points).
2. **7-ring pedestal** — nesting grew from 4 to 7 rings. Rings 2–5 carry a
   vertex-stage ripple (`addPedestalRipple`, chained after the radial fog fade)
   driven by a proximity uniform computed from sampled particle energy near
   the base (+ burst/stir); rings 1, 6, 7 stay static.
3. **Fluid particles** — the trig curl-ish hack became a true finite-difference
   **curl noise** (divergence-free, coherent swirl); `uViscosity` widens the
   per-particle stagger and curl strength; radial overshoot past the cage is
   softly compressed so particles slide along the boundary and pile up;
   spring damping ζ 1.05 → 0.98 (near-critical, less rigid).
4. **Cage graph nodes** — web intersections now flare with the contact field
   (`nodeMask`), impacts dissipate rapidly (`exp(-2.1·dt)`).
5. **SVG / gallery hardening** — HUD icons get `getBBox()`-normalized viewBoxes
   and `overflow:hidden` containers. The FitMe spec gallery
   (`../assets/fitme_mascot_3d_reconstruction_spec.html`) got the same
   treatment: per-card SVG viewBox normalization via `getBBox()`,
   `aspect-ratio: 4/3` + `object-fit: contain` thumbnails, `overflow:hidden`
   cards/lightbox, locked nowrap badge rows, and a graceful
   "Preview unavailable" state instead of broken-image placeholder text.

## v6 — mandatory-corrections pass (audit hardening of v5)

Audited each v5 system against the stricter acceptance criteria and hardened the gaps,
without replacing working architecture:

1. **Halo & atmosphere** — halo core raised to HDR ×6.4 (thicker tube), glow/disc
   strengthened, dome gradient deepened for contrast, `FogExp2` density 0.045 → 0.05,
   fog banks and light cone reinforced. Foreground detail preserved (particles use
   their own capped manual fog term).
2. **Pedestal** — still exactly 7 rings; rings 2–5 now receive a **per-ring**
   proximity uniform. CPU sampling mirrors the GPU shader's viscous stagger
   (seed-aware) and burst scale, accumulates Gaussian influence per ring from
   particle positions, then smooths each ring with staggered time constants so
   ripple influence propagates across the stack and relaxes on settle. Displacement
   is radial **and** vertical.
3. **Fluid particles** — new `FLUID` config (viscosity/cohesion/damping/curl gain)
   feeds shader uniforms and the morph spring ζ. Curl is now two-octave
   finite-difference noise with a stability clamp on advection; cohesion pulls
   particles toward their shared morph-path midpoint; momentum trails behind the
   CPU spring velocity (`uMorphVel`); cage overshoot converts to tangential slide.
4. **Cage** — hard contact threshold (`smoothstep` on the contact field) so the web
   is truly invisible without interaction; hover cursor glow reduced; dissipation
   accelerated to `exp(-2.6·dt)`.
5. **UI/assets** — fixed an SVG height conflict in the arrow CSS (duplicate
   `height` broke the normalized aspect); FitMe gallery images load eagerly with
   async decoding (no lazy-load placeholder state) and were validated by decoding
   and XML-parsing all 35 embedded SVG assets.

## v7 — distinct discs, Voronoi cage, flowing idle + pointer pour, segmented halo, dot grid

1. **Pedestal** — 7 discs now read as 7: wider radius spread (3.55 → 1.94), alternating
   per-disc side/cap tones with separate cap materials, gentler radial fog wash.
   Numbered innermost → outermost: discs 1–2 (inner pair) and disc 7 (outermost)
   are static (amp 0); discs 3–6 (four middle) carry ~3× larger ripple amplitude with a
   second harmonic and radial swell, fed by velocity-aware proximity (morph velocity +
   rotation velocity + sampled density).
2. **Cage topology** — the square `fract()` grid is replaced by a true **Voronoi**
   field (F2−F1 edge distance over jittered feature points, wrapped seamlessly around
   the cylinder). Nodes sit at feature points. Zero base alpha and the contact
   threshold are unchanged — invisible until particles hit.
3. **Particles** — idle drift raised to 0.14 rad/s and settled shapes now have a base
   internal curl-flow term, so the cloud continuously circulates at rest. Pointer stir:
   wider/faster gate (the old gate excluded the sculpture entirely at portrait camera
   distances), stronger radial scatter, plus stretch along the smoothed pointer-velocity
   direction (`uPtrDir`) and along the ray — the "pouring liquid" response. Bursts surge
   upward from the upper body and rebound with damping off both a ceiling (local
   y=2.05) and the floor.
4. **Halo** — core and glow are now **three rotating segmented arcs** (`cos(3θ)` mask
   scrolling with time, distinct gaps) instead of one continuous ring; the glow disc
   segments with them.
5. **Atmosphere** — floor fog rings now carry a slow convective ripple
   (`sin(r·2.1 − t·0.65 + angular drift)`) so snow/fog visibly flows across the floor;
   a faint square-aligned **dot grid** (back wall + floor plane, distance-fogged)
   restores the scene's scale/depth cues.

## v8 — screenshot-driven corrections (from user captures of the v7 build)

Diagnosis from the captures: halo cropped at the frame top with segments filled in by
the continuous echo ring/disc; one blown-out white band (spotlight + floor sheen +
reflection ring) swallowing the disc hierarchy; Voronoi web faintly visible everywhere;
FBM fog banks reading as blurry smudge bands; morph bursts pluming outside the cylinder;
side arrows rendering as tiny hooks; particle volume too dark/grey.

- **Halo** — lowered to y=2.30 so the full segmented ellipse sits in frame; echo ring
  segmented too; glow-disc centre cut (0.22 → 0.08) and opacity down so gaps stay gaps.
- **Pedestal** — spotlight 75 → 42, rim env down, floor sheen 0.16 → 0.05, halo
  reflection ring 0.10 → 0.035 (kills the white band). Each disc gains a thin rim
  edge band (alternating light/groove, rippling with dynamic discs) so all 7
  boundaries read in top-down view.
- **Cage** — hover glow removed entirely (drag-only, tighter radius), contact
  threshold raised with *all* alpha terms behind it, impact spawn threshold raised
  to 0.97·R so settled corners no longer self-trigger, Voronoi lines thinned.
- **Particles** — burst spray, surge, curl clamp, and stir/pour strengths reduced;
  boundary compression tightened and a hard post-stir cage clamp added so bursts and
  pointer energy stay inside the cylinder; idle internal flow 0.14 → 0.05 (less fuzz);
  snow shading brightened (shadow/mid lifted, AO floor raised).
- **Background** — fog-bank opacities cut to ≤0.07 and dome noise halved: matte
  gradient + FogExp2 carry the atmosphere, no smudge bands.
- **Arrows** — hairline SVGs redrawn long (72-unit paths) so they render as the
  reference's extended lines instead of centred hooks after viewBox normalization.

## v9 — leather discs, halved podium, click-freeze, ice-gradient outer disc, mirage mountains

Pedestal (numbered innermost → outermost, 8 discs):
1. **Gray rubber leather, matte** — a procedural pebbled-grain texture (cells, creases,
   speckle) is now the map/bump/roughness for every disc side, cap, rim band and the
   top disc: roughness ≈0.93, metalness 0, no clearcoat gloss anywhere.
2. **Disc 1 (below the avatar) halved** — radius 1.94 → **0.97**, a small podium;
   labels/bracket reseated onto disc 2's exposed annulus (r=1.55), blob shadow and rim
   torus follow.
3. **Click avatar → rings stop** — pressing on the central avatar area freezes the whole
   ring set (time and proximity hold their last values); releasing resumes.
4. **Static/dynamic split** — discs **1, 2, 5, 8 static**; discs **3, 4, 6, 7 dynamic**
   with wave + second harmonic + radial swell **plus a new whole-ring up/down bob**.
5. **Disc 8 leather → ice** — outermost disc gradients in-shader from gray leather at
   its inner edge to pale ice at its outer radius (custom `addIceGradient` chained
   before the fog melt).

Background — distant ice ranges in inversion fog (3 silhouette layers at z=-19/-26/-34):
towering far range, a **Fata Morgana** inverted shimmering echo at the horizon line,
whiteout-flat slate→snow grading with groove carving, a pink **alpenglow** band on high
faces, vertex-shimmer ridgelines, and a slow **blowing-snow erase band** that wipes the
lower slopes so peaks hang and vanish in cycles.

## v10 — frame-matched motion & state (from user frame analysis)

- **Hero rotation** — continuous idle spin replaced by a gentle ±17° oscillation around
  the frontal axis; at morph settle the yaw snaps (via the oscillation lerp) to the
  nearest frontal multiple of 2π, so the X/M silhouettes read crisply instead of in
  arbitrary foreshortened profiles. Drag inertia still applies during interaction.
- **Emissive pulse** — on every switch, an icy cyan-white flare (`uPulseT/uPulseAmp`)
  sweeps right-to-left across the volume centre with a tight Gaussian falloff,
  sampled in sculpture-local space (`vLocalPos`).
- **Containment cylinder** — the Voronoi cage gains a faint always-on **dot-matrix
  hologram** base (feature-point dots at ~0.10 alpha + hairline edges at 0.018) under
  the contact-driven illumination, matching the translucent hologram cylinder in frame.
- **Background typography** — oversized blurred uppercase words
  ("FUNGIBLE • POSITIVE SUM • ONCHAIN COMMUNITY • IGLOO INC") drift on a slow ticker
  (texture offset) with yaw parallax, in-scene on a backdrop plane.
- **Camera** — subtle breathing drift (±0.05y / ±0.07z, slow sines) around the
  responsive resize pose: gentle pitch shift without fighting user framing.
- **Tone/materials** — pedestal channel bands gain cyan-white strip emission on the
  light grooves; dome gains a high-key top-right bloom term; proportions unchanged
  (X ≈40% height, inner pedestal ≈38% width, halo in the top ~12%).

## v11 — noise-driven bounded oscillation (avatar shimmer, silhouette-safe)

Settled avatars now run a dedicated noise-oscillation layer in the particle
vertex shader instead of relying on the faint idle curl:

- **Fixed-volume oscillation** — each particle oscillates around its settled
  home `anchor` (post-mix, post-swirl position). Displacement is the sum of a
  **coherent noise field** (`noiseField`, sampled at the anchor with no
  per-particle seed offset, so neighbours move together and surface texture
  crawls organically) and a **per-particle micro-oscillation** along its seed
  direction with individual phase/frequency (`aSeed.x/y/w`-driven). It is a
  stateless function of `(anchor, t)` — no integration, so points always
  return home; there is no drift to accumulate.
- **Hard bound** — the noise vector is normalised (length <= 1) and the total
  displacement is length-capped at `uNoiseAmp * 1.15` (~0.044 world units,
  roughly one point spacing, far below the thinnest shape features).
- **Silhouette stays distinct** — three guards: (1) a settled gate
  (per-particle arrival `te`, faded by morph-curve / burst / stir) so the
  term vanishes mid-flight and under pointer energy; (2) an **edge taper**
  (centre-distance `smoothstep(1.02, 1.55)`) that drops amplitude to 45% at
  the outer surface; (3) application *before* the cage boundary compression,
  so even the residual is absorbed at the cylinder wall. The previous idle
  curl base was reduced 0.05 -> 0.028 to compensate (morph/burst/stir curl
  unchanged).
- **Shimmering texture** — a coherent travelling wave (`vShimmer` varying,
  same settled/edge gating) modulates fragment luminance (+/-0.10) and point
  size (+/-10%), so brightness crawls across the volume in patches rather
  than points twinkling independently.
- **Config** — `FLUID.noiseOsc` / `FLUID.noiseShimmer` mirror into
  `uNoiseAmp` / `uNoiseShimmer`; `prefers-reduced-motion` disables both.
  Morph spring, burst, stir, cage, pedestal and palette are untouched. The
  CPU collision sampler intentionally does not mirror this term (bounded
  and settled-only, below its proximity thresholds).

## v12 — unified-noise normal breathing + shaped auto-rotate

Supersedes the v11 two-term oscillation (coherent vector sway + per-particle
micro phase) with the single-field model:

1. **Unified 3D noise, normal displacement** — one scalar noise field
   (`noise3`: 3-octave value-noise FBM, centred to [-1, 1]) is sampled at
   each particle's rest anchor (`anchor * 1.35` + slow time drift). The
   single returned value displaces the point **along its normal**
   (`pos += nLocal * breathN * uNoiseAmp * gate * taper`): positive noise
   swells outward, negative sinks inward. Neighbours share nearly the same
   value, so coherent patches swell and subside together — a shimmering,
   breathing volume. Displacement is stateless in `(anchor, t)` and bounded
   by `uNoiseAmp` (0.05 world units, edge-tapered to 45% at the surface), so
   points oscillate around rest positions and never drift away. The same
   noise value feeds `vShimmer`, coupling brightness/point-size to the wave:
   swelling patches brighten as they expand.
2. **One shared pseudo-normal** — filled volumes have no true surface
   normals, so the radial/seed pseudo-normal is now computed once at the
   anchor and shared by both the breathing displacement and the shading
   (previously recomputed later from the displaced position; the duplicate
   computation was removed).
3. **Auto-rotate restored, frontal-dwell shaped** — the v10 idle oscillation
   is replaced by continuous auto-rotation (`AUTO_ROT_SPEED` 0.16 rad/s)
   whose speed is shaped by `yaw = theta - A*sin(theta)`, A =
   `AUTO_ROT_DWELL` 0.55: angular speed `1 - A*cos(theta)` is slowest at
   frontal multiples of 2pi and fastest at the back, so the turning volume
   lingers where X/M read crisply instead of dwelling edge-on. It runs
   through morphs; drag overrides it and `endDrag` resyncs the phase to the
   released pose (no snap-back); drag inertia still decays on top.
   `AUTO_ROT_DWELL = 0` gives uniform spin. `prefers-reduced-motion` disables
   both breathing and auto-rotate (rests at the frontal settle pose).
   Amplitude remains the single `FLUID.noiseOsc` knob.

## v13 — baked analytic normals + depth, gradient noise, exact auto-rotate resync, GLSL check

1. **True normals baked in the samplers** — every procedural sampler now also
   emits an analytic surface normal and a depth (0 = core, 1 = surface):
   ellipsoids use the gradient `(ux/rx, uy/ry, uz/rz)`; boxes/bars use the
   dominant-axis face normal (no diagonal ballooning, no `normalize(0)`
   singularity at the centre); the penguin headphone band uses its
   ellipse-arc gradient. `buildShape`'s correspondence sort carries all
   three arrays together, and the shader interpolates normal + depth with
   the morph (`mix(aNormal, aNormalTarget, te)`, swirled with the
   position, guarded against degenerate mixes). Breathing displacement is
   **depth-scaled** (`mix(0.20, 1.0, smoothstep(0.15, 0.95, depth))`): the
   surface breathes along its true normal while the core stays quiet
   instead of clumping. The radial pseudo-normal is deleted; shading and
   displacement share the one baked normal. Rapid re-switches bake the
   in-flight blend of all three attributes (`blendShapeData`, normals
   re-normalised) so nothing snaps.
2. **2-octave gradient noise + tangential curl** — the 3-octave value-noise
   FBM is replaced by Perlin-style gradient noise (`gnoise2`, quintic fade):
   smoother, no lattice grid artifacts in displacement or brightness.
   Spatial frequency is a tuned uniform (`FLUID.noiseFreq = 1.8`, ~0.55-unit
   coherent patches = 15-25% of avatar width). A tangential layer reuses the
   existing finite-difference curl (the `curlDisp` direction projected onto
   the tangent plane, `FLUID.curlMix = 0.22` of `noiseOsc`) so the surface
   flows organically instead of pure in-and-out pumping.
3. **Bloom/ACES-safe shimmer + mobile density** — `vShimmer` is remapped
   through `smoothstep(0.15, 0.9, breathN*0.5+0.5)` (centred) and applied at
   0.06 (was raw breathN at 0.10) in both luminance and point size, so
   swelling patches catch light without tripping the bloom threshold.
   Point size scales 1.3x on mobile (`uSize` 0.039 vs 0.03) so the 24k
   mobile cloud reads as the same continuous volume as desktop 45k.
4. **Exact auto-rotate resync** — `syncAutoThetaToYaw` now solves
   `yaw = theta - A*sin(theta)` with 4 Newton-Raphson iterations
   (denominator `1 - A*cos(theta) >= 0.45 > 0`, strict convergence) instead
   of the fixed-point approximation. Auto-rotate only blends back in after
   drag-fling velocity decays below 0.35 rad/s (exact re-sync at engagement,
   no snap); `theta` is wrapped mod 2pi and the target shifted by whole
   turns to the equivalent nearest current yaw, so long tabs accumulate no
   float jitter and the wrap is continuous.
5. **GPU/CPU alignment + validation** — the noise samples the
   **spring-interpolated anchor** (post-mix, post-swirl position), tracking
   the in-flight blend during morphs rather than snapping to the target;
   the settled gate holds amplitude at ~0 until arrival regardless. The
   cage soft-wall now reserves explicit headroom for GPU-only displacement
   (`noiseOsc*(1+curlMix) + 0.03` inside r=1.58; hard clamp unchanged), and
   the CPU sampler documents why the bounded term stays below its
   thresholds. `npm run check-shaders` extracts the particle shaders,
   wraps them in Three's built-in prefix, and compiles with
   `glslangValidator` (ES 1.00) -- both stages pass clean.
