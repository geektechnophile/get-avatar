import { Color, DoubleSide, MeshBasicNodeMaterial, Vector2, type Node } from 'three/webgpu';
import * as TSL from 'three/tsl';
import { MASCOT_EYE } from '../core/mascotFace';
import type { Maps } from './assets';
import { curlAt, fogLight, smoke } from './smoke';
const { Fn, If, abs, cameraPosition, dot, float, max, mix, normalGeometry, normalWorld, positionGeometry, positionLocal, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3, vec4, vertexColor } = TSL;
export const face = { gaze: uniform(new Vector2()), pupil: uniform(1), blush: uniform(.25), glow: uniform(1), open: uniform(0), teeth: uniform(1), lid: uniform(0) };
const PX = 2.5 / 1568, HEAD = [(536 - 560) * PX, (784 - 372) * PX, -4 * PX] as const;      // one sheet pixel, and the head bone at rest (build_model.py)
/** Skin, lids, lips, eyeballs, teeth and tongue share one mesh; COLOR_0.r says which piece a vertex belongs to. */
export function faceMaterial(maps: Maps) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: true, side: DoubleSide }), srgb = (h: string) => { const c = new Color(h); return vec3(c.r, c.g, c.b); };
  const paint = Fn(() => {
    const part = vertexColor().r.mul(16), fade = vertexColor().g, crease = vertexColor().b, d = positionLocal.xy.sub(uv(1)).div(PX).toVar(), rgb = vec3(0).toVar(), a = float(1).toVar(), rest = positionGeometry.add(vec3(...HEAD)), v = cameraPosition.sub(positionWorld).normalize(), n = normalWorld.normalize(), u = uv().x, w = uv().y;
    const skin = texture(maps.genie_face, uv()).rgb, big = curlAt(maps, rest as never, normalGeometry as never, .55, .012), mist = curlAt(maps, rest.add(vec3(big.y.sub(.5), big.z.sub(.5), 0).mul(.10)) as never, normalGeometry as never, 1.25, .030);
    If(part.lessThan(1.5), () => {                                                                     // skin: the master's own face, softly alive
      const k = mix(mix(float(.74), float(1.30), mist.x), mix(float(.95), float(1.06), mist.x), smoothstep(0, .6, fade)), nn = n.sub(vec3(mist.z.sub(.5), mist.y.sub(.5).negate(), 0).mul(.10)).normalize(), p = positionLocal.xy.div(PX), cheek = max(smoothstep(27, 4, p.sub(vec2(-64, 68)).mul(vec2(.9, 1.2)).length()), smoothstep(27, 4, p.sub(vec2(76, 70)).mul(vec2(.9, 1.2)).length()));
      const base = mix(skin.pow(vec3(1.42, 1.26, 1.06)).mul(k), srgb('#ff86d8'), cheek.mul(face.blush).mul(.20)); rgb.assign(fogLight(base as never, nn as never, rest as never, crease.mul(.22).add(.78) as never, mist.x as never)); a.assign(smoothstep(0, .55, fade));
    }).ElseIf(part.lessThan(2.5), () => { rgb.assign(mix(srgb('#0a0f38'), srgb('#33257e'), smoothstep(.85, .1, w).mul(smoothstep(1, .2, abs(u)))).mul(mix(float(.7), float(1.15), face.open)).add(vec3(.16, .09, .34).mul(smoothstep(.45, .95, w)).mul(face.open))); })      // mouth cavity: deep navy to violet, lit from within as it opens
      .ElseIf(part.lessThan(3.5), () => { teeth(1); })
      .ElseIf(part.lessThan(4.5), () => { const wet = dot(n, v.add(vec3(-.3, .8, .4)).normalize()).clamp(0, 1).pow(26); rgb.assign(mix(srgb('#3c2b86'), srgb('#c98be0'), smoothstep(.95, .12, w)).mul(smoothstep(0, .28, abs(u)).mul(.2).add(.8)).mul(mix(float(.55), float(1), face.open)).add(vec3(.5, .6, .8).mul(wet).mul(.45))); })
      .ElseIf(part.lessThan(5.5), () => { rgb.assign(mix(skin.mul(vec3(.42, .46, .72)), srgb('#1c2a86'), .35).mul(smoke.tint)); })
      .ElseIf(part.lessThan(6.5), () => {                                                              // eye: the mascot's tall luminous oval (core/mascotFace)
        const inward = uv(1).x.sub(float((529.5 * 1045 / 1024 - 536) * PX)).sign().mul(-2.6), look = face.gaze.mul(vec2(MASCOT_EYE.lookX, MASCOT_EYE.lookY)).add(vec2(inward, -2)), tilt = v.xy.sub(n.xy).mul(1.6), c = d.sub(look).toVar(), e = c.mul(vec2(1.06, .92)).toVar(), r = e.length(), R = MASCOT_EYE.irisR, iris = smoothstep(R + .55, R - .45, r), pr = face.pupil.mul(MASCOT_EYE.pupilR), q = e.add(tilt).length(), pupil = smoothstep(pr.add(.7), pr.sub(.6), q);
        const round = d.div(39).length(), white = mix(srgb('#ffffff'), srgb('#a8dcff'), smoothstep(.3, .95, round)).toVar(), ang = e.y.atan(e.x), fibre = ang.mul(37).sin().mul(ang.mul(23).add(1.7).sin()).mul(.5).add(.5), t = r.div(R);
        const bowl = mix(srgb('#0a4fc4'), srgb('#26c4ff'), smoothstep(.75, -1, e.y.div(R))).mul(fibre.mul(.22).add(.86)).add(srgb('#8ff4ff').mul(smoothstep(.55, 1, e.add(vec2(-3.5, 6)).length().div(R).oneMinus().add(.35))).mul(.55)).mul(face.glow);      // light gathers opposite the lamp
        const eye = mix(bowl, srgb('#06257c'), smoothstep(.72, 1.0, t).mul(.9)).toVar(); eye.assign(mix(eye, srgb('#1b7fd6'), smoothstep(.16, .02, abs(q.div(pr).sub(1.12))).mul(.5))); eye.assign(mix(eye, srgb('#01041c'), pupil)); rgb.assign(mix(white, eye, iris));
        // shadow of the upper lid and lashes, then the wet reflections on top of it. Kept light at rest so the tall iris reads; the lid geometry still closes the eye.
        const shade = smoothstep(mix(float(10), float(-12), face.lid), mix(float(30), float(12), face.lid), d.y); rgb.mulAssign(mix(vec3(1), vec3(.42, .52, .86), shade.mul(.62))); rgb.mulAssign(mix(vec3(1), vec3(.68, .78, .97), smoothstep(.62, .95, round)));
        const lamp = smoothstep(5.6, 4.2, c.mul(vec2(1, .86)).sub(vec2(-6, 7.5)).length()), small = smoothstep(2.3, 1.4, c.sub(vec2(6.5, 4)).length()).mul(.9), rimlight = smoothstep(1.6, .2, abs(r.sub(R * .80))).mul(smoothstep(.2, -.9, e.y.div(R))).mul(iris).mul(.28); rgb.addAssign(vec3(.95, 1, 1).mul(max(lamp, small).mul(1.3)).add(vec3(.25, .75, 1).mul(rimlight))); rgb.mulAssign(mix(vec3(1), smoke.tint, .4));
      }).ElseIf(part.lessThan(7.5), () => { rgb.assign(mix(skin.mul(.42), srgb('#142072'), .55)); })      // lid edges
      .Else(() => { teeth(.8); });
    function teeth(k: number) { const gap = smoothstep(.0, .07, abs(u.mul(5.5).add(.5).fract().sub(.5))).mul(.10).add(.90), round = smoothstep(1.02, .25, abs(u)), root = k === 1 ? smoothstep(-.1, .7, w) : smoothstep(1.05, .4, w); rgb.assign(mix(srgb('#8fb0e8'), srgb('#f8feff'), root.mul(round)).mul(gap).mul(k).mul(mix(float(.55), float(1), smoothstep(.02, .18, face.open))).add(vec3(.12).mul(smoothstep(.2, .02, abs(w.sub(.55)))).mul(round))); }
    return vec4(rgb, a.mul(smoothstep(.42, .08, smoke.scatter)).mul(smoothstep(.75, 1, smoke.appear)));
  })().toVar(); m.colorNode = paint.rgb; m.opacityNode = paint.a; m.alphaTest = .02; m.name = 'face'; return m;
}
export type { Node };
