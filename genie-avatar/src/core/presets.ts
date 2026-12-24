import { both, compile, type Shape } from './arkit';
import { MASCOT_SMILE } from './mascotFace';
import type { Emotion, Gesture, Posture } from './protocol';
export interface Mood { label: string; face: [number, number][]; /** pitch, yaw, roll of the head in degrees */ head: [number, number, number]; energy: number; tint: [number, number, number]; pupil: number; blush: number }
const m = (label: string, face: Shape, head: Mood['head'], energy: number, tint: Mood['tint'], pupil = 1, blush = 0): Mood => ({ label, face: compile(face), head, energy, tint, pupil, blush });
/** Full-strength moods; intensity scales them. Tints multiply the painted smoke, so the artwork stays recognisable. */
export const MOODS: Record<Emotion, Mood> = {
  // Resting face is the master sheet's Ice-Elemental Genie (core/mascotFace): friendly open frost smile, raised brows, wide glowing-core crystal eyes.
  neutral: m('Calm', { ...both('mouthSmile', MASCOT_SMILE.mouthSmile), jawOpen: MASCOT_SMILE.jawOpen, browInnerUp: .18, ...both('browOuterUp', .3), ...both('eyeWide', .12) }, [0, 0, 0], 1, [1, 1, 1], 1.1, 0),
  happy: m('Happy', { ...both('mouthSmile', .8), ...both('cheekSquint', .62), ...both('eyeSquint', .15), browInnerUp: .2, ...both('browOuterUp', .3) }, [-3, 0, 4], 1.2, [1.03, 1.08, 1.03], 1.05, 1),
  excited: m('Excited', { ...both('eyeWide', .8), ...both('browOuterUp', .8), browInnerUp: .6, ...both('mouthSmile', .95), jawOpen: .32 }, [-5, 0, 2], 1.7, [1.0, 1.14, 1.12], 1.15, .9),
  laughing: m('Laughing', { ...both('mouthSmile', 1), ...both('cheekSquint', 1), ...both('eyeBlink', .84), jawOpen: .5, browInnerUp: .4, ...both('browOuterUp', .4) }, [-8, 0, 6], 1.8, [1.08, 1.08, 1.02], 1, 1),
  curious: m('Curious', { browOuterUpLeft: .95, browInnerUp: .35, browDownRight: .3, eyeWideLeft: .5, eyeSquintRight: .2, mouthPucker: .22, mouthLeft: .35 }, [2, 7, 12], 1.1, [.94, 1.08, 1.12], 1.15, .3),
  surprised: m('Surprised', { ...both('eyeWide', 1), browInnerUp: .9, ...both('browOuterUp', 1), jawOpen: .5, mouthFunnel: .6 }, [-6, 0, 0], 1.6, [1.06, 1.12, 1.16], .78, .3),
  empathetic: m('Caring', { browInnerUp: .95, ...both('mouthSmile', .3), ...both('eyeSquint', .22), mouthPressLeft: .2, mouthPressRight: .2 }, [5, -3, -8], .8, [1.08, .98, 1.08], 1.2, .8),
  sad: m('Sad', { browInnerUp: 1, ...both('mouthFrown', .85), ...both('eyeSquint', .2), ...both('eyeLookDown', .35), mouthShrugLower: .4 }, [9, 0, -5], .55, [.78, .84, 1.02], 1.1, 0),
  confused: m('Unsure', { browDownRight: .75, browOuterUpLeft: .8, eyeSquintRight: .4, mouthRight: .5, mouthFrownLeft: .5, mouthPucker: .15 }, [2, -6, -11], .95, [1.0, .96, 1.1], 1, .1),
  angry: m('Cross', { ...both('browDown', 1), ...both('eyeSquint', .4), ...both('noseSneer', .55), ...both('mouthFrown', .6), ...both('mouthPress', .4) }, [6, 0, 0], 1.5, [1.22, .82, .98], .85, 0),
};
export type Clip = 'IdleHover' | 'ListeningLean' | 'ThinkingHandOnChin' | 'SpeakingGestures' | 'Wave' | 'Cheer' | 'Shrug' | 'OpenArms' | 'RaiseFinger' | 'HandOnHeart' | 'Nod' | 'ShakeHead' | 'Bow';
/** The contract has 30 gesture names; the genie plays the closest of his nine. */
export const GESTURE: Record<Gesture, Clip> = {
  wave: 'Wave', openPalms: 'OpenArms', handOnHip: 'Nod', offerRight: 'OpenArms', offerLeft: 'OpenArms', handOnHeart: 'HandOnHeart', shrug: 'Shrug', countThree: 'RaiseFinger', beatBoth: 'OpenArms', beatRight: 'RaiseFinger', pointViewer: 'RaiseFinger', raiseFinger: 'RaiseFinger', coverMouth: 'HandOnHeart', celebrate: 'Cheer', fists: 'Cheer', chop: 'RaiseFinger', explain: 'OpenArms', pointUp: 'RaiseFinger', pointRight: 'OpenArms', disagree: 'ShakeHead', agree: 'Nod', bigSize: 'Cheer', weigh: 'Shrug', stopPalm: 'ShakeHead', pinch: 'RaiseFinger', chinTouch: 'RaiseFinger', bow: 'Bow', stretch: 'Cheer', cupEar: 'Wave', crossArms: 'HandOnHeart',
};
/** Seconds from the start of a gesture to its peak, so the peak lands on the spoken word. */
export const STROKE: Record<Clip, number> = { IdleHover: 0, ListeningLean: 0, ThinkingHandOnChin: 0, SpeakingGestures: 0, Wave: .45, Cheer: .45, Shrug: .4, OpenArms: .45, RaiseFinger: .45, HandOnHeart: .5, Nod: .25, ShakeHead: .3, Bow: .55 };
/** The contract's postures, read for someone without legs: offset [x, y, z], lean in degrees. */
export const HOVER: Record<Posture, { at: [number, number, number]; lean: number; label: string }> = {
  standing: { at: [0, 0, 0], lean: 0, label: 'hovering' }, sitting: { at: [0, -.13, 0], lean: 2, label: 'settled low' }, sleeping: { at: [0, -.17, -.05], lean: 9, label: 'asleep' }, walking: { at: [0, .02, 0], lean: 0, label: 'drifting' },
  leaning: { at: [0, .02, .5], lean: 7, label: 'close' }, bending: { at: [0, -.12, .15], lean: 22, label: 'bowing' }, turning: { at: [0, .05, 0], lean: 0, label: 'spinning' },
};
