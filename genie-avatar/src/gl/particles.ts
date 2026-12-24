import { AdditiveBlending, Matrix4, Sprite, SpriteNodeMaterial, type SkinnedMesh, type WebGPURenderer } from 'three/webgpu';
import * as TSL from 'three/tsl';
import type * as TSL_ from 'three/webgpu';
import { rng } from '../core/math';
import type { Maps } from './assets';
import { smoke } from './smoke';
type Vec3 = TSL_.Node<'vec3'>; type Num = TSL_.Node<'float'>;
const { Fn, If, cos, float, fract, instanceIndex, instancedArray, mix, sin, smoothstep, texture, uniform, uniformArray, uv, vec2, vec3 } = TSL;
/** Smoke puffs born on the moving surface. A compute shader skins each birthplace with the same bones as the body,
 *  then lets the puff go: it keeps its own speed, so wisps are left behind when the genie moves. */
export class Puffs {
  readonly sprite: Sprite; private step; private start; private mats: Matrix4[]; private dt = uniform(0); private began = false;
  constructor(meshes: SkinnedMesh[], readonly count: number, maps: Maps) {
    // WebGL 2 runs compute as transform feedback, which allows four buffers. So each birthplace is packed into two: [x y z seed] and [bone pair, weight, wispiness, normal].
    const sk = meshes[0]!.skeleton, r = rng(7), home = new Float32Array(count * 4), tie = new Float32Array(count * 4); this.mats = sk.bones.map(() => new Matrix4());
    // birthplaces: loose ends are picked more often than the solid middle
    const pool: [SkinnedMesh, number][] = []; for (const m of meshes) { const c = m.geometry.attributes.color!; for (let i = 0; i < c.count; i++) { const w = c.getX(i); for (let k = 0; k < 1 + Math.round(w * 4); k++) pool.push([m, i]); } }
    for (let i = 0; i < count; i++) { const [m, v] = pool[Math.floor(r() * pool.length)]!, g = m.geometry.attributes; home.set([g.position!.getX(v), g.position!.getY(v), g.position!.getZ(v), r()], i * 4); const a = g.skinWeight!.getX(v), b = g.skinWeight!.getY(v), q = (n: number) => Math.round((n * .5 + .5) * 1023); tie.set([g.skinIndex!.getX(v) + 64 * g.skinIndex!.getY(v), a / Math.max(1e-5, a + b), g.color!.getX(v), q(g.normal!.getX(v)) + 1024 * q(g.normal!.getY(v)) + (g.normal!.getZ(v) < 0 ? 1048576 : 0)], i * 4); }
    const H = instancedArray(home, 'vec4'), TIE = instancedArray(tie, 'vec4'), pos = instancedArray(count, 'vec4'), vel = instancedArray(count, 'vec4'), bones = uniformArray(this.mats, 'mat4');   // pos.w = age 0..1, vel.w = lifetime in seconds
    const bone = (i: Num) => bones.element(i.toInt()) as unknown as TSL_.Node<'mat4'>, born = () => { const h = H.element(instanceIndex), k = TIE.element(instanceIndex), j1 = k.x.div(64).floor(), M = bone(k.x.sub(j1.mul(64))).mul(k.y).add(bone(j1).mul(float(1).sub(k.y))).toVar(), back = k.w.div(1048576).floor(), nn = k.w.sub(back.mul(1048576)), ny = nn.div(1024).floor(), nx = nn.sub(ny.mul(1024)), xy = vec2(nx, ny).div(511.5).sub(1), n = vec3(xy, float(1).sub(xy.dot(xy)).max(0).sqrt().mul(back.mul(-2).add(1))); return { p: M.mul(TSL.vec4(h.xyz, 1)).xyz, n: M.mul(TSL.vec4(n, 0)).xyz }; };
    const life = (seed: Num) => mix(float(1.0), float(2.9), seed);
    this.start = Fn(() => { const b = born(), s = H.element(instanceIndex).w; pos.element(instanceIndex).assign(TSL.vec4(b.p, fract(s.mul(37.7)))); vel.element(instanceIndex).assign(TSL.vec4(b.n.mul(.03), life(s))); })().compute(count);
    this.step = Fn(() => {
      const p = pos.element(instanceIndex), v = vel.element(instanceIndex), s = H.element(instanceIndex).w, wisp = TIE.element(instanceIndex).z, dt = this.dt, age = p.w.add(dt.div(v.w).mul(mix(float(1), float(.45), smoke.scatter))).toVar(), P = p.xyz.toVar(), V = v.xyz.toVar(), t = smoke.clock;
      // three octaves of an ABC flow: curl fields with no sources or sinks, so puffs swirl in ribbons
      const flow = (q: Vec3, k: number, o: number) => { const x = q.mul(k).add(vec3(t.mul(.31 * o), t.mul(-.47), t.mul(.23))); return vec3(sin(x.z).add(cos(x.y).mul(.8)), sin(x.x).mul(.9).add(cos(x.z)), sin(x.y).mul(.8).add(cos(x.x).mul(.9))); }, F = flow(P, 2.3, 1).mul(.09).add(flow(P.zxy, 5.1, 1.7).mul(.05)).add(flow(P.yzx, 10.7, 2.3).mul(.022));
      const want = F.mul(smoke.energy.mul(.7).add(.3)).mul(smoke.scatter.mul(5).add(1)).add(vec3(0, mix(float(.035), float(.07), wisp), 0)).add(P.sub(vec3(0, .1, 0)).mul(smoke.scatter).mul(.38));
      V.addAssign(want.sub(V).mul(dt.mul(2.2).min(1))); P.addAssign(V.mul(dt)); If(age.greaterThan(1), () => { const b = born(); P.assign(b.p); V.assign(b.n.mul(.05).add(vec3(0, .03, 0))); age.assign(fract(age)); }); p.assign(TSL.vec4(P, age)); v.assign(TSL.vec4(V, life(s)));
    })().compute(count);
    // more puffs means smaller and fainter ones: finer smoke at every detail level, never brighter smoke
    const fine = 3500 / count, m = new SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending }), P = pos.toAttribute(), hv = H.toAttribute(), nv = TIE.toAttribute(), seed = hv.w, tile = vec2(fract(seed.mul(13)).greaterThan(.5).select(.5, 0), fract(seed.mul(29)).greaterThan(.5).select(.5, 0)), mote = fract(seed.mul(91)).greaterThan(1 - .14 * fine ** .55);
    m.positionNode = P.xyz; m.scaleNode = mote.select(float(.008), mix(float(.07), float(.24), fract(seed.mul(53))).mul(fine ** .3).mul(P.w.mul(.9).add(.5))).mul(smoke.scatter.mul(.5).add(1)); m.rotationNode = seed.mul(6.28).add(P.w.mul(seed.sub(.5)).mul(2.4));
    const soft = texture(maps.puff, uv().mul(.5).add(tile)).a, dot = smoothstep(.5, .1, uv().sub(.5).length()), fade = smoothstep(0, .12, P.w).mul(smoothstep(1, .45, P.w)), clear = smoothstep(.1, .3, P.xy.sub(vec2(-.06, .78)).length()).mul(.85).add(.15);
    m.colorNode = mix(mix(vec3(.78, .85, .88), vec3(.94, .96, .96), fract(seed.mul(7))), vec3(.72, .76, .78), smoothstep(.55, .95, fract(seed.mul(3)))).mul(smoke.tint).mul(mote.select(1.6, 1));      /* water steam: white vapor wisps, mist grey, bright droplet motes */      /* Igloo register: frost motes, glacier wisps, slate grey — no electric blue */ m.opacityNode = mote.select(dot.mul(.6), soft.mul(.0825 * fine ** .4)   /* .055 x1.5: same +50% fog density as the mascot shells */.mul(nv.z.mul(.75).add(.25))).mul(fade).mul(clear).mul(smoke.appear).mul(smoke.scatter.mul(.9).add(1));
    this.sprite = new Sprite(m); this.sprite.count = count; this.sprite.frustumCulled = false; this.sprite.renderOrder = 20; this.sk = sk;
  }
  private sk;
  update(r: WebGPURenderer, dt: number) { this.sk.bones.forEach((b, i) => this.mats[i]!.multiplyMatrices(b.matrixWorld, this.sk.boneInverses[i]!)); this.dt.value = Math.min(dt, .05); if (!this.began) { this.began = true; r.compute(this.start); } r.compute(this.step); }
  dispose() { this.sprite.material.dispose(); this.start.dispose(); this.step.dispose(); }
}
