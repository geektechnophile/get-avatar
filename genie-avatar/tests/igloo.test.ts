import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IGLOO, STEAM_EYE, STEAM_FACE, STEAM_SKIN } from '../src/core/igloo';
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
  it('the Steam Genie skin is water steam: warm-white vapor, mist-grey folds, no ice-blue body', () => {
    expect(lum(STEAM_SKIN.core)).toBeGreaterThan(.9);                          // lit steam core
    const [cr, , cb] = rgb(STEAM_SKIN.core);
    expect(Math.abs(cr - cb)).toBeLessThan(.02);                              // near-neutral white vapor
    const [sr, , sb] = rgb(STEAM_SKIN.shadow);
    expect(sb).toBeGreaterThan(sr + .05);                                     // cool grey-blue in the folds
    const [mr, mg, mb] = rgb(STEAM_SKIN.mist);
    expect(mb).toBeGreaterThanOrEqual(mr);                                    // mist body runs cool-neutral
    expect(Math.max(mr, mg, mb) - Math.min(mr, mg, mb)).toBeLessThan(.12);    // desaturated vapor, not blue ice
    expect(lum(STEAM_SKIN.abyss)).toBeLessThan(lum(STEAM_SKIN.shadow));       // deepest vapor at cavities
    expect(lum(STEAM_SKIN.abyss)).toBeLessThan(.3);
    for (const h of Object.values(STEAM_SKIN)) { const [r, , b] = rgb(h); expect(Math.abs(r - b)).toBeLessThan(.16); }   // no saturated hue anywhere
  });
  it('every token is a plain hex colour', () => {
    for (const h of [...Object.values(IGLOO), ...Object.values(STEAM_SKIN), ...Object.values(STEAM_EYE)]) expect(h).toMatch(/^#[0-9a-f]{6}$/);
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
    // login poster and master are the same steam figure as the animated mascot (user-reported mismatch fix)
    expect(readFileSync('tools/assets/build_poster.py', 'utf8')).toContain('steam_genie_face_master.png');
    expect(readFileSync('tools/assets/face_mesh.py', 'utf8')).not.toContain("src = SRC+('steam_genie_face_master.png'");
  });
});

describe('fog density (gl/smoke + gl/particles)', () => {
  it('the mascot fog is 50% denser than the original build, face excluded', () => {
    const smoke = readFileSync('src/gl/smoke.ts', 'utf8');
    expect(smoke).toContain('export const FOG_DENSITY = 1.5');
    expect(smoke.match(/mul\(FOG_DENSITY\)/g)).toHaveLength(2);              // core + shells
    expect(smoke).toContain('smoothstep(.02, .42, torn)');                   // wider fog edge, less torn away
    expect(readFileSync('src/gl/particles.ts', 'utf8')).toContain('.0825 * fine');   // wisps: .055 × 1.5
    const smokeSrc = readFileSync('src/gl/smoke.ts', 'utf8');
    expect(smokeSrc).toContain('steamRamp');                                  // whole body remapped to water steam
    expect(smokeSrc).not.toContain('vec3(1.42, 1.26, 1.06)');                 // the old blue-painting boost is gone
  });
});

describe('steam face canon (core/igloo + core/mascotFace)', () => {
  it('crystal eyes: faceted cluster around a glowing core at the canon ratio', () => {
    expect(STEAM_FACE.eyeShards).toBe(9);
    expect(STEAM_FACE.eyeBands).toBe(3);
    expect(STEAM_FACE.upperTeeth).toBe(6);
    expect(STEAM_FACE.coreRatio).toBeGreaterThan(.4);
    expect(MASCOT_EYE.pupilR / MASCOT_EYE.irisR).toBeCloseTo(STEAM_FACE.coreRatio, 1);
    expect(MASCOT_EYE.irisR * 2).toBeLessThanOrEqual(46);                    // inside the master-sheet opening
  });
});
