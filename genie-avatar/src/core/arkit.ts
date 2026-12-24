/** The 52 ARKit blendshapes, in the order they are stored in genie.glb. */
export const ARKIT = 'browDownLeft browDownRight browInnerUp browOuterUpLeft browOuterUpRight cheekPuff cheekSquintLeft cheekSquintRight eyeBlinkLeft eyeBlinkRight eyeLookDownLeft eyeLookDownRight eyeLookInLeft eyeLookInRight eyeLookOutLeft eyeLookOutRight eyeLookUpLeft eyeLookUpRight eyeSquintLeft eyeSquintRight eyeWideLeft eyeWideRight jawForward jawLeft jawOpen jawRight mouthClose mouthDimpleLeft mouthDimpleRight mouthFrownLeft mouthFrownRight mouthFunnel mouthLeft mouthLowerDownLeft mouthLowerDownRight mouthPressLeft mouthPressRight mouthPucker mouthRight mouthRollLower mouthRollUpper mouthShrugLower mouthShrugUpper mouthSmileLeft mouthSmileRight mouthStretchLeft mouthStretchRight mouthUpperUpLeft mouthUpperUpRight noseSneerLeft noseSneerRight tongueOut'.split(' ');
export type Shape = Record<string, number>;
const AT = new Map(ARKIT.map((n, i) => [n, i]));
export const at = (n: string): number => { const i = AT.get(n); if (i === undefined) throw new Error(`no blendshape ${n}`); return i; };
/** Same weight on both sides of the face. */
export const both = (n: string, v: number): Shape => ({ [n + 'Left']: v, [n + 'Right']: v });
/** Turns a named shape into index/weight pairs once, so the frame loop never does string work. */
export const compile = (s: Shape): [number, number][] => Object.entries(s).map(([n, v]) => [at(n), v]);
