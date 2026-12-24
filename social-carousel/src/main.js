/* ============================================================
   Igloo Inc — social-link particle carousel (screens 8–10)
   Three.js (WebGL2) + custom GLSL particle morphing + GSAP +
   Web Audio. One GPU Points cloud (45k desktop / 24k mobile)
   morphs between three baked 3D volumes:
     LinkedIn = penguin mascot · X / Twitter = extruded X · Medium = M
   Drag rotates with inertia; swipe/keys/arrows burst-disperse the
   particles (curl-ish swirl + radial spray in the vertex shader)
   and re-coalesce them into the next shape. HUD text scrambles.
   ============================================================ */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import gsap from 'gsap';

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const stage = document.getElementById('stage');
const loaderEl = document.getElementById('loader');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/* ---------------- platforms ---------------- */
const PLATFORMS = [
  { id: 'medium',   label: 'Medium',     url: 'https://medium.com/@IglooInc' },
  { id: 'linkedin', label: 'LinkedIn',   url: 'https://www.linkedin.com/company/igloo-inc' },
  { id: 'x',        label: 'X / Twitter', url: 'https://x.com/IglooInc' },
];
let currentIdx = 1; // LinkedIn — the original opens framed on LinkedIn

/* ---------------- 3D shape sampling (volumes) ---------------- */
const isMobile = innerWidth < 640 || matchMedia('(pointer: coarse)').matches;
const COUNT = isMobile ? 24000 : 45000;

function gauss() { // Box-Muller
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
function sampleBar(arr, angle, len, wid, dep, n) { // rotated bar (for the X)
  const dx = Math.sin(angle), dy = Math.cos(angle);       // along the bar
  const px = Math.cos(angle), py = -Math.sin(angle);      // across it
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
  // shuffle triples: morph targets become a random reassignment (explosion → gather)
  for (let i = arr.length / 3 - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    for (let k = 0; k < 3; k++) { const t = arr[i * 3 + k]; arr[i * 3 + k] = arr[j * 3 + k]; arr[j * 3 + k] = t; }
  }
  return new Float32Array(arr);
}
function penguinShape() {
  const E = (cx, cy, cz, rx, ry, rz, weight) => ({ weight, fill: (n, a) => sampleEllipsoid(a, cx, cy, cz, rx, ry, rz, n) });
  return buildShape([
    E(0, -0.34, 0, 0.62, 0.80, 0.53, 0.40),          // body
    E(0, -0.36, 0.20, 0.45, 0.60, 0.36, 0.16),       // belly (front)
    E(0, 0.63, 0.02, 0.47, 0.44, 0.44, 0.24),        // head
    E(0, 0.56, 0.47, 0.14, 0.09, 0.20, 0.025),       // beak
    E(-0.27, -1.13, 0.08, 0.25, 0.09, 0.31, 0.03),   // feet
    E(0.27, -1.13, 0.08, 0.25, 0.09, 0.31, 0.03),
    E(-0.48, 0.68, 0, 0.18, 0.18, 0.18, 0.018),      // earmuff cups
    E(0.48, 0.68, 0, 0.18, 0.18, 0.18, 0.018),
    E(0, -0.75, -0.45, 0.30, 0.35, 0.25, 0.02),      // tail
    { weight: 0.024, fill: (n, a) => {               // headphone band over the head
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
    B(-0.84, 0, 0.40, 2.20, 0, 0.27),                // stems
    B(0.84, 0, 0.40, 2.20, 0, 0.27),
    B(-0.42, 0.41, 1.45, 0.37, -0.951, 0.19),        // diagonals meeting at centre
    B(0.42, 0.41, 1.45, 0.37, 0.951, 0.19),
    B(-0.84, 1.06, 0.58, 0.16, 0, 0.02), B(-0.84, -1.06, 0.58, 0.16, 0, 0.02), // slab serifs
    B(0.84, 1.06, 0.58, 0.16, 0, 0.02), B(0.84, -1.06, 0.58, 0.16, 0, 0.02),
  ]);
}
const SHAPES = { linkedin: penguinShape(), x: xShape(), medium: mShape() };

/* ---------------- audio (wind pad + velocity whoosh/stir) ---------------- */
const AudioEngine = {
  ctx: null, on: false, master: null, stirGain: null, noiseBuf: null,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
    // shared noise buffer (wind + stir loop + one-shot whooshes)
    const len = ctx.sampleRate * 2;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const mkLoop = (rate = 1) => {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true; src.playbackRate.value = rate; return src;
    };
    // wind: looped noise through a slowly breathing lowpass
    const wf = ctx.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 420;
    const wg = ctx.createGain(); wg.gain.value = 0.045;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08;
    const lg = ctx.createGain(); lg.gain.value = 0.022;
    lfo.connect(lg); lg.connect(wg.gain); lfo.start();
    const windSrc = mkLoop(1); windSrc.connect(wf); wf.connect(wg); wg.connect(this.master); windSrc.start();
    // pad chord through a soft lowpass
    const pf = ctx.createBiquadFilter(); pf.type = 'lowpass'; pf.frequency.value = 720;
    const pg = ctx.createGain(); pg.gain.value = 0.017;
    pf.connect(pg); pg.connect(this.master);
    [110, 164.81, 220, 329.63].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = i % 2 ? 'sine' : 'triangle';
      o.frequency.value = f; o.detune.value = (i - 1.5) * 4; o.connect(pf); o.start();
    });
    // stir layer: velocity-reactive granular hiss, gain driven per frame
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
    g.gain.exponentialRampToValueAtTime(Math.min(0.22, 0.14 * intensity), t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.72);
    src.connect(bp); bp.connect(g); g.connect(this.master);
    src.start(t, Math.random()); src.stop(t + 0.8);
  },
  setStir(v) {
    if (this.on && this.stirGain) this.stirGain.gain.setTargetAtTime(clamp(v, 0, 0.13), this.ctx.currentTime, 0.09);
  },
};

/* ---------------- three.js scene ---------------- */
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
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
renderer.toneMappingExposure = 1.06;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x9aa3b0, 10, 22);
const camera = new THREE.PerspectiveCamera(42, stage.clientWidth / stage.clientHeight, 0.1, 60);
camera.position.set(0, 2.05, 7.3);
camera.lookAt(0, 0.1, 0);

scene.add(new THREE.AmbientLight(0xdfe8f2, 0.6));
const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
keyLight.position.set(0.5, 6, 2.2); scene.add(keyLight);
const rim = new THREE.PointLight(0xbfd4ff, 18, 20); rim.position.set(-4.5, 2.2, -3.5); scene.add(rim);
const haloLight = new THREE.PointLight(0xffffff, 26, 14); haloLight.position.set(0, 3.1, 0.4); scene.add(haloLight);

/* --- stage: floor, concentric plinth, overhead halo, light cone --- */
const stageGroup = new THREE.Group(); scene.add(stageGroup);
function radialTexture(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const floor = new THREE.Mesh(
  new THREE.CircleGeometry(16, 48),
  new THREE.MeshStandardMaterial({ color: 0x707a89, roughness: 0.85, metalness: 0.08 })
);
floor.rotation.x = -Math.PI / 2; floor.position.y = -1.62; stageGroup.add(floor);

const plinthTopTex = radialTexture(512, (g, s) => {
  const grad = g.createRadialGradient(s/2, s/2, 10, s/2, s/2, s/2);
  grad.addColorStop(0, '#8b95a4'); grad.addColorStop(0.7, '#7c8593'); grad.addColorStop(1, '#687180');
  g.fillStyle = grad; g.fillRect(0, 0, s, s);
  for (let r = 26; r < s/2; r += 26) {
    g.beginPath(); g.arc(s/2, s/2, r, 0, Math.PI * 2);
    g.strokeStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.12})`; g.lineWidth = 1 + Math.random() * 1.4; g.stroke();
  }
  for (let i = 0; i < 1100; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(20,28,40,.07)';
    g.fillRect(Math.random() * s, Math.random() * s, 1.6, 1.6);
  }
});
const plinth = new THREE.Group(); stageGroup.add(plinth);
{
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x5d6572, roughness: 0.55, metalness: 0.2 });
  const topMat = new THREE.MeshStandardMaterial({ map: plinthTopTex, color: 0xb9c2ce, roughness: 0.38, metalness: 0.14 });
  const defs = [
    { r: 3.45, y: -1.56 }, { r: 2.85, y: -1.47 }, { r: 2.3, y: -1.38 }, { r: 1.82, y: -1.29 },
  ];
  defs.forEach((d, i) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(d.r, d.r, 0.1, 72), i === defs.length - 1 ? [sideMat, topMat, sideMat] : sideMat);
    m.position.y = d.y; plinth.add(m);
  });
  // soft contact shadow blob under the sculpture
  const blobTex = radialTexture(256, (g, s) => {
    const gr = g.createRadialGradient(s/2, s/2, 4, s/2, s/2, s/2);
    gr.addColorStop(0, 'rgba(18,24,36,.5)'); gr.addColorStop(1, 'rgba(18,24,36,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4),
    new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = -1.23; blob.renderOrder = 1; plinth.add(blob);
}
/* overhead halo ring + volumetric-ish light cone */
const halo = new THREE.Group(); halo.position.y = 3.08; stageGroup.add(halo);
{
  const core = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.04, 16, 140), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  core.rotation.x = Math.PI / 2; halo.add(core);
  const glow = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.17, 16, 140),
    new THREE.MeshBasicMaterial({ color: 0xdfeaf5, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.rotation.x = Math.PI / 2; halo.add(glow);
  const echo = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.018, 12, 120),
    new THREE.MeshBasicMaterial({ color: 0xcfdce8, transparent: true, opacity: 0.5 }));
  echo.rotation.x = Math.PI / 2; echo.position.y = -0.05; halo.add(echo);
}
const cone = new THREE.Mesh(
  new THREE.CylinderGeometry(2.55, 3.3, 4.6, 48, 1, true),
  new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec2 vUv; void main(){ float a = pow(vUv.y, 1.9) * 0.12; gl_FragColor = vec4(vec3(0.92,0.97,1.0), a); }',
  })
);
cone.position.y = 0.78; stageGroup.add(cone);

/* --- background plexus threads + drifting dust --- */
const plexus = (() => {
  const rng = mulberryPts(150);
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
  function mulberryPts(n) { let s = 1234567; return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }; }
})();
const dust = (() => {
  const n = 700, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pos[i*3] = (Math.random() - 0.5) * 12; pos[i*3+1] = -1.5 + Math.random() * 5; pos[i*3+2] = -4 + Math.random() * 7; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.035, transparent: true, opacity: 0.45, depthWrite: false }));
  scene.add(pts); return pts;
})();

/* ---------------- GPU particle morph system ---------------- */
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
  uStir: { value: 0 }, uPointer: { value: new THREE.Vector3(999, 999, 999) },
  uScale: { value: 1000 }, uSize: { value: 0.03 }, uOpacity: { value: 0 },
};
const pMat = new THREE.ShaderMaterial({
  uniforms: pUniforms, transparent: true, depthWrite: false,
  vertexShader: /* glsl */`
    attribute vec3 aTarget;
    attribute vec4 aSeed;
    uniform float uTime, uMorph, uBurst, uStir, uScale, uSize;
    uniform vec3 uPointer;
    varying float vShade, vGlow, vY;
    void main(){
      vec3 pos = mix(position, aTarget, uMorph);
      // swirl (curl-noise flavour) while bursting
      float ang = uBurst * (0.8 + aSeed.x * 1.7) * sin(uTime * 2.2 + aSeed.y * 43.7);
      float ca = cos(ang), sa = sin(ang);
      pos.xz = mat2(ca, -sa, sa, ca) * pos.xz;
      vec3 dir = normalize(vec3(sin(aSeed.x*39.7), cos(aSeed.y*31.3), sin(aSeed.z*47.9)) + vec3(0.0001));
      vec3 radial = normalize(pos + vec3(0.0001, 0.35, 0.0001));
      float burstAmt = uBurst * (0.35 + aSeed.w * 0.85);
      pos += dir * burstAmt * 0.55 + radial * burstAmt * 0.42;
      pos.y += uBurst * sin(uTime * 3.1 + aSeed.x * 61.0) * 0.12;
      // pointer stir in sculpture-local space
      float pd = distance(pos, uPointer);
      float stirAmt = uStir * smoothstep(1.15, 0.0, pd);
      pos += normalize(pos - uPointer + vec3(0.0001)) * stirAmt * 0.38;
      vGlow = clamp(uBurst * (0.45 + aSeed.z * 0.75) + stirAmt * 1.6, 0.0, 1.4);
      vShade = aSeed.w;
      vY = clamp(pos.y * 0.45 + 0.5, 0.0, 1.0);
      vec4 mv = modelViewMatrix * vec4(pos, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = uSize * (0.65 + aSeed.y * 0.8) * uScale / max(0.1, -mv.z);
    }`,
  fragmentShader: /* glsl */`
    uniform float uOpacity;
    varying float vShade, vGlow, vY;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;
      vec3 shadow = vec3(0.42, 0.48, 0.58);
      vec3 lite = vec3(0.96, 0.98, 1.0);
      float lum = clamp(vY * 0.62 + vShade * 0.38, 0.0, 1.0);
      vec3 col = mix(shadow, lite, lum);
      col = mix(col, vec3(0.92, 0.99, 1.05), clamp(vGlow, 0.0, 1.0) * 0.85);
      gl_FragColor = vec4(col, smoothstep(0.5, 0.32, d) * uOpacity);
    }`,
});
const particles = new THREE.Points(pGeo, pMat);
particles.frustumCulled = false;
particles.renderOrder = 2;
sculpture.add(particles);

/* ---------------- post: bloom ---------------- */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(stage.clientWidth, stage.clientHeight), 0.5, 0.7, 0.82);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ---------------- HUD: selector + scramble ---------------- */
const selPrevEl = document.getElementById('selPrev');
const selNextEl = document.getElementById('selNext');
const selCurEl = document.getElementById('selCurrent');
const curLabelEl = document.getElementById('curLabel');
const announcer = document.getElementById('announcer');
const SCRAMBLE = '!<>-_\\/[]{}=+*^?#01';
let scrambleRaf = null;
function scrambleLabel(text) {
  if (REDUCED) { curLabelEl.textContent = text; return; }
  cancelAnimationFrame(scrambleRaf);
  const t0 = performance.now(), dur = 620;
  const tick = (now) => {
    const p = clamp((now - t0) / dur, 0, 1);
    const done = Math.floor(p * text.length);
    curLabelEl.textContent = text.slice(0, done) + text.slice(done).split('').map(ch =>
      ch === ' ' ? ' ' : SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0]).join('');
    if (p < 1) scrambleRaf = requestAnimationFrame(tick);
    else curLabelEl.textContent = text;
  };
  scrambleRaf = requestAnimationFrame(tick);
  selCurEl.classList.remove('glitching'); void selCurEl.offsetWidth; selCurEl.classList.add('glitching');
}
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

/* ---------------- morph switching ---------------- */
let switching = false;
function switchTo(idx, dir = 1) {
  idx = ((idx % PLATFORMS.length) + PLATFORMS.length) % PLATFORMS.length;
  if (idx === currentIdx && !switching) { renderSelector(); return; }
  const fromShape = SHAPES[PLATFORMS[currentIdx].id];
  const toShape = SHAPES[PLATFORMS[idx].id];
  currentIdx = idx;
  // displayed == previous target once settled; snap the "from" attribute to it
  pGeo.attributes.position.array.set(fromShape);
  pGeo.attributes.position.needsUpdate = true;
  pGeo.setAttribute('aTarget', new THREE.BufferAttribute(toShape.slice(), 3));
  pUniforms.uMorph.value = 0;
  gsap.killTweensOf(pUniforms.uMorph); gsap.killTweensOf(pUniforms.uBurst);
  const peak = REDUCED ? 0.25 : 1.0;
  gsap.to(pUniforms.uMorph, { value: 1, duration: REDUCED ? 0.4 : 1.5, ease: 'power3.inOut' });
  gsap.timeline()
    .to(pUniforms.uBurst, { value: peak, duration: 0.32, ease: 'power2.out' })
    .to(pUniforms.uBurst, { value: 0, duration: REDUCED ? 0.3 : 1.2, ease: 'power2.inOut' });
  // platform slides and settles (~2.6s, like the original's 3s settle)
  gsap.fromTo(plinth.position, { x: dir * 0.45 }, { x: 0, duration: 2.6, ease: 'power3.out', overwrite: 'auto' });
  gsap.fromTo(halo.scale, { x: 1, y: 1, z: 1 }, { x: 1.045, y: 1, z: 1.045, duration: 0.45, yoyo: true, repeat: 1, ease: 'power2.out' });
  rotVel += dir * 0.55; // impulse spin on switch
  AudioEngine.whoosh(1);
  renderSelector();
  scrambleLabel(PLATFORMS[currentIdx].label);
}
const nextPlatform = () => switchTo(currentIdx + 1, 1);
const prevPlatform = () => switchTo(currentIdx - 1, -1);
selNextEl.addEventListener('click', nextPlatform);
selPrevEl.addEventListener('click', prevPlatform);
document.getElementById('arrowNext').addEventListener('click', nextPlatform);
document.getElementById('arrowPrev').addEventListener('click', prevPlatform);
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

/* ---------------- pointer: drag rotate / stir / swipe ---------------- */
let dragging = false, lastX = 0, lastY = 0, downX = 0, downY = 0, downT = 0;
let rotVel = 0, stirTarget = 0, pointerLocal = new THREE.Vector3(999, 999, 999), pointerTarget = pointerLocal.clone();
let pointerSeen = false;
const raycaster = new THREE.Raycaster();
const stirPlane = new THREE.Plane();
function updatePointerLocal(clientX, clientY) {
  const r = stage.getBoundingClientRect();
  const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const facing = new THREE.Vector3(); camera.getWorldDirection(facing);
  const center = new THREE.Vector3(); sculpture.getWorldPosition(center);
  stirPlane.setFromNormalAndCoplanarPoint(facing, center);
  const hit = new THREE.Vector3();
  if (raycaster.ray.intersectPlane(stirPlane, hit)) {
    pointerTarget.copy(sculpture.worldToLocal(hit));
    pointerSeen = true;
  }
}
stage.addEventListener('pointerdown', (e) => {
  dragging = true; stage.classList.add('dragging');
  stage.setPointerCapture(e.pointerId);
  lastX = downX = e.clientX; lastY = downY = e.clientY; downT = performance.now();
  rotVel = 0;
  document.getElementById('hint').classList.add('gone');
  updatePointerLocal(e.clientX, e.clientY);
});
stage.addEventListener('pointermove', (e) => {
  updatePointerLocal(e.clientX, e.clientY);
  if (!dragging) { stirTarget = 0.35; return; }
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  sculpture.rotation.y += dx * 0.006;
  sculpture.rotation.x = clamp(sculpture.rotation.x + dy * 0.003, -0.45, 0.5);
  rotVel = lerp(rotVel, dx * 0.09, 0.45); // rad/s-ish inertia (scaled in loop)
  stirTarget = clamp(Math.abs(dx) * 0.06 + Math.abs(dy) * 0.03, 0.15, 1);
});
function endDrag(e) {
  if (!dragging) return;
  dragging = false; stage.classList.remove('dragging');
  const totalDx = e.clientX - downX;
  const quick = performance.now() - downT < 350;
  if (Math.abs(totalDx) > 110) (totalDx < 0 ? nextPlatform : prevPlatform)();
  else if (quick && Math.abs(totalDx) < 6 && Math.abs(e.clientY - downY) < 6) {
    // tap: left/right half switches, like the original
    const r = stage.getBoundingClientRect();
    ((e.clientX - r.left) > r.width / 2 ? nextPlatform : prevPlatform)();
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
  camera.position.y = camera.aspect < 0.9 ? 2.2 : 2.05;
  camera.lookAt(0, 0.1, 0);
  camera.updateProjectionMatrix();
  const dbH = renderer.domElement.height;
  pUniforms.uScale.value = dbH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
addEventListener('resize', onResize);
new ResizeObserver(onResize).observe(stage);
onResize();

/* ---------------- main loop ---------------- */
renderSelector();
scrambleLabel(PLATFORMS[currentIdx].label);
gsap.to(pUniforms.uOpacity, { value: 1, duration: REDUCED ? 0.2 : 1.4, ease: 'power2.out', delay: 0.15 });

let lastT = performance.now(), firstFrame = true;
let ftAcc = 0, ftFrames = 0, qualityFlips = 0, qualityTimer = 0;
function animate(now) {
  requestAnimationFrame(animate);
  const dtMs = Math.min(now - lastT, 50); lastT = now;
  const dt = dtMs / 1000;
  pUniforms.uTime.value = now / 1000;

  // rotation: idle drift + drag inertia decay
  if (!dragging) {
    sculpture.rotation.y += rotVel * dt + (REDUCED ? 0 : 0.055 * dt);
    sculpture.rotation.x = lerp(sculpture.rotation.x, 0, 1 - Math.pow(0.02, dt));
    rotVel *= Math.pow(0.06, dt);
  }
  // pointer stir easing (uniform + audio follow)
  pUniforms.uStir.value = lerp(pUniforms.uStir.value, dragging || pointerSeen ? stirTarget : 0, 1 - Math.pow(0.001, dt));
  if (pointerSeen) {
    pointerLocal.lerp(pointerTarget, 1 - Math.pow(0.0001, dt));
    pUniforms.uPointer.value.copy(pointerLocal);
  } else {
    pUniforms.uPointer.value.set(999, 999, 999);
  }
  const stirLevel = clamp(Math.abs(rotVel) * 0.35 + pUniforms.uBurst.value * 0.55 + pUniforms.uStir.value * 0.3, 0, 1);
  AudioEngine.setStir(stirLevel * 0.12);

  // ambience drift
  plexus.rotation.y = Math.sin(now * 0.00005) * 0.12;
  plexus.position.y = Math.sin(now * 0.0003) * 0.08;
  dust.rotation.y += dt * 0.012;
  dust.position.y = Math.sin(now * 0.0002) * 0.12;
  haloLight.intensity = 26 + Math.sin(now * 0.0011) * 2.5;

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

