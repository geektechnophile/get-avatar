# Connecting the real backend

The UI talks to one interface, `AvatarBackend` in `src/core/protocol.ts`. `HardcodedBackend` implements it today; `WebSocketBackend` is ready for yours.

## Switch over
Edit `public/config.json` (or `out/config.json` after a build, no rebuild needed):

    { "backend": "websocket", "url": "ws://127.0.0.1:8765/avatar", "token": "…", "assistantName": "Genie" }

If your backend already uses other message names, translate them in `src/backend/WebSocketBackend.ts`. Nothing else has to change.

## Backend to UI
Every message is JSON: `{ "v": 1, "sessionId": "abc", "seq": 12, "ts": 1766400000000, "type": …, "payload": … }`. `seq` rises by one per session. Late, repeated or malformed messages are dropped and logged.

| type | payload | when |
|---|---|---|
| `session` | `conversation, posture, emotion, brain` | first message after connecting or reconnecting |
| `conversation` | `state`: idle, listening, thinking, speaking | state changes. The UI sets speaking and idle itself from audio playback |
| `transcript` | `text, final` | speech recognition result |
| `speech` | see below | one per sentence, as soon as it is ready |
| `replyEnd` | `replyId, cancelled` | after the last sentence |
| `emotion`, `gesture`, `posture` | `{emotion, intensity, smokeEnergy?}`, `{name}`, `{posture}` | optional, outside a reply |
| `agent_turn` | see below | one whole turn: text + emotion + gesture + smoke + audio + timings in a single message |
| `error` | `code, message, recoverable` | `message` is shown to the user |

    "type": "speech", "payload": {
      "replyId": "r7", "index": 0, "text": "Hey, you're back!",
      "audioUrl": "http://127.0.0.1:8000/audio/r7-0.wav",
      "duration": 1.42,
      "visemes": [["KK", 0.05, 0.11], ["EE", 0.11, 0.24]],
      "words": [["Hey", 0.05, 0.24], ["you're", 0.31, 0.45]],
      "emotion": "excited", "intensity": 0.7,
      "gesture": { "name": "wave", "word": 0 }
    }

- Times are seconds from the start of the audio. `audioUrl` can be null (captions only). If it is on another port, that server must allow the UI's origin (CORS).
- The mouth uses the first source it has: the sound itself (HeadAudio), then your `visemes`, then the spelling of `text`. Send `visemes` when you can: they also guarantee that the lips close on p, b and m. Empty `visemes` is allowed.
- Emotions: neutral, happy, sad, excited, angry, confused, laughing, curious, empathetic, surprised. The last three are new in this version; the rest of the contract is unchanged.
- Postures keep their old names and are genie moves here: standing = hover, sitting = settle, leaning = come closer, walking = drift, turning = spin, bending = bow, sleeping = rest. The 30 gesture names map onto nine animations (`GESTURE` in `src/core/presets.ts`).
- Allowed names for emotions, postures, gestures and visemes are the lists at the top of `protocol.ts`.
- `smokeEnergy` (on `speech`, `emotion` and `agent_turn`, 0 to 2.5, 1 = normal) boosts the smoke while a reply is thought about/spoken: curl-noise speed, shell reach and bloom rise together, and it decays back to normal when speech stops. Send ~1.3 for an excited turn, ~0.8 for a calm one.

### `agent_turn`: one structured turn instead of separate messages

Instead of sending `conversation` + `emotion` + `gesture` + `speech` separately, an agent (FastAPI/LangGraph, WebSocket or WebRTC data channel) can send a single turn. `WebSocketBackend` translates the snake_case agent fields (and display names) into the canonical contract before anything else sees them:

    { "v": 1, "sessionId": "abc", "seq": 13, "ts": 1766400000000, "type": "agent_turn",
      "payload": {
        "text": "I can definitely help you optimize that workflow.",
        "emotion": "confident_smile", "intensity": 0.75,
        "body_gesture": "open_palm_explain", "smoke_energy": 1.3,
        "audio_chunk_url": "https://your-agent/audio/turn-13.wav",
        "word_timestamps": [["I", 0.00, 0.18], ["can", 0.22, 0.41]]
      } }

- `emotion` + `intensity` drive the layered blendshapes (damped in the engine, layer 2); `body_gesture` crossfades a body clip at the start (layer 1); the audio/visemes own the mouth over the mood (layer 3); blinks, saccades and gaze are procedural micro-life on top. Fields may also be flat (no `payload`) or camelCase; `word_timestamps` entries may be `[word, start, end]` or `{"word": ..., "start": ..., "end": ...}` objects.
- Display names are aliased in `src/backend/WebSocketBackend.ts` via `normalizeEmotion`/`normalizeGesture` in `protocol.ts`: e.g. `confident_smile`/`friendly` → `happy`, `serene` → `neutral`, `shocked` → `surprised`; `open_palm_explain` → `explain`, snake_case otherwise becomes camelCase (`hand_on_heart` → `handOnHeart`). An emotion we cannot map drops that one turn (logged) instead of breaking the session.
- `duration` is optional: it is taken from the last word timestamp, or estimated from the text. `visemes` are optional too — empty means the mouth falls back to the sound itself (HeadAudio), then to spelling the text per word timing.
- The canonical form inside the app is `AgentTurn` in `protocol.ts`; `checkEvent` validates it exactly like `speech`.
- `tools/voice/synthesize.py` shows how to get these timings from Piper, including the phoneme-to-viseme table.

## UI to backend
`{ "v": 1, "ts": …, "type": … }` plus:

| type | fields |
|---|---|
| `hello` | `token, lastSeq` (first message; check the token and the Origin header) |
| `userText` | `text` |
| `userSpeechStart` | none |
| `userSpeechEnd` | `durationMs`, optional `audio: {mime, base64}` |
| `cancel` | `reason`: voice, button, keyboard. Stop the model and speech; send nothing more for that reply |
| `playback` | `replyId, index, phase`: started or finished |
| `clearData` | none |

## Performance notes (why the UI never stalls)

- Nothing calls React `setState` per frame: the render loop writes plain refs/uniforms (`src/state/live.ts`, morph influences, bone rotations, shader uniforms). Zustand is only touched at human speed (messages, settings, status).
- The canvas DPR is capped by detail tier (high ≤ 2, medium ≤ 1.5, low 1, auto by measured fps), particles are one GPU compute system (3.5k–40k wisps, no per-wisp meshes), and the whole figure is a handful of skinned draws plus shells — well under ~100 draw calls.
- WebGPU is tried first with WebGL 2 fallback (`?gpu=webgl2` forces the fallback for testing). In Settings → Picture you can see the live backend, tier, fps and wisp count; for deeper profiling use the browser/GPU tools (r3f-perf's current release breaks Next/Turbopack dev code generation on its bundled font, so it is deliberately not a dependency).

**Not decided:** who records the microphone. Today the browser only measures volume to show listening and detect pauses; it does not send audio. If your backend records the microphone itself, nothing is needed. If it expects audio from the UI, add a recorder in `src/platform/Microphone.ts` and pass it to `ctl.speechEnd(ms, audio)`.
