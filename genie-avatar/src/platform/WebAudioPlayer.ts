import type { SpeechPlayer } from '../core/controller';
import { OCULUS } from '../core/visemes';
/** HeadAudio needs a moment to recognise a sound, so the loudspeaker runs this much behind the listener inside the page. */
const LAG = .09;
interface Listener { update(dt: number): void }
/** Plays reply audio and lets HeadAudio hear it. time() is what the listener's ear is at, not what the graph is at. */
export class WebAudioPlayer implements SpeechPlayer {
  private ctx: AudioContext | null = null; private gain!: GainNode; private meter!: AnalyserNode; private bus!: GainNode; private delay!: DelayNode; private buf = new Map<string, Promise<AudioBuffer>>(); private src: AudioBufferSourceNode | null = null; private srcGain: GainNode | null = null; private t0 = 0; private wall = 0; private silent = true; private running = false; private vol = 1; private timer: ReturnType<typeof setTimeout> | undefined; private data = new Uint8Array(512); private ticket = 0;
  private head: Listener | null = null; private heard = new Float32Array(15); private last = 0; lipsync: 'off' | 'loading' | 'ready' | 'failed' = 'off'; useSound = true;
  constructor(private base = '') {}
  private audio() {
    if (!this.ctx) { const c = this.ctx = new AudioContext({ latencyHint: 'interactive' }); this.bus = c.createGain(); this.delay = c.createDelay(.5); this.delay.delayTime.value = LAG; this.meter = c.createAnalyser(); this.meter.fftSize = 512; this.gain = c.createGain(); this.gain.gain.value = this.vol; this.bus.connect(this.delay).connect(this.meter).connect(this.gain).connect(c.destination); void this.listen(c); }
    return this.ctx;
  }
  /** Runs entirely in the browser: a worklet and a 14 kB model, both served from this site. */
  private async listen(c: AudioContext) {
    this.lipsync = 'loading';
    try { const { HeadAudio } = await import('@met4citizen/headaudio/dist/headaudio.min.mjs'); await c.audioWorklet.addModule(`${this.base}headaudio/headworklet.min.mjs`); const h = new HeadAudio(c, { visemeMinMs: 60, visemeRampMs: 70, parameterData: { vadGateActiveDb: -45, vadGateInactiveDb: -58 } }); await h.loadModel(`${this.base}headaudio/model-en-mixed.bin`); h.onvalue = (k, v) => { const i = OCULUS.indexOf(k.replace('viseme_', '') as never); if (i >= 0) this.heard[i] = Math.min(1, v / .68); }; this.bus.connect(h); this.head = h; this.lipsync = 'ready'; }
    catch (e) { this.lipsync = 'failed'; console.warn('HeadAudio is not available, using timings instead.', e); }
  }
  /** Browsers only allow sound after a tap or key press. */
  unlock() { const c = this.audio(); if (c.state === 'suspended') void c.resume(); }
  prepare(url: string) { if (this.buf.has(url)) return; const p = fetch(url).then(r => { if (!r.ok || r.headers.get('content-type')?.includes('text/html')) throw new Error('audio ' + r.status); return r.arrayBuffer(); }).then(b => this.audio().decodeAudioData(b)); p.catch(() => this.buf.delete(url)); this.buf.set(url, p); if (this.buf.size > 40) this.buf.delete(this.buf.keys().next().value!); }
  async play(url: string | null, duration: number, onEnd: () => void) {
    this.stop(); const k = ++this.ticket; let b: AudioBuffer | null = null;
    if (url) { this.prepare(url); b = await (this.buf.get(url) ?? Promise.reject()).catch(() => null) as AudioBuffer | null; if (k !== this.ticket) return { silent: true }; const c = this.audio(); if (c.state === 'suspended') await Promise.race([c.resume(), new Promise(r => setTimeout(r, 250))]).catch(() => {}); if (k !== this.ticket) return { silent: true }; if (c.state !== 'running') b = null; }
    this.running = true;
    if (b) { const c = this.audio(), s = c.createBufferSource(); s.buffer = b; const g = c.createGain(); s.connect(g).connect(this.bus); this.srcGain = g; s.onended = () => { setTimeout(() => { if (k === this.ticket && this.running) { this.running = false; onEnd(); } }, LAG * 1000); }; this.t0 = c.currentTime + .02; s.start(this.t0); this.src = s; this.silent = false; return { silent: false }; }
    this.silent = true; this.wall = performance.now(); this.timer = setTimeout(() => { if (k === this.ticket) { this.running = false; onEnd(); } }, duration * 1000); return { silent: true };
  }
  time() { if (!this.running) return 0; if (this.silent) return (performance.now() - this.wall) / 1000; const c = this.ctx!; return Math.max(0, c.currentTime - this.t0 - LAG - (c.outputLatency || c.baseLatency || 0)); }
  level() { if (!this.running || this.silent) return 0; this.meter.getByteTimeDomainData(this.data); let s = 0; for (const v of this.data) s += ((v - 128) / 128) ** 2; return Math.sqrt(s / this.data.length); }
  /** Call once per frame: advances HeadAudio's easing and returns its 15 weights. */
  visemes() { const n = performance.now(), dt = Math.min(100, n - this.last); this.last = n; if (!this.head || !this.useSound || this.silent || !this.running) return null; this.head.update(dt); return this.heard; }
  stop() { this.ticket++; this.running = false; clearTimeout(this.timer); const s = this.src, g = this.srcGain; this.src = this.srcGain = null; if (s && g) { const c = this.ctx!; s.onended = null; g.gain.setTargetAtTime(0, c.currentTime, .012); this.gain.gain.setTargetAtTime(0, c.currentTime, .01); this.gain.gain.setTargetAtTime(this.vol, c.currentTime + LAG + .08, .02); try { s.stop(c.currentTime + .06); } catch { /* already stopped */ } } }
  setVolume(v: number) { this.vol = v; if (this.ctx) this.gain.gain.setTargetAtTime(v, this.ctx.currentTime, .02); }
}
