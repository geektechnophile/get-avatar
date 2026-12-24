import { AnimationMixer, LoopOnce, LoopRepeat, Quaternion, Vector3, type AnimationAction, type AnimationClip, type Bone, type Mesh, type Object3D } from 'three/webgpu';
import { at } from '../core/arkit';
import type { Frame } from '../core/engine';
import type { Clip } from '../core/presets';
import { face } from './face';
import { smoke } from './smoke';
interface Spring { bone: Bone; rest: Quaternion; axis: Vector3; len: number; tip: Vector3; goal: Vector3; speed: Vector3; stiff: number; drag: number; wave: number; most: number; order: number }
const LOOPS: Clip[] = ['IdleHover', 'ListeningLean', 'ThinkingHandOnChin', 'SpeakingGestures'];
const A = new Vector3(), B = new Vector3(), C = new Vector3(), Q = new Quaternion(), P = new Quaternion(), Z = new Vector3(0, 0, 1), X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);
/** Applies one Frame to the model, in this order: clip, wisps, blendshapes. */
export class GenieRig {
  readonly mixer: AnimationMixer; private actions = new Map<Clip, AnimationAction[]>(); private now: AnimationAction; private base: Clip = 'IdleHover'; private shot = -1; private shotLeft = 0; private springs: Spring[] = []; private bones = new Map<string, Bone>(); private restHead = new Quaternion(); private last = new Vector3(); private speed = new Vector3(); private t = 0; private fresh = true;
  constructor(readonly root: Object3D, clips: AnimationClip[], readonly faceMesh: Mesh) {
    this.mixer = new AnimationMixer(root); root.traverse(o => { if ((o as Bone).isBone) this.bones.set(o.name, o as Bone); });
    // Two copies of each clip: a state can return while its last visit is still fading, without a jump.
    for (const c of clips) this.actions.set(c.name as Clip, [c, c.clone()].map(k => { const a = this.mixer.clipAction(k); if (!LOOPS.includes(c.name as Clip)) { a.setLoop(LoopOnce, 1); a.clampWhenFinished = true; } else a.setLoop(LoopRepeat, Infinity); return a; }));
    this.now = this.actions.get('IdleHover')![0]!; this.now.play(); const chain = (names: string[], stiff: number, drag: number, wave: number, most = .4) => names.forEach((n, i) => { const b = this.bones.get(n); if (!b) return; const next = this.bones.get(names[i + 1] ?? ''), d = next ? next.position.clone() : (names[i - 1] ? b.position.clone() : new Vector3(0, .15, 0)); this.springs.push({ bone: b, rest: b.quaternion.clone(), axis: d.clone().normalize(), len: Math.max(.08, d.length()), tip: new Vector3(), goal: new Vector3(), speed: new Vector3(), stiff: stiff * Math.pow(.9, i), drag, wave, most, order: i }); });
    chain(['Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5', 'Tail6', 'Tail7', 'Tail8', 'Tail9', 'Tail10', 'Tail11', 'Tail12'], 150, 15, .02, .11); chain(['Flame1', 'Flame2', 'Flame3'], 70, 7, .07); chain(['RightFinger'], 80, 8, .06); chain(['LeftFinger'], 80, 8, .06);
  }
  private free(c: Clip) { const [a, b] = this.actions.get(c)!; return a !== this.now && (a!.getEffectiveWeight() <= b!.getEffectiveWeight() || b === this.now) ? a! : b!; }
  private go(c: Clip, fade: number) {
    const from = this.now, to = this.free(c); for (const l of this.actions.values()) for (const a of l) if (a !== from && a !== to && a.isRunning() && a.getEffectiveWeight() > 0) { a.setEffectiveWeight(a.getEffectiveWeight()); a.fadeOut(fade); }
    const w = from.getEffectiveWeight(); from.stopFading(); from.setEffectiveWeight(Math.max(w, .001)); to.reset(); to.enabled = true; to.setEffectiveTimeScale(1).setEffectiveWeight(1); to.play(); from.crossFadeTo(to, fade, false); this.now = to;
  }
  bone(n: string) { return this.bones.get(n)!; }
  get clip() { return this.now.getClip().name; }
  update(dt: number, f: Frame, motion: number, turn = 0) {
    this.t += dt;
    // ---- layer 1: bones
    if (f.shot.id !== this.shot) { if (this.shot >= 0 && f.shot.clip) { this.go(f.shot.clip, .2); this.shotLeft = this.now.getClip().duration - .4; } else if (this.shotLeft > 0) { this.shotLeft = 0; this.go(f.clip, .35); } this.shot = f.shot.id; this.base = f.clip; }
    if (this.shotLeft > 0) { this.shotLeft -= dt; if (this.shotLeft <= 0) { this.base = f.clip; this.go(f.clip, .42); } } else if (f.clip !== this.base) { this.base = f.clip; this.go(f.clip, .65); }
    this.mixer.timeScale = .35 + .65 * motion; this.mixer.update(dt); const head = this.bones.get('Head')!, neck = this.bones.get('Neck')!; for (const [b, k] of [[neck, .35], [head, .65]] as const) b.quaternion.multiply(Q.setFromAxisAngle(Y, f.head[1] * k)).multiply(P.setFromAxisAngle(X, f.head[0] * k)).multiply(Q.setFromAxisAngle(Z, f.head[2] * k));
    this.root.position.set(f.at[0], f.at[1], f.at[2]); this.root.rotation.set(f.lean * Math.PI / 180, f.spin + turn, 0); this.root.updateMatrixWorld(true);
    // ---- wisps: each tail, flame and finger bone chases its place and arrives late
    const n = Math.max(1, Math.min(8, Math.ceil(dt * 90))), h = Math.min(dt, .1) / n; for (const s of this.springs) {
      const b = s.bone, par = b.parent!; b.quaternion.copy(s.rest).multiply(Q.setFromAxisAngle(Z, s.wave * Math.sin(this.t * 1.5 * (.7 + .3 * f.energy) - s.order * .75) * motion * Math.min(1.6, .6 + f.energy * .4))); b.updateMatrixWorld(true); A.setFromMatrixPosition(b.matrixWorld); B.copy(s.axis).multiplyScalar(s.len).applyMatrix4(b.matrixWorld);
      if (this.fresh || s.goal.distanceTo(B) > 1.2) { s.tip.copy(B); s.speed.set(0, 0, 0); s.goal.copy(B); }
      // small fixed steps, so the lag looks the same at 30 and at 120 frames a second
      for (let k = 1; k <= n; k++) { C.copy(s.goal).lerp(B, k / n).sub(s.tip).multiplyScalar(s.stiff); s.speed.addScaledVector(C, h).multiplyScalar(Math.exp(-s.drag * h)); s.tip.addScaledVector(s.speed, h); } s.goal.copy(B);
      B.sub(A).normalize(); C.copy(s.tip).sub(A).normalize(); const w = B.angleTo(C); if (w > s.most) C.lerpVectors(B, C, s.most / w).normalize(); s.tip.copy(A).addScaledVector(C, s.len);
      Q.setFromUnitVectors(B, C); par.getWorldQuaternion(P); b.quaternion.premultiply(R.copy(P).invert().multiply(Q).multiply(P)); b.updateMatrixWorld(true);
    } this.fresh = false;
    // ---- layers 2 and 3: blendshapes, already mixed by the engine
    this.faceMesh.morphTargetInfluences!.splice(0, 52, ...f.face); face.gaze.value.set(f.gaze[0], f.gaze[1]); face.pupil.value = f.pupil; face.blush.value = f.blush; face.open.value = this.gap(f.face); face.lid.value = Math.max(f.face[LID]!, f.face[LID + 1]!) + .3 * f.face[SQUINT]!; face.teeth.value = 1 - Math.min(1, f.face[OPENERS[3]!]! * 1.5); face.glow.value = 1.12 + f.voice * .3;      // the mascot eyes are luminous at rest; the voice lifts them further
    // ---- shared smoke controls
    A.setFromMatrixPosition(this.bones.get('Chest')!.matrixWorld); B.copy(A).sub(this.last).divideScalar(Math.max(dt, .004)); this.last.copy(A); this.speed.lerp(B, 1 - Math.exp(-dt / .18)); smoke.push.value.copy(this.speed).multiplyScalar(-.09).clampLength(0, .16); smoke.energy.value = f.energy; smoke.voice.value = f.voice; smoke.tint.value.setRGB(...f.tint); smoke.motion.value = motion; smoke.clock.value += dt * (.4 + .6 * motion) * (.35 + .65 * f.energy);      // curl-noise speed follows energy (smoke_energy), 1x at rest
  }
  private gap(w: Float32Array) { let m = 0; for (const i of OPENERS) m = Math.max(m, w[i]!); return m * (1 - .9 * Math.min(1, w[ROLL]! * 2.2)); }
  dispose() { this.mixer.stopAllAction(); }
}
const R = new Quaternion(), OPENERS = ['jawOpen', 'mouthUpperUpLeft', 'mouthLowerDownLeft', 'mouthFunnel'].map(at), ROLL = at('mouthRollLower'), LID = at('eyeBlinkLeft'), SQUINT = at('eyeSquintLeft');
