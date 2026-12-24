import { describe, expect, it } from 'vitest';
import { translateMessage } from '../src/backend/WebSocketBackend';
import { AvatarController, type SpeechPlayer } from '../src/core/controller';
import { GenieEngine, type FrameInput } from '../src/core/engine';
import { SMOKE_ENERGY_MAX, checkEvent, normalizeEmotion, normalizeGesture, type AvatarBackend, type ClientCommand, type Link, type ServerEvent, type SpeechSegment } from '../src/core/protocol';
import { DEFAULTS } from '../src/core/settings';
const env = (seq: number, type: string, payload: unknown) => ({ v: 1, sessionId: 's', seq, ts: 1, type, payload });
const seg = (extra: Partial<SpeechSegment> = {}): SpeechSegment => ({ replyId: 'r', index: 0, text: 'hi there', audioUrl: null, duration: 10, visemes: [], words: [], emotion: 'neutral', intensity: 0, ...extra });
const IDLE: FrameInput = { look: { x: 0, y: 0, active: false }, speech: null, userLevel: null };

describe('agent display-name aliases', () => {
  it('maps plausible agent emotion names onto the canonical ten', () => {
    expect(normalizeEmotion('confident_smile')).toBe('happy');
    expect(normalizeEmotion('Happy')).toBe('happy');
    expect(normalizeEmotion('serene')).toBe('neutral');
    expect(normalizeEmotion('shocked')).toBe('surprised');
    expect(normalizeEmotion('nope')).toBeNull();
    expect(normalizeEmotion(3)).toBeNull();
  });
  it('maps snake_case and display gesture names', () => {
    expect(normalizeGesture('open_palm_explain')).toBe('explain');
    expect(normalizeGesture('openPalms')).toBe('openPalms');
    expect(normalizeGesture('hand_on_heart')).toBe('handOnHeart');
    expect(normalizeGesture('wave')).toBe('wave');
    expect(normalizeGesture('backflip')).toBeNull();
  });
});
describe('agent_turn contract', () => {
  const canonical = { replyId: 'r1', index: 0, text: 'I can help.', audioUrl: 'a.wav', duration: 1.2, visemes: [], wordTimestamps: [['I', 0, .2], ['can', .2, .5]], emotion: 'happy', intensity: .75, bodyGesture: 'explain', smokeEnergy: 1.3 };
  it('accepts a canonical turn and bounds smokeEnergy everywhere', () => {
    expect(checkEvent(env(1, 'agent_turn', canonical))).toBeNull();
    expect(checkEvent(env(2, 'agent_turn', { ...canonical, smokeEnergy: SMOKE_ENERGY_MAX + 1 }))).toMatch(/smokeEnergy/);
    expect(checkEvent(env(3, 'agent_turn', { ...canonical, emotion: 'confident_smile' }))).toMatch(/agent_turn/);
    expect(checkEvent(env(4, 'speech', { ...seg(), smokeEnergy: 2 }))).toBeNull();
    expect(checkEvent(env(5, 'speech', { ...seg(), smokeEnergy: -1 }))).toMatch(/smokeEnergy/);
    expect(checkEvent(env(6, 'emotion', { emotion: 'excited', intensity: .8, smokeEnergy: 1.8 }))).toBeNull();
  });
  it('translates the snake_case agent example into a canonical turn', () => {
    const raw = env(9, 'agent_turn', { text: 'I can definitely help you optimize that workflow.', emotion: 'confident_smile', intensity: .75, body_gesture: 'open_palm_explain', smoke_energy: 1.3, audio_chunk_url: 'https://x/a.wav', word_timestamps: [['I', 0, .2], ['can', .25, .5]] });
    const t = translateMessage(raw, 99) as ServerEvent;
    expect(t.type).toBe('agent_turn'); expect(t.seq).toBe(9); expect(checkEvent(t)).toBeNull();
    const p = (t as Extract<ServerEvent, { type: 'agent_turn' }>).payload;
    expect(p).toMatchObject({ text: 'I can definitely help you optimize that workflow.', emotion: 'happy', intensity: .75, bodyGesture: 'explain', smokeEnergy: 1.3, audioUrl: 'https://x/a.wav', duration: .5 });
    expect(p.wordTimestamps).toEqual([['I', 0, .2], ['can', .25, .5]]);
  });
  it('also accepts a flat turn with object word timestamps, estimating duration from the text', () => {
    const t = translateMessage({ type: 'agent_turn', text: 'hello there friend', emotion: 'curious', word_timestamps: [{ word: 'hello', start: .1, end: .4 }] }, 7) as ServerEvent;
    const p = (t as Extract<ServerEvent, { type: 'agent_turn' }>).payload;
    expect(p.duration).toBe(.4); expect(p.wordTimestamps).toEqual([['hello', .1, .4]]); expect(p.audioUrl).toBeNull(); expect((t as ServerEvent).seq).toBe(7);
    expect(translateMessage({ type: 'agent_turn', emotion: 'happy' }, 1)).toBeNull();
  });
  it('aliases names on ordinary speech/emotion events but leaves canonical ones untouched', () => {
    const t = translateMessage(env(3, 'emotion', { emotion: 'confident_smile', intensity: .5 }), 9) as ServerEvent;
    expect((t as Extract<ServerEvent, { type: 'emotion' }>).payload.emotion).toBe('happy');
    const s = env(4, 'session', { conversation: 'idle', posture: 'standing', emotion: 'neutral', brain: 'B' });
    expect((translateMessage(s, 9) as ServerEvent).payload).toEqual(s.payload);
  });
});
describe('smoke energy in the engine', () => {
  const run = (e: GenieEngine, secs: number, i: FrameInput) => { let o = e.update(1 / 60, i); for (let t = 0; t < secs; t += 1 / 60) o = e.update(1 / 60, i); return o; };
  it('a segment carrying smokeEnergy lifts energy while speaking, then it decays back to normal', () => {
    const e = new GenieEngine(1), speaking: FrameInput = { ...IDLE, speech: { seg: seg({ smokeEnergy: 1.8 }), time: .5, level: .2, heard: null } };
    expect(run(e, 1.5, speaking).energy).toBeGreaterThan(1.45);
    expect(run(e, 3, IDLE).energy).toBeLessThan(1.15);
  });
  it('setSmokeEnergy boosts even without a segment, and clamps to the contract range', () => {
    const e = new GenieEngine(1); e.setSmokeEnergy(99);
    const speaking: FrameInput = { ...IDLE, speech: { seg: seg(), time: .5, level: .2, heard: null } };
    expect(run(e, 1.5, speaking).energy).toBeGreaterThan(1.8);
  });
});
class StubBackend implements AvatarBackend {
  readonly name = 'Stub'; private fn: ((e: ServerEvent) => void) | null = null; private ln: ((l: Link) => void) | null = null;
  connect() { this.ln?.('online'); } disconnect() {} send(_c: ClientCommand) {}
  onEvent(f: (e: ServerEvent) => void) { this.fn = f; return () => {}; } onLink(f: (l: Link) => void) { this.ln = f; return () => {}; }
  emit(e: ServerEvent) { this.fn?.(e); }
}
class QuickPlayer implements SpeechPlayer {
  on = false; private k = 0;
  prepare() {} setVolume() {} stop() { this.k++; this.on = false; }
  async play(_u: string | null, d: number, end: () => void) { const k = ++this.k; this.on = true; setTimeout(() => { if (k === this.k) { this.on = false; end(); } }, Math.min(d, .3) * 1000); return { silent: false }; }
  time() { return this.on ? .1 : 0; } level() { return .2; }
}
describe('agent_turn end to end', () => {
  it('sets the mood, boosts the smoke and speaks the turn', async () => {
    const b = new StubBackend(), c = new AvatarController(b, new QuickPlayer(), { get: () => null, set: () => {}, remove: () => {} }, DEFAULTS);
    c.start();
    b.emit(env(1, 'session', { conversation: 'idle', posture: 'standing', emotion: 'neutral', brain: 'Test' }) as ServerEvent);
    let topEnergy = 0; const orig = c.engine.update.bind(c.engine);
    c.engine.update = (d: number, i: FrameInput) => { const r = orig(d, i); topEnergy = Math.max(topEnergy, r.energy); return r; };
    const tick = setInterval(() => c.update(.05, { x: 0, y: 0, active: false }), 20);
    b.emit(env(2, 'agent_turn', { replyId: 'r9', index: 0, text: 'I can help.', audioUrl: null, duration: .3, visemes: [], wordTimestamps: [['I', 0, .15]], emotion: 'happy', intensity: .9, bodyGesture: 'wave', smokeEnergy: 1.8 }) as unknown as ServerEvent);
    await new Promise(r => setTimeout(r, 900)); clearInterval(tick);
    expect(c.getView().messages.map(m => m.text)).toContain('I can help.');
    expect(c.getView().emotion).toBe('happy');
    expect(topEnergy).toBeGreaterThan(1.2);
    c.dispose();
  }, 10000);
});
