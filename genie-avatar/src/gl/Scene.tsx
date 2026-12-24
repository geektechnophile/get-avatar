'use client';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei/core/Gltf';
import { use, useEffect, useMemo, useState } from 'react';
import { AdditiveBlending, DoubleSide, MeshBasicNodeMaterial, PlaneGeometry, SkinnedMesh, Vector3, type Mesh, type PerspectiveCamera, type Scene as Scene3, type WebGPURenderer } from 'three/webgpu';
import { float, mix, screenUV, sin, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { AvatarController } from '../core/controller';
import { MOTION } from '../core/settings';
import { clampZoom, isHomeView, turntableStep } from '../core/view360';
import { live } from '../state/live';
import { useUI } from '../state/ui';
import { loadMaps, MODEL } from './assets';
import { faceMaterial } from './face';
import { Puffs } from './particles';
import { createPost } from './post';
import { BUDGET } from './renderer';
import { GenieRig } from './rig';
import { coreMaterial, shellMaterial, smoke } from './smoke';
const glow = { at: uniform(vec2(.5, .5) as never), force: uniform(1) } as unknown as { at: { value: { set(x: number, y: number): void } }; force: { value: number } }, side = uniform(0);

const MID: Record<string, string> = { RightArm: 'RightLowerArm', LeftArm: 'LeftLowerArm' }, V = new Vector3(), W = new Vector3();
export function Genie({ ctl }: { ctl: AvatarController }) {
  const gl = useThree(s => s.gl) as unknown as WebGPURenderer, camera = useThree(s => s.camera), scene = useThree(s => s.scene) as unknown as Scene3, maps = use(loadMaps(gl)), gltf = useGLTF(MODEL, false, true), tier = useUI(s => s.tier), [puffs, setPuffs] = useState<Puffs | null>(null);
  const { root, rig, skins } = useMemo(() => {
    const root = gltf.scene, skins: SkinnedMesh[] = []; let head: Mesh | undefined; const core = coreMaterial(maps);
    root.traverse(o => { if (o.name === 'Face') head = o as Mesh; else if ((o as SkinnedMesh).isSkinnedMesh) skins.push(o as SkinnedMesh); });
    for (const s of skins) { s.frustumCulled = false; s.material = core; s.renderOrder = 0; }
    const f = head!; f.material = faceMaterial(maps); f.renderOrder = 1; f.frustumCulled = false; return { root, rig: new GenieRig(root, gltf.animations, f), skins };
  }, [gltf, maps]);
  useEffect(() => () => rig.dispose(), [rig]);
  useEffect(() => { const b = BUDGET[tier], fog: SkinnedMesh[] = []; for (let k = 1; k <= b.shells; k++) { const m = shellMaterial(maps, k, b.shells); for (const s of skins) { const w = new SkinnedMesh(s.geometry, m); w.name = `${s.name}Fog${k}`; w.bind(s.skeleton, s.bindMatrix); w.frustumCulled = false; w.renderOrder = 1 + k; s.parent!.add(w); fog.push(w); } }
    const p = new Puffs(skins, b.particles, maps); setPuffs(p); live.particles = b.particles; return () => { p.dispose(); for (const w of fog) { w.removeFromParent(); (w.material as MeshBasicNodeMaterial).dispose(); } }; }, [tier, skins, maps]);
  useEffect(() => { smoke.appear.value = 0; useUI.getState().set({ stage: 'ready' }); }, [root]);
  // The bird's-eye order of a frame: engine decides, rig applies, compute moves the puffs, then everything is drawn once.
  useFrame((_, dt) => {
    const motion = MOTION[ctl.getView().settings.motion], f = ctl.update(dt, live.pointer); live.source = f.source; live.frame++;
    rig.update(Math.min(dt, .1), f, motion, live.turn); smoke.appear.value = Math.min(1, smoke.appear.value + dt / 1.6); smoke.scatter.value += (live.scroll.scatter * (.35 + .65 * motion) - smoke.scatter.value) * (1 - Math.exp(-dt / .12)); puffs?.update(gl, dt * (.4 + .6 * motion));
    // far parts first: seen from the back the arms are drawn before the body
    for (const s of skins) { const b = MID[s.name]; if (b === undefined) continue; const at = V.setFromMatrixPosition(rig.bone(b).matrixWorld).sub(W.setFromMatrixPosition(rig.bone('Chest').matrixWorld)); s.renderOrder = at.dot(camera.position) > 0 ? .5 : -.5; }
  });
  useEffect(() => { if (!puffs) return; scene.add(puffs.sprite); return () => { scene.remove(puffs.sprite); }; }, [puffs, scene]);
  return <primitive object={root} />;
}

/** Matte-black Igloo air with slow steam fog, a warm-white halo behind the figure and a steam pool under the tail. */
export function Air() {
  const gl = useThree(s => s.gl) as unknown as WebGPURenderer, scene = useThree(s => s.scene) as unknown as Scene3, maps = use(loadMaps(gl));
  const pool = useMemo(() => { const m = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide }), c = uv().sub(.5).mul(2), r = c.length(), n = texture(maps.noise, c.mul(.35).add(vec2(smoke.clock.mul(.012), 0))).r; m.colorNode = mix(vec3(.045, .052, .052), vec3(.40, .43, .43), smoothstep(.7, 0, r)).add(vec3(.95, .97, .96).mul(n.pow(9)).mul(.5)).mul(smoke.tint); /* steam pool under the Steam Genie: pale vapor ground with droplet sparkles on the matte-black void */ m.opacityNode = smoothstep(1, 0, r).pow(1.8).mul(n.mul(.75).add(.4)).mul(sin(r.mul(26).sub(smoke.clock.mul(1.4))).mul(.10).add(.9)).mul(.55).mul(smoke.appear); return { g: new PlaneGeometry(9.5, 9.5), m }; }, [maps]);
  useEffect(() => {
    const at = glow.at as never as ReturnType<typeof uniform<'vec2', never>>, d = screenUV.sub(at as never).mul(vec2(1.25, .9)) as never as ReturnType<typeof vec2>, near = smoothstep(.62, 0, d.length()), fog = texture(maps.noise, screenUV.mul(vec2(.9, .5)).add(vec2(side.add(smoke.clock.mul(.004)), smoke.clock.mul(.006)))), haze = fog.b.mul(.65).add(fog.a.mul(.35));
    const night = mix(vec3(.003, .004, .004), vec3(.011, .014, .015), smoothstep(1.1, 0, screenUV.y)); (scene as unknown as { backgroundNode: unknown }).backgroundNode = night.add(vec3(.085, .092, .092).mul(near.pow(1.9)).mul(haze.mul(.95).add(.35)).mul(smoke.tint).mul(float(glow.force as never))).add(vec3(.028, .032, .032).mul(haze.pow(3)).mul(.7));      /* matte-black void, frost halo behind the figure */ return () => { (scene as unknown as { backgroundNode: unknown }).backgroundNode = null; };
  }, [scene, maps]);
  return <mesh geometry={pool.g} material={pool.m} rotation={[-Math.PI / 2, 0, 0]} position={[-.1, -1.5, -.3]} renderOrder={-1} />;
}

const T = new Vector3();
/** The camera only reads what GSAP wrote; it adds a small lean-in while listening and follows the frame shape. */
export function Rail({ ctl }: { ctl: AvatarController }) {
  const camera = useThree(s => s.camera) as unknown as PerspectiveCamera, now = useMemo(() => ({ az: 0, el: 1, dist: 5, y: 0, side: 0, near: 0, up: 0, turn: 0, zoom: 1 }), []);
  useFrame(({ size }, dt) => {
    const s = live.scroll, v = ctl.getView(), k = v.settings.cameraMoves ? 1 - Math.exp(-dt / .16) : 1, tall = size.width / size.height < .9, near = v.conversation === 'listening' ? .1 : v.conversation === 'thinking' ? .04 : 0; now.near += (near * (v.settings.cameraMoves ? 1 : 0) - now.near) * (1 - Math.exp(-dt / .6));
    const fit = tall ? Math.max(1.12, .74 / (size.width / size.height)) : 1; now.az += (s.az - now.az) * k; now.el += (s.el - now.el) * k; now.dist += (s.dist * fit - now.dist) * k; now.y += (s.y - now.y) * k; now.side += ((tall ? 0 : s.side) - now.side) * k; now.up += ((tall ? .30 : 0.05) - now.up) * k;
    const o = live.orbit; o.zoom = clampZoom(o.zoom); now.zoom += (o.zoom - now.zoom) * (1 - Math.exp(-dt / .18)); const d = now.dist * (1 - now.near) * now.zoom, a = (now.az + o.yaw) * Math.PI / 180, e = Math.max(-35, Math.min(50, now.el + o.pitch)) * Math.PI / 180;
    // dragging spins the camera and lets it coast; a chosen side is approached smoothly
    if (o.goal !== null) { const w = 1 - Math.exp(-dt / .28); o.yaw += (o.goal - o.yaw) * w; o.pitch += (0 - o.pitch) * w; if (Math.abs(o.goal - o.yaw) < .05) { o.yaw = o.goal; o.goal = null; } } else if (!o.held) { o.yaw += o.speed * dt; o.speed *= Math.exp(-dt / .45); }
    o.yaw = turntableStep(o.yaw, dt, MOTION[v.settings.motion], o.held, o.goal);      // the constructor's cinematic 360° turntable; a drag or a glide pauses it
    // Spoken to, the genie turns round to face you — but only from near the front. Circling to the
    // side or the back (the 360° constructor, or the scroll chapter that goes behind it) is a deliberate
    // inspection, and spinning the figure round to face the lens would defeat it.
    const talk = v.conversation !== 'idle' && isHomeView(now.az + o.yaw) ? a - Math.PI * 2 * Math.round(a / Math.PI / 2) : 0; now.turn += (talk * .92 - now.turn) * (1 - Math.exp(-dt / .5));
    T.set(0, now.y, 0); camera.position.set(Math.sin(a) * Math.cos(e) * d, now.y + Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d); camera.lookAt(T); camera.setViewOffset(size.width, size.height, -now.side * size.width * .25, now.up * size.height * .5, size.width, size.height); camera.updateMatrixWorld(); live.turn = now.turn; side.value = a * .16;
    T.set(0, .15, 0).project(camera); glow.at.value.set(T.x * .5 + .5, .5 - T.y * .5);
  }, -1);
  return null;
}
/** Draws the frame through bloom, vignette and grain. Priority 1 hands rendering over from React Three Fiber. */
export function Post() {
  const gl = useThree(s => s.gl) as unknown as WebGPURenderer, scene = useThree(s => s.scene) as unknown as Scene3, camera = useThree(s => s.camera) as unknown as PerspectiveCamera, tier = useUI(s => s.tier), pipe = useMemo(() => createPost(gl, scene, camera, BUDGET[tier].bloom), [gl, scene, camera, tier]);
  useEffect(() => () => pipe.dispose(), [pipe]); useFrame(() => { pipe.render(); }, 1); return null;
}

