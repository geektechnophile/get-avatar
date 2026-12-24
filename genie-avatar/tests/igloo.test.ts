import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BEAUTY_CANON, IGLOO, IGLOO_EYE, IGLOO_SKIN, PUPIL_IRIS_RATIO } from '../src/core/igloo';
import { MASCOT_EYE } from '../src/core/mascotFace';

const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const lum = (h: string) => { const [r, g, b] = rgb(h); return .299 * r + .587 * g + .114 * b; };

describe('Igloo tonality tokens (core/igloo)', () => {
  it('sits in a matte-black void with frost light — the igloo.inc register', () => {
    expect(lum(IGLOO.void)).toBeLessThan(.03);
    expect(lum(IGLOO.frost)).toBeGreaterThan(.9);
    expect(lum(IGLOO.deep)).toBeLessThan(lum(IGLOO.raise));
    expect(lum(IGLOO.raise)).toBeLessThan(.2);
    // desaturated: no channel runs away from the others the way electric cyan did
    for (const h of [IGLOO.ice, IGLOO.glacier, IGLOO.violet]) { const c = rgb(h); expect(Math.max(...c) - Math.min(...c)).toBeLessThan(.28); }
  });
  it('skin is porcelain lit cool: near-white highlight, slate-cool shadow, muted rose', () => {
    const [pr, pg, pb] = rgb(IGLOO_SKIN.porcelain);
    expect(lum(IGLOO_SKIN.porcelain)).toBeGreaterThan(.85);                    // porcelain, not blue smoke
    expect(pb).toBeGreaterThanOrEqual(pr - .04);                              // cool undertone matches the scene
    const [sr, , sb] = rgb(IGLOO_SKIN.shadow);
    expect(sb).toBeGreaterThan(sr);                                           // shadows go slate, never warm grey
    const [br, , bb] = rgb(IGLOO_SKIN.blush);
    expect(br).toBeGreaterThan(bb + .1);                                      // blush is rose…
    expect(Math.max(...rgb(IGLOO_SKIN.blush)) - Math.min(...rgb(IGLOO_SKIN.blush))).toBeLessThan(.35);   // …muted, not neon #ff86d8
    const [lr, , lb] = rgb(IGLOO_SKIN.lip);
    expect(lr).toBeGreaterThan(lb);
  });
  it('every token is a plain hex colour the shaders and CSS can share', () => {
    for (const h of [...Object.values(IGLOO), ...Object.values(IGLOO_SKIN), ...Object.values(IGLOO_EYE)]) expect(h).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('the CSS palette mirrors the tokens (void/deep/raise/line/ice)', () => {
    const css = readFileSync('src/app/globals.css', 'utf8');
    for (const h of [IGLOO.void, IGLOO.deep, IGLOO.raise, IGLOO.hairline, IGLOO.ice]) expect(css).toContain(h);
    expect(css).toContain(".chip::before{content:'[ '");            // bracketed instrument chips, Igloo-style
    expect(readFileSync('src/ui/Journey.tsx', 'utf8')).toContain('Scene_01');   // scene labels on the scroll chapters
  });
});

describe('beauty canon (core/igloo + core/mascotFace)', () => {
  it('follows the neoclassical fifths: five eye-widths across the face', () => {
    expect(BEAUTY_CANON.faceInEyeWidths).toBe(5);
    expect(BEAUTY_CANON.eyeWidthOfFace).toBeCloseTo(.2);
    expect(BEAUTY_CANON.intercanthalEyeWidths).toBe(1);
    expect(BEAUTY_CANON.noseWidthEyeWidths).toBe(1);
    expect(BEAUTY_CANON.eyeHeightWidthRatio).toBeLessThan(.6);      // almond, not the old tall oval
    expect(BEAUTY_CANON.lowerLipFullness).toBeGreaterThan(1);       // lower lip fuller than the upper
  });
  it('the shader pupil/iris ratio matches the canon (4.2mm / 11.8mm)', () => {
    expect(PUPIL_IRIS_RATIO).toBeCloseTo(.356, 2);
    expect(MASCOT_EYE.pupilR / MASCOT_EYE.irisR).toBeCloseTo(PUPIL_IRIS_RATIO, 1);
  });
});
