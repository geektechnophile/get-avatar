import { LipsyncEn } from '@met4citizen/talkinghead/modules/lipsync-en.mjs';
import { OCULUS, SIL, type Track } from './visemes';
let engine: LipsyncEn | null = null;
/** TalkingHead's English letter-to-sound rules, stretched over the known length. Used for replies that arrive without sound or timings. */
export function trackFromText(text: string, duration: number): Track {
  engine ??= new LipsyncEn(); const raw: Track = []; let t = 0;
  for (const w of engine.preProcessText(text).split(/\s+/).filter(Boolean)) { const r = engine.wordsToVisemes(w); r.visemes.forEach((v, i) => { const n = OCULUS.indexOf(v as never); raw.push([n < 0 ? SIL : n, t + r.times[i]!, t + r.times[i]! + r.durations[i]!]); }); t += (r.times.at(-1) ?? 0) + (r.durations.at(-1) ?? 0) + (/[,.!?;:]$/.test(w) ? 2.4 : .7); }
  const k = t ? Math.max(.1, duration - .15) / t : 0; return raw.map(([v, a, b]) => [v, a * k, b * k]);
}
