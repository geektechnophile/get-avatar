import { ARKIT, at } from './arkit';
import { clamp, damp, ease, rng } from './math';
import { GESTURE, HOVER, MOODS, type Clip } from './presets';
import { SMOKE_ENERGY_MAX, type Conversation, type Emotion, type Gesture, type Posture, type SpeechSegment } from './protocol';
import { gestureAllowed } from './stateMachine';
import { trackFromText } from './textVisemes';
import { addVisemes, closure, sampleTrack, trackFrom, type Track } from './visemes';

export interface Look { x: number; y: number; active: boolean }
export interface FrameInput { look: Look; speech: { seg: SpeechSegment; time: number; level: number; heard: Float32Array | null } | null; userLevel: number | null }
/** One frame of performance. The renderer copies it onto the model and keeps nothing else. */
export interface Frame {
  /** Layer 2 and 3 together: 52 ARKit weights. */
  face: Float32Array;
  /** Layer 1: which looping clip the body should be in, and the latest one-off gesture. */
  clip: Clip; shot: { id: number; clip: Clip | null };
  /** Added on top of the clip: pitch, yaw, roll in radians. */
  head: [number, number, number]; gaze: [number, number];
  at: [number, number, number]; lean: number; spin: number;
  energy: number; tint: [number, number, number]; pupil: number; blush: number; voice: number; sleep: number; mouth: number; source: 'none' | 'sound' | 'timings' | 'text';
}
const I = { blinkL: at('eyeBlinkLeft'), blinkR: at('eyeBlinkRight'), jaw: at('jawOpen'), squintL: at('eyeSquintLeft'), squintR: at('eyeSquintRight'), cheekL: at('cheekSquintLeft'), cheekR: at('cheekSquintRight'), inL: at('eyeLookInLeft'), inR: at('eyeLookInRight'), outL: at('eyeLookOutLeft'), outR: at('eyeLookOutRight'), upL: at('eyeLookUpLeft'), upR: at('eyeLookUpRight'), dnL: at('eyeLookDownLeft'), dnR: at('eyeLookDownRight'), browIn: at('browInnerUp'), browL: at('browOuterUpLeft'), browR: at('browOuterUpRight') };
const MOUTH = ARKIT.map(n => /^(mouth|jaw|tongue)/.test(n)), CLIP: Record<Conversation, Clip> = { idle: 'IdleHover', listening: 'ListeningLean', thinking: 'ThinkingHandOnChin', speaking: 'SpeakingGestures' };

export class GenieEngine {
  conversation: Conversation = 'idle'; preview: Conversation | null = null; target: Posture = 'standing'; motion = 1; emotionScale = 1;
  onPosture: (p: Posture) => void = () => {}; onReject: (why: string) => void = () => {};
  private mood: Emotion = 'neutral'; private level = 0; private mid = new Float32Array(52); private vis = new Float32Array(15); private smooth = new Float32Array(15); private track: Track = []; private forSeg: SpeechSegment | null = null; private measured = false;
  private rand: () => number; private t = 0; private nextBlink = 1.5; private blink = -1; private double = false; private nextLook = .8; private jit: [number, number] = [0, 0]; private eye: [number, number] = [0, 0]; private headNow: [number, number, number] = [0, 0, 0]; private spinT = -1; private bowT = 0; private bow = 9; private seal = 0; private talk = 0; private smokeBoost = 1; private smokeTarget = 1;
  private out: Frame = { face: new Float32Array(52), clip: 'IdleHover', shot: { id: 0, clip: null }, head: [0, 0, 0], gaze: [0, 0], at: [0, 0, 0], lean: 0, spin: 0, energy: 1, tint: [1, 1, 1], pupil: 1, blush: .25, voice: 0, sleep: 0, mouth: 0, source: 'none' };
  constructor(seed = 1) { this.rand = rng(seed); }
  setEmotion(e: Emotion, intensity: number) { this.mood = e; this.level = clamp(intensity, 0, 1); if (e === 'surprised' || e === 'excited') this.nextBlink = Math.min(this.nextBlink, this.t + .1); }
  /** Backend/agent smoke energy (1 = normal): scales the smoke's energy in the Frame, so curl speed, shell reach and bloom lift together. Decays back to 1 once speech stops (see update). */
  setSmokeEnergy(v: number) { if (Number.isFinite(v)) this.smokeTarget = clamp(v, .2, SMOKE_ENERGY_MAX); }
  setPosture(p: Posture) { if (p === this.target && p !== 'turning') return; this.target = p; if (p === 'turning') this.spinT = 0; if (p === 'bending') { this.bowT = 0; this.shot('Bow'); } this.onPosture(p); }
  play(g: Gesture): boolean { if (!gestureAllowed(this.target)) { this.onReject(`gesture ${g} while ${this.target}`); return false; } this.shot(GESTURE[g]); return true; }
  relax() { this.shot(null); }
  private shot(clip: Clip | null) { this.bow = clip === 'Bow' ? 0 : 9; this.out.shot = { id: this.out.shot.id + 1, clip }; }

  update(dt: number, i: FrameInput): Frame {
    dt = Math.min(dt, .1); this.t += dt; const o = this.out, t = this.t, f = o.face, mood = MOODS[this.mood], asleep = this.target === 'sleeping', state = this.preview ?? this.conversation;
    // ---- layer 1: body
    o.clip = asleep ? 'IdleHover' : CLIP[state]; const h = HOVER[this.target], drift = this.target === 'walking' ? 1 : 0;
    if (this.spinT >= 0) { this.spinT += dt; o.spin = ease(this.spinT / 1.7) * Math.PI * 2; if (this.spinT > 1.75) { this.spinT = -1; o.spin = 0; if (this.target === 'turning') { this.target = 'standing'; this.onPosture('standing'); } } }
    if (this.target === 'bending' && (this.bowT += dt) > 2.2) { this.target = 'standing'; this.onPosture('standing'); }
    const goal = [h.at[0] + drift * .42 * Math.sin(t * .55) * this.motion, h.at[1] + drift * .06 * Math.sin(t * 1.1), h.at[2] + drift * .18 * Math.cos(t * .55)]; for (let k = 0; k < 3; k++) o.at[k] = damp(o.at[k]!, goal[k]!, .5, dt); o.lean = damp(o.lean, h.lean, .5, dt);
    // ---- layer 2: mood
    const s = i.speech, scale = clamp(this.level * 1.25, 0, 1) * this.emotionScale, base = MOODS.neutral, neutral = this.mood === 'neutral'; this.mid.forEach((v, k) => { this.mid[k] = damp(v, 0, .16, dt); });
    const pull = 1 - Math.exp(-dt / .16); for (const [k, w] of neutral ? base.face : mood.face) this.mid[k]! += w * (neutral ? 1 : scale) * pull; if (!neutral) for (const [k, w] of base.face) this.mid[k]! += w * (1 - Math.min(1, scale)) * pull;
    if (state === 'listening') { this.mid[I.browIn]! += .3 * pull; this.mid[I.browL]! += .28 * pull; this.mid[I.browR]! += .28 * pull; } if (state === 'thinking') { this.mid[I.browL]! += .35 * pull; this.mid[I.squintR]! += .25 * pull; }
    this.talk = damp(this.talk, s ? 1 : 0, .09, dt); for (let k = 0; k < 52; k++) f[k] = this.mid[k]! * (MOUTH[k] ? 1 - this.talk * .62 : 1);
    // ---- layer 3: speech owns the mouth
    o.source = 'none'; let voice = 0;
    if (s) {
      if (s.seg !== this.forSeg) { this.forSeg = s.seg; this.measured = s.seg.visemes.length > 0; this.track = this.measured ? trackFrom(s.seg.visemes) : trackFromText(s.seg.text, s.seg.duration); }
      if (s.heard) { this.vis.set(s.heard); o.source = 'sound'; } else { sampleTrack(this.track, s.time, this.vis); o.source = this.measured ? 'timings' : 'text'; }
      this.seal = s.heard && !this.measured ? 0 : closure(this.track, s.time + .012); voice = s.level > 0 ? clamp(s.level * 4.5) : this.vis[14]! < .5 ? .5 : 0;
    } else { this.vis.fill(0); this.seal = 0; this.forSeg = null; }
    for (let k = 0; k < 15; k++) this.smooth[k] = damp(this.smooth[k]!, this.vis[k]!, .022, dt); if (this.seal > 0) for (let k = 0; k < 14; k++) this.smooth[k]! *= 1 - this.seal; if (this.seal > 0) this.smooth[5] = Math.max(this.smooth[5]!, this.seal);
    addVisemes(f, this.smooth); if (this.seal > .3) f[I.jaw]! *= 1 - this.seal; o.mouth = f[I.jaw]!; o.voice = damp(o.voice, voice, voice > o.voice ? .03 : .12, dt); f[I.browIn]! += o.voice * .14 * this.talk; f[I.browL]! += o.voice * .1 * this.talk; f[I.browR]! += o.voice * .1 * this.talk;
    // ---- micro-life: gaze, saccades, blinks
    if (t > this.nextLook) { const k = state === 'thinking' ? 1.5 : 1; this.jit = [(this.rand() - .5) * .22 * k, (this.rand() - .5) * .13 * k]; this.nextLook = t + .45 + this.rand() * 1.9; }
    const follow = asleep ? 0 : state === 'thinking' ? .15 : i.look.active ? 1 : .15, gx = clamp(i.look.x * follow + this.jit[0] + (state === 'thinking' ? -.48 : 0), -1, 1), gy = clamp(i.look.y * follow + this.jit[1] + (state === 'thinking' ? .55 : 0), -1, 1);
    this.eye[0] = damp(this.eye[0], gx, .035, dt); this.eye[1] = damp(this.eye[1], gy, .035, dt); const [ex, ey] = this.eye; o.gaze[0] = ex; o.gaze[1] = ey;
    f[I.outL]! += Math.max(0, ex); f[I.inR]! += Math.max(0, ex); f[I.inL]! += Math.max(0, -ex); f[I.outR]! += Math.max(0, -ex); f[I.upL]! += Math.max(0, ey); f[I.upR]! += Math.max(0, ey); f[I.dnL]! += Math.max(0, -ey); f[I.dnR]! += Math.max(0, -ey);
    if (t > this.nextBlink && this.blink < 0) { this.blink = 0; this.double = this.rand() < .14; } let b = 0;
    if (this.blink >= 0) { this.blink += dt; b = this.blink < .07 ? ease(this.blink / .07) : 1 - ease((this.blink - .1) / .13); if (this.blink > .24) { this.blink = this.double ? 0 : -1; this.double = false; if (this.blink < 0) this.nextBlink = t + 2 + this.rand() * 2; } }
    o.sleep = damp(o.sleep, asleep ? 1 : 0, .45, dt); b = Math.max(b, o.sleep);
    this.bow += dt; const low = ease(this.bow / .5) * (1 - ease((this.bow - 1.6) / .5)); if (low > 0) { b = Math.max(b, low); f[I.browIn] = Math.max(f[I.browIn]!, low * .7); f[I.browL]! += low * .3; f[I.browR]! += low * .3; } // eyes close in a bow; brows seen from above would otherwise read as a frown
    for (const [bl, sq, ch] of [[I.blinkL, I.squintL, I.cheekL], [I.blinkR, I.squintR, I.cheekR]] as const) { f[bl] = Math.max(f[bl]!, b); f[sq]! *= 1 - f[bl]!; f[ch]! *= 1 - .6 * f[bl]!; }
    // ---- head follows the eyes, later and less
    const sway = this.motion, w = neutral ? 0 : scale * this.motion, H = [(-gy * 9 + mood.head[0] * w + o.voice * 2.2 * Math.sin(t * 5.1)) * Math.PI / 180, (gx * 15 + mood.head[1] * w) * Math.PI / 180, (mood.head[2] * w - gx * 2.5) * Math.PI / 180]; for (let k = 0; k < 3; k++) { this.headNow[k] = damp(this.headNow[k]!, H[k]! * (k === 2 ? sway : .4 + .6 * sway) * (1 - o.sleep), .22, dt); o.head[k] = this.headNow[k]!; }
    if (o.sleep > .01) o.head[0] += .2 * o.sleep;
    if (s?.seg.smokeEnergy != null) this.setSmokeEnergy(s.seg.smokeEnergy); else if (!s) this.smokeTarget = damp(this.smokeTarget, 1, .35, dt);
    this.smokeBoost = damp(this.smokeBoost, this.smokeTarget, .25, dt);
    o.energy = damp(o.energy, asleep ? .35 : ((neutral ? 1 : 1 + (mood.energy - 1) * scale) + (i.userLevel ?? 0) * .7) * this.smokeBoost, .4, dt); for (let k = 0; k < 3; k++) o.tint[k] = damp(o.tint[k]!, (neutral ? 1 : 1 + (mood.tint[k]! - 1) * scale) * (asleep ? .72 : 1), .5, dt);
    o.pupil = damp(o.pupil, neutral ? 1 : 1 + (mood.pupil - 1) * scale, .2, dt); o.blush = damp(o.blush, neutral ? base.blush : mood.blush * scale, .4, dt); for (let k = 0; k < 52; k++) f[k] = clamp(f[k]!); return o;
  }
}
