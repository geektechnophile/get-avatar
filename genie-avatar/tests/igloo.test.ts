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
  it('the Ice-Elemental skin is glacier ice: frost core, slate shadow, no warm hues', () => {
    expect(lum(ICE_SKIN.core)).toBeGreaterThan(.85);                           // lit frost core
    const [sr, , sb] = rgb(ICE_SKIN.shadow);
    expect(sb).toBeGreaterThan(sr + .08);                                     // slate-blue shadow, never warm
    const [mr, mg, mb] = rgb(ICE_SKIN.mist);
    expect(mb).toBeGreaterThanOrEqual(mr);                                    // glacier body runs cool
    expect(Math.max(mr, mg, mb) - Math.min(mr, mg, mb)).toBeLessThan(.2);     // desaturated like Igloo ice
    expect(lum(ICE_SKIN.abyss)).toBeLessThan(lum(ICE_SKIN.shadow));           // deepest cavity blue
    for (const h of Object.values(ICE_SKIN)) { const [r, , b] = rgb(h); expect(r).toBeLessThanOrEqual(b + .02); }   // nothing rosy/warm
    for (const h of Object.values(IGLOO)) expect(h).not.toMatch(/^#f[5-9a-f]/);   // no gold anywhere in the palette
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
    // login poster and master are the same burly ice-elemental figure as the animated mascot
    expect(readFileSync('tools/assets/build_poster.py', 'utf8')).toContain('ice_elemental_genie_master.png');
    expect(readFileSync('tools/assets/face_mesh.py', 'utf8')).not.toContain("ice_elemental_genie_master.png' if os.path.exists");
    // exact igloo foreground chrome + pointy elemental ears on the rig
    const dock = readFileSync('src/ui/Dock.tsx', 'utf8');
    expect(dock).toContain('Copyright © 2026');
    expect(dock).toContain('Manifesto');
    expect(readFileSync('src/gl/Scene.tsx', 'utf8')).toContain('EarShard');
  });
});

describe('igloo transitions (gl/post + ui/Journey + ui/Opening)', () => {
  it('the opening is Igloo\'s: loading mark, wire-mesh dome build, numbered scan points, dome light', () => {
    const opening = readFileSync('src/ui/Opening.tsx', 'utf8');
    for (const n of ['25', '29', '61', '63', '64']) expect(opening).toContain(`'${n}'`);
    expect(opening).toContain('opening-mesh');
    const css = readFileSync('src/app/globals.css', 'utf8');
    expect(css).toContain('@keyframes drawLine');
    expect(css).toContain('@keyframes glowPulse');
    expect(css).toContain('html.booted .bar');                                 // chrome tears in as the dome lands
    expect(css).toContain('@keyframes tearText');                              // DOM headings RGB-tear at every cut
    expect(readFileSync('src/ui/App.tsx', 'utf8')).toContain('<Opening');
  });
  it('every scene cut is the diagonal ice-crack: shader band + DOM tear, both directions', () => {
    const post = readFileSync('src/gl/post.ts', 'utf8');
    expect(post).toContain('fx.cut');                                          // cut position uniform
    expect(post).toContain('band');                                            // aberration concentrated at the crack edge
    expect(post).toContain('colour.sample');                                   // RGB channels sampled apart
    expect(post).toContain('fx.intro');                                        // opening tech-resolve in the same pass
    const journey = readFileSync('src/ui/Journey.tsx', 'utf8');
    expect(journey).toContain('cutTo');                                        // GSAP sweeps cutT 0->1 / 1->0
    expect(journey).toContain('live.cutLine');
    expect(journey).toContain('tearing');                                      // DOM settles as the cut passes
    expect(journey).toContain('getVelocity()');                                // scroll speed feeds the aberration kick
    expect(journey).toContain('wake');                                         // first-scroll wake scatter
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
    expect(smokeSrc).toContain('iceRamp');                                    // whole body remapped to glacier ice
    expect(smokeSrc).not.toContain('vec3(1.42, 1.26, 1.06)');                 // the old blue-painting boost is gone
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
