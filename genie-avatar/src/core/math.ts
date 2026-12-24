export const D2R = Math.PI / 180;
export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const ease = (t: number) => { const c = clamp(t); return c * c * (3 - 2 * c); };
/** Frame-rate independent smoothing. `tau` is the time constant in seconds. */
export const damp = (a: number, b: number, tau: number, dt: number) => b + (a - b) * Math.exp(-dt / Math.max(tau, 1e-4));
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
