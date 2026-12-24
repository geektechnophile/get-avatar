# Genie avatar
A talking smoke genie, built from the master images in `assets/source/` — `fit_me_mascot.png` (featureless body) and `genie_face_master.png` (the mascot face) — following the 35-block 3D reconstruction spec in the repo-root `assets/fitme_mascot_3d_reconstruction_spec.html`. The page is regenerated from scratch as an igloo.inc replica (three scenes, ice-block panels, bottom-left sound toggle) around the burly Ice-Elemental Genie from the master sheet — shirtless crystal torso, pointy ears, no beard, no gold cuffs, legs dissolving into a misty tail — over an exact-replica light fog/mountain/snow exterior — see `docs/IGLOO_REVERSE_ENGINEERING.md`. See `docs/RECONSTRUCTION_360.md` for the full lineage and the 360° view constructor. Next.js 16, React 19, Zustand, Three.js (WebGPU, falls back to WebGL 2), React Three Fiber, GSAP ScrollTrigger, Lenis.

    npm install
    npm run dev          # http://localhost:4180
    npm run build        # static site in out/, works offline after the first visit
    npm start            # serves out/
    npm test             # also: npm run typecheck, npm run check:offline (after a build)

Node 20.9 or newer. WebGPU and the microphone need https or localhost. `?gpu=webgl2` forces WebGL 2.

## Connect your backend
Edit `public/config.json`. Messages are described in `docs/BACKEND_CONTRACT.md` — including the single-message `agent_turn` form (text + emotion + gesture + `smoke_energy` + audio + word timestamps) that `WebSocketBackend` translates for LangGraph/FastAPI-style agents. Frame rate and wisp count are shown live in Settings → Picture.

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
| `genie_color`, `genie_face` | UASTC + Zstd | sRGB |
| `puff` | ETC1S | sRGB |
| `curl` | UASTC + Zstd | linear |
| `noise` | rgba8 + Zstd | linear |

`genie.glb` is Meshopt-compressed: 30 bones, 52 ARKit blendshapes, 13 clips.

The 35 reconstruction-spec SVGs are extracted (not shipped) by `python3 tools/assets/extract_reconstruction.py` into `assets/reconstruction/`; the tracked `manifest.json` there maps each block to its implementation. `poster.webp` and the icons are ordinary web images, not 3D textures.

To rebuild after changing the master: `npm run assets`. Needs Python with NumPy, SciPy, OpenCV and scikit-image, and the `ktx` tool from KTX-Software 4.4 (set `KTX=/path/to/ktx`).

## 360° view

Drag anywhere to orbit. In the "Look at it from any side" chapter, the 360° constructor offers the spec's six turnaround angles (0°/45°/90°/135°/180°/270°), a cinematic auto-turntable, and zoom; rules live in `src/core/view360.ts`. While speaking, the genie faces you only near the front, so side/back views stay inspectable.

## Detail levels
Chosen by measured speed, or set by hand in Settings: high 40,000 particles with bloom, medium 14,000 with bloom, low 3,500 without.
