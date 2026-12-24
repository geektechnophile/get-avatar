import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ICE_EYE, ICE_FACE, ICE_SKIN, IGLOO } from '../src/core/igloo';
import { MASCOT_EYE } from '../src/core/mascotFace';

const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const lum = (h: string) => { const [r, g, b] = rgb(h); return .299 * r + .587 * g + .114 * b; };

describe('Igloo tonality tokens (core/igloo)', () => {
  it('sits in a matte-black void with frost light — the igloo.inc register', () => {
    expect(lum(IGLOO.void)).toBeLessThan(.03);
    expect(lum(IGLOO.frost)).toBeGreaterThan(.9);
    expect(lum(IGLOO.deep)).toBeLessThan(lum(IGLOO.raise));
    for (const h of [IGLOO.ice, IGLOO.glacier, IGLOO.violet]) { const c = rgb(h); expect(Math.max(...c) - Math.min(...c)).toBeLessThan(.28); }
  });
  it('the Ice Genie skin is ice only: glacier ramp, slate shadow, no skin hues', () => {
    expect(lum(ICE_SKIN.core)).toBeGreaterThan(.9);                          // frost core
    const [dr, , db] = rgb(ICE_SKIN.deep);
    expect(db).toBeGreaterThan(dr + .08);                                    // slate-blue shadow, never warm
    const [gr, gg, gb] = rgb(ICE_SKIN.glacier);
    expect(gb).toBeGreaterThan(gr);                                          // glacier body runs cool
    expect(Math.max(gr, gg, gb) - Math.min(gr, gg, gb)).toBeLessThan(.2);    // desaturated like Igloo's ice
    expect(lum(ICE_SKIN.abyss)).toBeLessThan(.25);                           // cavity abyss
    for (const h of Object.values(ICE_SKIN)) { const [r, , b] = rgb(h); expect(r).toBeLessThanOrEqual(b + .02); }   // nothing rosy/warm anywhere
  });
  it('every token is a plain hex colour', () => {
    for (const h of [...Object.values(IGLOO), ...Object.values(ICE_SKIN), ...Object.values(ICE_EYE)]) expect(h).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('the UI is the Igloo replica: sound toggle bottom-left, ice blocks, three scenes', () => {
    const css = readFileSync('src/app/globals.css', 'utf8');
    for (const h of [IGLOO.void, IGLOO.deep, IGLOO.raise, IGLOO.hairline, IGLOO.ice]) expect(css).toContain(h);
    expect(css).toContain('.soundtoggle');
    expect(css).toContain('.iceblock');
    expect(css).toContain('.platform');
    const journey = readFileSync('src/ui/Journey.tsx', 'utf8');
    expect(journey).toContain('GENIE_CO_01');
    expect(journey).toContain('GENIE_CO_03');
    expect(journey).toContain('Scroll down to discover');
    expect(readFileSync('src/ui/Dock.tsx', 'utf8')).toContain('SoundToggle');
  });
});

describe('fog density (gl/smoke + gl/particles)', () => {
  it('the mascot fog is 50% denser than the original build, face excluded', () => {
    const smoke = readFileSync('src/gl/smoke.ts', 'utf8');
    expect(smoke).toContain('export const FOG_DENSITY = 1.5');
    expect(smoke.match(/mul\(FOG_DENSITY\)/g)).toHaveLength(2);              // core + shells
    expect(smoke).toContain('smoothstep(.02, .42, torn)');                   // wider fog edge, less torn away
    expect(readFileSync('src/gl/particles.ts', 'utf8')).toContain('.0825 * fine');   // wisps: .055 × 1.5
  });
});

describe('ice face canon (core/igloo + core/mascotFace)', () => {
  it('crystal eyes: faceted cluster around a glowing core at the canon ratio', () => {
    expect(ICE_FACE.eyeShards).toBe(9);
    expect(ICE_FACE.eyeBands).toBe(3);
    expect(ICE_FACE.upperTeeth).toBe(6);
    expect(ICE_FACE.coreRatio).toBeGreaterThan(.4);
    expect(MASCOT_EYE.pupilR / MASCOT_EYE.irisR).toBeCloseTo(ICE_FACE.coreRatio, 1);
    expect(MASCOT_EYE.irisR * 2).toBeLessThanOrEqual(46);                    // inside the master-sheet opening
  });
});
