import { Color, FrontSide, MeshBasicNodeMaterial, Vector3, type Node } from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Maps } from './assets';
const { abs, cameraPosition, cos, dot, exp, float, max, mix, normalGeometry, normalLocal, normalWorld, positionGeometry, positionLocal, positionWorld, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4, vertexColor } = TSL;
type V3 = Node<'vec3'>; type V4 = Node<'vec4'>; type F1 = Node<'float'>;
/** One set of controls for every smoke surface, the face and the particles. */
export const smoke = { energy: uniform(1), voice: uniform(0), scatter: uniform(0), appear: uniform(0), motion: uniform(1), tint: uniform(new Color(1, 1, 1)), push: uniform(new Vector3()), clock: uniform(0) };
export const CHEST = new Vector3(.02, .27, .12);
/** Fog density of the mascot: 1.5× the original build (+50%, user request 2026-12-24).
 *  Multiplies core + shell opacity (clamped) and widens the torn fog edge; the face stays solid ice. */
export const FOG_DENSITY = 1.5;

/** The curl map seen from three sides at once and mixed by where the surface faces, so there is no seam and no stretched side. */
export function curlAt(maps: Maps, p: V3, n: V3, scale: number, rise = 0): V4 {
  const w0 = abs(n).pow(vec3(4)), w = w0.div(w0.x.add(w0.y).add(w0.z)), q = p.mul(scale).add(vec3(0, smoke.clock.mul(-rise), 0)), s = (c: Node<'vec2'>) => texture(maps.curl, c);
  return s(q.zy).mul(w.x).add(s(q.xz.add(vec2(.37, .11))).mul(w.y)).add(s(q.xy.add(vec2(.13, .71))).mul(w.z)) as unknown as V4;
}
/** Light for soft ice fog: wrapped key from upper left, glacier rim left, faint aurora-violet rim right, frost thickening in the folds, chest glow with the voice. */
export function fogLight(paint: V3, n: V3, p: V3, fold: F1, density: F1): V3 {
  const v = cameraPosition.sub(positionWorld).normalize(), nv = dot(n, v).clamp(0, 1), key = dot(n, vec3(-.45, .62, .64).normalize()).mul(.5).add(.5), edge = float(1).sub(nv).pow(2.4), left = dot(n, vec3(-.85, .25, -.45).normalize()).clamp(0, 1), right = dot(n, vec3(.8, .1, -.6).normalize()).clamp(0, 1);
  const shade = mix(vec3(.30, .40, .50), vec3(1.00, 1.03, 1.04), smoothstep(.10, .95, key)), deep = mix(vec3(.52, .64, .74), vec3(1), fold);      // Igloo tonality: slate shadows, desaturated
  const d = p.sub(vec3(CHEST.x, CHEST.y, CHEST.z)).length(), core = exp(d.mul(d).mul(-9)), ripple = sin(d.mul(34).sub(smoke.clock.mul(9))).mul(.5).add(.5).pow(3).mul(exp(d.mul(-2.4)));
  const lit = paint.mul(shade).mul(deep).add(vec3(.50, .74, .88).mul(left).mul(.18).add(vec3(.58, .62, .84).mul(right).mul(.12)).mul(edge.add(.06))).add(paint.mul(edge).mul(.18));
  return lit.add(vec3(.45, .72, .88).mul(core.mul(.34).add(ripple.mul(.24))).mul(smoke.voice).mul(density.mul(.8).add(.4))).add(paint.mul(core).mul(.10)).mul(smoke.tint) as unknown as V3;
}
/** Slow swell of the surface, livelier at loose ends; everything lags behind when the body moves. */
function drift(loose: F1): V3 {
  const q = positionGeometry.mul(3.4), t = smoke.clock, s = vec3(sin(q.y.mul(1.3).add(t.mul(1.1))).add(sin(q.y.mul(2.9).sub(t.mul(1.7)).add(q.z.mul(2)))).mul(.5), sin(q.x.mul(1.7).add(q.z).add(t.mul(.9))).mul(.6), cos(q.x.mul(1.9).add(q.y.mul(1.4)).add(t.mul(1.3))));
  return s.mul(mix(float(.0035), float(.026), loose.mul(loose))).mul(smoke.energy).mul(smoke.motion).add(smoke.push.mul(loose.mul(loose))) as unknown as V3;
}
/** How much of a spot is there while the figure gathers or scatters. */
const present = (grain: F1, height: F1) => smoothstep(smoke.scatter.mul(1.5).sub(.3), smoke.scatter.mul(1.5).add(.02), grain).mul(smoothstep(float(1).sub(smoke.appear).mul(1.3).sub(.3), float(1).sub(smoke.appear).mul(1.3), grain.mul(.6).add(height.mul(.4))));

/** The solid heart of the figure: the baked paintings, carried along by the curl map. */
export function coreMaterial(maps: Maps) {
  const m = new MeshBasicNodeMaterial({ side: FrontSide, transparent: true, depthWrite: true }), loose = vertexColor().r, fold = vertexColor().g, calm = vertexColor().b, p = positionGeometry, n0 = normalGeometry, swell = sin(p.y.mul(7).add(smoke.clock.mul(1.6))).mul(.0035).add(smoke.voice.mul(exp(p.sub(vec3(CHEST.x, CHEST.y, 0)).length().pow(2).mul(-5))).mul(.030));
  m.positionNode = positionLocal.add(drift(loose)).add(normalLocal.mul(swell.mul(smoke.motion).sub(.006))).add(normalLocal.mul(smoke.scatter).mul(.05));
  const big = curlAt(maps, p, n0, .55, .012), pull = big.yz.sub(.5).mul(texture(maps.genie_color, uv()).a).mul(mix(float(.016), float(.004), calm)).mul(smoke.energy.mul(.35).add(.65)), fine = curlAt(maps, p.add(vec3(big.y.sub(.5), big.z.sub(.5), 0).mul(.10)), n0, 1.25, .030);
  const srcPaint = texture(maps.genie_color, uv().add(pull)).rgb.toVar(), density = fine.x, bump = vec3(fine.z.sub(.5), fine.y.sub(.5).negate(), 0).mul(mix(float(.50), float(.10), calm)), n = normalWorld.sub(bump).normalize();
  const lum = srcPaint.dot(vec3(.299, .587, .114)).toVar(), iceRamp = mix(mix(vec3(.30, .44, .56), vec3(.58, .72, .80), smoothstep(.05, .55, lum)), vec3(.92, .98, 1.0), smoothstep(.5, .95, lum)).toVar(), paint = mix(iceRamp, srcPaint.pow(vec3(1.18, 1.14, 1.10)).mul(vec3(1.0, 1.02, 1.04)), .32).toVar();   /* ice-elemental body: baked painting remapped to a glacier ramp by luminance, detail kept faint */
  const k = mix(mix(float(.80), float(1.14), density), float(1), calm.mul(.65)); m.colorNode = fogLight(paint.mul(k).add(vec3(.08, .16, .24).mul(density.pow(6)).mul(float(1).sub(calm)).mul(.30)) as unknown as V3, n as unknown as V3, p as unknown as V3, fold, density as unknown as F1);
  // the outline is torn by the curl map and fades into the loose fog, so there is no hard edge from any side
  const nv = dot(normalWorld, cameraPosition.sub(positionWorld).normalize()).clamp(0, 1), torn = nv.add(density.sub(.5).mul(.34)).add(calm.mul(.5));
  m.opacityNode = present(big.w.mul(.7).add(fine.x.mul(.3)) as unknown as F1, p.y.mul(.4).add(.5) as unknown as F1).mul(smoothstep(.02, .42, torn)).mul(FOG_DENSITY).min(1); m.alphaTest = .04; m.name = 'smoke-core'; return m;
}
/** One layer of loose fog around the heart. Seen edge-on the layers pile up into a soft outline, from every direction. */
export function shellMaterial(maps: Maps, layer: number, of: number) {
  const m = new MeshBasicNodeMaterial({ side: FrontSide, transparent: true, depthWrite: false }), h = layer / of, loose = vertexColor().r, fold = vertexColor().g, calm = vertexColor().b, p = positionGeometry, n0 = normalGeometry, t = smoke.clock;
  const reach = mix(float(.115), float(.195), loose)   /* burly: shells reach further, thickening shoulders/arms into a massive elemental frame */.mul(smoke.energy.mul(.35).add(.65)).add(smoke.voice.mul(.022)).add(smoke.scatter.mul(.34)), uneven = sin(p.x.mul(11).add(p.y.mul(7)).add(t.mul(.8))).mul(sin(p.z.mul(9).sub(p.y.mul(5)).add(t.mul(.6)))).mul(.35).add(.85);
  m.positionNode = positionLocal.add(drift(loose)).add(normalLocal.mul(reach.mul(uneven).mul(h ** 1.15))).add(vec3(0, reach.mul(h * h * .55), 0)).add(smoke.push.mul(h * .55));
  const big = curlAt(maps, p, n0, .62, .020), fine = curlAt(maps, p.add(vec3(big.y.sub(.5), big.z.sub(.5), 0).mul(.22 + .16 * h)), n0, 1.55 + .25 * h, .055 + .03 * h), body = fine.x.mul(.72).add(big.w.mul(.34)).add(loose.mul(.10));
  const v = cameraPosition.sub(positionWorld).normalize(), facing = dot(normalWorld, v).clamp(0, 1), strand = float(1).sub(abs(fine.x.mul(2).sub(1))).pow(2), cut = .20 + .42 * h, veil = smoothstep(cut, cut + .26, body.add(strand.mul(.12 + .10 * h))).mul(mix(float(1), float(.14), facing.pow(.9))).mul(smoothstep(0, .16, facing)), a = (1 - Math.pow(1 - .95, 1 / of)) * 1.9 * (1 - .45 * h);
  const srcPaint = texture(maps.genie_color, uv().add(big.yz.sub(.5).mul(.035).mul(texture(maps.genie_color, uv()).a)), float(1.6)).rgb.toVar(); m.colorNode = fogLight(mix(mix(mix(vec3(.38, .52, .64), vec3(.88, .95, .97), smoothstep(.1, .9, srcPaint.dot(vec3(.299, .587, .114)))), srcPaint.pow(vec3(1.24, 1.18, 1.12)), .35), vec3(.62, .74, .82), .12 + .20 * h).mul(strand.mul(.45).add(.85)) as unknown as V3, normalWorld as unknown as V3, p as unknown as V3, fold.mul(.6).add(.4) as unknown as F1, fine.x as unknown as F1);   /* shells: glacier ramp, mistier with height */
  m.opacityNode = veil.mul(a).mul(float(1).sub(calm)).mul(present(big.w.mul(.5).add(fine.x.mul(.5)) as unknown as F1, p.y.mul(.4).add(.5) as unknown as F1)).mul(FOG_DENSITY).min(1); m.name = `smoke-shell-${layer}`; return m;
}
void max; void vec4;
