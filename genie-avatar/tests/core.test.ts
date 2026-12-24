import { describe, expect, it } from 'vitest';
import { ARKIT, at } from '../src/core/arkit';
import { GenieEngine, type Frame, type FrameInput } from '../src/core/engine';
import { EventGate } from '../src/core/eventGate';
import { checkEvent, EMOTIONS, GESTURES, POSTURES, type Conversation, type SpeechSegment } from '../src/core/protocol';
import { readSettings } from '../src/core/settings';
import { StateMachine } from '../src/core/stateMachine';
import { MASCOT_SMILE } from '../src/core/mascotFace';
import { findReply, PROMPTS } from '../src/backend/hardcoded/HardcodedBackend';
import repliesJson from '../src/backend/hardcoded/replies.json';
import speechJson from '../src/backend/hardcoded/speech.json';
interface Reply { id: string; sentences: { text: string; emotion: string; intensity: number; gesture?: string; on?: string }[] }
const replies = repliesJson as unknown as Reply[], clips = speechJson as unknown as Record<string, Pick<SpeechSegment, 'duration' | 'visemes' | 'words'>>;
const IDLE: FrameInput = { look: { x: 0, y: 0, active: false }, speech: null, userLevel: null }, F = 1 / 60;
const run = (e: GenieEngine, s: number, f?: (o: Frame, t: number) => void, i: FrameInput | ((t: number) => FrameInput) = IDLE) => { let o!: Frame; for (let t = 0; t < s; t += F) { o = e.update(F, typeof i === 'function' ? i(t) : i); f?.(o, t); } return o; };
const seg = (id: string): SpeechSegment => ({ replyId: 'r', index: 0, text: 'x', audioUrl: null, emotion: 'neutral', intensity: 0, ...clips[id]! });
const spoken = (id: string, heard: Float32Array | null = null) => { const s = seg(id); return (t: number): FrameInput => ({ ...IDLE, speech: t < s.duration ? { seg: s, time: t, level: .2, heard } : null }); };
describe('layers', () => {
  it('stays finite and inside 0 to 1 in every state, emotion and posture', () => { for (const c of ['idle', 'listening', 'thinking', 'speaking'] as Conversation[]) for (const m of EMOTIONS) for (const p of POSTURES) { const e = new GenieEngine(2); e.conversation = c; e.setEmotion(m, 1); e.setPosture(p); run(e, 1.2, o => { for (const v of o.face) if (!(v >= 0 && v <= 1.0001)) throw new Error(`${c} ${m} ${p}: ${v}`); for (const v of [...o.head, ...o.at, o.spin, o.lean, o.energy]) if (!Number.isFinite(v)) throw new Error(`${c} ${m} ${p}`); }); } });
  it('uses the clip that belongs to each conversation state', () => { const e = new GenieEngine(1), got = (['idle', 'listening', 'thinking', 'speaking'] as Conversation[]).map(c => { e.conversation = c; return run(e, .1).clip; }); expect(got).toEqual(['IdleHover', 'ListeningLean', 'ThinkingHandOnChin', 'SpeakingGestures']); });
  it('gives every emotion its own face', () => { const seen = new Set(EMOTIONS.map(m => { const e = new GenieEngine(3); e.setEmotion(m, 1); return [...run(e, 1).face].map((v, i) => (/Look|Blink/.test(ARKIT[i]!) ? 0 : v.toFixed(1))).join(); })); expect(seen.size).toBe(EMOTIONS.length); });
  it('blinks every 2 to 4 seconds, with a few doubles', () => { const e = new GenieEngine(9), t: number[] = []; let shut = false; run(e, 240, (o, s) => { const b = o.face[at('eyeBlinkLeft')]! > .8; if (b && !shut) t.push(s); shut = b; }); const g = t.slice(1).map((v, i) => v - t[i]!), long = g.filter(x => x > .6); expect(Math.min(...long)).toBeGreaterThan(1.9); expect(Math.max(...long)).toBeLessThan(4.4); expect(g.length - long.length).toBeGreaterThan(0); });
  it('looks at the pointer with the eyes first, then the head', () => { const e = new GenieEngine(1), i = { ...IDLE, look: { x: .9, y: 0, active: true } }; const a = run(e, .12, undefined, i), eye = a.gaze[0], head = a.head[1]; expect(eye).toBeGreaterThan(.6); const b = run(e, 1.5, undefined, i); expect(head).toBeLessThan(b.head[1] * .6); });
  it('closes the eyes in a bow and opens them again', () => { const e = new GenieEngine(1); e.play('bow'); expect(run(e, 1).face[at('eyeBlinkLeft')]).toBeGreaterThan(.9); let open = 1; run(e, 1.6, (o, t) => { if (t > 1.2) open = Math.min(open, o.face[at('eyeBlinkLeft')]!); }); expect(open).toBeLessThan(.2); });
  it('refuses gestures while asleep', () => { const e = new GenieEngine(1); e.setPosture('sleeping'); expect(e.play('wave')).toBe(false); });
  it('spins once and comes back', () => { const e = new GenieEngine(1); let top = 0; e.setPosture('turning'); const o = run(e, 2.5, x => { top = Math.max(top, x.spin); }); expect(top).toBeGreaterThan(6); expect(o.spin).toBe(0); expect(e.target).toBe('standing'); });
  it('refuses to listen or speak while asleep and logs it', () => { const m = new StateMachine(); expect(m.go('listening', 'sleeping')).toBe(false); expect(m.rejected).toHaveLength(1); });
});
describe('lip sync', () => {
  it('nearly shuts the mouth on every p, b and m, also when the sound disagrees', () => { const wrong = new Float32Array(15); wrong[0] = .8; for (const heard of [null, wrong]) { let n = 0, bad = 0; for (const id of Object.keys(clips)) { const shut = clips[id]!.visemes.filter(v => v[0] === 'MBP'), low = shut.map(() => 1); run(new GenieEngine(1), clips[id]!.duration, (o, t) => shut.forEach((v, k) => { if (t > v[1] - .03 && t < v[2] + .05) low[k] = Math.min(low[k]!, o.face[at('jawOpen')]!); }), spoken(id, heard)); n += low.length; bad += low.filter(x => x > .12).length; } expect(n).toBeGreaterThan(100); expect(bad, `${bad} of ${n}`).toBe(0); } });
  it('uses sound first, then timings, then the text', () => { const src = (h: Float32Array | null, v: boolean) => { const s = seg('joke-1'); if (!v) s.visemes = []; return new GenieEngine(1).update(F, { ...IDLE, speech: { seg: s, time: .3, level: .2, heard: h } }).source; }; expect([src(new Float32Array(15), true), src(null, true), src(null, false)]).toEqual(['sound', 'timings', 'text']); });
  it('is back at the mascot rest smile within 200 ms after the last word', () => { const d = clips['joke-1']!.duration, o = run(new GenieEngine(1), d + .2, undefined, spoken('joke-1')); expect(o.mouth).toBeLessThan(MASCOT_SMILE.jawOpen + .08); });
});
describe('contract and data', () => {
  const env = { v: 1, sessionId: 's', seq: 1, ts: 0 };
  it('accepts every hardcoded reply and rejects bad events', () => { for (const r of replies) r.sentences.forEach((s, i) => { const c = clips[`${r.id}-${i + 1}`]!; expect(c, `${r.id}-${i + 1}`).toBeTruthy(); const g = s.gesture ? { gesture: { name: s.gesture, word: 0 } } : {}; expect(checkEvent({ ...env, type: 'speech', payload: { replyId: 'x', index: i, text: s.text, audioUrl: 'a.mp3', duration: c.duration, visemes: c.visemes, words: c.words, emotion: s.emotion, intensity: s.intensity, ...g } })).toBeNull(); if (s.on) expect(c.words.some(w => w[0].toLowerCase() === s.on), `${r.id} ${s.on}`).toBe(true); }); expect(checkEvent({ ...env, v: 2, type: 'gesture', payload: { name: 'wave' } })).toMatch(/version/); expect(checkEvent({ ...env, type: 'gesture', payload: { name: 'nope' } })).toBeTruthy(); });
  it('drops duplicate and late events, accepts a new session', () => { const g = new EventGate(), e = (seq: number, s = 's') => ({ ...env, sessionId: s, seq, type: 'gesture', payload: { name: 'wave' } }); expect([e(1), e(1), e(3), e(2), e(1, 't')].map(x => g.accept(x))).toEqual([true, false, true, false, true]); });
  it('answers every suggested line with its own reply', () => { for (const p of PROMPTS) expect(findReply(p.text).try, p.text).toBe(p.text); expect(findReply('what is the capital of peru').id).toBe('unclear'); expect(findReply('').id).toBe('silence'); });
  it('never laughs at sad or serious messages', () => { for (const t of ['my dog died', 'I failed my exam', 'I am so lonely', 'someone stole my car']) expect(findReply(t).sentences.every(s => s.emotion !== 'laughing' && s.emotion !== 'excited'), t).toBe(true); });
  it('survives damaged settings', () => { expect(readSettings('{bad', false).volume).toBe(.9); expect(readSettings('{"volume":99,"mic":"x"}', false)).toMatchObject({ volume: .9, mic: 'hold' }); expect(readSettings(null, true).motion).toBe('reduced'); });
  it('has at least 20 gestures', () => { expect(GESTURES.length).toBeGreaterThanOrEqual(20); });
});
