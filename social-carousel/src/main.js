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
const FOG_DENSITY = 0.058;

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
function sampleEllipsoid(arr, cx, cy, cz, rx, ry, rz, n) {
  for (let i = 0; i < n; i++) {
    let x, y, z, l;
    do { x = Math.random() * 2 - 1; y = Math.random() * 2 - 1; z = Math.random() * 2 - 1; l = x * x + y * y + z * z; } while (l > 1 || l < 1e-6);
    l = Math.sqrt(l); x /= l; y /= l; z /= l;
    const shell = Math.random() < 0.3;
    const f = (shell ? 0.94 + Math.random() * 0.09 : Math.cbrt(Math.random()) * 0.97);
    arr.push(cx + x * rx * f, cy + y * ry * f, cz + z * rz * f);
  }
}
function sampleBox(arr, cx, cy, cz, w, h, d, rotZ, n) {
  const c = Math.cos(rotZ), s = Math.sin(rotZ);
  for (let i = 0; i < n; i++) {
    const lx = (Math.random() - 0.5) * w, ly = (Math.random() - 0.5) * h, lz = (Math.random() - 0.5) * d;
    arr.push(cx + lx * c - ly * s, cy + lx * s + ly * c, cz + lz);
  }
}
function sampleBar(arr, angle, len, wid, dep, n) {
  const dx = Math.sin(angle), dy = Math.cos(angle);
  const px = Math.cos(angle), py = -Math.sin(angle);
  for (let i = 0; i < n; i++) {
    const t = (Math.random() - 0.5) * len, s = (Math.random() - 0.5) * wid, z = (Math.random() - 0.5) * dep;
    arr.push(dx * t + px * s, dy * t + py * s, z);
  }
}
function buildShape(parts) {
  const totalW = parts.reduce((a, p) => a + p.weight, 0);
  const arr = [];
  let assigned = 0;
  parts.forEach((p, i) => {
    const n = i === parts.length - 1 ? COUNT - assigned : Math.round(COUNT * p.weight / totalW);
    assigned += n;
    p.fill(n, arr);
  });
  // Correspondence sort (v2): order every shape by the same key —
  // height first, then cylindrical angle — so particle i in each
  // shape travels to a spatially nearby point in the next shape
  // instead of crossing the whole volume on a straight line.
  const triples = [];
  for (let i = 0; i < arr.length; i += 3) triples.push([arr[i], arr[i + 1], arr[i + 2]]);
  triples.sort((a, b) => {
    const dy = b[1] - a[1];
    if (Math.abs(dy) > 0.015) return dy;
    return Math.atan2(a[2], a[0]) - Math.atan2(b[2], b[0]);
  });
  const sorted = new Float32Array(COUNT * 3);
  triples.forEach((t, i) => { if (i < COUNT) { sorted[i*3] = t[0]; sorted[i*3+1] = t[1]; sorted[i*3+2] = t[2]; } });
  return sorted;
}
function penguinShape() {
  const E = (cx, cy, cz, rx, ry, rz, weight) => ({ weight, fill: (n, a) => sampleEllipsoid(a, cx, cy, cz, rx, ry, rz, n) });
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
    { weight: 0.024, fill: (n, a) => {
      for (let i = 0; i < n; i++) {
        const t = Math.random() * Math.PI;
        a.push(Math.cos(t) * 0.50 + gauss() * 0.045, 0.68 + Math.sin(t) * 0.52 + gauss() * 0.045, gauss() * 0.05);
      }
    } },
  ]);
}
function xShape() {
  return buildShape([
    { weight: 0.5, fill: (n, a) => sampleBar(a, 0.68, 2.56, 0.66, 0.52, n) },
    { weight: 0.5, fill: (n, a) => sampleBar(a, -0.68, 2.56, 0.66, 0.52, n) },
  ]);
}
function mShape() {
  const B = (cx, cy, w, h, rot, weight) => ({ weight, fill: (n, a) => sampleBox(a, cx, cy, 0, w, h, 0.48, rot, n) });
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
const camera = new THREE.PerspectiveCamera(42, stage.clientWidth / stage.clientHeight, 0.1, 80);
camera.position.set(0, 2.05, 7.3);
camera.lookAt(0, 0.22, 0);

scene.add(new THREE.AmbientLight(0xdfe8f2, 0.55));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
keyLight.position.set(0.5, 6, 2.2); scene.add(keyLight);
const rim = new THREE.PointLight(0xbfd4ff, 14, 20); rim.position.set(-4.5, 2.2, -3.5); scene.add(rim);
const haloLight = new THREE.PointLight(0xffffff, 46, 18); haloLight.position.set(0, 3.1, 0.4); scene.add(haloLight);

/* --- sky dome: vertical gradient dissolving into the fog colour --- */
{
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(38, 32, 18),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: /* glsl */`
        varying vec3 vP;
        void main(){
          float h = normalize(vP).y;
          vec3 top = vec3(0.87, 0.90, 0.94);
          vec3 mid = vec3(0.682, 0.722, 0.769);
          vec3 bot = vec3(0.52, 0.56, 0.62);
          vec3 col = mix(mid, top, smoothstep(0.02, 0.75, h));
          col = mix(bot, col, smoothstep(-0.18, 0.10, h));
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
{
  const floorAlpha = radialTexture(512, (g, s) => {
    const gr = g.createRadialGradient(s/2, s/2, 10, s/2, s/2, s/2);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.72, '#ffffff'); gr.addColorStop(1, '#000000');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(42, 64),
    new THREE.MeshStandardMaterial({ color: 0x7d8794, roughness: 0.85, metalness: 0.08, alphaMap: floorAlpha, transparent: true })
  );
  floor.rotation.x = -Math.PI / 2; floor.position.y = -1.62; stageGroup.add(floor);
}
const plinth = new THREE.Group(); stageGroup.add(plinth);
{
  const plinthTopTex = radialTexture(512, (g, s) => {
    const grad = g.createRadialGradient(s/2, s/2, 10, s/2, s/2, s/2);
    grad.addColorStop(0, '#9aa5b3'); grad.addColorStop(0.55, '#828c9a'); grad.addColorStop(0.85, '#a3adb9'); grad.addColorStop(1, '#98a2b0');
    g.fillStyle = grad; g.fillRect(0, 0, s, s);
    for (let r = 26; r < s/2; r += 26) {
      g.beginPath(); g.arc(s/2, s/2, r, 0, Math.PI * 2);
      g.shadowColor = 'rgba(255,255,255,.28)'; g.shadowBlur = 5;
      g.strokeStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.12})`; g.lineWidth = 1 + Math.random() * 1.4; g.stroke(); g.shadowBlur = 0;
    }
    for (let i = 0; i < 1100; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(20,28,40,.07)';
      g.fillRect(Math.random() * s, Math.random() * s, 1.6, 1.6);
    }
  });
  const sideBase = new THREE.MeshStandardMaterial({ color: 0x66707e, metalness: 0.5, envMapIntensity: 0.55 });
  const topMat = new THREE.MeshPhysicalMaterial({
    map: plinthTopTex, color: 0xb9c2ce, roughness: 0.30, metalness: 0.05,
    clearcoat: 0.55, clearcoatRoughness: 0.38, envMapIntensity: 0.75,
    roughnessMap: plinthTopTex, bumpMap: plinthTopTex, bumpScale: 0.04,
  });
  const defs = [
    { r: 3.45, y: -1.56 }, { r: 2.85, y: -1.47 }, { r: 2.3, y: -1.38 }, { r: 1.82, y: -1.29 },
  ];
  defs.forEach((d, i) => {
    const sideMat = sideBase.clone();
    sideMat.roughness = i % 2 ? 0.30 : 0.52; // alternate satin / matte rings
    const m = new THREE.Mesh(
      new THREE.CylinderGeometry(d.r, d.r, 0.1, 72),
      i === defs.length - 1 ? [sideMat, topMat, sideMat] : sideMat
    );
    m.position.y = d.y; plinth.add(m);
  });
  const blobTex = radialTexture(256, (g, s) => {
    const gr = g.createRadialGradient(s/2, s/2, 4, s/2, s/2, s/2);
    gr.addColorStop(0, 'rgba(18,24,36,.34)'); gr.addColorStop(1, 'rgba(18,24,36,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.85 }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = -1.23; blob.renderOrder = 1; plinth.add(blob);
  // glossy rim catching the halo light (v3)
  const rimMat = new THREE.MeshPhysicalMaterial({ color: 0xaab6c4, roughness: 0.24, metalness: 0.08, clearcoat: 0.7, clearcoatRoughness: 0.3, envMapIntensity: 0.9 });
  const rimTorus = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.045, 14, 90), rimMat);
  rimTorus.rotation.x = Math.PI / 2; rimTorus.position.y = -1.26; plinth.add(rimTorus);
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
}
/* overhead halo: HDR core + glow torus + flat additive glow disc */
const halo = new THREE.Group(); halo.position.y = 2.92; stageGroup.add(halo);
{
  const coreMat = new THREE.MeshBasicMaterial(); coreMat.color.setRGB(3.2, 3.2, 3.2); // HDR > bloom threshold
  const core = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.04, 16, 140), coreMat);
  core.rotation.x = Math.PI / 2; halo.add(core);
  const glow = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.22, 16, 140),
    new THREE.MeshBasicMaterial({ color: 0xdfeaf5, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.rotation.x = Math.PI / 2; halo.add(glow);
  const echo = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.018, 12, 120),
    new THREE.MeshBasicMaterial({ color: 0xcfdce8, transparent: true, opacity: 0.5 }));
  echo.rotation.x = Math.PI / 2; echo.position.y = -0.05; halo.add(echo);
  const discTex = radialTexture(256, (g, s) => {
    const gr = g.createRadialGradient(s/2, s/2, 2, s/2, s/2, s/2);
    gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(0.45, 'rgba(230,240,250,.28)'); gr.addColorStop(1, 'rgba(230,240,250,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 9.2),
    new THREE.MeshBasicMaterial({ map: discTex, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  disc.rotation.x = Math.PI / 2; disc.position.y = -0.08; halo.add(disc);
}
const cone = new THREE.Mesh(
  new THREE.CylinderGeometry(2.55, 3.3, 4.6, 48, 1, true),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec2 vUv; void main(){ float a = pow(vUv.y, 1.9) * 0.17; gl_FragColor = vec4(vec3(0.92,0.97,1.0), a); }',
  })
);
cone.position.y = 0.78; stageGroup.add(cone);
/* layered atmosphere cards: soft fog banks at increasing depth (v3) */
{
  const cardMat = (op) => new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: op }, uFogColor: { value: FOG_COLOR } },
    transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: /* glsl */`
      uniform float uOpacity; uniform vec3 uFogColor; varying vec2 vUv;
      void main(){
        float band = smoothstep(0.0, 0.35, vUv.y) * (1.0 - smoothstep(0.55, 1.0, vUv.y));
        float side = smoothstep(0.0, 0.30, vUv.x) * (1.0 - smoothstep(0.70, 1.0, vUv.x));
        gl_FragColor = vec4(uFogColor, band * side * uOpacity);
      }`,
  });
  [[34, 11, -6, 1.0, 0.10], [46, 14, -11, 1.4, 0.16], [58, 18, -17, 1.8, 0.22]].forEach(([w, h, z, y, op]) => {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(w, h), cardMat(op));
    card.position.set(0, y, z); card.renderOrder = 0; stageGroup.add(card);
  });
}

/* --- reactive collision cylinder (spider-web cage) --- */
const CAGE_R = 1.58, CAGE_BOTTOM = -1.24, CAGE_H = 4.35;
const cageUniforms = {
  uImpPos: { value: new Float32Array(32) },   // 16 × (u,v)
  uImpStr: { value: new Float32Array(16) },
  uImpAge: { value: new Float32Array(16) },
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
      varying vec2 vUvC; varying vec3 vN; varying vec3 vV;
      void main(){
        vec2 g = abs(fract(vUvC * vec2(56.0, 24.0)) - 0.5);
        float line = smoothstep(0.44, 0.5, max(g.x, g.y));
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
        float fres = pow(1.0 - abs(normalize(vN).z), 2.0);
        float a = line * (0.035 + fres * 0.05) + glow * 0.85;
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
    im.age += dt; im.str *= Math.exp(-dt * 1.15);
    pos[i*2] = im.u; pos[i*2+1] = im.v; str[i] = im.str; age[i] = im.age;
  });
  cageUniforms.uImpPos.value = pos; cageUniforms.uImpStr.value = str; cageUniforms.uImpAge.value = age;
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
  const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i*3] = (Math.random() - 0.5) * 12; pos[i*3+1] = -1.5 + Math.random() * 5; pos[i*3+2] = -4 + Math.random() * 7; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.035, transparent: true, opacity: 0.45, depthWrite: false }));
  scene.add(pts); return pts;
})();

/* ---------------- GPU particle morph system (lit, v2) ---------------- */
const sculpture = new THREE.Group(); sculpture.position.y = 0.08; scene.add(sculpture);
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(SHAPES.linkedin.slice(), 3));
pGeo.setAttribute('aTarget', new THREE.BufferAttribute(SHAPES.linkedin.slice(), 3));
{
  const seeds = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT * 4; i++) seeds[i] = Math.random();
  pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
}
const pUniforms = {
  uTime: { value: 0 }, uMorph: { value: 1 }, uBurst: { value: 0 },
  uStir: { value: 0 },
  uRayO: { value: new THREE.Vector3(999, 999, 999) }, uRayD: { value: new THREE.Vector3(0, 0, 1) },
  uScale: { value: 1000 }, uSize: { value: 0.03 }, uOpacity: { value: 0 },
  uFogColor: { value: FOG_COLOR }, uFogDensity: { value: FOG_DENSITY },
};
const pMat = new THREE.ShaderMaterial({
  uniforms: pUniforms, transparent: true, depthWrite: false,
  vertexShader: /* glsl */`
    attribute vec3 aTarget;
    attribute vec4 aSeed;
    uniform float uTime, uMorph, uBurst, uStir, uScale, uSize;
    uniform vec3 uRayO, uRayD;
    varying float vShade, vGlow, vY, vAO, vDepth;
    varying vec3 vNormal;
    vec3 curlish(vec3 p, float t){
      float n1 = sin(p.y * 1.7 + t * 1.35 + aSeed.x * 6.2831);
      float n2 = cos(p.z * 1.9 - t * 1.15 + aSeed.y * 6.2831);
      float n3 = sin(p.x * 1.5 + t * 0.95 + aSeed.z * 6.2831);
      vec3 f = vec3(n1, n2, n3);
      return normalize(cross(vec3(0.02, 1.0, 0.15), f) + vec3(0.001));
    }
    void main(){
      // per-particle staggered smootherstep: delayed springs, no straight shots
      float t = clamp(uMorph * 1.32 - aSeed.x * 0.32, 0.0, 1.0);
      float te = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
      vec3 pos = mix(position, aTarget, te);
      float morphCurve = sin(3.14159 * clamp(uMorph, 0.0, 1.0)); // peaks mid-flight
      // swirl around the vertical axis while transitioning
      float ang = (uBurst * 1.7 + morphCurve * 0.9) * (aSeed.x - 0.35);
      float ca = cos(ang), sa = sin(ang);
      pos.xz = mat2(ca, -sa, sa, ca) * pos.xz;
      // curl-noise advection (mid-morph strongest) + burst spray
      float curlAmt = uBurst * 0.5 + morphCurve * 0.20 + uStir * 0.10;
      pos += curlish(pos, uTime) * curlAmt * (0.25 + aSeed.w * 0.55);
      vec3 dir = normalize(vec3(sin(aSeed.x*39.7), cos(aSeed.y*31.3), sin(aSeed.z*47.9)) + vec3(0.0001));
      vec3 radial = normalize(pos + vec3(0.0001, 0.35, 0.0001));
      float burstAmt = uBurst * (0.35 + aSeed.w * 0.85);
      pos += dir * burstAmt * 0.5 + radial * burstAmt * 0.38;
      // radial stir from the pointer ray (closest point on the ray line)
      vec3 rel = pos - uRayO;
      float tt = clamp(dot(rel, uRayD), 0.0, 14.0);
      vec3 closest = uRayO + uRayD * tt;
      vec3 awayV = pos - closest;
      float distR = length(awayV);
      float gate = smoothstep(3.5, 5.5, tt) * (1.0 - smoothstep(9.5, 11.5, tt));
      float stirF = uStir * smoothstep(0.85, 0.05, distR) * gate;
      pos += normalize(awayV + vec3(0.0001)) * stirF * 0.4;
      // pseudo-normal: radial-from-axis blended with a seed direction
      vec3 sd = normalize(vec3(sin(aSeed.x*40.0), cos(aSeed.y*40.0), sin(aSeed.z*40.0)) + vec3(0.0001));
      vec3 radN = normalize(vec3(pos.x, pos.y * 0.35, pos.z) + vec3(0.0001, 0.25, 0.0001));
      vec3 nLocal = normalize(mix(radN, sd, 0.45));
      vNormal = normalize(normalMatrix * nLocal);
      // AO approximation: darker toward the axis and the lower body
      float radialD = length(pos.xz);
      vAO = (0.66 + 0.34 * smoothstep(0.05, 0.95, radialD))
          * (0.80 + 0.20 * smoothstep(-1.2, 1.0, pos.y))
          * (0.92 + aSeed.w * 0.16);
      vGlow = clamp(uBurst * (0.45 + aSeed.z * 0.75) + stirF * 1.5, 0.0, 1.3);
      vShade = aSeed.w;
      vY = clamp(pos.y * 0.45 + 0.5, 0.0, 1.0);
      vec4 mv = modelViewMatrix * vec4(pos, 1.0);
      vDepth = -mv.z;
      gl_Position = projectionMatrix * mv;
      gl_PointSize = uSize * (0.65 + aSeed.y * 0.8) * uScale / max(0.1, -mv.z);
    }`,
  fragmentShader: /* glsl */`
    uniform float uOpacity, uFogDensity;
    uniform vec3 uFogColor;
    varying float vShade, vGlow, vY, vAO, vDepth;
    varying vec3 vNormal;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      // wrap-diffuse from the overhead key light (soft fake SSS terminator)
      vec3 L = normalize(vec3(-0.30, 0.82, 0.49));
      float diff = dot(normalize(vNormal), L);
      float wrap = clamp((diff + 0.65) / 1.45, 0.0, 1.0);
      float lum = clamp(wrap * 0.72 + vY * 0.38, 0.0, 1.0) * vAO * (0.90 + vShade * 0.18);
      vec3 shadow = vec3(0.30, 0.36, 0.46);
      vec3 mid = vec3(0.60, 0.67, 0.77);
      vec3 lite = vec3(0.93, 0.96, 1.0);
      vec3 col = mix(shadow, mid, smoothstep(0.02, 0.55, lum));
      col = mix(col, lite, smoothstep(0.52, 1.0, lum));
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
   canvas-texture labels ride a carousel arc, the bracket reticle tracks the
   active label, and the current label scrambles in sync with the morph spring.
   MeshBasicMaterial with fog:true gives depth blending into the atmosphere. */
const SCRAMBLE_CHARS = '!<>-_\\/[]{}=+*^?#01';
let carouselFloat = 1, carouselFrom = 1, carouselTo = 1;
const labelTextures = {}, labelMeshes = {};
function drawLabelText(id, text, p = 1, glitch = 0) {
  const rec = labelTextures[id]; if (!rec) return;
  const g = rec.cv.getContext('2d');
  g.clearRect(0, 0, 512, 128);
  g.font = '500 54px "IBM Plex Mono", monospace';
  try { g.letterSpacing = '10px'; } catch (e) { /* older canvas impls */ }
  g.textAlign = 'center'; g.textBaseline = 'middle';
  let txt = text;
  if (!REDUCED && p < 0.99) {
    const done = Math.floor(p * text.length);
    txt = text.slice(0, done) + text.slice(done).split('').map(ch =>
      ch === ' ' ? ' ' : SCRAMBLE_CHARS[(Math.random() * SCRAMBLE_CHARS.length) | 0]).join('');
  }
  const pass = (dx, col, al) => { g.globalAlpha = al; g.fillStyle = col; g.fillText(txt, 256 + dx, 68); };
  if (glitch > 0.02) { pass(-3 * glitch, '#ff6a6a', 0.55 * glitch); pass(3 * glitch, '#5ab0ff', 0.55 * glitch); }
  pass(0, '#ffffff', 1); g.globalAlpha = 1;
  rec.tex.needsUpdate = true;
}
PLATFORMS.forEach((pl) => {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  labelTextures[pl.id] = { cv, tex };
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.5, 0.375),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: true })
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
    mesh.position.set(Math.sin(a) * 1.42, -1.218, Math.cos(a) * 1.42);
    mesh.rotation.y = a;
    const sc = 1 + 0.14 * clamp(1 - ad, 0, 1);
    mesh.scale.set(sc, sc, 1);
    mesh.material.opacity = clamp(1.12 - ad * 0.72, 0, 1);
    mesh.visible = ad < 1.45;
  });
  const cd = carouselDelta(currentIdx), ca = cd * 0.62;
  bracket.position.set(Math.sin(ca) * 1.42, -1.206, Math.cos(ca) * 1.42);
  bracket.rotation.y = ca;
  const grip = 1 + clamp(Math.abs(morphSpring.v) * 0.10, 0, 0.22); // brackets breathe with spring velocity
  bracket.scale.set(grip, grip, 1);
  bracket.userData.mat.opacity = 0.88 + 0.12 * clamp(1 - Math.abs(cd), 0, 1);
  if (morphSpring.active) { // scramble locked to the morph timer
    const pp = clamp(morphSpring.x, 0, 1);
    drawLabelText(PLATFORMS[currentIdx].id, PLATFORMS[currentIdx].label, 1 - Math.pow(1 - pp, 3), Math.sin(Math.PI * pp));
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

/* ---------------- morph spring + switching ---------------- */
// JS spring-integrated morph driver: stiffness k, damping ratio ζ=1.05
// (slightly overdamped — decisive settle, no vertical overshoot column).
const morphSpring = { x: 1, v: 0, active: false };
const SPRING_K = 26, SPRING_C = 2 * 1.05 * Math.sqrt(26);
let curFromShape = SHAPES.linkedin, curToShape = SHAPES.linkedin;
let lastSwitchDir = 1, chimePlayed = false;
function switchTo(idx, dir = 1, intensity = 1) {
  idx = ((idx % PLATFORMS.length) + PLATFORMS.length) % PLATFORMS.length;
  if (idx === currentIdx && !morphSpring.active) { renderSelector(); return; }
  if (morphSpring.active) { // rapid re-switch: start from the current blended shape, no snap
    const blend = clamp(morphSpring.x, 0, 1);
    const mixed = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT * 3; i++) mixed[i] = lerp(curFromShape[i], curToShape[i], blend);
    curFromShape = mixed;
  } else curFromShape = curToShape;
  curToShape = SHAPES[PLATFORMS[idx].id];
  currentIdx = idx; lastSwitchDir = dir;
  carouselFrom = carouselFloat;
  { let cand = carouselTo + dir; while ((((cand % 3) + 3) % 3) !== idx) cand += dir; carouselTo = cand; }
  pGeo.attributes.position.array.set(curFromShape);
  pGeo.attributes.position.needsUpdate = true;
  pGeo.setAttribute('aTarget', new THREE.BufferAttribute(curToShape.slice(), 3));
  morphSpring.x = 0; morphSpring.v = 2.4; morphSpring.active = true; chimePlayed = false;
  gsap.killTweensOf(pUniforms.uBurst);
  const peak = REDUCED ? 0.25 : 1.0;
  gsap.timeline()
    .to(pUniforms.uBurst, { value: peak, duration: 0.32, ease: 'power2.out' })
    .to(pUniforms.uBurst, { value: 0, duration: REDUCED ? 0.3 : 1.25, ease: 'power2.inOut' });
  gsap.fromTo(plinth.position, { x: dir * 0.45 }, { x: 0, duration: 2.6, ease: 'power3.out', overwrite: 'auto' });
  gsap.fromTo(halo.scale, { x: 1, y: 1, z: 1 }, { x: 1.045, y: 1, z: 1.045, duration: 0.45, yoyo: true, repeat: 1, ease: 'power2.out' });
  gsap.fromTo(haloLight, { intensity: 74 }, { intensity: 46, duration: 1.1, ease: 'power2.out', overwrite: 'auto' });
  // burst hits around the cage as particles spray outward
  for (let k = 0; k < 7; k++) spawnImpact(Math.random(), 0.32 + Math.random() * 0.4, 0.55 + Math.random() * 0.45);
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
let pointerSeen = false;
const pointerNDC = new THREE.Vector2(0, 0);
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
});
stage.addEventListener('pointermove', (e) => {
  updatePointerNDC(e.clientX, e.clientY);
  if (!dragging) { stirTarget = 0.35; return; }
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  lastDragDx = lerp(lastDragDx, dx, 0.5);
  sculpture.rotation.y += dx * 0.006;
  sculpture.rotation.x = clamp(sculpture.rotation.x + dy * 0.003, -0.45, 0.5);
  rotVel = lerp(rotVel, dx * 0.09, 0.45);
  stirTarget = clamp(Math.abs(dx) * 0.06 + Math.abs(dy) * 0.03, 0.15, 1);
});
function endDrag(e) {
  if (!dragging) return;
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
stage.addEventListener('pointerleave', () => { pointerSeen = false; stirTarget = 0; });

/* ---------------- resize / adaptive resolution ---------------- */
function onResize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.position.z = camera.aspect < 0.9 ? 8.8 : 7.3;
  camera.position.y = camera.aspect < 0.9 ? 2.3 : 2.05;
  camera.lookAt(0, 0.22, 0);
  camera.updateProjectionMatrix();
  const dbH = renderer.domElement.height;
  pUniforms.uScale.value = dbH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
addEventListener('resize', onResize);
new ResizeObserver(onResize).observe(stage);
onResize();

/* ---------------- collision sampling (CPU estimate) ---------------- */
function sampleCollisions(dt) {
  const p = clamp(morphSpring.x, 0, 1);
  const expand = 1 + pUniforms.uBurst.value * 0.42;
  const stride = Math.max(1, Math.floor(COUNT / 1400));
  const cosY = Math.cos(sculpture.rotation.y), sinY = Math.sin(sculpture.rotation.y);
  let spawned = 0;
  for (let i = 0; i < COUNT && spawned < 3; i += stride) {
    const j = i * 3;
    const lx = lerp(curFromShape[j], curToShape[j], p) * expand;
    const lz = lerp(curFromShape[j + 2], curToShape[j + 2], p) * expand;
    const ly = lerp(curFromShape[j + 1], curToShape[j + 1], p);
    const wx = lx * cosY + lz * sinY, wz = -lx * sinY + lz * cosY;
    const r = Math.hypot(wx, wz);
    if (r > CAGE_R * 0.86 && ly > -1.3 && ly < 2.9) {
      const u = Math.atan2(wz, wx) / (Math.PI * 2) + 0.5;
      spawnImpact(u, (ly - CAGE_BOTTOM) / CAGE_H, clamp((r - CAGE_R * 0.86) * 1.7, 0.25, 1));
      spawned++;
    }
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
      if (!chimePlayed) { chimePlayed = true; AudioEngine.chime(lastSwitchDir); }
    }
    pUniforms.uMorph.value = morphSpring.x;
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

  // rotation: idle drift + drag inertia decay
  if (!dragging) {
    sculpture.rotation.y += rotVel * dt + (REDUCED ? 0 : 0.055 * dt);
    sculpture.rotation.x = lerp(sculpture.rotation.x, 0, 1 - Math.pow(0.02, dt));
    rotVel *= Math.pow(0.06, dt);
  }

  // pointer ray in sculpture-local space (radial stir)
  if (pointerSeen) {
    raycaster.setFromCamera(pointerNDC, camera);
    const inv = new THREE.Matrix4().copy(sculpture.matrixWorld).invert();
    pUniforms.uRayO.value.copy(raycaster.ray.origin).applyMatrix4(inv);
    pUniforms.uRayD.value.copy(raycaster.ray.direction).transformDirection(inv);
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
  const stirLevel = clamp(Math.abs(rotVel) * 0.35 + pUniforms.uBurst.value * 0.55 + pUniforms.uStir.value * 0.3, 0, 1);
  AudioEngine.setStir(stirLevel * 0.12);
  AudioEngine.setBrightness(pUniforms.uBurst.value * 0.65 + stirLevel * 0.35);

  // ambience drift
  plexus.rotation.y = Math.sin(now * 0.00005) * 0.12;
  plexus.position.y = Math.sin(now * 0.0003) * 0.08;
  dust.rotation.y += dt * 0.012;
  dust.position.y = Math.sin(now * 0.0002) * 0.12;
  if (!gsap.isTweening(haloLight)) haloLight.intensity = 46 + Math.sin(now * 0.0011) * 3;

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
