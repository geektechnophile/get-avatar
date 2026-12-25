/* ============================================================
   Igloo Inc — social-link particle carousel (screens 8–10) v2
   Three.js (WebGL2) + custom GLSL + GSAP + Web Audio.

   v2 fixes vs v1 (from the original-vs-build comparison):
   1. Lit particle shading — wrap diffuse from a pseudo-normal,
      radial/height AO approximation, slate→frost 3-stop grading.
   2. Morph physics — JS spring (k=26, ζ=1.05, no overshoot) drives
      the morph; per-particle staggered smootherstep + curl-noise
      swirl in the vertex shader; targets correspondence-sorted by
      height/angle so paths curve locally instead of shooting
      through a central column. Pointer stir is measured from the
      pointer *ray* (radial), not a point.
   3. Reactive collision cylinder (r=1.58) around the sculpture —
      faint spider-web grid that only glows/ripples where sampled
      particles actually reach it.
   4. Seamless atmosphere — gradient sky dome + FogExp2 matched to
      the horizon colour, oversized fog-faded floor (no edge).
   5. Pedestal — radial alpha falloff floor, per-ring roughness
      variation, softer contact shadow.
   6. Post — bloom threshold 0.9 / strength 0.34 so only the halo
      and specular peaks bloom, not the particle body.
   7. Halo — HDR-white torus core + flat additive glow disc acting
      as the visual key light for the shader's top light vector.
   8. HUD — scramble progress is driven by the morph spring value;
      selector shifts with rotation/morph momentum.
   9. Audio — whoosh intensity ∝ drag velocity, settle chime, and
      master lowpass brightness follows burst/stir energy.
   10. v13 baked-normal breathing + shaped auto-rotate — samplers bake
      analytic normals + depth (0 core..1 surface) interpolated through
      morphs; one 2-octave gradient-noise field displaces settled points
      along their normal (+ small tangential curl), depth-scaled so the
      surface breathes without core clumping; auto-rotate resyncs exactly
      (Newton) after drag flings decay.
   ============================================================ */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import gsap from 'gsap';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const stage = document.getElementById('stage');
const loaderEl = document.getElementById('loader');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const FOG_COLOR = new THREE.Color(0xaeb8c4);
const FOG_DENSITY = 0.05;

/* ---------------- platforms ---------------- */
const PLATFORMS = [
  { id: 'medium',   label: 'Medium',      url: 'https://medium.com/@IglooInc' },
  { id: 'linkedin', label: 'LinkedIn',    url: 'https://www.linkedin.com/company/igloo-inc' },
  { id: 'x',        label: 'X / Twitter', url: 'https://x.com/IglooInc' },
];
let currentIdx = 1; // LinkedIn — the original opens framed on LinkedIn

/* ---------------- 3D shape sampling (volumes) ---------------- */
const isMobile = innerWidth < 640 || matchMedia('(pointer: coarse)').matches;
const COUNT = isMobile ? 24000 : 45000;

function gauss() {
  let u = 0, v = 0;
  while (!u) u = Math.random();
  while (!v) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function sampleEllipsoid(arr, nrm, dep, cx, cy, cz, rx, ry, rz, n) {
  for (let i = 0; i < n; i++) {
    let x, y, z, l;
    do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 1e-6);
    l = Math.sqrt(l); x /= l; y /= l; z /= l;
    const shell = Math.random() < 0.3;
    const f = (shell ? 0.94 + Math.random() * 0.09 : Math.cbrt(Math.random()) * 0.97);
    arr.push(cx + x * rx * f, cy + y * ry * f, cz + z * rz * f);
    // baked analytic normal (v13): ellipsoid gradient at the surface
    // point on this ray, (ux/rx, uy/ry, uz/rz) normalised. Always
    // well-defined (ray direction is unit, radii > 0) -- no
    // normalize(0) singularity for core points. Depth = ray fraction.
    const nx = x / rx, ny = y / ry, nz = z / rz, nl = Math.hypot(nx, ny, nz) || 1;
    nrm.push(nx / nl, ny / nl, nz / nl);
    dep.push(Math.min(f, 1));
  }
}
function sampleBox(arr, nrm, dep, cx, cy, cz, w, h, d, rotZ, n) {
  const c = Math.cos(rotZ), s = Math.sin(rotZ);
  for (let i = 0; i < n; i++) {
    const lx = (Math.random() - 0.5) * w, ly = (Math.random() - 0.5) * h, lz = (Math.random() - 0.5) * d;
    arr.push(cx + lx * c - ly * s, cy + lx * s + ly * c, cz + lz);
    // baked face normal (v13): dominant axis of the normalised local
    // coords picks the nearest face; depth = max |coord| (0 centre,
    // 1 surface). Face-aligned normals stop boxes ballooning along
    // diagonals the way a radial pseudo-normal does.
    const ux = lx / (w * 0.5), uy = ly / (h * 0.5), uz = lz / (d * 0.5);
    const ax = Math.abs(ux), ay = Math.abs(uy), az = Math.abs(uz);
    let lnx = 0, lny = 0, lnz = 0;
    if (ax >= ay && ax >= az) lnx = ux < 0 ? -1 : 1;
    else if (ay >= az) lny = uy < 0 ? -1 : 1;
    else lnz = uz < 0 ? -1 : 1;
    nrm.push(lnx * c - lny * s, lnx * s + lny * c, lnz);
    dep.push(Math.max(ax, ay, az));
  }
}
function sampleBar(arr, nrm, dep, angle, len, wid, thick, n) {
  const dx = Math.sin(angle), dy = Math.cos(angle);
  const px = Math.cos(angle), py = -Math.sin(angle);
  for (let i = 0; i < n; i++) {
    const t = (Math.random() - 0.5) * len, s = (Math.random() - 0.5) * wid, z = (Math.random() - 0.5) * thick;
    arr.push(dx * t + px * s, dy * t + py * s, z);
    // baked normal (v13): dominant axis in bar space (along / across /
    // depth), mapped through the bar's world axes; depth as for boxes.
    const ut = t / (len * 0.5), us = s / (wid * 0.5), uz = z / (thick * 0.5);
    const at = Math.abs(ut), as = Math.abs(us), az = Math.abs(uz);
    let nx = 0, ny = 0, nz = 0;
    if (at >= as && at >= az) { const sg = ut < 0 ? -1 : 1; nx = dx * sg; ny = dy * sg; }
    else if (as >= az) { const sg = us < 0 ? -1 : 1; nx = px * sg; ny = py * sg; }
    else nz = z < 0 ? -1 : 1;
    nrm.push(nx, ny, nz);
    dep.push(Math.max(at, as, az));
  }
}
function buildShape(parts) {
  const totalW = parts.reduce((a, p) => a + p.weight, 0);
  const arr = [], nrm = [], dep = [];
  let assigned = 0;
  parts.forEach((p, i) => {
    const n = i === parts.length - 1 ? COUNT - assigned : Math.round(COUNT * p.weight / totalW);
    assigned += n;
    p.fill(n, arr, nrm, dep);
  });
  // Correspondence sort (v2): order every shape by the same key --
  // height first, then cylindrical angle -- so particle i in each
  // shape travels to a spatially nearby point in the next shape
  // instead of crossing the whole volume on a straight line.
  // v13: baked normals + depths ride along in their own arrays so
  // particle i keeps matched (pos, normal, depth) in every shape.
  const recs = [];
  for (let i = 0; i < arr.length; i += 3) recs.push([arr[i], arr[i + 1], arr[i + 2], nrm[i], nrm[i + 1], nrm[i + 2], dep[i / 3]]);
  recs.sort((a, b) => {
    const dy = b[1] - a[1];
    if (Math.abs(dy) > 0.015) return dy;
    return Math.atan2(a[2], a[0]) - Math.atan2(b[2], b[0]);
  });
  const pos = new Float32Array(COUNT * 3), nor = new Float32Array(COUNT * 3), depA = new Float32Array(COUNT);
  recs.forEach((t, i) => {
    if (i < COUNT) {
      pos[i*3] = t[0]; pos[i*3+1] = t[1]; pos[i*3+2] = t[2];
      nor[i*3] = t[3]; nor[i*3+1] = t[4]; nor[i*3+2] = t[5];
      depA[i] = t[6];
    }
  });
  return { pos, nrm: nor, dep: depA };
}
function penguinShape() {
  const E = (cx, cy, cz, rx, ry, rz, weight) => ({ weight, fill: (n, a, nrm, dep) => sampleEllipsoid(a, nrm, dep, cx, cy, cz, rx, ry, rz, n) });
  return buildShape([
    E(0, -0.34, 0, 0.62, 0.80, 0.53, 0.40),
    E(0, -0.36, 0.20, 0.45, 0.60, 0.36, 0.16),
    E(0, 0.63, 0.02, 0.47, 0.44, 0.44, 0.24),
    E(0, 0.56, 0.47, 0.14, 0.09, 0.20, 0.025),
    E(-0.27, -1.13, 0.08, 0.25, 0.09, 0.31, 0.03),
    E(0.27, -1.13, 0.08, 0.25, 0.09, 0.31, 0.03),
    E(-0.48, 0.68, 0, 0.18, 0.18, 0.18, 0.018),
    E(0.48, 0.68, 0, 0.18, 0.18, 0.18, 0.018),
    E(0, -0.75, -0.45, 0.30, 0.35, 0.25, 0.02),
    { weight: 0.024, fill: (n, a, nrm, dep) => {
      for (let i = 0; i < n; i++) {
        const t = Math.random() * Math.PI;
        const ct = Math.cos(t), st = Math.sin(t);
        const jx = gauss() * 0.045, jy = gauss() * 0.045, jz = gauss() * 0.05;
        a.push(ct * 0.50 + jx, 0.68 + st * 0.52 + jy, jz);
        // ellipse-arc gradient normal (v13), jitter-tilted in z
        const gx = ct / 0.50, gy = st / 0.52, gz = jz * 3.0, gl = Math.hypot(gx, gy, gz) || 1;
        nrm.push(gx / gl, gy / gl, gz / gl);
        dep.push(0.9); // the band rides on the head surface
      }
    } },
  ]);
}
function xShape() {
  return buildShape([
    { weight: 0.5, fill: (n, a, nrm, dep) => sampleBar(a, nrm, dep, 0.68, 2.56, 0.66, 0.52, n) },
    { weight: 0.5, fill: (n, a, nrm, dep) => sampleBar(a, nrm, dep, -0.68, 2.56, 0.66, 0.52, n) },
  ]);
}
function mShape() {
  const B = (cx, cy, w, h, rot, weight) => ({ weight, fill: (n, a, nrm, dep) => sampleBox(a, nrm, dep, cx, cy, 0, w, h, 0.48, rot, n) });
  return buildShape([
    B(-0.84, 0, 0.40, 2.20, 0, 0.27),
    B(0.84, 0, 0.40, 2.20, 0, 0.27),
    B(-0.42, 0.41, 1.45, 0.37, -0.951, 0.19),
    B(0.42, 0.41, 1.45, 0.37, 0.951, 0.19),
    B(-0.84, 1.06, 0.58, 0.16, 0, 0.02), B(-0.84, -1.06, 0.58, 0.16, 0, 0.02),
    B(0.84, 1.06, 0.58, 0.16, 0, 0.02), B(0.84, -1.06, 0.58, 0.16, 0, 0.02),
  ]);
}
const SHAPES = { linkedin: penguinShape(), x: xShape(), medium: mShape() };

/* ---------------- audio (wind pad + whoosh/stir/brightness) ---------------- */
const AudioEngine = {
  ctx: null, on: false, master: null, bright: null, stirGain: null, noiseBuf: null,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0;
    this.bright = ctx.createBiquadFilter(); this.bright.type = 'lowpass'; this.bright.frequency.value = 12000;
    this.master.connect(this.bright); this.bright.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const mkLoop = (rate = 1) => {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = rate; return src;
    };
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 420;
    const wg = ctx.createGain(); wg.gain.value = 0.045;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08;
    const lg = ctx.createGain(); lg.gain.value = 0.022;
    lfo.connect(lg); lg.connect(wg.gain); lfo.start();
    const windSrc = mkLoop(1); windSrc.connect(wf); wf.connect(wg); wg.connect(this.master); windSrc.start();
    const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 720;
    const pg = ctx.createGain(); pg.gain.value = 0.017;
    pf.connect(pg); pg.connect(this.master);
    [110, 164.81, 220, 329.63].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = i % 2 ? 'sine' : 'triangle';
      o.frequency.value = f; o.detune.value = (i - 1.5) * 4; o.connect(pf); o.start();
    });
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1700; sf.Q.value = 0.7;
    this.stirGain = ctx.createGain(); this.stirGain.gain.value = 0;
    const stirSrc = mkLoop(1.6); stirSrc.connect(sf); sf.connect(this.stirGain); this.stirGain.connect(this.master); stirSrc.start();
  },
  setOn(on) {
    this.on = on;
    const btn = document.getElementById('soundBtn');
    btn.setAttribute('aria-pressed', String(on));
    document.getElementById('soundLabel').textContent = on ? 'Sound: On' : 'Sound: Off';
    document.getElementById('soundIconOn').hidden = !on;
    document.getElementById('soundIconOff').hidden = on;
    if (!on) { if (this.ctx) this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15); return; }
    this.init(); if (!this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.master.gain.setTargetAtTime(0.9, this.ctx.currentTime, 0.5);
  },
  whoosh(intensity = 1) {
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + 0.28);
    bp.frequency.exponentialRampToValueAtTime(650, t + 0.7);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.min(0.22, 0.13 * intensity), t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.8);
  },
  chime(dir = 1) { // soft settle cue when the spring lands
    if (!this.on || !this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const base = dir > 0 ? 740 : 523;
    [1, 1.335].forEach((ratio, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = base * ratio;
      const at = t + i * 0.09;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.028, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
      o.connect(g); g.connect(this.master); o.start(at); o.stop(at + 0.4);
    });
  },
  setStir(v) {
    if (this.on && this.stirGain) this.stirGain.gain.setTargetAtTime(clamp(v, 0, 0.13), this.ctx.currentTime, 0.09);
  },
  setBrightness(b01) { // master lowpass follows burst/stir energy
    if (this.on && this.bright) this.bright.frequency.setTargetAtTime(lerp(12000, 3400, clamp(b01, 0, 1)), this.ctx.currentTime, 0.08);
  },
};

/* ---------------- three.js scene ---------------- */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!renderer.getContext()) throw new Error('no webgl2');
} catch (e) {
  loaderEl.classList.add('done');
  document.getElementById('webglError').hidden = false;
  throw e;
}
let pixelRatio = Math.min(devicePixelRatio || 1, 2);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(stage.clientWidth, stage.clientHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = FOG_COLOR.clone();
scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);
{ // environment reflections for the plinth gloss (v3)
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.4;
}
const camera = new THREE.PerspectiveCamera(42, stage.clientWidth / stage.clientHeight, 0.1, 160);
camera.position.set(0, 2.05, 7.3);
camera.lookAt(0, 0.22, 0);

scene.add(new THREE.AmbientLight(0xdfe8f2, 0.55));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
keyLight.position.set(0.5, 6, 2.2); scene.add(keyLight);
const rim = new THREE.PointLight(0xbfd4ff, 14, 20); rim.position.set(-4.5, 2.2, -3.5); scene.add(rim);
const haloLight = new THREE.PointLight(0xffffff, 40, 18); haloLight.position.set(0, 2.6, 0.4); scene.add(haloLight);
const haloSpot = new THREE.SpotLight(0xf4f9ff, 42, 22, 0.78, 1.0, 1.6);
haloSpot.position.set(0, 2.55, 0.25); haloSpot.target.position.set(0, -0.4, 0);
scene.add(haloSpot, haloSpot.target);

/* --- sky dome (v4): large inverted sphere, seamless 3D-noise gradient.
   No UVs are used (noise is sampled from the 3D view direction), so there
   is no texture seam at any azimuth — including the right screen edge.
   The horizon band is locked exactly to the FogExp2 colour, so geometry
   dissolves into the same tone before it can reach a world bound. --- */
{
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(70, 64, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uFogColor: { value: FOG_COLOR } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */`
        uniform vec3 uFogColor;
        varying vec3 vDir;
        float hash3(vec3 p){
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float vnoise(vec3 x){
          vec3 i = floor(x); vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
                mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
                mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
        }
        float fbm(vec3 p){
          float v = 0.0; float a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
          return v;
        }
        void main(){
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 top = vec3(0.76, 0.81, 0.87);
          vec3 bot = vec3(0.45, 0.49, 0.56);
          vec3 col = mix(uFogColor, top, smoothstep(0.015, 0.72, h));
          col = mix(bot, col, smoothstep(-0.22, 0.015, h));
          float trGlow = pow(max(dot(d, normalize(vec3(0.45, 0.72, -0.35))), 0.0), 3.0);
          col += vec3(0.05, 0.055, 0.06) * trGlow; // high-key bloom, top-right
          // subtle seamless atmosphere noise (radial gradient depth cue)
          float n1 = fbm(d * 3.1 + vec3(0.0, h * 2.0, 0.0));
          float n2 = fbm(d * 9.0 + vec3(7.3));
          col += (n1 - 0.5) * 0.012 + (n2 - 0.5) * 0.006;
          // lock the horizon band to the fog colour: no visible seam line
          float band = exp(-abs(h - 0.01) * 7.0);
          col = mix(col, uFogColor, band * 0.55);
          gl_FragColor = vec4(col, 1.0);
        }`,
    })
  );
  dome.renderOrder = -10; dome.frustumCulled = false; scene.add(dome);
}

/* --- stage: fog-faded floor, concentric plinth, halo, cone, cage --- */
const stageGroup = new THREE.Group(); scene.add(stageGroup);
function radialTexture(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/* Radial fog fade (v4): melts floor/pedestal into the fog colour by
   world-space radius — smoothstep(innerR, outerR, length(worldPos.xz)) —
   so outer rings dissolve seamlessly instead of ending at a hard edge. */
function radialFogFade(mat, innerR, outerR, strength = 1) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRadialFogColor = { value: FOG_COLOR };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRadialFade;')
      .replace('#include <project_vertex>', 'vRadialFade = length((modelMatrix * vec4(transformed, 1.0)).xz);\n#include <project_vertex>');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRadialFade;\nuniform vec3 uRadialFogColor;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float radialFade = smoothstep(${innerR.toFixed(2)}, ${outerR.toFixed(2)}, vRadialFade);
          diffuseColor.rgb = mix(diffuseColor.rgb, uRadialFogColor, radialFade * ${strength.toFixed(2)});
        }`);
  };
  mat.customProgramCacheKey = () => `radial-fog-${innerR}-${outerR}-${strength}`;
  return mat;
}
/* Ice gradient (v9): disc 8 transitions gray rubber-leather -> pale ice
   as radius increases, mixed in the fragment shader by world radius
   (vRadialFade from radialFogFade) before the fog melt is applied. */
function addIceGradient(mat, innerR, outerR) {
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null;
  mat.onBeforeCompile = (shader) => {
    if (prevCompile) prevCompile(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>',
      `#include <color_fragment>
        {
          float iceT = smoothstep(${innerR.toFixed(2)}, ${outerR.toFixed(2)}, vRadialFade);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.73, 0.84), iceT * 0.85);
        }`);
  };
  mat.customProgramCacheKey = () => `ice-grad-${innerR}-${outerR}` + (prevKey ? '-' + prevKey() : '');
  return mat;
}

/* Pedestal ripple (v5): vertex-stage wave chained after radialFogFade.
   Rings 2–5 (indices 1–4) bob from a shared proximity uniform driven by
   sampled particle energy near the base; rings 1, 6, 7 stay static. */
const PED_UNIFORMS = { uPedTime: { value: 0 } };
const pedestalRingUniforms = [];              // per-ring proximity uniform objects
const pedestalRingProx = new Array(8).fill(0);    // smoothed per-ring influence
const pedestalRingTarget = new Array(8).fill(0);  // this frame's sampled targets
// dynamic discs by outer->inner index: discs 3,4,6,7 (innermost numbering)
const PEDESTAL_DYNAMIC_RINGS = [1, 2, 4, 5];
const pedestalRingRadii = [], pedestalRingTops = [];
function addPedestalRipple(mat, amp, freq, phase, proxUniform) {
  const prevCompile = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null;
  mat.onBeforeCompile = (shader) => {
    if (prevCompile) prevCompile(shader);
    shader.uniforms.uPedTime = PED_UNIFORMS.uPedTime;
    shader.uniforms.uPedProxRing = proxUniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPedTime;\nuniform float uPedProxRing;')
      .replace('#include <project_vertex>', `{\n  float pedR = length(position.xz);\n  float pedGate = smoothstep(0.15, 1.1, pedR);\n  float pedWave = sin(pedR * ${freq.toFixed(2)} - uPedTime * 3.4 + ${phase.toFixed(2)});\n  transformed.y += pedWave * ${amp.toFixed(4)} * uPedProxRing * pedGate;
  transformed.y += sin(pedR * ${(freq * 1.7).toFixed(2)} - uPedTime * 5.1 + ${(phase * 1.7).toFixed(2)}) * ${(amp * 0.35).toFixed(4)} * uPedProxRing * pedGate;
  transformed.y += sin(uPedTime * 1.6 + ${(phase * 2.0).toFixed(2)}) * ${(amp * 0.55).toFixed(4)} * (0.35 + 0.65 * uPedProxRing) * pedGate; // whole-ring up/down bob\n  transformed.xz *= 1.0 + sin(pedR * ${(freq * 0.7).toFixed(2)} - uPedTime * 2.6 + ${(phase + 1.1).toFixed(2)}) * ${(amp * 0.85).toFixed(4)} * uPedProxRing * pedGate;\n}\n#include <project_vertex>`);
  };
  mat.customProgramCacheKey = () => `ped-ripple-${amp}-${freq}-${phase}` + (prevKey ? '-' + prevKey() : '');
  return mat;
}
{
  const floorAlpha = radialTexture(512, (g, s) => {
    const gr = g.createRadialGradient(s/2, s/2, 10, s/2, s/2, s/2);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.72, '#ffffff'); gr.addColorStop(1, '#000000');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(60, 72),
    radialFogFade(new THREE.MeshStandardMaterial({ color: 0x828c99, roughness: 0.82, metalness: 0.04, alphaMap: floorAlpha, transparent: true }), 3.5, 15.0, 1.0)
  );
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.62; stageGroup.add(floor);
}
const plinth = new THREE.Group(); stageGroup.add(plinth);
{
  // gray rubber-leather grain (v9): pebbled cells + creases + speckle,
  // shared by every disc as map / bump / roughness (matte finish)
  const leatherTex = radialTexture(512, (g, s) => {
    g.fillStyle = '#8d959f'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 2 + Math.random() * 6;
      const shade = 108 + ((Math.random() * 72) | 0);
      g.fillStyle = `rgba(${shade},${shade + 4},${shade + 10},${0.05 + Math.random() * 0.09})`;
      g.beginPath(); g.ellipse(x, y, r, r * 0.62, Math.random() * Math.PI, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 650; i++) {
      const x = Math.random() * s, y = Math.random() * s, r = 3 + Math.random() * 9;
      g.strokeStyle = `rgba(52,58,66,${0.04 + Math.random() * 0.05})`;
      g.lineWidth = 1;
      g.beginPath(); g.arc(x, y, r, Math.random() * 6.28, Math.random() * 2 + 0.4); g.stroke();
    }
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(30,36,44,.06)';
      g.fillRect(Math.random() * s, Math.random() * s, 1.4, 1.4);
    }
  });
  leatherTex.wrapS = leatherTex.wrapT = THREE.RepeatWrapping;
  leatherTex.repeat.set(3, 3);
  const sideBase = new THREE.MeshStandardMaterial({ map: leatherTex, color: 0xbfc5cc, roughness: 0.94, metalness: 0, roughnessMap: leatherTex, bumpMap: leatherTex, bumpScale: 0.015, envMapIntensity: 0.25 });
  const topMat = radialFogFade(new THREE.MeshStandardMaterial({
    map: leatherTex, color: 0xb9bfc6, roughness: 0.93, metalness: 0,
    roughnessMap: leatherTex, bumpMap: leatherTex, bumpScale: 0.015, envMapIntensity: 0.25,
  }), 0.8, 1.6, 0.5);
  // v5: hierarchy of 7 nested rings stepping up to the plinth top (y=-1.24)
  // v7 hierarchy (numbered innermost -> outermost): discs 1-2 (inner pair)
  // static, discs 3-6 (four middle) dynamic, disc 7 (outermost) static.
  // Distinctness comes from wider spacing plus alternating cap/side tones.
  // v9: 8 discs, innermost -> outermost = discs 1..8. Disc 1 (below the
  // avatar) is halved to r=0.97; disc 8 (outermost) gradients leather->ice.
  const defs = [
    { r: 3.55, y: -1.605 }, { r: 3.20, y: -1.560 }, { r: 2.92, y: -1.515 }, { r: 2.62, y: -1.470 },
    { r: 2.30, y: -1.425 }, { r: 1.95, y: -1.380 }, { r: 1.55, y: -1.335 }, { r: 0.97, y: -1.290 },
  ];
  const discSideCols = [0xd6dbe1, 0xb4bcc4, 0xa7b0b9, 0xc0c6ce, 0xaeb6bf, 0xbcc2ca, 0xa9b1ba, 0xc3c9d1];
  defs.forEach((d, i) => {
    const sideMat = sideBase.clone();
    sideMat.color.set(discSideCols[i]);
    sideMat.roughness = i % 2 ? 0.28 : 0.55; // alternate satin / matte discs
    radialFogFade(sideMat, 2.0, 6.2, 0.65);
    if (i === 0) addIceGradient(sideMat, 3.18, 3.55); // disc 8: leather -> ice
    pedestalRingRadii.push(d.r); pedestalRingTops.push(d.y + 0.05);
    const proxU = { value: 0 }; pedestalRingUniforms[i] = proxU;
    const amp = [0, 0.060, 0.052, 0, 0.064, 0.072, 0, 0][i]; // discs 3,4,6,7 dynamic; 1,2,5,8 static
    if (amp > 0) addPedestalRipple(sideMat, amp, 6.5 - i * 0.7, i * 1.37, proxU);
    let mats = sideMat;
    if (i === defs.length - 1) {
      mats = [sideMat, topMat, sideMat]; // innermost disc keeps the frost top
    } else {
      const capMat = new THREE.MeshStandardMaterial({
        map: leatherTex, color: i % 2 ? 0xd0d6dd : 0xaab3bd, roughness: 0.93, metalness: 0,
        roughnessMap: leatherTex, bumpMap: leatherTex, bumpScale: 0.015, envMapIntensity: 0.25,
      });
      radialFogFade(capMat, Math.max(1.2, d.r - 1.0), d.r + 1.7, 0.5);
      if (i === 0) addIceGradient(capMat, 3.18, 3.55); // disc 8 cap: leather -> ice
      if (amp > 0) addPedestalRipple(capMat, amp, 6.5 - i * 0.7, i * 1.37, proxU);
      mats = [sideMat, capMat, sideMat];
    }
    const m = new THREE.Mesh(new THREE.CylinderGeometry(d.r, d.r, 0.1, 72), mats);
    m.position.y = d.y; plinth.add(m);
    // rim edge band: thin light/groove outline that defines this disc's
    // boundary in the top-down view (ripples with dynamic discs)
    const bandMat = new THREE.MeshStandardMaterial({
      map: leatherTex, color: i % 2 ? 0xdde3ea : 0x565f6a, roughness: 0.95, metalness: 0, emissive: i % 2 ? 0x9fc9d8 : 0x000000, emissiveIntensity: i % 2 ? 0.35 : 0,
      roughnessMap: leatherTex, bumpMap: leatherTex, bumpScale: 0.01, envMapIntensity: 0.2,
      transparent: true, opacity: i % 2 ? 0.55 : 0.45,
    });
    radialFogFade(bandMat, Math.max(1.2, d.r - 1.0), d.r + 1.7, 0.5);
    if (amp > 0) addPedestalRipple(bandMat, amp, 6.5 - i * 0.7, i * 1.37, proxU);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(d.r + 0.012, d.r + 0.012, 0.032, 72, 1, true), bandMat);
    band.position.y = d.y + 0.034; plinth.add(band);
  });
  const blobTex = radialTexture(256, (g, s) => {
    const gr = g.createRadialGradient(s/2, s/2, 4, s/2, s/2, s/2);
    gr.addColorStop(0, 'rgba(18,24,36,.34)'); gr.addColorStop(1, 'rgba(18,24,36,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.85 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = -1.272; blob.renderOrder = 1; plinth.add(blob);
  // glossy rim catching the halo light (v3)
  const rimMat = radialFogFade(new THREE.MeshStandardMaterial({ map: leatherTex, color: 0xbfc5cc, roughness: 0.92, metalness: 0, roughnessMap: leatherTex, bumpMap: leatherTex, bumpScale: 0.015, envMapIntensity: 0.3 }), 0.8, 1.8, 0.4);
  const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(0.97, 0.04, 14, 72), rimMat);
  rimTorus.rotation.x = Math.PI / 2; rimTorus.position.y = -1.255; plinth.add(rimTorus);
  // fog skirt melting the plinth base into the floor (v3)
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(3.5, 5.8, 0.42, 72, 1, true),
    new THREE.ShaderMaterial({
      uniforms: { uFogColor: { value: FOG_COLOR } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 uFogColor; varying float vY; void main(){ float a = smoothstep(0.21, -0.21, vY) * 0.5; gl_FragColor = vec4(uFogColor, a); }',
    })
  );
  skirt.position.y = -1.43; skirt.renderOrder = 1; plinth.add(skirt);
  // soft fog pool disc under the plinth
  const poolTex = radialTexture(256, (g, s2) => {
    const gr = g.createRadialGradient(s2/2, s2/2, 6, s2/2, s2/2, s2/2);
    gr.addColorStop(0, 'rgba(174,184,196,.55)'); gr.addColorStop(0.7, 'rgba(174,184,196,.28)'); gr.addColorStop(1, 'rgba(174,184,196,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s2, s2);
  });
  const pool = new THREE.Mesh(new THREE.CircleGeometry(6.4, 48),
    new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = -1.605; pool.renderOrder = 1; plinth.add(pool);
  // subtle planar sheen: a low-opacity mirrored halo glow on the floor (v4)
  const sheenTex = radialTexture(256, (g, s2) => {
    const gr = g.createRadialGradient(s2/2, s2/2, 4, s2/2, s2/2, s2/2);
    gr.addColorStop(0, 'rgba(235,244,255,.85)'); gr.addColorStop(0.45, 'rgba(210,226,245,.28)'); gr.addColorStop(1, 'rgba(210,226,245,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s2, s2);
  });
  const sheen = new THREE.Mesh(new THREE.CircleGeometry(5.6, 48),
    new THREE.MeshBasicMaterial({ map: sheenTex, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false }));
  sheen.rotation.x = -Math.PI / 2; sheen.position.y = -1.612; sheen.renderOrder = 1; plinth.add(sheen);
  const haloReflection = new THREE.Mesh(new THREE.RingGeometry(3.65, 4.35, 72),
    new THREE.MeshBasicMaterial({ color: 0xeaf3ff, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  haloReflection.rotation.x = -Math.PI / 2; haloReflection.position.y = -1.608; haloReflection.renderOrder = 1; plinth.add(haloReflection);
}
/* overhead halo (v4): elevated glowing ring acting as the key light.
   Custom emissive shader — soft radial falloff from the ring centreline
   plus a view-angle Fresnel term — with an HDR core that only the bloom
   threshold (0.88) catches. Paired with a SpotLight from the same height
   and the particles' top-down directional term, so the lighting is
   motivated by a visible source. */
const haloMats = [];
function haloRingMaterial(radius, tube, intensity, opacity, seg = 0) {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      uIntensity: { value: intensity }, uOpacity: { value: opacity },
      uRadius: { value: radius }, uTube: { value: tube }, uTime: { value: 0 }, uSeg: { value: seg },
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      varying vec3 vNormalV; varying vec3 vViewDir; varying vec3 vLocal;
      void main(){
        vLocal = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uIntensity, uOpacity, uRadius, uTube, uTime, uSeg;
      varying vec3 vNormalV; varying vec3 vViewDir; varying vec3 vLocal;
      void main(){
        vec3 V = normalize(vViewDir);
        vec3 N = normalize(vNormalV);
        float fres = pow(1.0 - abs(dot(N, V)), 2.0);
        float radial = abs(length(vLocal.xy) - uRadius) / max(uTube, 0.001);
        float fall = exp(-radial * radial * 1.35);
        // segmented arcs (v7): three rotating arc segments with distinct
        // gaps, instead of one continuous smooth ring
        float segMask = 1.0;
        if (uSeg > 0.5) {
          float ang = atan(vLocal.y, vLocal.x) + uTime * 0.4;
          segMask = smoothstep(-0.62, -0.38, cos(3.0 * ang));
        }
        float pulse = 1.0 + 0.05 * sin(uTime * 1.7);
        float intensity = uIntensity * (0.72 + 0.7 * fres) * fall * pulse * segMask;
        vec3 col = vec3(0.94, 0.98, 1.05) * intensity;
        gl_FragColor = vec4(col, clamp(fall * uOpacity * (0.55 + 0.45 * fres) * segMask, 0.0, 1.0));
      }`,
  });
  haloMats.push(m);
  return m;
}
const halo = new THREE.Group(); halo.position.y = 2.30; stageGroup.add(halo);
{
  const core = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.07, 18, 160), haloRingMaterial(2.05, 0.07, 6.4, 1.0, 1));
  core.rotation.x = Math.PI / 2; halo.add(core);
  const glow = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.30, 18, 160), haloRingMaterial(2.05, 0.30, 1.8, 0.70, 1));
  glow.rotation.x = Math.PI / 2; halo.add(glow);
  const echo = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.022, 12, 140), haloRingMaterial(1.58, 0.022, 0.9, 0.55, 1));
  echo.rotation.x = Math.PI / 2; echo.position.y = -0.05; halo.add(echo);
  // soft radial glow disc in the ring plane (ring falloff + faint centre)
  const discMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0.55 }, uRadius: { value: 2.05 }, uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vLocal; void main(){ vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`
      uniform float uOpacity, uRadius, uTime;
      varying vec3 vLocal;
      void main(){
        float r = length(vLocal.xy);
        float ring = exp(-pow((r - uRadius) / 1.15, 2.0));
        float centre = exp(-r * r * 0.55) * 0.08;
        float pulse = 1.0 + 0.05 * sin(uTime * 1.7);
        vec3 col = vec3(0.92, 0.97, 1.04) * 2.0 * pulse;
        float segAng = atan(vLocal.y, vLocal.x) + uTime * 0.4;
        float segMask = smoothstep(-0.62, -0.38, cos(3.0 * segAng));
        gl_FragColor = vec4(col, (ring * segMask * 0.55 + centre) * uOpacity);
      }`,
  });
  haloMats.push(discMat);
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 9.2), discMat);
  disc.rotation.x = Math.PI / 2; disc.position.y = -0.08; halo.add(disc);
}
const cone = new THREE.Mesh(
  new THREE.CylinderGeometry(2.0, 3.1, 4.15, 64, 1, true),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){
        // fade at the silhouette so the cone never draws a hard edge
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.4);
        float a = pow(vUv.y, 1.9) * 0.17 * edge;
        gl_FragColor = vec4(vec3(0.92, 0.97, 1.0), a);
      }`,
  })
);
cone.position.y = 0.44; stageGroup.add(cone);
const fogRingMats = [];
/* horizontal fog-depth rings (v4): radial bands lying on the floor at
   increasing radii — atmospheric depth with no vertical plane edges. */
{
  const ringMat = (inner, outer, op) => new THREE.ShaderMaterial({
    uniforms: {
      uFogColor: { value: FOG_COLOR }, uOpacity: { value: op },
      uInner: { value: inner }, uOuter: { value: outer }, uTime: { value: 0 },
    },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`
      uniform vec3 uFogColor; uniform float uOpacity, uInner, uOuter, uTime;
      varying vec3 vP;
      void main(){
        float r = length(vP.xy);
        float ang = atan(vP.y, vP.x);
        // convective snow ripple: slow radial waves drifting across the floor
        float ripple = 0.72 + 0.28 * sin(r * 2.1 - uTime * 0.65 + sin(ang * 3.0 + uTime * 0.18) * 1.4);
        float a = smoothstep(uInner, uInner + 1.4, r) * (1.0 - smoothstep(uOuter - 1.8, uOuter, r)) * uOpacity * ripple;
        gl_FragColor = vec4(uFogColor, a);
      }`,
  });
  [[5.5, 10, 0.10, -1.585], [10, 17, 0.16, -1.59], [17, 28, 0.22, -1.595]].forEach(([inner, outer, op, y]) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 72), ringMat(inner, outer, op));
    fogRingMats.push(ring.material);
    ring.rotation.x = -Math.PI / 2; ring.position.y = y; ring.renderOrder = 1;
    stageGroup.add(ring);
  });
}


/* volumetric fog banks (v5): large camera-facing planes with animated
   FBM alpha behind the sculpture. Radial falloff takes alpha to zero at
   every edge, so the layers add depth without ever drawing a seam.
   They supplement (not replace) the FogExp2 atmosphere. */
const fogBankMats = [];
{
  const bankMat = (op, seed) => {
    const m = new THREE.ShaderMaterial({
      uniforms: {
        uFogColor: { value: FOG_COLOR }, uOpacity: { value: op },
        uTime: { value: 0 }, uSeed: { value: seed },
      },
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */`
        uniform vec3 uFogColor; uniform float uOpacity, uTime, uSeed;
        varying vec2 vUv;
        float hash2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vnoise2(vec2 x){
          vec2 i = floor(x); vec2 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash2(i), hash2(i + vec2(1,0)), f.x),
                     mix(hash2(i + vec2(0,1)), hash2(i + vec2(1,1)), f.x), f.y);
        }
        float fbm2(vec2 p){
          float v = 0.0; float a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * vnoise2(p); p *= 2.07; a *= 0.5; }
          return v;
        }
        void main(){
          vec2 drift = vec2(uTime * 0.014, -uTime * 0.007);
          float n = fbm2(vUv * vec2(3.0, 2.0) + vec2(uSeed) + drift);
          float edge = smoothstep(0.0, 0.38, vUv.x) * (1.0 - smoothstep(0.62, 1.0, vUv.x))
                     * smoothstep(0.0, 0.42, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y));
          float a = smoothstep(0.32, 0.85, n) * edge * uOpacity;
          gl_FragColor = vec4(uFogColor, a);
        }`,
    });
    fogBankMats.push(m);
    return m;
  };
  [[16, 6, 0, 0.6, -5, 0.05, 1.7], [22, 8, -1, 0.2, -8, 0.06, 4.2],
   [30, 11, 1, 0.9, -12, 0.07, 8.9], [12, 4, 2.5, -0.9, -3.5, 0.04, 2.3]].forEach(([w, h, x, y, z, op, seed]) => {
    const bank = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bankMat(op, seed));
    bank.position.set(x, y, z); bank.renderOrder = 0;
    stageGroup.add(bank);
  });
}

/* --- reactive collision cylinder (spider-web cage) --- */
const CAGE_R = 1.58, CAGE_BOTTOM = -1.24, CAGE_H = 4.35;
const cageUniforms = {
  uImpPos: { value: new Float32Array(32) },   // 16 × (u,v)
  uImpStr: { value: new Float32Array(16) },
  uImpAge: { value: new Float32Array(16) },
  uCursorPos: { value: new THREE.Vector2(0, 0) }, // pointer-ray contact (u, v)
  uCursorStr: { value: 0 },
};
const cage = new THREE.Mesh(
  new THREE.CylinderGeometry(CAGE_R, CAGE_R, CAGE_H, 72, 20, true),
  new THREE.ShaderMaterial({
    uniforms: cageUniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`
      varying vec2 vUvC; varying vec3 vN; varying vec3 vV;
      void main(){
        vUvC = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uImpPos[32];
      uniform float uImpStr[16];
      uniform float uImpAge[16];
      uniform vec2 uCursorPos; uniform float uCursorStr;
      varying vec2 vUvC; varying vec3 vN; varying vec3 vV;
      vec2 hash2(vec2 p){
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }
      void main(){
        // organic Voronoi web (v7): F2-F1 edge distance over jittered
        // feature points, wrapped seamlessly around the cylinder.
        vec2 vp = vec2(vUvC.x * 52.0, vUvC.y * 22.0);
        vec2 vIp = floor(vp);
        float f1 = 8.0; float f2 = 8.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 cell = vIp + vec2(float(i), float(j));
          vec2 cw = vec2(mod(cell.x, 52.0), cell.y);
          vec2 pt = cw + hash2(cw);
          vec2 dvv = pt - vp;
          dvv.x -= 52.0 * floor(dvv.x / 52.0 + 0.5); // wrap around the seam
          float dist = dot(dvv, dvv);
          if (dist < f1) { f2 = f1; f1 = dist; } else if (dist < f2) { f2 = dist; }
        }
        float edgeLag = sqrt(f2) - sqrt(f1);
        float vfw = fwidth(edgeLag) * 1.4 + 0.008;
        float line = 1.0 - smoothstep(0.0, vfw * 2.2, edgeLag);
        float nodeMask = smoothstep(0.22, 0.05, sqrt(f1));
        float glow = 0.0;
        for (int i = 0; i < 16; i++) {
          float str = uImpStr[i];
          if (str < 0.003) continue;
          float du = vUvC.x - uImpPos[i*2];
          du = du - floor(du + 0.5); // wrap around the cylinder
          vec2 dv = vec2(du * 3.1, (vUvC.y - uImpPos[i*2+1]) * 1.15);
          float d2 = dot(dv, dv);
          float ring = 0.72 + 0.28 * sin(sqrt(d2) * 44.0 - uImpAge[i] * 9.0);
          glow += str * exp(-d2 * 70.0) * ring;
        }
        // pointer proximity: ray-vs-cylinder contact lights the web locally
        float cdu = vUvC.x - uCursorPos.x;
        cdu = cdu - floor(cdu + 0.5);
        vec2 cdv = vec2(cdu * 3.1, (vUvC.y - uCursorPos.y) * 1.15);
        float cursorGlow = uCursorStr * exp(-dot(cdv, cdv) * 170.0);
        // graph nodes flare with the contact field (nodeMask from Voronoi)
        float contact = glow + cursorGlow;
        // base web opacity is 0.0 — alpha comes only from contact zones
        float contactVis = smoothstep(0.03, 0.18, contact); // hard threshold: no permanent grid
        float baseDots = nodeMask * 0.10 + line * 0.018; // faint hologram dot-matrix at rest
        float a = baseDots + (line * (glow * 1.1 + cursorGlow * 1.3) + contact * nodeMask * 1.25 + glow * 0.35 + cursorGlow * 0.20) * contactVis;
        vec3 col = mix(vec3(0.82, 0.90, 0.98), vec3(0.95, 1.0, 1.05), clamp(glow * 1.6, 0.0, 1.0));
        gl_FragColor = vec4(col, a);
      }`,
  })
);
cage.position.y = CAGE_BOTTOM + CAGE_H / 2;
cage.renderOrder = 3; cage.frustumCulled = false;
stageGroup.add(cage);
const impacts = Array.from({ length: 16 }, () => ({ u: 0, v: 0, str: 0, age: 10 }));
function spawnImpact(u, v, str) {
  let best = impacts[0], bi = 0;
  impacts.forEach((im, i) => { if (im.str < best.str) { best = im; bi = i; } });
  impacts[bi] = { u, v, str: Math.max(best.str, str), age: 0 };
}
function uploadImpacts(dt) {
  const pos = new Float32Array(32), str = new Float32Array(16), age = new Float32Array(16);
  impacts.forEach((im, i) => {
    im.age += dt; im.str *= Math.exp(-dt * 2.6); // rapid dissipation
    pos[i*2] = im.u; pos[i*2+1] = im.v; str[i] = im.str; age[i] = im.age;
  });
  cageUniforms.uImpPos.value = pos; cageUniforms.uImpStr.value = str; cageUniforms.uImpAge.value = age;
}
let cursorStrSmooth = 0;
function updateCursorImpact(dt) {
  const target = pointerSeen ? (dragging ? clamp(0.30 + stirTarget * 0.6, 0, 0.9) : 0) : 0;
  cursorStrSmooth = lerp(cursorStrSmooth, target, 1 - Math.pow(0.001, dt));
  cageUniforms.uCursorStr.value = cursorStrSmooth;
  if (!pointerSeen || cursorStrSmooth < 0.01) return;
  raycaster.setFromCamera(pointerNDC, camera);
  const o = raycaster.ray.origin, d = raycaster.ray.direction;
  // ray vs. the vertical cage cylinder (axis = world Y through the stage origin)
  const a = d.x * d.x + d.z * d.z, b = 2 * (o.x * d.x + o.z * d.z), c = o.x * o.x + o.z * o.z - CAGE_R * CAGE_R;
  const disc = b * b - 4 * a * c;
  if (disc < 0 || a < 1e-6) return;
  const sq = Math.sqrt(disc);
  let t = (-b - sq) / (2 * a);
  if (t < 0) t = (-b + sq) / (2 * a);
  if (t < 0) return;
  const px = o.x + d.x * t, py = o.y + d.y * t, pz = o.z + d.z * t;
  if (py < CAGE_BOTTOM || py > CAGE_BOTTOM + CAGE_H) return;
  const u = ((Math.atan2(px, pz) / (Math.PI * 2)) + 1) % 1; // CylinderGeometry UV: x=sinθ, z=cosθ
  cageUniforms.uCursorPos.value.set(u, (py - CAGE_BOTTOM) / CAGE_H);
}

/* --- background plexus threads + drifting dust --- */
const plexus = (() => {
  let s = 1234567; const rng = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const pts = [];
  for (let i = 0; i < 150; i++) pts.push(new THREE.Vector3((rng() - 0.5) * 13, -1.4 + rng() * 5, -2.5 - rng() * 3.5));
  const verts = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (pts[i].distanceTo(pts[j]) < 1.7 && Math.random() < 0.8) verts.push(pts[i].x, pts[i].y, pts[i].z, pts[j].x, pts[j].y, pts[j].z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xdfe9f5, transparent: true, opacity: 0.16 }));
  scene.add(lines); return lines;
})();
const dust = (() => {
  const n = 1200, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const rr = Math.sqrt(Math.random()) * 3.4, aa = Math.random() * Math.PI * 2;
    pos[i*3] = Math.cos(aa) * rr; pos[i*3+1] = -1.5 + Math.random() * 4.1; pos[i*3+2] = Math.sin(aa) * rr - 0.6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.055, transparent: true, opacity: 0.6, depthWrite: false }));
  scene.add(pts); return pts;
})();

/* spatial dot grid (v7): faint square-aligned dots on the back wall and
   floor plane give the chamber scale and vertical depth; scene fog fades
   them with distance. Static by design — the atmosphere moves, the grid
   is the measuring ruler. */
{
  const pts = [];
  for (let x = -12; x <= 12.01; x += 0.75) for (let y = -1.5; y <= 6.51; y += 0.75) pts.push(x, y, -10);
  for (let x = -10; x <= 10.01; x += 0.75) for (let z = -10; z <= 6.01; z += 0.75) {
    if (Math.hypot(x, z) > 3.8) pts.push(x, -1.608, z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const dots = new THREE.Points(g, new THREE.PointsMaterial({
    color: 0xe8f0f8, size: 0.05, transparent: true, opacity: 0.16, depthWrite: false,
  }));
  scene.add(dots);
}

/* distant ice ranges (v9): layered ridges in temperature-inversion fog.
   - looming/towering: far range taller, vertically stretched
   - fata morgana: mirrored, shimmering duplicate hanging inverted
   - whiteout flat light: matte slate->snow gradient, pink alpenglow band
     on high faces, groove shading for long-shadow carving
   - blowing-snow band slowly erases lower slopes -> floating peaks
   - vertex shimmer ripples ridgelines like turbulent air layers */
const mountainTime = { value: 0 };
function ridgeGeometry(seed, baseY, maxH) {
  const shape = new THREE.Shape();
  shape.moveTo(-42, baseY - 0.5);
  for (let x = -42; x <= 42; x += 2) {
    const n = Math.pow(Math.abs(Math.sin(x * 0.13 + seed * 2.7) * 0.6 + Math.sin(x * 0.041 + seed * 5.3) * 0.4), 1.5);
    shape.lineTo(x, baseY + n * maxH);
  }
  shape.lineTo(42, baseY - 0.5);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}
function mountainMaterial(baseY, topY, opacity, seed) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: mountainTime, uBaseY: { value: baseY }, uTopY: { value: topY },
      uOpacity: { value: opacity }, uSeed: { value: seed },
    },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: /* glsl */`
      uniform float uTime, uBaseY, uTopY, uSeed;
      varying float vX; varying float vY;
      void main(){
        vX = position.x; vY = position.y;
        vec3 pos = position;
        float hn = clamp((pos.y - uBaseY) / max(uTopY - uBaseY, 0.001), 0.0, 1.0);
        pos.y += sin(pos.x * 1.7 + uTime * 2.0 + uSeed * 17.0) * 0.035 * hn; // shimmering ridgeline
        pos.x += sin(pos.y * 2.3 + uTime * 1.3 + uSeed * 9.0) * 0.015 * hn;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime, uBaseY, uTopY, uOpacity, uSeed;
      varying float vX; varying float vY;
      void main(){
        float hn = clamp((vY - uBaseY) / max(uTopY - uBaseY, 0.001), 0.0, 1.0);
        vec3 slate = vec3(0.34, 0.41, 0.52);
        vec3 snow = vec3(0.84, 0.88, 0.92);
        vec3 pink = vec3(0.99, 0.74, 0.64);
        vec3 col = mix(slate, snow, smoothstep(0.12, 0.78, hn)); // whiteout flat light
        float groove = 0.93 + 0.07 * sin(vX * 2.7 + uSeed * 31.0) * sin(vX * 0.7 - uSeed * 13.0);
        col *= groove; // long-shadow carving
        float glowBand = smoothstep(0.52, 0.82, hn) * (1.0 - smoothstep(0.82, 1.0, hn));
        col = mix(col, pink, glowBand * 0.32); // alpenglow on high faces
        float band = 0.16 + 0.13 * sin(uTime * 0.11 + uSeed * 9.0);
        float wob = sin(vX * 0.9 + uSeed * 7.0 + uTime * 0.3) * 0.05
                  + sin(vX * 0.23 - uSeed * 3.0 - uTime * 0.17) * 0.03;
        float a = uOpacity * smoothstep(band, band + 0.22, hn + wob); // blowing-snow erase
        gl_FragColor = vec4(col, a);
      }`,
  });
}
[
  { z: -34, maxH: 3.2, op: 0.50, seed: 1.7 },
  { z: -26, maxH: 2.3, op: 0.65, seed: 4.2 },
  { z: -19, maxH: 1.7, op: 0.80, seed: 8.1 },
].forEach((cfg) => {
  const baseY = -1.7;
  const geo = ridgeGeometry(cfg.seed, baseY, cfg.maxH);
  const mesh = new THREE.Mesh(geo, mountainMaterial(baseY, baseY + cfg.maxH, cfg.op, cfg.seed));
  mesh.position.set(0, 0, cfg.z); mesh.renderOrder = -5; scene.add(mesh);
  if (cfg.z === -34) { // fata morgana echo: inverted duplicate in the inversion layer
    const mirage = new THREE.Mesh(geo, mountainMaterial(baseY, baseY + cfg.maxH, 0.16, cfg.seed + 40));
    mirage.scale.y = -0.3; mirage.position.set(0, -1.495, cfg.z + 0.5); mirage.renderOrder = -5;
    scene.add(mirage);
  }
});

/* blurred background typography (v10): oversized uppercase words drifting
   on a slow ticker behind the sculpture, heavily blurred (out-of-focus
   backdrop print). Rendered in-scene so it shares fog/depth with the world. */
const typoTex = (() => {
  const sharp = document.createElement('canvas'); sharp.width = 2048; sharp.height = 256;
  const sg = sharp.getContext('2d');
  sg.fillStyle = '#000'; sg.fillRect(0, 0, 2048, 256);
  sg.font = '700 118px "Arial Narrow", Arial, sans-serif';
  try { sg.letterSpacing = '16px'; } catch (e) { /* older canvas impls */ }
  sg.fillStyle = '#fff'; sg.textBaseline = 'middle'; sg.textAlign = 'left';
  sg.fillText('FUNGIBLE  •  POSITIVE SUM  •  ONCHAIN COMMUNITY  •  IGLOO INC  •  ', 10, 140);
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 256;
  const g = cv.getContext('2d');
  try { g.filter = 'blur(7px)'; } catch (e) { /* fall back to sharp */ }
  g.drawImage(sharp, -10, -6);
  try { g.filter = 'none'; } catch (e) { /* noop */ }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
})();
const typoPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(46, 7),
  new THREE.MeshBasicMaterial({ map: typoTex, transparent: true, opacity: 0.13, depthWrite: false, fog: false })
);
typoPlane.position.set(0, 0.9, -15);
typoPlane.renderOrder = -6;
scene.add(typoPlane);

/* ---------------- GPU particle morph system (lit, v2) ---------------- */
const sculpture = new THREE.Group(); sculpture.position.y = 0.08; scene.add(sculpture);
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(SHAPES.linkedin.pos.slice(), 3));
pGeo.setAttribute('aTarget', new THREE.BufferAttribute(SHAPES.linkedin.pos.slice(), 3));
pGeo.setAttribute('aNormal', new THREE.BufferAttribute(SHAPES.linkedin.nrm.slice(), 3));
pGeo.setAttribute('aNormalTarget', new THREE.BufferAttribute(SHAPES.linkedin.nrm.slice(), 3));
pGeo.setAttribute('aDepth', new THREE.BufferAttribute(SHAPES.linkedin.dep.slice(), 1));
pGeo.setAttribute('aDepthTarget', new THREE.BufferAttribute(SHAPES.linkedin.dep.slice(), 1));
let pSeedData = null;
{
  const seeds = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT * 4; i++) seeds[i] = Math.random();
  pSeedData = seeds;
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
}
// Fluid simulation parameters (v6): single source of truth for the
// particle solver tuning — viscosity, cohesion, damping (spring ζ),
// turbulence gain and momentum trail. Mirrored into shader uniforms.
const FLUID = {
  viscosity: 0.55, cohesion: 0.35, damping: 0.98, curlGain: 1.0, momentum: 0.5,
  noiseOsc: 0.05,     // v13: unified-noise breathing amplitude along the baked normal, world units
  noiseFreq: 1.8,     // v13: noise spatial frequency; ~0.55-unit coherent patches (15-25% of avatar width)
  curlMix: 0.22,      // v13: tangential curl offset as a fraction of noiseOsc
  noiseShimmer: 1.0,  // v13: breathing-synced brightness / point-size gain (same noise field)
};
const pUniforms = {
  uTime: { value: 0 }, uMorph: { value: 1 }, uBurst: { value: 0 },
  uStir: { value: 0 },
  uRayO: { value: new THREE.Vector3(999, 999, 999) }, uRayD: { value: new THREE.Vector3(0, 0, 1) },
  uScale: { value: 1000 },
  uSize: { value: isMobile ? 0.039 : 0.03 }, // v13: 1.3x points on mobile (24k) match desktop (45k) visual density
  uOpacity: { value: 0 },
  uFogColor: { value: FOG_COLOR }, uFogDensity: { value: FOG_DENSITY },
  uHaloLift: { value: 1 },
  uViscosity: { value: FLUID.viscosity },
  uCohesion: { value: FLUID.cohesion },
  uCurlGain: { value: FLUID.curlGain },
  uMorphVel: { value: 0 }, // morph spring velocity, fed from the CPU solver
  uPtrDir: { value: new THREE.Vector3(1, 0, 0) }, // pointer velocity dir (local)
  uPulseT: { value: 1 }, uPulseAmp: { value: 0 },
  uNoiseAmp: { value: REDUCED ? 0 : FLUID.noiseOsc },
  uNoiseShimmer: { value: REDUCED ? 0 : FLUID.noiseShimmer },
  uNoiseFreq: { value: FLUID.noiseFreq },
  uCurlMix: { value: REDUCED ? 0 : FLUID.curlMix },
};
const pMat = new THREE.ShaderMaterial({
  uniforms: pUniforms, transparent: true, depthWrite: false,
  vertexShader: /* glsl */`
    attribute vec3 aTarget;
    attribute vec4 aSeed;
    attribute vec3 aNormal;
    attribute vec3 aNormalTarget;
    attribute float aDepth;
    attribute float aDepthTarget;
    uniform float uTime, uMorph, uBurst, uStir, uScale, uSize, uViscosity, uCohesion, uCurlGain, uMorphVel, uNoiseAmp, uNoiseShimmer, uNoiseFreq, uCurlMix;
    uniform vec3 uRayO, uRayD, uPtrDir;
    varying float vShade, vGlow, vY, vAO, vDepth, vShimmer;
    varying vec3 vNormal;
    varying vec3 vNormalW;
    varying vec3 vLocalPos;
    // true curl noise (v5): finite-difference curl of a trig vector field
    // — divergence-free, so the flow swirls coherently like a liquid
    // instead of pushing particles around independently.
    vec3 curlField(vec3 p, float t){
      vec3 sp = p * 1.35 + vec3(aSeed.x * 6.2831, aSeed.y * 6.2831, aSeed.z * 6.2831);
      return vec3(
        sin(sp.y * 1.4 + t * 1.25) + sin(sp.z * 1.9 - t * 0.9),
        sin(sp.z * 1.2 - t * 1.05) + sin(sp.x * 1.6 + t * 0.75),
        sin(sp.x * 1.8 + t * 0.85) + sin(sp.y * 1.1 - t * 1.15));
    }
    vec3 curlOf(vec3 p, float t){
      float e = 0.14;
      vec3 dx = curlField(p + vec3(e, 0.0, 0.0), t) - curlField(p - vec3(e, 0.0, 0.0), t);
      vec3 dy = curlField(p + vec3(0.0, e, 0.0), t) - curlField(p - vec3(0.0, e, 0.0), t);
      vec3 dz = curlField(p + vec3(0.0, 0.0, e), t) - curlField(p - vec3(0.0, 0.0, e), t);
      return vec3(dy.z - dz.y, dz.x - dx.z, dx.y - dy.x);
    }
    vec3 curlish(vec3 p, float t){
      // two octaves: broad coherent swirl + finer internal turbulence.
      // Neighbours sample nearly the same field, which is what makes
      // clusters move together (cohesion) instead of independently.
      vec3 c1 = curlOf(p, t);
      vec3 c2 = curlOf(p * 2.6 + vec3(3.7), t * 1.6);
      return normalize(c1 * 0.20 + c2 * 0.07 + vec3(0.001));
    }
    // Unified 3D gradient noise (v13): ONE scalar field drives every
    // particle simultaneously. 2-octave Perlin-style gradient noise --
    // smoother than value noise (no lattice grid artifacts when tied
    // to both displacement and brightness) and cheaper than the old
    // 3-octave value FBM's 24 lattice lookups -- centred to ~[-1, 1].
    // The single value both displaces the point along its baked normal
    // and (via vShimmer) modulates brightness: swelling patches
    // brighten as they expand, sinking patches dim.
    float hash31(vec3 p){
      p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.37));
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }
    vec3 gradDir(vec3 p){ // pseudo-random unit gradient per lattice corner
      float h1 = hash31(p);
      float h2 = hash31(p + vec3(19.19, 7.77, 3.13));
      float th = h1 * 6.2831853;
      float z = h2 * 2.0 - 1.0;
      float r = sqrt(max(0.0, 1.0 - z * z));
      return vec3(r * cos(th), r * sin(th), z);
    }
    float gradNoise(vec3 x){
      vec3 i = floor(x);
      vec3 f = fract(x);
      vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); // quintic fade (C2)
      float n000 = dot(gradDir(i), f);
      float n100 = dot(gradDir(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));
      float n010 = dot(gradDir(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));
      float n110 = dot(gradDir(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));
      float n001 = dot(gradDir(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));
      float n101 = dot(gradDir(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));
      float n011 = dot(gradDir(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));
      float n111 = dot(gradDir(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));
      return mix(
        mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
        mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y), u.z);
    }
    float gnoise2(vec3 x){ // 2 octaves, clamped centred [-1, 1]
      float v = 0.68 * gradNoise(x) + 0.32 * gradNoise(x * 2.07 + vec3(5.2, 1.3, 2.8));
      return clamp(v * 1.55, -1.0, 1.0);
    }
    void main(){
      // per-particle staggered smootherstep: delayed springs, no straight shots
      float t = clamp(uMorph * (1.0 + uViscosity * 0.55) - aSeed.x * (0.22 + uViscosity * 0.38), 0.0, 1.0);
      float te = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
      vec3 pos = mix(position, aTarget, te);
      float morphCurve = sin(3.14159 * clamp(uMorph, 0.0, 1.0)); // peaks mid-flight
      // swirl around the vertical axis while transitioning
      float ang = (uBurst * 2.3 + morphCurve * 1.35) * (aSeed.x - 0.35) * (0.75 + uViscosity * 0.5);
      float ca = cos(ang), sa = sin(ang);
      pos.xz = mat2(ca, -sa, sa, ca) * pos.xz;
      vec3 anchor = pos; // v13: spring-interpolated rest point (from/to shapes mixed at te, swirled) -- noise samples THIS, never the raw target
      // baked analytic normals (v13): interpolated with the morph like
      // positions and rotated by the same swirl as pos.xz above; guarded
      // against degenerate mixes of opposing normals.
      vec3 nMix = mix(aNormal, aNormalTarget, te);
      float nLen = length(nMix);
      vec3 nLocal = nLen > 0.0001 ? nMix / nLen : vec3(0.0, 1.0, 0.0);
      nLocal.xz = mat2(ca, -sa, sa, ca) * nLocal.xz;
      nLocal = normalize(nLocal);
      float shapeDepth = mix(aDepth, aDepthTarget, te); // 0 core .. 1 surface (baked per sampler)
      // curl-noise advection (mid-morph strongest) + burst spray
      float curlAmt = (0.028 + uBurst * 0.62 + morphCurve * 0.30 + uStir * 0.16) * (0.55 + uViscosity * 0.75) * uCurlGain; // 0.028 = faint idle flow (v12 breathing carries settled motion)
      vec3 curlDisp = curlish(pos, uTime) * curlAmt * (0.25 + aSeed.w * 0.55);
      float curlLen = length(curlDisp);
      if (curlLen > 0.60) curlDisp *= 0.60 / curlLen; // stability clamp: bounded advection
      pos += curlDisp;
      // cohesion: gentle attraction toward the shared morph-path midpoint,
      // strongest mid-flight — clusters tighten instead of dispersing evenly
      vec3 pathMid = (position + aTarget) * 0.5;
      pos += (pathMid - pos) * (uCohesion * 0.22 * (0.4 + morphCurve));
      // momentum: trail slightly behind the morph velocity direction
      // (velocity comes from the CPU spring solver — damping is physical)
      vec3 mVel = (aTarget - position) * uMorphVel;
      float mSpeed = length(mVel);
      if (mSpeed > 0.0001) pos -= (mVel / mSpeed) * min(mSpeed * 0.045 * (0.5 + uViscosity), 0.10);
      vec3 dir = normalize(vec3(sin(aSeed.x*39.7), cos(aSeed.y*31.3), sin(aSeed.z*47.9)) + vec3(0.0001));
      vec3 radial = normalize(pos + vec3(0.0001, 0.35, 0.0001));
      float burstAmt = uBurst * (0.35 + aSeed.w * 0.85);
      pos += dir * burstAmt * 0.32 + radial * burstAmt * 0.25;
      pos.y += uBurst * (0.10 + aSeed.z * 0.25) * smoothstep(0.1, 1.2, position.y); // upward surge
      // --- unified-noise breathing along the baked normal (v13) ---
      // gnoise2 sampled at the spring-interpolated anchor (pos after
      // the te morph mix + swirl): during morphs it tracks the
      // in-flight blend rather than snapping to the target shape, and
      // breathGate holds amplitude ~0 until each particle arrives.
      // Normal component = breathing swell; tangential component
      // reuses the curl direction already computed for curlDisp
      // (projected onto the tangent plane, uCurlMix of noiseOsc) for
      // organic surface flow instead of pure in-and-out pumping.
      // Depth scale keeps the core quiet: the surface breathes while
      // interior points barely move, so nothing clumps at the centre.
      float settledP = smoothstep(0.80, 0.98, te);
      float breathGate = settledP
        * (1.0 - clamp(morphCurve, 0.0, 1.0) * 0.85)
        * (1.0 - clamp(uBurst, 0.0, 1.0) * 0.85)
        * (1.0 - clamp(uStir, 0.0, 1.0) * 0.55);
      float edgeTaper = 1.0 - 0.55 * smoothstep(1.02, 1.55, length(anchor));
      float depthScale = mix(0.20, 1.0, smoothstep(0.15, 0.95, shapeDepth));
      float breathN = gnoise2(anchor * uNoiseFreq + vec3(0.0, uTime * 0.35, uTime * 0.22));
      vec3 tangRaw = curlDisp - nLocal * dot(curlDisp, nLocal);
      float tangLen = length(tangRaw);
      vec3 tangDir = tangLen > 0.0001 ? tangRaw / tangLen : vec3(0.0);
      vec3 breathDisp = (nLocal * breathN + tangDir * uCurlMix) * uNoiseAmp * breathGate * edgeTaper * depthScale;
      pos += breathDisp;
      // v13 shimmer remap: gentle centred curve -- swelling patches
      // catch light without tripping bloom / ACES highlights.
      float shimN = smoothstep(0.15, 0.9, breathN * 0.5 + 0.5) * 2.0 - 1.0;
      vShimmer = shimN * breathGate * edgeTaper * uNoiseShimmer;
      // viscous boundary compression (v5): radial overshoot past the cage
      // is absorbed so particles slide tangentially along the boundary
      // and pile up naturally instead of clipping through it.
      {
        // v13 headroom: GPU-only settled displacement (breathing +
        // tangential curl -- invisible to the CPU sampler) must fit
        // inside the cage, so the soft wall sits noiseOsc*(1+curlMix)
        // plus idle-curl margin (~0.03) inside CAGE_R; the hard
        // post-stir clamp below remains the absolute 1.58 boundary.
        float softLim = 1.58 * (1.0 - 0.10 * uViscosity) - (uNoiseAmp * (1.0 + uCurlMix) + 0.03);
        float rrC = length(pos.xz);
        if (rrC > softLim) {
          // convert radial overshoot into tangential slide along the cage:
          // radius compresses, angle advances — particles pile up and
          // redistribute around the boundary instead of clipping through
          float over = rrC - softLim;
          float targetR = softLim + over * (0.16 - 0.05 * uViscosity);
          float slide = over * 0.5;
          float cs = cos(slide), sn = sin(slide);
          vec2 dir2 = pos.xz / max(rrC, 0.0001);
          pos.xz = vec2(dir2.x * cs - dir2.y * sn, dir2.x * sn + dir2.y * cs) * targetR;
        }
        float floorLim = -1.30;
        if (pos.y < floorLim) pos.y = floorLim + (floorLim - pos.y) * 0.40; // damped rebound off the floor
        float ceilLim = 2.05;
        if (pos.y > ceilLim) pos.y = ceilLim - (pos.y - ceilLim) * 0.45; // damped rebound off the ceiling
      }
      // radial stir from the pointer ray (closest point on the ray line)
      vec3 rel = pos - uRayO;
      float tt = clamp(dot(rel, uRayD), 0.0, 14.0);
      vec3 closest = uRayO + uRayD * tt;
      vec3 awayV = pos - closest;
      float distR = length(awayV);
      float gate = smoothstep(1.5, 3.5, tt) * (1.0 - smoothstep(14.0, 18.0, tt));
      float stirF = uStir * smoothstep(1.25, 0.08, distR) * gate;
      vec3 stirDir = normalize(awayV + vec3(0.0001));
      pos += stirDir * stirF * (0.35 + uStir * 0.45); // high-velocity radial scatter
      pos += uPtrDir * stirF * 0.30; // stretch along pointer motion: pouring liquid
      pos += uRayD * stirF * 0.10; // depth stretch along the ray
      // hard post-stir cage clamp: pointer energy can never push the
      // cloud outside the collision cylinder
      {
        float rrS = length(pos.xz);
        if (rrS > 1.58) pos.xz *= (1.58 + (rrS - 1.58) * 0.15) / max(rrS, 0.0001);
      }
      // nLocal (baked analytic normal, interpolated at the anchor above)
      // is shared by the v13 breathing displacement and this shading.
      vNormal = normalize(normalMatrix * nLocal);
      vNormalW = normalize(mat3(modelMatrix) * nLocal);
      vLocalPos = pos;
      // AO approximation: darker toward the axis and the lower body
      float radialD = length(pos.xz);
      vAO = (0.74 + 0.26 * smoothstep(0.05, 0.95, radialD))
          * (0.80 + 0.20 * smoothstep(-1.2, 1.0, pos.y))
          * (0.92 + aSeed.w * 0.16);
      vGlow = clamp(uBurst * (0.45 + aSeed.z * 0.75) + stirF * 2.2 + morphCurve * 0.18 * (0.4 + aSeed.x * 0.6), 0.0, 1.3);
      vShade = aSeed.w;
      vY = clamp(pos.y * 0.45 + 0.5, 0.0, 1.0);
      vec4 mv = modelViewMatrix * vec4(pos, 1.0);
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
      gl_PointSize = uSize * (0.65 + aSeed.y * 0.8) * (1.0 + vShimmer * 0.06) * uScale / max(0.1, -mv.z); // v13: shimmer +-6%
    }`,
  fragmentShader: /* glsl */`
    uniform float uOpacity, uFogDensity, uHaloLift, uPulseT, uPulseAmp;
    uniform vec3 uFogColor;
    varying float vShade, vGlow, vY, vAO, vDepth, vShimmer;
    varying vec3 vNormal;
    varying vec3 vNormalW;
    varying vec3 vLocalPos;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      // wrap-diffuse from the overhead key light (soft fake SSS terminator)
      vec3 L = normalize(vec3(-0.30, 0.82, 0.49));
      float diff = dot(normalize(vNormal), L);
      float wrap = clamp((diff + 0.65) / 1.45, 0.0, 1.0);
      float lum = clamp(wrap * 0.72 + vY * 0.38, 0.0, 1.0) * vAO * (0.90 + vShade * 0.18);
      // halo key light: upward-facing particle surfaces catch the ring light
      float upFacing = clamp(vNormalW.y * 0.5 + 0.5, 0.0, 1.0);
      float topTerm = smoothstep(0.55, 0.98, upFacing);
      lum = clamp(mix(lum, 1.05, topTerm * 0.38 * uHaloLift), 0.0, 1.15);
      lum = clamp(lum + vShimmer * 0.06, 0.0, 1.15); // v13: remapped shimmer, subtle under the bloom threshold
      vec3 shadow = vec3(0.40, 0.47, 0.58);
      vec3 mid = vec3(0.70, 0.76, 0.84);
      vec3 lite = vec3(0.93, 0.96, 1.0);
      vec3 col = mix(shadow, mid, smoothstep(0.02, 0.55, lum));
      col = mix(col, lite, smoothstep(0.52, 1.0, lum));
      col += vec3(0.20, 0.23, 0.26) * pow(upFacing, 3.0) * uHaloLift;
      // icy cyan-white emissive flare sweeping across the volume (v10)
      vec3 pulseC = mix(vec3(0.45, 0.30, 0.25), vec3(-0.45, 0.05, 0.25), clamp(uPulseT, 0.0, 1.0));
      float pulseD = length(vLocalPos - pulseC);
      float pulseGlow = exp(-pulseD * pulseD * 7.0) * uPulseAmp * (1.0 - clamp(uPulseT, 0.0, 1.0));
      col = mix(col, vec3(0.82, 0.97, 1.05), clamp(pulseGlow, 0.0, 1.0) * 0.85);
      col += vec3(0.35, 0.55, 0.65) * pulseGlow * 0.6;
      col = mix(col, vec3(0.85, 0.97, 1.02), clamp(vGlow, 0.0, 1.0) * 0.5);
      float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
      col = mix(col, uFogColor, fogF * 0.85);
      gl_FragColor = vec4(col, smoothstep(0.5, 0.32, d) * uOpacity);
    }`,
});
const particles = new THREE.Points(pGeo, pMat);
particles.frustumCulled = false;
particles.renderOrder = 2;
sculpture.add(particles);

/* ---------------- post: controlled HDR bloom (v2) ---------------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(stage.clientWidth, stage.clientHeight), 0.38, 0.5, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------------- in-scene floor HUD (v3): labels + bracket on the plinth ----------------
   The selector lives IN the 3D scene on the plinth top (like the original):
   SDF-texture labels ride a carousel arc, the bracket reticle tracks the
   active label, and the current label scrambles in sync with the morph spring.
   MeshBasicMaterial with fog:true gives depth blending into the atmosphere. */
const SCRAMBLE_CHARS = '!<>-_\\/[]{}=+*^?#01';
let carouselFloat = 1, carouselFrom = 1, carouselTo = 1;
const labelTextures = {}, labelMeshes = {};
/* SDF text (v4): each label is rasterised once to a canvas, then a
   two-pass chamfer distance transform converts glyph coverage into a
   signed-distance field stored in a texture. The fragment shader
   reconstructs crisp edges at any scale with fwidth(), applies the
   RGB-split glitch by sampling the field at three offsets, and depth-
   blends into the scene fog — the same scene layer and post chain as
   the particles. This replaces the v3 raster canvas textures. */
function computeSdf(srcCv, outCv) {
  const w = srcCv.width, h = srcCv.height;
  const sdata = srcCv.getContext('2d').getImageData(0, 0, w, h).data;
  const inside = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) inside[i] = sdata[i * 4] > 110 ? 1 : 0;
  const SQ2 = 1.41421, INF = 1e5;
  function chamfer(toForeground) {
    const dist = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) dist[i] = (toForeground ? inside[i] === 1 : inside[i] === 0) ? 0 : INF;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const idx = y * w + x; let d = dist[idx];
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
      if (y > 0) {
        d = Math.min(d, dist[idx - w] + 1);
        if (x > 0) d = Math.min(d, dist[idx - w - 1] + SQ2);
        if (x < w - 1) d = Math.min(d, dist[idx - w + 1] + SQ2);
      }
      dist[idx] = d;
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const idx = y * w + x; let d = dist[idx];
      if (x < w - 1) d = Math.min(d, dist[idx + 1] + 1);
      if (y < h - 1) {
        d = Math.min(d, dist[idx + w] + 1);
        if (x < w - 1) d = Math.min(d, dist[idx + w + 1] + SQ2);
        if (x > 0) d = Math.min(d, dist[idx + w - 1] + SQ2);
      }
      dist[idx] = d;
    }
    return dist;
  }
  const dToBg = chamfer(false); // distance to nearest background pixel
  const dToFg = chamfer(true);  // distance to nearest foreground pixel
  const octx = outCv.getContext('2d');
  const out = octx.createImageData(w, h);
  const od = out.data, RANGE = 13;
  for (let i = 0; i < w * h; i++) {
    const signed = inside[i] ? dToBg[i] : -dToFg[i];
    const v = Math.round(clamp(0.5 + signed / RANGE, 0, 1) * 255);
    od[i * 4] = v; od[i * 4 + 1] = v; od[i * 4 + 2] = v; od[i * 4 + 3] = 255;
  }
  octx.putImageData(out, 0, 0);
}
function sdfLabelMaterial(tex) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: tex }, uOpacity: { value: 1 }, uGlitch: { value: 0 },
      uFogColor: { value: FOG_COLOR }, uFogDensity: { value: FOG_DENSITY },
    },
    transparent: true, depthWrite: false, fog: false,
    vertexShader: /* glsl */`
      varying vec2 vUv; varying float vDepth;
      void main(){
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uMap;
      uniform float uOpacity, uGlitch, uFogDensity;
      uniform vec3 uFogColor;
      varying vec2 vUv; varying float vDepth;
      float alphaAt(vec2 uv){
        float sdf = texture2D(uMap, clamp(uv, 0.001, 0.999)).r;
        float w = fwidth(sdf) * 0.9 + 0.004;
        return smoothstep(0.5 - w, 0.5 + w, sdf);
      }
      void main(){
        vec2 off = vec2(uGlitch * 0.014, 0.0);
        float aR = alphaAt(vUv + off);
        float aG = alphaAt(vUv);
        float aB = alphaAt(vUv - off);
        float a = max(max(aR, aG), aB);
        if (a < 0.003) discard;
        vec3 rgb = vec3(aR, aG, aB) / max(a, 0.0001);
        float fogF = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
        rgb = mix(rgb, uFogColor, clamp(fogF * 1.4, 0.0, 1.0));
        gl_FragColor = vec4(rgb, a * uOpacity * (1.0 - fogF * 0.55));
      }`,
  });
}
function drawLabelText(id, text, p = 1, glitch = 0) {
  const rec = labelTextures[id]; if (!rec) return;
  const W = 512, H = 128;
  const g = rec.src.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  g.font = '500 56px "IBM Plex Mono", monospace';
  try { g.letterSpacing = '9px'; } catch (e) { /* older canvas impls */ }
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
  let txt = text.toUpperCase();
  if (!REDUCED && p < 0.99) {
    const done = Math.floor(p * txt.length);
    txt = txt.slice(0, done) + txt.slice(done).split('').map(ch =>
      ch === ' ' ? ' ' : SCRAMBLE_CHARS[(Math.random() * SCRAMBLE_CHARS.length) | 0]).join('');
  }
  g.fillText(txt, 256, 68);
  computeSdf(rec.src, rec.sdfCv);
  rec.tex.needsUpdate = true;
  const mesh = labelMeshes[id];
  if (mesh) mesh.material.uniforms.uGlitch.value = glitch;
}

PLATFORMS.forEach((pl) => {
  const src = document.createElement('canvas'); src.width = 512; src.height = 128;
  const sdfCv = document.createElement('canvas'); sdfCv.width = 512; sdfCv.height = 128;
  const tex = new THREE.CanvasTexture(sdfCv);
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4; // raw SDF field — no colour-space conversion
  labelTextures[pl.id] = { src, sdfCv, tex };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.375),
    sdfLabelMaterial(tex)
  );
  mesh.rotation.order = 'YXZ'; mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = 5;
  plinth.add(mesh);
  labelMeshes[pl.id] = mesh;
  drawLabelText(pl.id, pl.label, 1, 0);
});
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() =>
  PLATFORMS.forEach((pl) => drawLabelText(pl.id, pl.label, 1, 0)));
// bracket reticle: four corner L-strips riding the current label
const bracket = new THREE.Group(); bracket.rotation.order = 'YXZ'; plinth.add(bracket);
{
  const bm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, fog: true, depthWrite: false });
  const BW = 0.84, BH = 0.25, HL = 0.24, VL = 0.17, TH = 0.022;
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
    const h = new THREE.Mesh(new THREE.PlaneGeometry(HL, TH), bm);
    h.position.set(sx * (BW - HL / 2), sy * BH, 0.02); h.renderOrder = 6; bracket.add(h);
    const v = new THREE.Mesh(new THREE.PlaneGeometry(TH, VL), bm);
    v.position.set(sx * BW, sy * (BH - VL / 2), 0.02); v.renderOrder = 6; bracket.add(v);
  });
  bracket.userData.mat = bm;
}
function carouselDelta(i) { let d = ((i - carouselFloat) % 3 + 3) % 3; if (d > 1.5) d -= 3; return d; }
function updateFloorHud() {
  PLATFORMS.forEach((pl, i) => {
    const d = carouselDelta(i), a = d * 0.62, mesh = labelMeshes[pl.id], ad = Math.abs(d);
    mesh.position.set(Math.sin(a) * 1.55, -1.272, Math.cos(a) * 1.55);
    mesh.rotation.y = a;
    const sc = 1 + 0.14 * clamp(1 - ad, 0, 1);
    mesh.scale.set(sc, sc, 1);
    mesh.material.uniforms.uOpacity.value = clamp(1.12 - ad * 0.72, 0, 1);
    mesh.visible = ad < 1.45;
  });
  const cd = carouselDelta(currentIdx), ca = cd * 0.62;
  bracket.position.set(Math.sin(ca) * 1.55, -1.260, Math.cos(ca) * 1.55);
  bracket.rotation.y = ca;
  const grip = 1 + clamp(Math.abs(morphSpring.v) * 0.10, 0, 0.22); // brackets breathe with spring velocity
  bracket.scale.set(grip, grip, 1);
  bracket.userData.mat.opacity = 0.88 + 0.12 * clamp(1 - Math.abs(cd), 0, 1);
  if (morphSpring.active) { // scramble locked to the morph timer
    const pp = clamp(morphSpring.x, 0, 1);
    drawLabelText(PLATFORMS[currentIdx].id, PLATFORMS[currentIdx].label, 1 - Math.pow(1 - pp, 3), Math.sin(Math.PI * pp));
  } else {
    const gu = labelMeshes[PLATFORMS[currentIdx].id].material.uniforms.uGlitch;
    if (gu.value !== 0) gu.value = 0; // settle: no permanent RGB fringe
  }
}

/* ---------------- HUD: selector + scramble ---------------- */
const selWrap = document.querySelector('.hud-selector');
const selPrevEl = document.getElementById('selPrev');
const selNextEl = document.getElementById('selNext');
const selCurEl = document.getElementById('selCurrent');
const curLabelEl = document.getElementById('curLabel');
const announcer = document.getElementById('announcer');
const SCRAMBLE = '!<>-_\\/[]{}=+*^?#01';
function renderSelector() {
  const prev = PLATFORMS[(currentIdx + PLATFORMS.length - 1) % PLATFORMS.length];
  const cur = PLATFORMS[currentIdx];
  const next = PLATFORMS[(currentIdx + 1) % PLATFORMS.length];
  selPrevEl.textContent = prev.label;
  selNextEl.textContent = next.label;
  curLabelEl.textContent = cur.label;
  selCurEl.href = cur.url;
  selCurEl.setAttribute('aria-label', `Open Igloo on ${cur.label} (external)`);
  announcer.textContent = `Particle sculpture showing the ${cur.label} shape.`;
}
// scramble driven by morph progress p (0 = noise, 1 = resolved)
function setScrambleProgress(text, p) {
  if (REDUCED || p >= 0.985) { curLabelEl.textContent = text; return; }
  const done = Math.floor(p * text.length);
  curLabelEl.textContent = text.slice(0, done) + text.slice(done).split('').map(ch =>
    ch === ' ' ? ' ' : SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0]).join('');
}

/* SVG viewBox normalization (v5): trim each HUD icon's viewBox to its
   actual geometry via getBBox() so strokes can never overflow their
   button containers, whatever the source art's padding. */
document.querySelectorAll('svg').forEach((svg) => {
  try {
    const b = svg.getBBox();
    if (b && b.width > 0 && b.height > 0) {
      const pad = 2;
      svg.setAttribute('viewBox', `${(b.x - pad).toFixed(2)} ${(b.y - pad).toFixed(2)} ${(b.width + pad * 2).toFixed(2)} ${(b.height + pad * 2).toFixed(2)}`);
      svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    }
  } catch (e) { /* hidden icons have no box until shown */ }
});

/* ---------------- morph spring + switching ---------------- */
// JS spring-integrated morph driver: stiffness k, damping ratio ζ=1.05
// (slightly overdamped — decisive settle, no vertical overshoot column).
const morphSpring = { x: 1, v: 0, active: false };
const SPRING_K = 26, SPRING_C = 2 * FLUID.damping * Math.sqrt(26); // ζ from FLUID config (near-critical)
function blendShapeData(a, b, t) { // rapid re-switch: bake the in-flight blend (pos + normal + depth)
  const pos = new Float32Array(COUNT * 3), nrm = new Float32Array(COUNT * 3), dep = new Float32Array(COUNT);
  for (let i = 0; i < COUNT * 3; i++) pos[i] = lerp(a.pos[i], b.pos[i], t);
  for (let i = 0; i < COUNT; i++) dep[i] = lerp(a.dep[i], b.dep[i], t);
  for (let i = 0; i < COUNT; i++) {
    const j = i * 3;
    let nx = lerp(a.nrm[j], b.nrm[j], t), ny = lerp(a.nrm[j + 1], b.nrm[j + 1], t), nz = lerp(a.nrm[j + 2], b.nrm[j + 2], t);
    const l = Math.hypot(nx, ny, nz);
    if (l > 1e-6) { nx /= l; ny /= l; nz /= l; } else { nx = 0; ny = 1; nz = 0; }
    nrm[j] = nx; nrm[j + 1] = ny; nrm[j + 2] = nz;
  }
  return { pos, nrm, dep };
}
let curFromShape = SHAPES.linkedin, curToShape = SHAPES.linkedin;
let lastSwitchDir = 1, chimePlayed = false;
function switchTo(idx, dir = 1, intensity = 1) {
  idx = ((idx % PLATFORMS.length) + PLATFORMS.length) % PLATFORMS.length;
  if (idx === currentIdx && !morphSpring.active) { renderSelector(); return; }
  if (morphSpring.active) { // rapid re-switch: start from the current blended shape, no snap
    const blend = clamp(morphSpring.x, 0, 1);
    curFromShape = blendShapeData(curFromShape, curToShape, blend); // pos+normal+depth, no attribute snap
  } else curFromShape = curToShape;
  curToShape = SHAPES[PLATFORMS[idx].id];
  currentIdx = idx; lastSwitchDir = dir;
  carouselFrom = carouselFloat;
  { let cand = carouselTo + dir; while ((((cand % 3) + 3) % 3) !== idx) cand += dir; carouselTo = cand; }
  pGeo.attributes.position.array.set(curFromShape.pos);
  pGeo.attributes.position.needsUpdate = true;
  pGeo.setAttribute('aTarget', new THREE.BufferAttribute(curToShape.pos.slice(), 3));
  pGeo.attributes.aNormal.array.set(curFromShape.nrm);
  pGeo.attributes.aNormal.needsUpdate = true;
  pGeo.setAttribute('aNormalTarget', new THREE.BufferAttribute(curToShape.nrm.slice(), 3));
  pGeo.attributes.aDepth.array.set(curFromShape.dep);
  pGeo.attributes.aDepth.needsUpdate = true;
  pGeo.setAttribute('aDepthTarget', new THREE.BufferAttribute(curToShape.dep.slice(), 1));
  morphSpring.x = 0; morphSpring.v = 2.4; morphSpring.active = true; chimePlayed = false;
  gsap.killTweensOf(pUniforms.uBurst);
  const peak = REDUCED ? 0.25 : 1.0;
  gsap.timeline()
    .to(pUniforms.uBurst, { value: peak, duration: 0.32, ease: 'power2.out' })
    .to(pUniforms.uBurst, { value: 0, duration: REDUCED ? 0.3 : 1.25, ease: 'power2.inOut' });
  gsap.fromTo(plinth.position, { x: dir * 0.45 }, { x: 0, duration: 2.6, ease: 'power3.out', overwrite: 'auto' });
  gsap.fromTo(halo.scale, { x: 1, y: 1, z: 1 }, { x: 1.045, y: 1, z: 1.045, duration: 0.45, yoyo: true, repeat: 1, ease: 'power2.out' });
  gsap.fromTo(haloLight, { intensity: 68 }, { intensity: 40, duration: 1.1, ease: 'power2.out', overwrite: 'auto' });
  gsap.fromTo(haloSpot, { intensity: 65 }, { intensity: 42, duration: 1.1, ease: 'power2.out', overwrite: 'auto' });
  gsap.fromTo(pUniforms.uHaloLift, { value: 1.55 }, { value: 1, duration: 1.1, ease: 'power2.out', overwrite: 'auto' });
  gsap.killTweensOf(pUniforms.uPulseT); gsap.killTweensOf(pUniforms.uPulseAmp);
  pUniforms.uPulseT.value = 0; pUniforms.uPulseAmp.value = 1.15;
  gsap.to(pUniforms.uPulseT, { value: 1, duration: 1.15, ease: 'power2.inOut' });
  gsap.to(pUniforms.uPulseAmp, { value: 0, duration: 1.15, ease: 'power2.out' });
  // cage hits during the burst are spawned from real sampled contacts
  // in sampleCollisions() — the web only lights where particles arrive
  rotVel += dir * 0.55;
  AudioEngine.whoosh(intensity);
  renderSelector();
  selCurEl.classList.remove('glitching'); void selCurEl.offsetWidth; selCurEl.classList.add('glitching');
}
const nextPlatform = (i = 1) => switchTo(currentIdx + 1, 1, i);
const prevPlatform = (i = 1) => switchTo(currentIdx - 1, -1, i);
selNextEl.addEventListener('click', () => nextPlatform());
selPrevEl.addEventListener('click', () => prevPlatform());
document.getElementById('arrowNext').addEventListener('click', () => nextPlatform());
document.getElementById('arrowPrev').addEventListener('click', () => prevPlatform());
document.getElementById('wordmark').addEventListener('click', (e) => { e.preventDefault(); switchTo(1, 1); });
document.getElementById('soundBtn').addEventListener('click', () => AudioEngine.setOn(!AudioEngine.on));
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') nextPlatform();
  else if (e.key === 'ArrowLeft') prevPlatform();
  else if (e.key === '1') switchTo(0, 1);
  else if (e.key === '2') switchTo(1, 1);
  else if (e.key === '3') switchTo(2, 1);
  else if (e.key.toLowerCase() === 'm') AudioEngine.setOn(!AudioEngine.on);
});

/* ---------------- pointer: drag rotate / ray stir / swipe ---------------- */
let dragging = false, lastX = 0, lastY = 0, downX = 0, downY = 0, downT = 0;
let rotVel = 0, stirTarget = 0, lastDragDx = 0;
let idleYawBase = 0; // nearest frontal yaw captured at morph settle (reduced-motion rest pose)
let autoTheta = 0;   // v13 auto-rotate phase (wrapped 0..2pi); displayed yaw = autoYawFromTheta(autoTheta)
let autoEngaged = true; // v13: auto-rotate blends in only once drag-fling velocity decays below threshold
const AUTO_ROT_SPEED = 0.16;  // rad/s average auto-rotation rate
const AUTO_ROT_DWELL = 0.55;  // frontal-dwell shaping depth: slows the front, speeds the back (0 = uniform spin)
function autoYawFromTheta(th) { return th - AUTO_ROT_DWELL * Math.sin(th); }
function syncAutoThetaToYaw(yaw) { // v13: exact Newton-Raphson inverse of yaw = th - A*sin(th)
  let theta = yaw;
  for (let i = 0; i < 4; i++) theta -= (theta - AUTO_ROT_DWELL * Math.sin(theta) - yaw) / (1 - AUTO_ROT_DWELL * Math.cos(theta));
  autoTheta = ((theta % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2); // wrapped phase: no long-tab float drift
}
let pointerSeen = false;
const pointerNDC = new THREE.Vector2(0, 0);
const prevPointerNDC = new THREE.Vector2(0, 0);
const ptrVel = new THREE.Vector2(0, 0);
const _camRight = new THREE.Vector3(), _camUp = new THREE.Vector3(), _ptrWorld = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
function updatePointerNDC(clientX, clientY) {
  const r = stage.getBoundingClientRect();
  pointerNDC.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  pointerSeen = true;
}
stage.addEventListener('pointerdown', (e) => {
  dragging = true; stage.classList.add('dragging');
  stage.setPointerCapture(e.pointerId);
  lastX = downX = e.clientX; lastY = downY = e.clientY; downT = performance.now();
  rotVel = 0; lastDragDx = 0;
  document.getElementById('hint').classList.add('gone');
  updatePointerNDC(e.clientX, e.clientY);
  ringsFrozen = Math.abs(pointerNDC.x) < 0.55 && Math.abs(pointerNDC.y) < 0.65; // press on avatar: rings stop
});
stage.addEventListener('pointermove', (e) => {
  updatePointerNDC(e.clientX, e.clientY);
  if (!dragging) { stirTarget = 0.5; return; }
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  lastDragDx = lerp(lastDragDx, dx, 0.5);
  sculpture.rotation.y += dx * 0.006;
  sculpture.rotation.x = clamp(sculpture.rotation.x + dy * 0.003, -0.45, 0.5);
  rotVel = lerp(rotVel, dx * 0.09, 0.45);
  stirTarget = clamp(Math.abs(dx) * 0.10 + Math.abs(dy) * 0.05, 0.15, 1);
});
function endDrag(e) {
  if (!dragging) return;
  ringsFrozen = false; // release: ring set resumes
  syncAutoThetaToYaw(sculpture.rotation.y); // v12: auto-rotate resumes from the released pose (no snap-back)
  dragging = false; stage.classList.remove('dragging');
  const totalDx = e.clientX - downX;
  const quick = performance.now() - downT < 350;
  const intensity = clamp(0.7 + Math.abs(lastDragDx) * 0.05, 0.7, 1.7); // whoosh ∝ drag velocity
  if (Math.abs(totalDx) > 110) (totalDx < 0 ? nextPlatform : prevPlatform)(intensity);
  else if (quick && Math.abs(totalDx) < 6 && Math.abs(e.clientY - downY) < 6) {
    const r = stage.getBoundingClientRect();
    ((e.clientX - r.left) > r.width / 2 ? nextPlatform : prevPlatform)(1);
  }
  stirTarget = 0;
}
stage.addEventListener('pointerup', endDrag);
stage.addEventListener('pointercancel', endDrag);
stage.addEventListener('pointerleave', () => { pointerSeen = false; stirTarget = 0; ringsFrozen = false; });

/* ---------------- resize / adaptive resolution ---------------- */
let camBaseY = 2.2, camBaseZ = 7.2, camLookY = 0.32;
function onResize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  const aspect = w / h;
  camera.aspect = aspect;
  // Responsive framing (v4): widen the FOV on portrait viewports and pull
  // the camera back until the cage + floor labels (bounding radius 1.85)
  // sit inside the middle ~60% of the frame width, with the halo-to-floor
  // span kept inside the vertical safe zone too.
  camera.fov = aspect < 0.6 ? 58 : aspect < 0.85 ? 52 : aspect < 1.15 ? 47 : 42;
  const vTan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const hTan = vTan * aspect;
  const BOUND_R = 1.85, BOUND_TOP = 2.2;
  const distW = BOUND_R / (0.62 * hTan);
  const distH = BOUND_TOP / (0.92 * vTan);
  const minDist = aspect < 0.9 ? 8.6 : 7.4;
  const D = clamp(Math.max(minDist, distW, distH), minDist, 14);
  const elev = 0.26, LOOK_Y = 0.32;
  camera.position.set(0, LOOK_Y + Math.sin(elev) * D, Math.cos(elev) * D);
  camera.lookAt(0, LOOK_Y, 0);
  camBaseY = camera.position.y; camBaseZ = camera.position.z; camLookY = LOOK_Y;
  camera.updateProjectionMatrix();
  const dbH = renderer.domElement.height;
  pUniforms.uScale.value = dbH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
addEventListener('resize', onResize);
new ResizeObserver(onResize).observe(stage);
onResize();

/* ---------------- collision sampling (CPU estimate) ---------------- */
let pedestalProxTarget = 0, pedestalProx = 0;
let ringsFrozen = false; // click avatar (press) freezes the ring set
function sampleCollisions(dt) {
  const p = clamp(morphSpring.x, 0, 1);
  const stride = Math.max(1, Math.floor(COUNT / 1400));
  const cosY = Math.cos(sculpture.rotation.y), sinY = Math.sin(sculpture.rotation.y);
  for (const ri of PEDESTAL_DYNAMIC_RINGS) pedestalRingTarget[ri] = 0;
  let nearEnergy = 0, impactsSpawned = 0;
  for (let i = 0; i < COUNT; i += stride) {
    const j = i * 3;
    const sd = pSeedData ? pSeedData[i * 4] : 0.5;
    const sdw = pSeedData ? pSeedData[i * 4 + 3] : 0.5;
    // mirror the vertex shader's viscous stagger so CPU-sampled positions
    // track the GPU particles (same te curve, same burst radial scale).
    // v13 GPU breathing (normal+curl, <= ~0.09 world units, depth-scaled)
    // is intentionally not mirrored here; the shader's cage soft-wall now
    // reserves exactly that headroom, and settled radii + displacement
    // stay well under this sampler's 0.97*R impact threshold.
    const tt = clamp(p * 1.3025 - sd * 0.429, 0, 1);
    const te = tt * tt * tt * (tt * (tt * 6 - 15) + 10);
    const burstScale = 1 + pUniforms.uBurst.value * (0.20 + sdw * 0.35);
    const lx = lerp(curFromShape.pos[j], curToShape.pos[j], te) * burstScale;
    const lz = lerp(curFromShape.pos[j + 2], curToShape.pos[j + 2], te) * burstScale;
    const ly = lerp(curFromShape.pos[j + 1], curToShape.pos[j + 1], te);
    const wx = lx * cosY + lz * sinY, wz = -lx * sinY + lz * cosY;
    const r = Math.hypot(wx, wz);
    // particles loitering low and wide feed the global proximity
    if (ly > -1.35 && ly < -0.05 && r > 0.9) nearEnergy += clamp((r - 0.9) * 0.45, 0, 0.6);
    // per-ring proximity: Gaussian falloff from each ring's circle/top surface
    if (ly < 0.45) {
      const wy = ly + 0.08; // sculpture group world-Y offset
      for (const ri of PEDESTAL_DYNAMIC_RINGS) {
        const dxr = r - pedestalRingRadii[ri];
        const dyr = wy - pedestalRingTops[ri];
        pedestalRingTarget[ri] += Math.exp(-(dxr * dxr + dyr * dyr) * 1.4) * 0.5;
      }
    }
    if (impactsSpawned < 3 && r > CAGE_R * 0.97 && ly > -1.3 && ly < 2.9) {
      const u = ((Math.atan2(wx, wz) / (Math.PI * 2)) + 1) % 1; // match CylinderGeometry UV (x=sinθ, z=cosθ)
      spawnImpact(u, (ly - CAGE_BOTTOM) / CAGE_H, clamp((r - CAGE_R * 0.97) * 4.0, 0.25, 1));
      impactsSpawned++;
    }
  }
  pedestalProxTarget = clamp(
    nearEnergy * 0.06 + pUniforms.uBurst.value * 0.55 + pUniforms.uStir.value * 0.35
    + clamp(Math.abs(morphSpring.v) * 0.10 + Math.abs(rotVel) * 0.30, 0, 0.6) + 0.10, 0, 1);
  for (const ri of PEDESTAL_DYNAMIC_RINGS) {
    const density = clamp(pedestalRingTarget[ri] * 0.035, 0, 1);
    pedestalRingTarget[ri] = clamp(density * 0.75 + pedestalProxTarget * 0.45, 0, 1);
  }
  uploadImpacts(dt);
}

/* ---------------- main loop ---------------- */
renderSelector();
{ // opening scramble resolves as the fade-in completes
  const t0 = performance.now();
  const tick = (now) => {
    const p = clamp((now - t0) / 800, 0, 1);
    setScrambleProgress(PLATFORMS[currentIdx].label, 1 - Math.pow(1 - p, 2));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
gsap.to(pUniforms.uOpacity, { value: 1, duration: REDUCED ? 0.2 : 1.4, ease: 'power2.out', delay: 0.15 });

let lastT = performance.now(), firstFrame = true;
let ftAcc = 0, ftFrames = 0, qualityFlips = 0, qualityTimer = 0;
let lastSelShift = 999;
function animate(now) {
  requestAnimationFrame(animate);
  const dtMs = Math.min(now - lastT, 50); lastT = now;
  const dt = dtMs / 1000;
  pUniforms.uTime.value = now / 1000;

  // morph spring (substeps for stability)
  if (morphSpring.active) {
    const steps = 3, sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      const a = SPRING_K * (1 - morphSpring.x) - SPRING_C * morphSpring.v;
      morphSpring.v += a * sdt;
      morphSpring.x += morphSpring.v * sdt;
    }
    if (Math.abs(1 - morphSpring.x) < 0.0025 && Math.abs(morphSpring.v) < 0.02) {
      morphSpring.x = 1; morphSpring.v = 0; morphSpring.active = false;
      idleYawBase = Math.round(sculpture.rotation.y / (Math.PI * 2)) * Math.PI * 2; // settle facing front
      if (!chimePlayed) { chimePlayed = true; AudioEngine.chime(lastSwitchDir); }
    }
    pUniforms.uMorph.value = morphSpring.x;
    pUniforms.uMorphVel.value = morphSpring.active ? morphSpring.v : 0;
    // HUD scramble synced to the spring, neighbours shift with momentum
    const mp = clamp(morphSpring.x, 0, 1);
    setScrambleProgress(PLATFORMS[currentIdx].label, 1 - Math.pow(1 - mp, 3));
    if (!morphSpring.active) setScrambleProgress(PLATFORMS[currentIdx].label, 1);
  }

  // carousel angle locked to the morph spring (floor labels + scramble ride the 3D)
  {
    const raw = morphSpring.x;
    const cp = clamp(raw * raw * raw * (raw * (raw * 6 - 15) + 10), 0, 1);
    carouselFloat = morphSpring.active ? lerp(carouselFrom, carouselTo, cp) : carouselTo;
  }
  updateFloorHud();

  // rotation: v12 auto-rotate (frontal-dwell shaped) + drag inertia decay
  if (!dragging) {
    sculpture.rotation.y += rotVel * dt;
    rotVel *= Math.pow(0.06, dt);
    if (!REDUCED) {
      // Continuous auto-rotation with shaped speed: for
      // yaw = theta - A*sin(theta) the angular speed (1 - A*cos(theta))
      // is slowest at frontal multiples of 2pi (X/M stay crisp and
      // readable) and fastest at the back, so the turning, breathing
      // volume never dwells edge-on to the camera. Runs through morphs
      // at the same average rate. v13: while a drag fling still carries
      // the sculpture (|rotVel| above threshold) auto-rotate stays
      // disengaged and inertia alone decays; once it settles, theta is
      // resynced EXACTLY (Newton) to the current yaw and blends back
      // in ~0.25 s with no snap. Theta wraps mod 2pi; the target is
      // shifted by whole turns to the equivalent nearest current yaw.
      if (Math.abs(rotVel) < 0.35) {
        if (!autoEngaged) { syncAutoThetaToYaw(sculpture.rotation.y); autoEngaged = true; }
        autoTheta = (autoTheta + AUTO_ROT_SPEED * dt) % (Math.PI * 2);
        let autoTarget = autoYawFromTheta(autoTheta);
        autoTarget += Math.PI * 2 * Math.round((sculpture.rotation.y - autoTarget) / (Math.PI * 2));
        sculpture.rotation.y = lerp(sculpture.rotation.y, autoTarget, 1 - Math.pow(0.02, dt));
      } else {
        autoEngaged = false; // fling still carrying the sculpture: inertia only
      }
    } else if (!morphSpring.active) {
      sculpture.rotation.y = lerp(sculpture.rotation.y, idleYawBase, 1 - Math.pow(0.08, dt)); // reduced motion: rest frontal
    }
    sculpture.rotation.x = lerp(sculpture.rotation.x, 0, 1 - Math.pow(0.02, dt));
  }

  // pointer ray in sculpture-local space (radial stir)
  if (pointerSeen) {
    raycaster.setFromCamera(pointerNDC, camera);
    const inv = new THREE.Matrix4().copy(sculpture.matrixWorld).invert();
    pUniforms.uRayO.value.copy(raycaster.ray.origin).applyMatrix4(inv);
    pUniforms.uRayD.value.copy(raycaster.ray.direction).transformDirection(inv);
    // pointer velocity (NDC/s) -> sculpture-local direction for liquid stretch
    const invDt = 1 / Math.max(dt, 1e-3);
    ptrVel.x = lerp(ptrVel.x, clamp((pointerNDC.x - prevPointerNDC.x) * invDt, -6, 6), 0.35);
    ptrVel.y = lerp(ptrVel.y, clamp((pointerNDC.y - prevPointerNDC.y) * invDt, -6, 6), 0.35);
    prevPointerNDC.copy(pointerNDC);
    _camRight.setFromMatrixColumn(camera.matrixWorld, 0);
    _camUp.setFromMatrixColumn(camera.matrixWorld, 1);
    _ptrWorld.set(0, 0, 0).addScaledVector(_camRight, ptrVel.x).addScaledVector(_camUp, ptrVel.y);
    if (_ptrWorld.lengthSq() > 1e-6) pUniforms.uPtrDir.value.copy(_ptrWorld.normalize()).transformDirection(inv);
  } else {
    pUniforms.uRayO.value.set(999, 999, 999);
  }
  pUniforms.uStir.value = lerp(pUniforms.uStir.value, dragging || pointerSeen ? stirTarget : 0, 1 - Math.pow(0.001, dt));

  // selector momentum shift (horizontal, follows rotation/morph)
  const mpNow = morphSpring.active ? clamp(morphSpring.x, 0, 1) : 1;
  const selShift = clamp(-rotVel * 16, -15, 15) + (morphSpring.active ? -lastSwitchDir * (1 - mpNow) * 18 : 0);
  if (Math.abs(selShift - lastSelShift) > 0.15) {
    lastSelShift = selShift;
    selWrap.style.transform = `translateX(calc(-50% + ${selShift.toFixed(1)}px))`;
  }

  // collisions + audio follow
  sampleCollisions(dt);
  updateCursorImpact(dt);
  // smooth per-ring proximity (staggered time constants => ripple influence
  // propagates across rings 2-5 and relaxes naturally when particles settle)
  if (!ringsFrozen) {
    pedestalProx = lerp(pedestalProx, pedestalProxTarget, 1 - Math.pow(0.002, dt));
    for (const ri of PEDESTAL_DYNAMIC_RINGS) {
      const k = 1 - Math.exp(-dt * (5.0 - ri * 0.55));
      pedestalRingProx[ri] = lerp(pedestalRingProx[ri], pedestalRingTarget[ri], k);
      if (pedestalRingUniforms[ri]) pedestalRingUniforms[ri].value = pedestalRingProx[ri];
    }
    PED_UNIFORMS.uPedTime.value = now / 1000;
  } // else: ring set holds its last deformation while the avatar is pressed
  const stirLevel = clamp(Math.abs(rotVel) * 0.35 + pUniforms.uBurst.value * 0.55 + pUniforms.uStir.value * 0.3, 0, 1);
  AudioEngine.setStir(stirLevel * 0.12);
  AudioEngine.setBrightness(pUniforms.uBurst.value * 0.65 + stirLevel * 0.35);

  // ambience drift
  plexus.rotation.y = Math.sin(now * 0.00005) * 0.12;
  plexus.position.y = Math.sin(now * 0.0003) * 0.08;
  dust.rotation.y += dt * 0.012;
  dust.position.y = Math.sin(now * 0.0002) * 0.12;
  haloMats.forEach((m) => { m.uniforms.uTime.value = now / 1000; });
  fogBankMats.forEach((m) => { m.uniforms.uTime.value = now / 1000; });
  fogRingMats.forEach((m) => { m.uniforms.uTime.value = now / 1000; });
  mountainTime.value = now / 1000;
  if (!gsap.isTweening(haloLight)) haloLight.intensity = 40 + Math.sin(now * 0.0011) * 2.5;

  // subtle camera breathing: slow pitch/orbit drift around the resize pose
  camera.position.y = camBaseY + Math.sin(now * 0.00021) * 0.05;
  camera.position.z = camBaseZ + Math.cos(now * 0.00017) * 0.07;
  camera.lookAt(0, camLookY, 0);
  // typography ticker drift + parallax against sculpture yaw
  typoTex.offset.x = (now * 0.000008) % 1;
  typoPlane.position.x = Math.sin(sculpture.rotation.y) * 1.4;

  composer.render();
  if (firstFrame) { firstFrame = false; loaderEl.classList.add('done'); }

  // adaptive resolution: step DPR down/up to hold ~60fps (max 4 flips)
  ftAcc += dtMs; ftFrames++; qualityTimer += dtMs;
  if (qualityTimer > 2000 && ftFrames > 30) {
    const avgFps = 1000 / (ftAcc / ftFrames);
    const maxPr = Math.min(devicePixelRatio || 1, 2);
    if (avgFps < 30 && pixelRatio > 1 && qualityFlips < 4) {
      pixelRatio = Math.max(1, pixelRatio - 0.25); qualityFlips++;
      renderer.setPixelRatio(pixelRatio); composer.setPixelRatio(pixelRatio); onResize();
    } else if (avgFps > 62 && pixelRatio < maxPr && qualityFlips < 4) {
      pixelRatio = Math.min(maxPr, pixelRatio + 0.25); qualityFlips++;
      renderer.setPixelRatio(pixelRatio); composer.setPixelRatio(pixelRatio); onResize();
    }
    ftAcc = 0; ftFrames = 0; qualityTimer = 0;
  }
}
requestAnimationFrame(animate);
