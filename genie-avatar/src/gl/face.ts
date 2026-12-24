import { Color, DoubleSide, MeshBasicNodeMaterial, Vector2, type Node } from 'three/webgpu';
import * as TSL from 'three/tsl';
import { STEAM_EYE, STEAM_SKIN } from '../core/igloo';
import { MASCOT_EYE } from '../core/mascotFace';
import type { Maps } from './assets';
import { curlAt, fogLight, smoke } from './smoke';
const { Fn, If, abs, cameraPosition, dot, float, fract, floor, max, mix, normalGeometry, normalWorld, positionGeometry, positionLocal, positionWorld, smoothstep, texture, uniform, uv, vec2, vec3, vec4, vertexColor } = TSL;
export const face = { gaze: uniform(new Vector2()), pupil: uniform(1), blush: uniform(.25), glow: uniform(1), open: uniform(0), teeth: uniform(1), lid: uniform(0) };
const PX = 2.5 / 1568, HEAD = [(536 - 560) * PX, (784 - 372) * PX, -4 * PX] as const;      // one sheet pixel, and the head bone at rest (build_model.py)
/** Steam face (master sheet blocks 16-21, Igloo tonality): water-steam vapor skin with droplet
 *  glints, a condensed crystal-ridge nose, shard-cluster eyes with glowing cores, steam-rimed shard teeth.
 *  Colours come from core/igloo.ts; sizes from core/mascotFace.ts. No human skin anywhere. */
export function faceMaterial(maps: Maps) {
  const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: true, side: DoubleSide }), srgb = (h: string) => { const c = new Color(h); return vec3(c.r, c.g, c.b); };
  const paint = Fn(() => {
    const part = vertexColor().r.mul(16), fade = vertexColor().g, crease = vertexColor().b, d = positionLocal.xy.sub(uv(1)).div(PX).toVar(), rgb = vec3(0).toVar(), a = float(1).toVar(), rest = positionGeometry.add(vec3(...HEAD)), v = cameraPosition.sub(positionWorld).normalize(), n = normalWorld.normalize(), u = uv().x, w = uv().y;
    const skin = texture(maps.genie_face, uv()).rgb, big = curlAt(maps, rest as never, normalGeometry as never, .55, .012), mist = curlAt(maps, rest.add(vec3(big.y.sub(.5), big.z.sub(.5), 0).mul(.10)) as never, normalGeometry as never, 1.25, .030);
    If(part.lessThan(1.5), () => {                                                                     // ice skin: steam ramp, droplet glints, condensed crystal nose ridge
      const k = mix(mix(float(.82), float(1.24), mist.x), mix(float(.97), float(1.05), mist.x), smoothstep(0, .6, fade)), nn = n.sub(vec3(mist.z.sub(.5), mist.y.sub(.5).negate(), 0).mul(.10)).normalize(), p = positionLocal.xy.div(PX),
        lum = skin.dot(vec3(.299, .587, .114)).toVar(),
        ramp = mix(mix(srgb(STEAM_SKIN.shadow), srgb(STEAM_SKIN.mist), smoothstep(.04, .55, lum)), srgb(STEAM_SKIN.core), smoothstep(.5, .92, lum)).toVar();
      const base = mix(ramp, skin.pow(vec3(1.14, 1.10, 1.06)).mul(vec3(1.02, 1.01, 1.0)), .22).toVar(),
        around = (cx: number, cy: number, sx: number, sy: number) => smoothstep(1, .25, p.sub(vec2(cx, cy)).mul(vec2(sx, sy)).length()),
        seg = fract(floor(p.y.div(7)).mul(12.9898).sin().mul(43758.5453)),
        ridge = around(4, 74, .17, .033).mul(smoothstep(52, 62, p.y)).mul(smoothstep(100, 88, p.y)).mul(seg.mul(.45).add(.55)),
        tip = around(4, 63, .11, .17),
        nostril = max(around(-7, 57, .22, .38), around(15, 57, .22, .38)),
        cheekFacet = max(around(-58, 65, .035, .10), around(66, 65, .035, .10)),
        socket = max(around(-39, 100, .035, .09), around(47, 100, .035, .09));
      base.assign(mix(base, srgb(STEAM_SKIN.core), ridge.mul(.42).add(tip.mul(.34)).add(cheekFacet.mul(.22))));
      base.assign(mix(base, srgb(STEAM_SKIN.abyss), nostril.mul(.58).add(socket.mul(.20))));
      base.addAssign(srgb('#ffffff').mul(smoothstep(.93, .995, mist.y).mul(smoothstep(.35, .9, lum)).mul(.16)));            // condensation droplet glints in the steam
      base.addAssign(vec3(.78, .84, .86).mul(float(1).sub(dot(nn, v).clamp(0, 1)).pow(3)).mul(.26));                          // steam rim light, bright at grazing angles
      rgb.assign(fogLight(base.pow(vec3(1.14, 1.08, 1.02)).mul(k), nn as never, rest as never, crease.mul(.16).add(.84) as never, mist.x as never)); a.assign(smoothstep(0, .55, fade));
    }).ElseIf(part.lessThan(2.5), () => { rgb.assign(mix(srgb(STEAM_SKIN.abyss), srgb('#2c5a73'), smoothstep(.85, .1, w).mul(smoothstep(1, .2, abs(u)))).mul(mix(float(.7), float(1.2), face.open)).add(vec3(.30, .55, .68).mul(smoothstep(.45, .95, w)).mul(face.open))); })      // mouth cavity: deep vapor, lit as it opens
      .ElseIf(part.lessThan(3.5), () => { teeth(1); })
      .ElseIf(part.lessThan(4.5), () => { const wet = dot(n, v.add(vec3(-.3, .8, .4)).normalize()).clamp(0, 1).pow(26); rgb.assign(mix(srgb(STEAM_SKIN.shadow), srgb(STEAM_SKIN.mist), smoothstep(.95, .12, w)).mul(smoothstep(0, .28, abs(u)).mul(.15).add(.85)).mul(mix(float(.6), float(1), face.open)).add(vec3(.65, .85, .95).mul(wet).mul(.5))); })      // steam tongue: glossy condensed vapor
      .ElseIf(part.lessThan(5.5), () => { const wet = dot(n, v.add(vec3(-.3, .8, .4)).normalize()).clamp(0, 1).pow(30); rgb.assign(mix(srgb(STEAM_SKIN.mist), srgb(STEAM_SKIN.core), smoothstep(.2, .9, w)).mul(smoothstep(0, .3, abs(u.sub(.47))).mul(.12).add(.88)).mul(smoke.tint).add(vec3(.7, .9, 1).mul(wet).mul(.4))); })      // lip edges: white steam rime
      .ElseIf(part.lessThan(6.5), () => {                                                              // eye: condensed crystal cluster in steam, glowing core (spec block 17)
        const inward = uv(1).x.sub(float((529.5 * 1045 / 1024 - 536) * PX)).sign().mul(-2.6), look = face.gaze.mul(vec2(MASCOT_EYE.lookX, MASCOT_EYE.lookY)).add(vec2(inward, -1.5)), tilt = v.xy.sub(n.xy).mul(1.4), c = d.sub(look).toVar(), e = c.mul(vec2(1.04, .94)).toVar(), r = e.length(), R = MASCOT_EYE.irisR, t = r.div(R);
        const ang = e.y.atan(e.x), shard = floor(ang.add(3.14159).div(.69813)), hsh = fract(shard.mul(12.9898).sin().mul(43758.5453)), band = floor(t.mul(3)).mul(.5).fract().mul(.16).add(.92);
        const facet = mix(srgb(STEAM_EYE.facetLo), srgb(STEAM_EYE.facetHi), hsh).mul(band).toVar();
        facet.assign(mix(facet, srgb(STEAM_EYE.backing), smoothstep(.55, 1.02, t).mul(.75)));                                        // shards sink into deep glacier at the rim
        facet.assign(mix(facet, srgb(STEAM_EYE.rim), smoothstep(.84, 1, t).mul(.55)));                                            // frost rim of the cluster
        const cr = face.pupil.mul(MASCOT_EYE.pupilR), q = e.add(tilt).length(), coreGlow = smoothstep(cr.mul(1.7), cr.mul(.25), q);
        const eye = mix(facet, srgb(STEAM_EYE.core), coreGlow).toVar();
        eye.addAssign(srgb(STEAM_EYE.core).mul(coreGlow).mul(face.glow).mul(.85));                                                // luminous gaze core (voice lifts it via glow)
        eye.assign(mix(eye, eye.mul(.55), smoothstep(mix(float(14), float(-10), face.lid), mix(float(34), float(14), face.lid), d.y).mul(.5)));   // upper-lid ice shadow
        rgb.assign(eye);
        const lamp = smoothstep(4.6, 3.2, c.mul(vec2(1, .86)).sub(vec2(-5.5, 6.5)).length()), small = smoothstep(1.9, 1.1, c.sub(vec2(5.5, -4)).length()).mul(.8);
        rgb.addAssign(vec3(1, 1, 1).mul(max(lamp.mul(.8), small.mul(.9)).mul(smoothstep(R + 1, R - 2, r))));                      // window glints on the crystals
        rgb.mulAssign(mix(vec3(1), smoke.tint, .3));
      }).ElseIf(part.lessThan(7.5), () => { rgb.assign(mix(srgb(STEAM_SKIN.mist).mul(.85), srgb(STEAM_SKIN.shadow), .38).mul(smoke.tint)); })      // lid edges: steam-condensed ice over a mist rim
      .Else(() => { teeth(.8); });
    function teeth(k: number) { const cell = u.mul(6).add(.5), gap = smoothstep(.0, .09, abs(cell.fract().sub(.5))).mul(.22).add(.78), facetAlt = floor(cell).mul(12.9898).sin().mul(.12).add(.94), round = smoothstep(1.02, .25, abs(u)), root = k === 1 ? smoothstep(-.1, .7, w) : smoothstep(1.05, .4, w); rgb.assign(mix(srgb('#a8bfc6'), srgb(STEAM_SKIN.shardTip), root.mul(round)).mul(gap).mul(facetAlt).mul(k).mul(mix(float(.6), float(1.05), smoothstep(.02, .18, face.open))).add(vec3(.35, .48, .55).mul(smoothstep(.2, .02, abs(w.sub(.55)))).mul(round))); }      // shard teeth: pointed translucent ice, faceted alternation
    return vec4(rgb, a.mul(smoothstep(.42, .08, smoke.scatter)).mul(smoothstep(.75, 1, smoke.appear)));
  })().toVar(); m.colorNode = paint.rgb; m.opacityNode = paint.a; m.alphaTest = .02; m.name = 'face'; return m;
}
export type { Node };
