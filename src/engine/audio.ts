/**
 * Igloo's sound world, rebuilt with the Web Audio API (the original ships Bureaux's
 * DaVinci mixes; ours are synthesized equivalents — wind, ice, whoosh).
 * Opt-in only: the context is created inside the toggle's click handler, the state
 * persists in localStorage, and nothing sounds until the visitor asks for it.
 */
export class IglooAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private windGain: GainNode | null = null;
  private lastTick = 0;
  enabled = false;

  constructor() {
    try { this.enabled = localStorage.getItem('igloo-sound') === 'on'; } catch { this.enabled = false; }
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(this.ctx.destination);
    this.startWind();
    return this.ctx;
  }

  private noiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx!, buf = ctx.createBuffer(1, Math.max(1, (ctx.sampleRate * seconds) | 0), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private startWind() {
    const ctx = this.ctx!, master = this.master!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(4); src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.55;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0.16;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.09;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.07;
    lfo.connect(lfoG); lfoG.connect(this.windGain.gain);
    src.connect(bp); bp.connect(this.windGain); this.windGain.connect(master);
    src.start(); lfo.start();
    // very slow gusts: sweep the filter so the wind breathes
    const gust = () => {
      if (!this.ctx) return;
      bp.frequency.linearRampToValueAtTime(280 + Math.random() * 380, ctx.currentTime + 5);
      setTimeout(gust, 5000);
    };
    gust();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    try { localStorage.setItem('igloo-sound', on ? 'on' : 'off'); } catch { /* private mode */ }
    if (!on) { this.master?.gain.linearRampToValueAtTime(0, this.ctx!.currentTime + 0.3); return; }
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    void ctx.resume();
    this.master.gain.cancelScheduledValues(ctx.currentTime);
    this.master.gain.linearRampToValueAtTime(0.9, ctx.currentTime + 0.8);
  }

  /** crystalline pluck — used for block select / hover-settle / morph landing */
  chime(freq = 1568, gain = 0.12, when = 0) {
    if (!this.enabled || !this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.995, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + 0.6);
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = freq * 2.99;
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(gain * 0.35, t + 0.006);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o2.connect(g2); g2.connect(this.master); o2.start(t); o2.stop(t + 0.3);
  }

  /** whoosh through a transition cut */
  whoosh() {
    if (!this.enabled || !this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer(1.4);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(3400, t + 0.55);
    bp.frequency.exponentialRampToValueAtTime(240, t + 1.3);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 1.4);
  }

  /** tiny tick, throttled — hover feedback on blocks/links */
  tick() {
    const now = performance.now();
    if (now - this.lastTick < 140) return;
    this.lastTick = now;
    this.chime(2489, 0.045);
  }

  /** particle morph: rising shimmer arpeggio */
  morph() {
    if (!this.enabled) return;
    [1318, 1760, 2349].forEach((f, i) => this.chime(f, 0.07, i * 0.07));
  }
}
