/** Deterministic RNG + value noise used by every procedural builder. Seeded so the
 *  reconstruction is identical on every load (the reference grows unique-per-block
 *  crystals from seeds; ours fixes the seeds for a stable, comparable frame). */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const perm = mulberry32(1337);
const P = new Uint8Array(512);
const p256: number[] = Array.from({ length: 256 }, (_, i) => i);
for (let i = 255; i > 0; i--) { const j = Math.floor(perm() * (i + 1)); [p256[i], p256[j]] = [p256[j], p256[i]]; }
for (let i = 0; i < 512; i++) P[i] = p256[i & 255];

const fade = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** 2D value noise in [0,1], tileable enough for terrain ridges. */
export function noise2(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const h = (i: number, j: number) => P[(P[i & 255] + j) & 255] / 255;
  return lerp(
    lerp(h(xi, yi), h(xi + 1, yi), fade(xf)),
    lerp(h(xi, yi + 1), h(xi + 1, yi + 1), fade(xf)),
    fade(yf)
  );
}

export function fbm2(x: number, y: number, octaves = 4): number {
  let v = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < octaves; i++) { v += amp * noise2(x * f, y * f); norm += amp; amp *= 0.5; f *= 2.03; }
  return v / norm;
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
export const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;
