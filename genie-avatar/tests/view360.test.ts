import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { at } from '../src/core/arkit';
import { MASCOT_EYE, MASCOT_SMILE } from '../src/core/mascotFace';
import { MOODS } from '../src/core/presets';
import { HOME_ARC, TURNTABLE_DPS, VIEW360, clampZoom, goalFor, isHomeView, nearestPreset, normalize360, turntableStep, wrap180 } from '../src/core/view360';

describe('360° view constructor (core/view360)', () => {
  it('offers the reconstruction spec block 06 turnaround angles', () => {
    expect(VIEW360.map(p => p.deg)).toEqual([0, 45, 90, 135, 180, 270]);
    const manifest = JSON.parse(readFileSync('assets/reconstruction/manifest.json', 'utf8')) as { blocks: { key: string; title: string }[] };
    expect(manifest.blocks).toHaveLength(35);
    expect(manifest.blocks.find(b => b.key === 'turnaround_360')?.title).toMatch(/360/);
  });
  it('wraps angles the short way', () => {
    expect(normalize360(-90)).toBe(270); expect(normalize360(725)).toBe(5);
    expect(wrap180(270)).toBe(-90); expect(wrap180(180)).toBe(180); expect(wrap180(-190)).toBe(170);
  });
  it('glides to the equivalent angle nearest the current yaw, on top of the scroll azimuth', () => {
    expect(goalFor(0, 90, 0)).toBe(90);
    expect(goalFor(350, 0, 0)).toBe(360);            // home from a full turn unwinds 10°, not 350°
    expect(goalFor(-170, 180, 0)).toBe(-180);
    expect(goalFor(10, 180, 180)).toBe(0 + 360 * Math.round((10 - 0) / 360));   // back chapter: back view needs no orbit
    expect(goalFor(0, 0, -24)).toBe(24);             // undoing a drag returns to the chapter framing
  });
  it('only counts as home near the authored front, so back/side inspection is not spun round to face the lens', () => {
    expect(isHomeView(0)).toBe(true); expect(isHomeView(HOME_ARC)).toBe(true); expect(isHomeView(360)).toBe(true);
    expect(isHomeView(90)).toBe(false); expect(isHomeView(180)).toBe(false); expect(isHomeView(-270)).toBe(false);
  });
  it('turntable advances a full turn in 360/TURNTABLE_DPS seconds and pauses while held or gliding', () => {
    expect(turntableStep(0, 1, 1, false, null)).toBe(TURNTABLE_DPS);
    expect(turntableStep(0, 18, 1, false, null)).toBe(360);
    expect(turntableStep(40, 1, 1, true, null)).toBe(40);
    expect(turntableStep(40, 1, 1, false, 90)).toBe(40);
    expect(turntableStep(0, 1, .15, false, null)).toBeCloseTo(TURNTABLE_DPS * .15);   // reduced motion crawls
  });
  it('clamps zoom and finds the nearest preset', () => {
    expect(clampZoom(.1)).toBe(.62); expect(clampZoom(3)).toBe(1.55); expect(clampZoom(1)).toBe(1);
    expect(nearestPreset(44)?.deg).toBe(45); expect(nearestPreset(180)?.deg).toBe(180); expect(nearestPreset(358)?.deg).toBe(0);
    expect(nearestPreset(22)).toBeNull();
  });
});

describe('mascot face (core/mascotFace + presets)', () => {
  const neutral = new Map(MOODS.neutral.face);
  it('rests on the beauty canon: serene near-closed smile, softly arched brows, calm eyes', () => {
    expect(neutral.get(at('mouthSmileLeft'))).toBe(MASCOT_SMILE.mouthSmile);
    expect(neutral.get(at('mouthSmileRight'))).toBe(MASCOT_SMILE.mouthSmile);
    expect(MASCOT_SMILE.mouthSmile).toBeGreaterThanOrEqual(.3);   // was .62: the cartoon wide grin
    expect(MASCOT_SMILE.mouthSmile).toBeLessThanOrEqual(.45);
    expect(neutral.get(at('jawOpen'))).toBe(MASCOT_SMILE.jawOpen);
    expect(MASCOT_SMILE.jawOpen).toBeLessThan(.12);               // lips nearly closed at rest; speech opens them
    expect(neutral.get(at('browOuterUpLeft'))).toBeGreaterThan(0);
    expect(neutral.get(at('eyeWideLeft'))).toBeGreaterThan(0);
  });
  it('eye proportions are human, not the old full-bleed cartoon oval', () => {
    expect(MASCOT_EYE.irisR).toBeGreaterThanOrEqual(8);           // ~11.8mm iris at face scale
    expect(MASCOT_EYE.irisR).toBeLessThanOrEqual(12);             // was 19: filled the whole 46px opening
    expect(MASCOT_EYE.irisR * 2).toBeLessThan(46);                // sclera shows either side, as on a real eye
    const ratio = MASCOT_EYE.pupilR / MASCOT_EYE.irisR;
    expect(ratio).toBeGreaterThan(.3); expect(ratio).toBeLessThan(.45);   // was >.5
    expect(MASCOT_EYE.lookX).toBeLessThan(MASCOT_EYE.irisR);      // the gaze travels within the visible white
  });
});
