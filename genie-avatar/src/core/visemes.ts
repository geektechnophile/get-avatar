import { both, compile, type Shape } from './arkit';
import { clamp, ease } from './math';
import type { Viseme } from './protocol';
/** The 15 Oculus visemes, numbered as HeadAudio numbers them. */
export const OCULUS = ['aa', 'E', 'I', 'O', 'U', 'PP', 'SS', 'TH', 'DD', 'FF', 'kk', 'nn', 'RR', 'CH', 'sil'] as const;
export type Oculus = typeof OCULUS[number];
export const PP = 5, SIL = 14;
const SHAPES: Record<Oculus, Shape> = {
  aa: { jawOpen: .72, ...both('mouthLowerDown', .15), ...both('mouthUpperUp', .1) },
  E: { jawOpen: .45, ...both('mouthStretch', .25), ...both('mouthLowerDown', .15) },
  I: { jawOpen: .24, ...both('mouthStretch', .4), ...both('mouthSmile', .2), ...both('mouthLowerDown', .2) },
  O: { jawOpen: .5, mouthFunnel: .6 },
  U: { jawOpen: .2, mouthPucker: .75, mouthFunnel: .15 },
  PP: { mouthRollLower: .4, mouthRollUpper: .35, ...both('mouthPress', .4) },
  SS: { jawOpen: .08, ...both('mouthLowerDown', .3), ...both('mouthUpperUp', .2), ...both('mouthStretch', .3) },
  TH: { jawOpen: .24, tongueOut: .5, ...both('mouthLowerDown', .15) },
  DD: { jawOpen: .2, ...both('mouthLowerDown', .2), ...both('mouthStretch', .1) },
  FF: { jawOpen: .1, mouthRollLower: .6, ...both('mouthUpperUp', .3) },
  kk: { jawOpen: .27, ...both('mouthLowerDown', .12) },
  nn: { jawOpen: .2, ...both('mouthLowerDown', .15) },
  RR: { jawOpen: .22, mouthFunnel: .35, mouthPucker: .15 },
  CH: { jawOpen: .15, mouthFunnel: .55, ...both('mouthLowerDown', .15) },
  sil: {},
};
const COMPILED = OCULUS.map(o => compile(SHAPES[o]));
/** Adds the mouth for a set of viseme weights onto the blendshape array. */
export function addVisemes(out: Float32Array, w: ArrayLike<number>, gain = 1) { for (let v = 0; v < 15; v++) { const k = w[v]! * gain; if (k > .001) for (const [i, a] of COMPILED[v]!) out[i] = Math.min(1, out[i]! + a * k); } }

/** Names used by the event contract, as Oculus numbers. */
export const FROM_CONTRACT: Record<Viseme, number> = { sil: 14, MBP: 5, FV: 9, TH: 7, DD: 8, SS: 6, SH: 13, KK: 10, RR: 12, EE: 2, EH: 1, AA: 0, OH: 3, UU: 4 };
export type Track = [number, number, number][];
export const trackFrom = (v: [Viseme, number, number][]): Track => v.map(([n, a, b]) => [FROM_CONTRACT[n], a, b]);
const KERNEL: [number, number][] = [[-.05, .1], [-.025, .22], [0, .36], [.025, .22], [.05, .1]];
/** A mouth needs a moment to arrive, so shapes are read slightly ahead of the sound. */
const AHEAD = .05;
const find = (t: Track, x: number): number => { let lo = 0, hi = t.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1, s = t[m]!; if (x < s[1]) hi = m - 1; else if (x >= s[2]) lo = m + 1; else return s[0]; } return SIL; };
/** Measured timings: a pure function of audio time, so it cannot drift from the sound. */
export function sampleTrack(t: Track, time: number, out: Float32Array) { out.fill(0); for (const [o, w] of KERNEL) out[find(t, time + AHEAD + o)]! += w; }
/** 0..1: how firmly the lips must be sealed. P, B and M are held for at least 70 ms; a listener notices when they are missing. */
export function closure(t: Track, time: number): number {
  let c = 0;
  for (const [v, a, b] of t) { if (a > time + .2) break; if (v !== PP) continue; const mid = (a + b) / 2, half = Math.max((b - a) / 2, .035); c = Math.max(c, 1 - ease((Math.abs(time - mid) - half) / .045)); }
  return clamp(c);
}
