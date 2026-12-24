import { RenderPipeline, type PerspectiveCamera, type Scene, type WebGPURenderer } from 'three/webgpu';
import { exp, float, floor, fract, mix, pass, screenUV, sin, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { film } from 'three/examples/jsm/tsl/display/FilmNode.js';
import { live } from '../state/live';
import { smoke } from './smoke';
/** Igloo transition uniforms: the opening resolve, the diagonal ice-crack cut between
 *  scenes, and scroll-velocity aberration. Driven from live.ts by updateFx every frame. */
export const fx = { intro: uniform(1), cut: uniform(-2), cutT: uniform(0), kick: uniform(0), time: uniform(0) };
/** Opening amount 1 -> 0 over 2.4 s from live.introAt (smoothstep-eased). */
export function introAmount(now = performance.now()) {
  if (!live.introAt) return 1;
  const t = (now - live.introAt) / 2400;
  if (t >= 1) return 0;
  if (t <= 0) return 1;
  return 1 - t * t * (3 - 2 * t);
}
/** Per-frame: advance the transition envelope (kick decays, cut follows the GSAP tween). */
export function updateFx(dt: number) {
  fx.time.value += dt;
  fx.intro.value = introAmount();
  live.kick *= Math.exp(-dt * 2.4);
  if (live.kick < .001) live.kick = 0;
  fx.kick.value = live.kick;
  fx.cut.value = live.cutLine;
  fx.cutT.value = live.cutT;
}
/** Bloom for the glow, vignette for depth, grain against banding in the dark gradients.
 *  Bloom strength follows smoke energy: .45 at rest, brighter as the smoke surges (smoke_energy > 1).
 *  Igloo transitions live here too: sampled with chromatic-aberration offsets, tech block
 *  displacement and frost, all strongest during the opening resolve and at the diagonal
 *  ice-crack cut that sweeps between scenes (abeto: "chromatic aberration + tech
 *  displacement + frost"). At rest every term is 0 and the frame passes through untouched. */
export function createPost(r: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, withBloom: boolean) {
  const p = new RenderPipeline(r), s = pass(scene, camera, { samples: withBloom ? 4 : 0 }), colour = s.getTextureNode();
  const uv = screenUV, centre = vec2(.5, .5), radial = uv.sub(centre).toVar();
  const diag = uv.y.add(uv.x.mul(.28)).toVar();                                                                                 // diagonal cut coordinate
  const band = exp(diag.sub(fx.cut).pow(2).mul(-26)).mul(smoothstep(float(-1.9), float(-1.2), fx.cut));                       // glow at the crack edge (cut -2 = inactive)
  const sheet = sin(fx.cutT.mul(3.14159)).clamp(0, 1).mul(smoothstep(float(-1.9), float(-1.0), fx.cut));                      // frost sheet while the cut is mid-sweep
  const passed = float(1).sub(smoothstep(fx.cut.sub(.02), fx.cut.add(.02), diag)).mul(sheet);                                 // ice already laid behind the cut
  const cell = floor(uv.mul(vec2(110, 62))).toVar(), step = floor(fx.time.mul(9));                                            // tech displacement cells, stepped in time
  const h1 = fract(sin(cell.x.mul(127.1).add(cell.y.mul(311.7)).add(step.mul(17.31))).mul(43758.5453)).toVar();
  const h2 = fract(sin(cell.x.mul(269.5).add(cell.y.mul(183.3)).add(step.mul(9.17))).mul(28001.8384)).toVar();
  const disp = vec2(h1.sub(.5), h2.sub(.5)).mul(fx.intro.mul(.028).add(band.mul(.035)).add(fx.kick.mul(.006)));
  const grid = vec2(96, 54), pixUv = floor(uv.mul(grid)).add(.5).div(grid);                                                   // opening starts as resolved tech blocks
  const baseUv = mix(uv.add(disp), pixUv.add(disp), fx.intro.mul(.65)).toVar();
  const ca = fx.intro.mul(.016).add(band.mul(.022)).add(fx.kick.mul(.009)), dOff = vec2(.27, .96).mul(band.mul(.012));         // RGB fringes: radial + along the crack normal
  const rgb0 = vec3(colour.sample(baseUv.add(radial.mul(ca.mul(1.6))).add(dOff)).r, colour.sample(baseUv).g, colour.sample(baseUv.sub(radial.mul(ca.mul(1.6))).sub(dOff)).b);
  const fn = sin(uv.x.mul(46).add(fx.time.mul(.7))).mul(sin(uv.y.mul(39).sub(fx.time.mul(.5)))).mul(.5).add(.5);              // frost crystals crawling inward
  const frostAmt = fx.intro.mul(.5).add(passed.mul(.55)).add(band.mul(.3)).mul(smoothstep(float(.18), float(.85), radial.length()).mul(.65).add(.35)).mul(fn.mul(.6).add(.55)).clamp(0, .85);
  const fxCol = vec4(mix(rgb0, vec3(.79, .85, .88), frostAmt), 1);
  const lit = withBloom ? fxCol.add(bloom(fxCol, smoke.energy.mul(.24).add(.15) as never, .55, .80)) : fxCol;   // Igloo: higher threshold, tighter radius — frost glow, not neon bloom
  const d = screenUV.sub(.5).mul(vec2(1, .92)).length(), shade = float(1).sub(smoothstep(.34, .95, d).mul(.68)); p.outputNode = film(vec4(lit.rgb.mul(shade), 1), float(.12)); return p;
}
