# Genie avatar
A talking smoke genie, built from `assets/source/fit_me_mascot.png`. Next.js 16, React 19, Zustand, Three.js (WebGPU, falls back to WebGL 2), React Three Fiber, GSAP ScrollTrigger, Lenis.

    npm install
    npm run dev          # http://localhost:4180
    npm run build        # static site in out/, works offline after the first visit
    npm start            # serves out/
    npm test             # also: npm run typecheck, npm run check:offline (after a build)

Node 20.9 or newer. WebGPU and the microphone need https or localhost. `?gpu=webgl2` forces WebGL 2.

## Connect your backend
Edit `public/config.json`. Messages are described in `docs/BACKEND_CONTRACT.md`.

## Where things are
| Folder | Holds |
|---|---|
| `src/core` | rules without graphics: contract, states, the layered animation engine, visemes, moods |
| `src/state` | `ui.ts` (Zustand, for things that redraw the page) and `live.ts` (plain object for values that change every frame and must not) |
| `src/gl` | renderer, smoke shader, face shader, skeleton, particles (compute shader), bloom/grain/vignette, camera |
| `src/ui` | page, scroll chapters, message bar, conversation, settings |
| `src/platform` | sound, HeadAudio, microphone |
| `src/backend` | demo backend and WebSocket backend |

Order inside each frame: body clip, then mood, then speech over the mouth, then blinks, eye darts and head following the pointer. See `src/core/engine.ts`.

## Images
Sources are lossless PNG in `assets/`. The browser only gets KTX2 for 3D textures, all power of two with mipmaps:

| File | Format | Colour |
|---|---|---|
| `mascot_body`, `mascot_arms` | UASTC + Zstd | sRGB |
| `puff` | ETC1S | sRGB |
| `flow` | UASTC + Zstd | linear |
| `noise` | rgba8 + Zstd | linear |

`genie.glb` is Meshopt-compressed: 26 bones, 52 ARKit blendshapes, 13 clips. `poster.webp` and the icons are ordinary web images, not 3D textures.

To rebuild after changing the master: `npm run assets`. Needs Python with NumPy, SciPy, OpenCV and scikit-image, and the `ktx` tool from KTX-Software 4.4 (set `KTX=/path/to/ktx`).

## Detail levels
Chosen by measured speed, or set by hand in Settings: high 40,000 particles with bloom, medium 14,000 with bloom, low 3,500 without.
