import { readdirSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ARKIT } from '../src/core/arkit';
const DIR = 'public/genie/';
const glb = () => { const b = readFileSync(DIR + 'genie.glb'); return JSON.parse(b.toString('utf8', 20, 20 + b.readUInt32LE(12))); };
/** KTX2 header: identifier (12), vkFormat, typeSize, width, height, depth, layers, faces, levels, supercompression, dfd offset. */
const ktx = (n: string) => { const b = readFileSync(DIR + n), u = (o: number) => b.readUInt32LE(o), d = u(48); return { format: u(12), w: u(20), h: u(24), levels: u(40), pack: ['none', 'BasisLZ', 'Zstd'][u(44)], model: b[d + 12], transfer: b[d + 14] === 2 ? 'sRGB' : 'linear' }; };
const UASTC = 166, ETC1S = 163, pow2 = (n: number) => (n & (n - 1)) === 0;
describe('shipped assets', () => {
  it('model: Meshopt, 30 bones (18 named + 12 tail), 52 ARKit blendshapes in the app\'s order, 13 clips', () => { const g = glb(); expect(g.extensionsRequired).toContain('EXT_meshopt_compression'); const face = g.meshes.find((m: { primitives: { targets?: unknown[] }[] }) => m.primitives[0]!.targets); expect(face.primitives[0].targets.length).toBe(52); expect(face.extras.targetNames).toEqual([...ARKIT]); expect(g.skins[0].joints.length).toBe(30); expect(g.animations.length).toBe(13); expect(g.images ?? []).toEqual([]); });
  it('colour textures: UASTC + Zstd, sRGB', () => { for (const n of ['genie_color.ktx2', 'genie_face.ktx2']) expect(ktx(n), n).toMatchObject({ model: UASTC, pack: 'Zstd', transfer: 'sRGB' }); });
  it('simple sprite: ETC1S, sRGB', () => { expect(ktx('puff.ktx2')).toMatchObject({ model: ETC1S, pack: 'BasisLZ', transfer: 'sRGB' }); });
  it('curl and noise: linear, UASTC or plain rgba8', () => { expect(ktx('curl.ktx2')).toMatchObject({ model: UASTC, pack: 'Zstd', transfer: 'linear' }); expect(ktx('noise.ktx2')).toMatchObject({ format: 37, transfer: 'linear' }); });
  it('every texture is a power of two with full mipmaps', () => { for (const n of readdirSync(DIR).filter(f => f.endsWith('.ktx2'))) { const t = ktx(n); expect(pow2(t.w) && pow2(t.h), n).toBe(true); expect(t.levels, n).toBe(Math.log2(Math.max(t.w, t.h)) + 1); } });
  it('no loose PNG, JPG or WebP texture next to the model, and the model folder stays small', () => { const f = readdirSync(DIR); expect(f.filter(x => /\.(png|jpe?g|webp)$/.test(x))).toEqual(['poster.webp']); expect(f.reduce((s, x) => s + statSync(DIR + x).size, 0)).toBeLessThan(9e6); });
});
