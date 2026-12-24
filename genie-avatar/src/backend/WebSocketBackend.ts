import { PROTOCOL_VERSION, SMOKE_ENERGY_MAX, normalizeEmotion, normalizeGesture, type AvatarBackend, type ClientCommand, type Link, type ServerEvent } from '../core/protocol';
interface Sock { readyState: number; send(d: string): void; close(): void; onopen: (() => void) | null; onclose: (() => void) | null; onerror: ((e: unknown) => void) | null; onmessage: ((e: { data: unknown }) => void) | null }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const str = (...vs: unknown[]) => { for (const v of vs) if (typeof v === 'string') return v; return undefined; };
function wordsOf(v: unknown): [string, number, number][] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: [string, number, number][] = [];
  for (const x of v) {
    if (Array.isArray(x) && x.length === 3 && typeof x[0] === 'string' && num(x[1]) && num(x[2])) out.push([x[0], x[1], x[2]]);
    else if (isObj(x)) { const w = str(x.word, x.text, x.w), a = x.start ?? x.begin ?? x.t0 ?? x.from, b = x.end ?? x.stop ?? x.t1 ?? x.to; if (w !== undefined && num(a) && num(b)) out.push([w, a, b]); }
  }
  return out.length ? out : undefined;
}
/**
 * One agent turn (snake_case fields, see docs/BACKEND_CONTRACT.md) becomes one canonical
 * agent_turn event. Fields may sit at the top level or under `payload`; the envelope is
 * filled in when the agent did not send one. Returns null when the turn cannot be used
 * (no text, or an emotion name we cannot map) — the caller drops it and keeps listening.
 */
export function translateAgentTurn(raw: Record<string, unknown>, fallbackSeq: number): Record<string, unknown> | null {
  const src: Record<string, unknown> = { ...raw, ...(isObj(raw.payload) ? raw.payload : {}) };
  const text = src.text;
  if (typeof text !== 'string' || !text) return null;
  const emotion = normalizeEmotion(src.emotion ?? 'neutral');
  if (!emotion) return null;
  const seq = num(raw.seq) ? raw.seq : fallbackSeq, words = wordsOf(src.word_timestamps ?? src.wordTimestamps ?? src.words);
  const duration = num(src.duration) && src.duration > 0 ? src.duration : words?.length ? words[words.length - 1]![2] : Math.max(.4, text.length / 14);
  const gestureRaw = src.body_gesture ?? src.bodyGesture ?? (isObj(src.gesture) ? src.gesture.name : src.gesture);
  const smoke = src.smoke_energy ?? src.smokeEnergy;
  const payload: Record<string, unknown> = {
    replyId: str(src.replyId) ?? `agent-${seq}`, index: num(src.index) ? src.index : 0, text,
    audioUrl: str(src.audio_chunk_url, src.audioUrl, src.audio_url) ?? null, duration,
    visemes: Array.isArray(src.visemes) ? src.visemes : [], emotion,
    intensity: num(src.intensity) ? Math.min(1.5, Math.max(0, src.intensity)) : .75,
  };
  if (words) payload.wordTimestamps = words;
  const gesture = gestureRaw === undefined ? null : normalizeGesture(gestureRaw);
  if (gesture) payload.bodyGesture = gesture;
  if (num(smoke)) payload.smokeEnergy = Math.min(SMOKE_ENERGY_MAX, Math.max(0, smoke));
  return { v: PROTOCOL_VERSION, sessionId: str(raw.sessionId) ?? 'agent', seq, ts: num(raw.ts) ? raw.ts : Date.now(), type: 'agent_turn', payload };
}
/** Ordinary events pass through, except display names for emotions/gestures, which are aliased onto the canonical lists. */
export function translateMessage(raw: unknown, fallbackSeq: number): unknown {
  if (!isObj(raw)) return raw;
  if (raw.type === 'agent_turn') return translateAgentTurn(raw, fallbackSeq);
  if (!isObj(raw.payload)) return raw;
  const p: Record<string, unknown> = { ...raw.payload }, g = p.gesture;
  if (typeof p.emotion === 'string') { const e = normalizeEmotion(p.emotion); if (e) p.emotion = e; }
  if (isObj(g) && typeof g.name === 'string') { const n = normalizeGesture(g.name); if (n) p.gesture = { ...g, name: n }; }
  if (typeof p.name === 'string' && raw.type === 'gesture') { const n = normalizeGesture(p.name); if (n) p.name = n; }
  return typeof p.emotion === 'string' || p.emotion !== raw.payload.emotion || p.gesture !== g || p.name !== raw.payload.name ? { ...raw, payload: p } : raw;
}
/** Connects the UI to the real backend. Reconnects by itself within five seconds. */
export class WebSocketBackend implements AvatarBackend {
  readonly name = 'Local backend';
  private ws: Sock | null = null; private ev = new Set<(e: ServerEvent) => void>(); private ln = new Set<(l: Link) => void>(); private tries = 0; private timer: ReturnType<typeof setTimeout> | undefined; private open = false; private lastSeq = -1;
  constructor(private url: string, private token = '', private make: (u: string) => Sock = u => new WebSocket(u) as unknown as Sock) {}
  onEvent(f: (e: ServerEvent) => void) { this.ev.add(f); return () => { this.ev.delete(f); }; }
  onLink(f: (l: Link) => void) { this.ln.add(f); return () => { this.ln.delete(f); }; }
  connect() { this.open = true; this.link('connecting'); this.dial(); }
  disconnect() { this.open = false; clearTimeout(this.timer); const w = this.ws; this.ws = null; w?.close(); }
  send(c: ClientCommand) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ v: PROTOCOL_VERSION, ts: Date.now(), ...c })); }
  private link(l: Link) { this.ln.forEach(f => f(l)); }
  private dial() {
    let w: Sock; try { w = this.make(this.url); } catch { this.retry(); return; } this.ws = w;
    w.onopen = () => { this.tries = 0; w.send(JSON.stringify({ v: PROTOCOL_VERSION, type: 'hello', token: this.token, lastSeq: this.lastSeq })); this.link('online'); };
    // agent_turn turns and display names are translated here; everything else is validated and ordered by EventGate in the controller.
    w.onmessage = m => { let e: unknown; try { e = JSON.parse(String(m.data)); } catch { return; } const t = translateMessage(e, this.lastSeq + 1); if (t === null) { console.warn('dropped an agent_turn we could not use (text/emotion)'); return; } const s = (t as ServerEvent | null)?.seq; if (typeof s === 'number') this.lastSeq = Math.max(this.lastSeq, s); this.ev.forEach(f => f(t as ServerEvent)); };
    w.onerror = () => {}; w.onclose = () => { if (this.ws !== w) return; this.ws = null; if (this.open) { this.link('offline'); this.retry(); } };
  }
  private retry() { if (this.open) this.timer = setTimeout(() => this.dial(), Math.min(4000, 400 * 2 ** this.tries++)); }
}
