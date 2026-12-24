import { Color, DoubleSide, MeshBasicNodeMaterial, Vector2, type Node } from 'three/webgpu';
import * as TSL from 'three/tsl';
import { IGLOO_EYE, IGLOO_SKIN } from '../core/igloo';
import { MASCOT_EYE } from '../core/mascotFace';
import type { Maps } from './assets';
import { curlAt, fogLight, smoke } from './smoke';
const { Fn, If, abs, cameraPosition, dot, float, max, mix, normalGeometry, normalWorld, positionGeometry, positionLocal, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3, vec4, vertexColor } = TSL;
export const face = { gaze: uniform(new Vector2()), pupil: uniform(1), blush: uniform(.25), glow: uniform(1), open: uniform(0), teeth: uniform(1), lid: uniform(0) };
const PX = 2.5 / 1568, HEAD = [(536 - 560) * PX, (784 - 372) * PX, -4 * PX] as const;      // one sheet pixel, and the head bone at rest (build_model.py)
/** Skin, lids, lips, eyeballs, teeth and tongue share one mesh; COLOR_0.r says which piece a vertex belongs to.
 *  Beauty rebuild (docs/IGLOO_REVERSE_ENGINEERING.md): the painted texture is remapped to porcelain Igloo skin,
 *  the nose is contoured in-shader, and the tall eyeball caps are masked to a human almond with a glacial
 *  iris, limbal ring, lash line and catchlights. Colours come from core/igloo.ts. */
export function faceMaterial(maps: Maps) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: true, side: DoubleSide }), srgb = (h: string) => { const c = new Color(h); return vec3(c.r, c.g, c.b); };
  const paint = Fn(() => {
    const part = vertexColor().r.mul(16), fade = vertexColor().g, crease = vertexColor().b, d = positionLocal.xy.sub(uv(1)).div(PX).toVar(), rgb = vec3(0).toVar(), a = float(1).toVar(), rest = positionGeometry.add(vec3(...HEAD)), v = cameraPosition.sub(positionWorld).normalize(), n = normalWorld.normalize(), u = uv().x, w = uv().y;
    const skin = texture(maps.genie_face, uv()).rgb, big = curlAt(maps, rest as never, normalGeometry as never, .55, .012), mist = curlAt(maps, rest.add(vec3(big.y.sub(.5), big.z.sub(.5), 0).mul(.10)) as never, normalGeometry as never, 1.25, .030);
    If(part.lessThan(1.5), () => {                                                                     // skin: porcelain remap of the painting, nose contoured, lips tinted at their rings
      const k = mix(mix(float(.80), float(1.26), mist.x), mix(float(.97), float(1.05), mist.x), smoothstep(0, .6, fade)), nn = n.sub(vec3(mist.z.sub(.5), mist.y.sub(.5).negate(), 0).mul(.10)).normalize(), p = positionLocal.xy.div(PX),
        lum = skin.dot(vec3(.299, .587, .114)).toVar(),
        porcelain = mix(mix(srgb(IGLOO_SKIN.shadow), srgb(IGLOO_SKIN.mid), smoothstep(.02, .55, lum)), srgb(IGLOO_SKIN.porcelain), smoothstep(.5, .92, lum)).toVar();
      const base = mix(porcelain, skin.pow(vec3(1.18, 1.10, 1.03)).mul(vec3(1.02, .99, .95)), .30).toVar(),
        around = (cx: number, cy: number, sx: number, sy: number) => smoothstep(1, .25, p.sub(vec2(cx, cy)).mul(vec2(sx, sy)).length()),
        bridge = around(4, 74, .16, .035).mul(smoothstep(54, 64, p.y)).mul(smoothstep(98, 86, p.y)),
        tip = around(4, 64, .10, .16),
        nostril = max(around(-7, 57, .22, .38), around(15, 57, .22, .38)),
        noseSide = smoothstep(5, 9, abs(p.x.sub(4))).mul(smoothstep(15, 11, abs(p.x.sub(4)))).mul(smoothstep(54, 62, p.y)).mul(smoothstep(84, 72, p.y)),
        cheekbone = max(around(-58, 65, .035, .10), around(66, 65, .035, .10)),
        underCheek = max(around(-56, 47, .05, .13), around(64, 47, .05, .13)),
        blushZone = max(around(-44, 51, .045, .075), around(52, 51, .045, .075)),
        upperLip = max(around(-9, 36, .10, .22), around(19, 36, .10, .22)),
        lowerLip = around(5, 21, .055, .13),
        socket = max(around(-39, 100, .035, .09), around(47, 100, .035, .09));
      base.assign(mix(base, srgb(IGLOO_SKIN.porcelain), bridge.mul(.35).add(tip.mul(.45)).add(cheekbone.mul(.28))));
      base.assign(mix(base, srgb(IGLOO_SKIN.shadow), nostril.mul(.55).add(noseSide.mul(.22)).add(underCheek.mul(.16)).add(socket.mul(.15))));
      base.assign(mix(base, srgb(IGLOO_SKIN.blush), blushZone.mul(face.blush).mul(.34)));
      base.assign(mix(base, srgb(IGLOO_SKIN.lipDeep), upperLip.mul(.42)));
      base.assign(mix(base, srgb(IGLOO_SKIN.lipLight), lowerLip.mul(.38)));
      base.assign(mix(base, srgb(IGLOO_SKIN.lip), max(upperLip, lowerLip).mul(.30)));
      rgb.assign(fogLight(base.pow(vec3(1.16, 1.09, 1.03)).mul(k), nn as never, rest as never, crease.mul(.18).add(.82) as never, mist.x as never)); a.assign(smoothstep(0, .55, fade));
    }).ElseIf(part.lessThan(2.5), () => { rgb.assign(mix(srgb('#2b1a1e'), srgb('#5c343c'), smoothstep(.85, .1, w).mul(smoothstep(1, .2, abs(u)))).mul(mix(float(.7), float(1.15), face.open)).add(vec3(.20, .10, .10).mul(smoothstep(.45, .95, w)).mul(face.open))); })      // mouth cavity: warm deep mauve, lit from within as it opens
      .ElseIf(part.lessThan(3.5), () => { teeth(1); })
      .ElseIf(part.lessThan(4.5), () => { const wet = dot(n, v.add(vec3(-.3, .8, .4)).normalize()).clamp(0, 1).pow(26); rgb.assign(mix(srgb('#8f4f5c'), srgb('#b5767e'), smoothstep(.95, .12, w)).mul(smoothstep(0, .28, abs(u)).mul(.18).add(.82)).mul(mix(float(.6), float(1), face.open)).add(vec3(.5, .38, .34).mul(wet).mul(.4))); })      // tongue: muted rose, wet sheen
      .ElseIf(part.lessThan(5.5), () => { const wet = dot(n, v.add(vec3(-.3, .8, .4)).normalize()).clamp(0, 1).pow(30); rgb.assign(mix(srgb(IGLOO_SKIN.lipDeep), srgb(IGLOO_SKIN.lip), smoothstep(.2, .9, w)).mul(smoothstep(0, .3, abs(u.sub(.47))).mul(.15).add(.85)).mul(smoke.tint).add(vec3(.45, .36, .32).mul(wet).mul(.35))); })      // lip edges: rose with a gloss highlight, deeper at the rim
      .ElseIf(part.lessThan(6.5), () => {                                                              // eye: human almond, glacial iris, limbal ring, lashes (core/mascotFace + core/igloo)
        const centreX = float((529.5 * 1045 / 1024 - 536) * PX), inwardSign = uv(1).x.sub(centreX).sign(), inward = uv(1).x.sub(centreX).sign().mul(-2.6), look = face.gaze.mul(vec2(MASCOT_EYE.lookX, MASCOT_EYE.lookY)).add(vec2(inward, -1.2)), tilt = v.xy.sub(n.xy).mul(1.6), c = d.sub(look).toVar(), e = c.mul(vec2(1.02, .98)).toVar(), r = e.length(), R = MASCOT_EYE.irisR, iris = smoothstep(R + .5, R - .4, r), pr = face.pupil.mul(MASCOT_EYE.pupilR), q = e.add(tilt).length(), pupil = smoothstep(pr.add(.5), pr.sub(.4), q);
        const almond = vec2(d.x.div(23.5), d.y.sub(1).div(10.8)).toVar(), ar = almond.length(), visible = smoothstep(1.14, .90, ar), innerness = almond.x.mul(inwardSign);
        const ang = e.y.atan(e.x), fibre = ang.mul(41).sin().mul(ang.mul(27).add(1.7).sin()).mul(.5).add(.5), t = r.div(R);
        const sclera = mix(srgb(IGLOO_EYE.scleraCorner), srgb(IGLOO_EYE.sclera), smoothstep(1.05, .3, ar)).mul(mix(float(1), float(.86), smoothstep(.55, .98, innerness))).toVar();
        const irisCol = mix(srgb(IGLOO_EYE.centre), srgb(IGLOO_EYE.mid), smoothstep(.12, .78, t)).mul(fibre.mul(.16).add(.92)).toVar();
        irisCol.assign(mix(irisCol, srgb(IGLOO_EYE.collarette), smoothstep(.20, .02, abs(t.sub(.42))).mul(.55)));
        irisCol.assign(mix(irisCol, srgb(IGLOO_EYE.limbal), smoothstep(.80, 1, t).mul(.92)));
        irisCol.assign(mix(irisCol, srgb('#7fa3bc'), smoothstep(.55, .95, e.y.negate().div(R)).mul(.18)));      // cool bounce from below
        const eye = mix(sclera, irisCol, iris).toVar(); eye.assign(mix(eye, srgb('#05070a'), pupil));
        eye.assign(mix(eye, eye.mul(.58), smoothstep(.30, .95, almond.y).mul(.55).mul(visible)));               // soft upper-lid shade over the top of the eye
        eye.assign(mix(eye, srgb(IGLOO_EYE.lash), smoothstep(.68, .96, almond.y).mul(smoothstep(1.18, .82, ar)).mul(.88)));   // upper lash line / liner
        eye.assign(mix(eye, srgb(IGLOO_EYE.lash), smoothstep(.72, 1.02, innerness.negate()).mul(smoothstep(.12, .55, almond.y)).mul(smoothstep(1.30, .95, ar)).mul(.65)));   // liner flick at the outer corner
        eye.assign(mix(eye, srgb('#e6d2c8'), smoothstep(.68, .97, almond.y.negate()).mul(smoothstep(1.12, .82, ar)).mul(.45)));   // pale lower waterline
        const lidSkin = mix(srgb(IGLOO_SKIN.mid).mul(.88), srgb(IGLOO_SKIN.shadow), smoothstep(.2, 1.1, ar)).mul(mix(float(.75), float(1), smoothstep(.4, -.4, almond.y)));
        rgb.assign(mix(lidSkin, eye, visible));
        rgb.mulAssign(mix(vec3(1), vec3(.66, .72, .78), smoothstep(.62, .95, ar).mul(.35)));                    // socket shadow at the corners
        const lamp = smoothstep(2.7, 1.2, c.mul(vec2(1, .86)).sub(vec2(-3.4, 3.6)).length()).mul(iris), small = smoothstep(1.3, .7, c.sub(vec2(3.8, -2.6)).length()).mul(.5).mul(iris);
        rgb.addAssign(vec3(.98, .99, 1).mul(max(lamp, small).mul(1.25)).mul(face.glow).add(vec3(.45, .62, .72).mul(smoothstep(.9, .7, t).mul(smoothstep(.2, -.8, e.y.div(R))).mul(iris).mul(.12))));
        rgb.mulAssign(mix(vec3(1), smoke.tint, .25));
      }).ElseIf(part.lessThan(7.5), () => { rgb.assign(mix(srgb(IGLOO_SKIN.mid).mul(.82), srgb('#2a1e1c'), .42).mul(smoke.tint)); })      // lid edges: skin over a dark lash rim
      .Else(() => { teeth(.8); });
    function teeth(k: number) { const gap = smoothstep(.0, .07, abs(u.mul(5.5).add(.5).fract().sub(.5))).mul(.10).add(.90), round = smoothstep(1.02, .25, abs(u)), root = k === 1 ? smoothstep(-.1, .7, w) : smoothstep(1.05, .4, w); rgb.assign(mix(srgb(IGLOO_SKIN.teethRoot), srgb(IGLOO_SKIN.teeth), root.mul(round)).mul(gap).mul(k).mul(mix(float(.55), float(1), smoothstep(.02, .18, face.open))).add(vec3(.10, .07, .06).mul(smoothstep(.2, .02, abs(w.sub(.55)))).mul(round))); }
    return vec4(rgb, a.mul(smoothstep(.42, .08, smoke.scatter)).mul(smoothstep(.75, 1, smoke.appear)));
  })().toVar(); m.colorNode = paint.rgb; m.opacityNode = paint.a; m.alphaTest = .02; m.name = 'face'; return m;
}
export type { Node };
