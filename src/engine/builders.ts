import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PortfolioItem } from '../data/portfolio';
import { fbm2, mulberry32, noise2 } from './noise';

/* ============================== textures ============================== */

let snowCanvas: HTMLCanvasElement | null = null;
let iceCanvas: HTMLCanvasElement | null = null;

/** Rocky snow albedo/bump, generated per-pixel from fbm fields: dark mineral crevices in the
 *  noise valleys, bright frost on the ridges, sharp rock flecks — real colour variation, not flat white. */
function buildSnowCanvas(size = 512): HTMLCanvasElement {
  if (snowCanvas) return snowCanvas;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  const rng = mulberry32(42);
  const flecks = new Set<string>();
  for (let i = 0; i < 2600; i++) flecks.add(`${(rng() * size) | 0},${(rng() * size) | 0}`);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm2(x * 0.02, y * 0.02, 4);                    // broad drifts
      const m = fbm2(x * 0.11 + 40, y * 0.11, 3);               // rocky grain
      const ridge = 1 - Math.abs(m * 2 - 1);                    // crevice lines where grain crosses mid
      let v = 0.52 + (n - 0.5) * 0.5 + (m - 0.5) * 0.35 - Math.pow(1 - ridge, 3) * 0.22;
      v = Math.min(1, Math.max(0.06, v));
      const o = (y * size + x) * 4;
      // grey-blue rock-snow ramp: shadowed valleys -> bright frost ridges
      img.data[o] = 96 + v * 138; img.data[o + 1] = 112 + v * 132; img.data[o + 2] = 120 + v * 128; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // sharp dark rock flecks + bright sparkle glints on top
  for (const k of flecks) {
    const [x, y] = k.split(',').map(Number);
    g.fillStyle = Math.random() < 0.6 ? 'rgba(46,60,68,0.85)' : 'rgba(245,250,251,0.9)';
    g.fillRect(x, y, 1.6, 1.2);
  }
  snowCanvas = c;
  return c;
}

export function makeSnowTexture(size = 512): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(buildSnowCanvas(size));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Ice surface (bump/roughness): cloudy depth patches, scratches, frost bloom, embedded fractures. */
function buildIceCanvas(size = 512): HTMLCanvasElement {
  if (iceCanvas) return iceCanvas;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = fbm2(x * 0.03 + 90, y * 0.03, 4);
      const fine = fbm2(x * 0.16, y * 0.16 + 30, 3);
      const v = Math.min(1, Math.max(0, 0.25 + n * 0.65 + (fine - 0.5) * 0.3));
      const o = (y * size + x) * 4;
      img.data[o] = 120 + v * 120; img.data[o + 1] = 135 + v * 112; img.data[o + 2] = 145 + v * 105; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const rng = mulberry32(99);
  g.lineWidth = 1;
  for (let i = 0; i < 90; i++) {                                  // scratches
    g.strokeStyle = rng() < 0.5 ? 'rgba(240,248,250,0.35)' : 'rgba(50,70,82,0.35)';
    const x = rng() * size, y = rng() * size, a = rng() * Math.PI, l = 12 + rng() * 70;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  for (let i = 0; i < 26; i++) {                                  // internal fracture stars
    const x = rng() * size, y = rng() * size;
    g.strokeStyle = 'rgba(235,246,250,0.5)';
    for (let k = 0; k < 5; k++) {
      const a = rng() * Math.PI * 2, l = 6 + rng() * 22;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }
  iceCanvas = c;
  return c;
}

export function makeIceSurfaceTexture(size = 512): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(buildIceCanvas(size));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
  t.anisotropy = 8;
  return t;
}

/** Soft volumetric fog billboard texture: layered radial blobs with noisy alpha. */
export function makeFogTexture(size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const rng = mulberry32(2027);
  g.clearRect(0, 0, size, size);
  for (let i = 0; i < 46; i++) {
    const x = size * 0.5 + (rng() - 0.5) * size * 0.75;
    const y = size * 0.5 + (rng() - 0.5) * size * 0.4;
    const r = 18 + rng() * 62;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(255,255,255,${0.05 + rng() * 0.09})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  // fade alpha at the sheet edges so planes never show a hard rectangle
  const edge = g.createLinearGradient(0, 0, 0, size);
  edge.addColorStop(0, 'rgba(0,0,0,1)'); edge.addColorStop(0.25, 'rgba(0,0,0,0)');
  edge.addColorStop(0.75, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,1)');
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = edge; g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Cracked-ice disc texture for the particle platform (radial pressure cracks). */
export function makeCrackTexture(size = 1024): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!, rng = mulberry32(777);
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, '#dfe9ec'); grd.addColorStop(0.7, '#c3d2d8'); grd.addColorStop(1, '#9fb4bd');
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  g.strokeStyle = 'rgba(70,92,104,0.55)';
  const crack = (x: number, y: number, ang: number, len: number, wdt: number, depth: number) => {
    if (depth <= 0 || len < 4) return;
    let px = x, py = y, a = ang;
    g.lineWidth = wdt; g.beginPath(); g.moveTo(px, py);
    const steps = 6;
    for (let i = 0; i < steps; i++) {
      a += (rng() - 0.5) * 0.55;
      px += Math.cos(a) * len / steps; py += Math.sin(a) * len / steps;
      g.lineTo(px, py);
    }
    g.stroke();
    if (rng() < 0.55) crack(px, py, a + (rng() - 0.5) * 1.5, len * 0.5, wdt * 0.7, depth - 1);
    if (rng() < 0.4) crack(px, py, a + (rng() - 0.5) * 2.4, len * 0.4, wdt * 0.6, depth - 1);
  };
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2, r0 = size * 0.06 + rng() * size * 0.2;
    crack(size / 2 + Math.cos(a) * r0, size / 2 + Math.sin(a) * r0, a, size * (0.16 + rng() * 0.16), 2.2, 4);
  }
  g.strokeStyle = 'rgba(240,248,250,0.5)';
  for (let i = 0; i < 3; i++) { g.lineWidth = 2; g.beginPath(); g.arc(size / 2, size / 2, size * (0.2 + i * 0.13), 0, 7); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/* ============================== terrain & mountains ============================== */

export function buildTerrain(): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(110, 130, 110, 120);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    // flatten the stage around the igloo (r<7) and along the dive corridor (x≈0, z<0)
    const dCentre = Math.hypot(x, z);
    const flatCentre = THREE.MathUtils.smoothstep(dCentre, 4.5, 10);
    const corridor = Math.exp(-(x * x) / 26) * THREE.MathUtils.smoothstep(-z, 0, 14);
    const flat = Math.min(flatCentre, 1 - corridor * 0.85);
    let y = (fbm2(x * 0.045 + 7, z * 0.045 + 3, 4) - 0.42) * 3.4;
    y += (fbm2(x * 0.16, z * 0.16, 3) - 0.5) * 0.5;
    const ridged = 1 - Math.abs(fbm2(x * 0.06 + 30, z * 0.06, 3) * 2 - 1);
    y += Math.pow(ridged, 2) * 1.15 * flat;                       // rocky pressure ridges away from the stage
    y *= flat;
    // rise toward the far mountains
    y += THREE.MathUtils.smoothstep(-z, 18, 55) * 2.2 * fbm2(x * 0.05 + 20, z * 0.05, 3);
    pos.setY(i, y - 0.03);
  }
  geo.computeVertexNormals();
  { // slope-based rock/snow vertex colour: dark rock on steeps and in creases, pale snow on flats
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const cols = new Float32Array(pos.count * 3);
    const snow = new THREE.Color(0xdde6e9), rock = new THREE.Color(0x76858d), tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const steep = THREE.MathUtils.clamp((0.82 - nrm.getY(i)) * 3.2, 0, 1);
      const patch = fbm2(pos.getX(i) * 0.08 + 60, pos.getZ(i) * 0.08, 3);
      const k = Math.min(1, steep * 0.85 + Math.max(0, patch - 0.62) * 1.6);
      tmp.copy(snow).lerp(rock, k);
      cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  }
  const tex = makeSnowTexture();
  const mat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 0.8, color: 0xffffff, roughness: 1, metalness: 0, vertexColors: true });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(0, 0, -18);
  return m;
}

export function buildMountains(): THREE.Group {
  const g = new THREE.Group();
  const rng = mulberry32(2024);
  const tex = makeSnowTexture(); tex.repeat.set(5, 2);
  const mat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 0.45, color: 0xffffff, roughness: 1, vertexColors: true });
  const peaks: [number, number, number, number][] = [
    [-17, -40, 19, 12], [-4, -46, 24, 16], [11, -43, 21, 13], [24, -38, 17, 10],
    [-28, -28, 15, 9], [29, -25, 14, 8], [-12, -35, 13, 8], [18, -32, 14, 9]
  ];
  for (const [x, z, w, h] of peaks) {
    const geo = new THREE.ConeGeometry(w, h, 44, 10);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const n = fbm2(vx * 0.16 + x * 0.1, vz * 0.16 + vy * 0.08, 4) - 0.5;
      p.setX(i, vx * (1 + n * 0.55)); p.setZ(i, vz * (1 + n * 0.55));
      p.setY(i, vy + n * h * 0.16);
    }
    geo.computeVertexNormals();
    {
      const p2 = geo.attributes.position as THREE.BufferAttribute;
      const cols = new Float32Array(p2.count * 3);
      const low = new THREE.Color(0x8fa3ab), high = new THREE.Color(0xe2e9eb), tmp = new THREE.Color();
      for (let i = 0; i < p2.count; i++) {
        const k = THREE.MathUtils.clamp(p2.getY(i) / h + 0.5, 0, 1);
        tmp.copy(low).lerp(high, Math.pow(k, 1.4));
        cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, h / 2 - 1.6, z);
    mesh.rotation.y = rng() * Math.PI;
    g.add(mesh);
  }
  // scattered foreground/background rocks
  const rockMat = new THREE.MeshStandardMaterial({ map: tex, color: 0x9fb0b7, roughness: 1, flatShading: true });
  const r2 = mulberry32(515);
  for (let i = 0; i < 16; i++) {
    const s = 0.3 + r2() * 1.1;
    const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), rockMat);
    const a = r2() * Math.PI * 2, d = 7 + r2() * 22;
    rock.position.set(Math.cos(a) * d, s * 0.25, Math.sin(a) * d - 6);
    rock.scale.y = 0.55 + r2() * 0.4;
    rock.rotation.set(r2() * 3, r2() * 3, r2() * 3);
    g.add(rock);
  }
  return g;
}

/* ============================== hero igloo ============================== */

export interface IglooBlock {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
  delay: number;      // assembly order (layer-by-layer, bottom rows first)
  number: number;     // scan-point number for the hover readout
}

export function iglooLayout(): IglooBlock[] {
  const blocks: IglooBlock[] = [];
  const rng = mulberry32(88);
  const R = 3.15, rows = 8;
  const entranceAz = 0.55;                                  // exits frame-right, as in the reference
  const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  let idx = 0;
  for (let r = 0; r < rows; r++) {
    const el = 0.12 + (r / (rows - 1)) * (Math.PI / 2) * 0.92;
    const ringR = R * Math.cos(el), y = R * Math.sin(el) * 1.0 + 0.05;
    const count = Math.max(5, Math.round((2 * Math.PI * ringR) / 1.02));
    const w = ((2 * Math.PI * ringR) / count) * 0.90;
    for (let i = 0; i < count; i++) {
      const az = (i / count) * Math.PI * 2 + (r % 2 ? Math.PI / count : 0);
      if (r <= 1 && Math.abs(angDiff(az, entranceAz)) < 0.40) continue;    // doorway gap
      const pos = new THREE.Vector3(Math.cos(az) * ringR, y + (rng() - 0.5) * 0.07, Math.sin(az) * ringR);
      const quat = new THREE.Quaternion()
        .setFromEuler(new THREE.Euler(-el * 0.55 + (rng() - 0.5) * 0.07, -az + Math.PI / 2 + (rng() - 0.5) * 0.05, (rng() - 0.5) * 0.06));
      blocks.push({
        pos, quat,
        scale: new THREE.Vector3(w * (0.88 + rng() * 0.1), 0.5, 0.88),
        delay: r * 0.11 + rng() * 0.10,
        number: 10 + ((idx++ * 37) % 80)
      });
    }
  }
  // cap stone
  blocks.push({
    pos: new THREE.Vector3(0, R * 1.0 + 0.3, 0),
    quat: new THREE.Quaternion(), scale: new THREE.Vector3(1.05, 0.42, 1.05),
    delay: rows * 0.11 + 0.1, number: 64
  });
  // entrance tunnel: two walls + roof slabs running out along entranceAz
  const dir = new THREE.Vector3(Math.cos(entranceAz), 0, Math.sin(entranceAz));
  const side = new THREE.Vector3(-Math.sin(entranceAz), 0, Math.cos(entranceAz));
  const qYaw = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -entranceAz + Math.PI / 2, 0));
  for (let s = 0; s < 3; s++) {
    const base = dir.clone().multiplyScalar(3.0 + s * 0.78).add(new THREE.Vector3(0, 0.2, 0));
    for (const sgn of [-1, 1]) {
      for (let lvl = 0; lvl < 2; lvl++) {
        blocks.push({
          pos: base.clone().add(side.clone().multiplyScalar(sgn * 0.62)).add(new THREE.Vector3(0, lvl * 0.48, 0)),
          quat: qYaw, scale: new THREE.Vector3(0.78, 0.46, 0.34),
          delay: 0.05 + s * 0.08 + lvl * 0.03, number: 29
        });
      }
    }
    blocks.push({
      pos: base.clone().add(new THREE.Vector3(0, 1.18, 0)), quat: qYaw,
      scale: new THREE.Vector3(0.78, 0.4, 1.7), delay: 0.2 + s * 0.08, number: 25
    });
  }
  return blocks;
}

/** Edge line positions for a unit box under each instance matrix — the glowing seams. */
export const BOX_EDGES: [number, number][] = [
  [0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]
];
export const BOX_CORNERS: THREE.Vector3[] = [
  new THREE.Vector3(-.5, -.5, -.5), new THREE.Vector3(.5, -.5, -.5), new THREE.Vector3(-.5, .5, -.5), new THREE.Vector3(.5, .5, -.5),
  new THREE.Vector3(-.5, -.5, .5), new THREE.Vector3(.5, -.5, .5), new THREE.Vector3(-.5, .5, .5), new THREE.Vector3(.5, .5, .5)
];

export function updateEdgeLines(blocks: IglooBlock[], matrices: THREE.Matrix4[], out: Float32Array) {
  const v = new THREE.Vector3();
  let o = 0;
  for (let i = 0; i < blocks.length; i++) {
    const m = matrices[i];
    for (const [a, b] of BOX_EDGES) {
      v.copy(BOX_CORNERS[a]).applyMatrix4(m); out[o++] = v.x; out[o++] = v.y; out[o++] = v.z;
      v.copy(BOX_CORNERS[b]).applyMatrix4(m); out[o++] = v.x; out[o++] = v.y; out[o++] = v.z;
    }
  }
}

/* ============================== crystals & frozen objects ============================== */

const icePhysical = (opts: Partial<THREE.MeshPhysicalMaterialParameters>) => new THREE.MeshPhysicalMaterial({
  color: 0xd8e8ee, roughness: 0.22, metalness: 0, transmission: 0.82, thickness: 1.6, ior: 1.31,
  attenuationColor: new THREE.Color(0x9fc6d4), attenuationDistance: 3.2,
  clearcoat: 0.5, clearcoatRoughness: 0.4, specularIntensity: 0.7, ...opts
});

/** Procedural ice-crystal growth (the reference's signature trick): shards grow from
 *  random base points inside a container volume, seeded per block. */
export function buildCrystalCluster(seed: number, spread = 0.85, height = 1.5): THREE.Mesh {
  const rng = mulberry32(seed);
  const geos: THREE.BufferGeometry[] = [];
  const n = 26;
  for (let i = 0; i < n; i++) {
    const big = rng() < 0.3;
    const geo = new THREE.OctahedronGeometry(big ? 0.16 : 0.09, 0);
    const m = new THREE.Matrix4();
    const e = new THREE.Euler((rng() - 0.5) * 0.7, rng() * Math.PI, (rng() - 0.5) * 0.7);
    const s = new THREE.Vector3(0.5 + rng() * 0.5, (big ? 2.6 : 1.4) + rng() * 2.2, 0.5 + rng() * 0.5);
    m.compose(
      new THREE.Vector3((rng() - 0.5) * 2 * spread, (rng() - 0.35) * height, (rng() - 0.5) * 2 * spread),
      new THREE.Quaternion().setFromEuler(e), s
    );
    geo.applyMatrix4(m);
    geos.push(geo);
  }
  const merged = mergeGeometries(geos)!;
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xbfe0ea, roughness: 0.14, transmission: 0.55, thickness: 0.7, ior: 1.31,
    emissive: new THREE.Color(0x1d4b5e), emissiveIntensity: 0.55, flatShading: true
  });
  return new THREE.Mesh(merged, mat);
}

export function buildPenguin(): THREE.Group {
  const g = new THREE.Group();
  const slate = new THREE.MeshStandardMaterial({ color: 0x273e52, roughness: 0.95 });
  const white = new THREE.MeshStandardMaterial({ color: 0xc7d5da, roughness: 0.95 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xe8930c, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.52, 24, 18), slate);
  body.scale.set(1, 1.18, 0.92); body.position.y = 0.55;
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 18), white);
  belly.scale.set(0.82, 1.02, 0.6); belly.position.set(0, 0.5, 0.24);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 18), slate);
  head.position.y = 1.22;
  const face = new THREE.Mesh(new THREE.SphereGeometry(0.26, 24, 18), white);
  face.scale.set(1, 0.9, 0.55); face.position.set(0, 1.18, 0.16);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 12), orange);
  beak.rotation.x = Math.PI / 2 + 0.35; beak.position.set(0, 1.16, 0.44);
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: 0x10151a }));
    eye.position.set(s * 0.12, 1.3, 0.3);
    const foot = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.34, 10), orange);
    foot.rotation.x = Math.PI / 2; foot.scale.set(1, 1, 0.35);
    foot.position.set(s * 0.2, 0.03, 0.34);
    const flip = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), slate);
    flip.scale.set(0.45, 1.5, 0.8); flip.position.set(s * 0.5, 0.72, 0); flip.rotation.z = s * -0.35;
    g.add(eye, foot, flip);
  }
  g.add(body, belly, head, face, beak);
  return g;
}

/** Overpass: two interlocking licence rings over an ingot — abstract frozen object. */
export function buildLinkRings(): THREE.Group {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x9db8c6, roughness: 0.25, metalness: 0.9 });
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.11, 12, 32), metal);
  r1.position.set(-0.3, 0.85, 0);
  const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.11, 12, 32), metal);
  r2.position.set(0.3, 0.85, 0); r2.rotation.y = Math.PI / 2.4;
  const ingot = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 0.7), new THREE.MeshStandardMaterial({ color: 0xd9e6ea, roughness: 0.35, metalness: 0.55 }));
  ingot.position.y = 0.22; ingot.rotation.y = 0.4;
  const shard = buildCrystalCluster(555, 0.7, 1.2);
  shard.scale.setScalar(0.55); shard.position.y = 0.15;
  g.add(r1, r2, ingot, shard);
  return g;
}

/** One portfolio ice block: irregular frosted container + frozen object + inner crystals. */
export function buildPortfolioBlock(item: PortfolioItem, seed: number): { group: THREE.Group; inner: THREE.Group } {
  const rng = mulberry32(seed);
  const group = new THREE.Group();
  let geo: THREE.BufferGeometry;
  if (item.container === 'box') {
    geo = new THREE.BoxGeometry(2.7, 2.3, 2.5, 5, 4, 5);
  } else {
    geo = new THREE.CylinderGeometry(1.42, 1.42, 2.45, 18, 4);
  }
  const p = geo.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = (noise2(v.x * 1.4 + seed, v.y * 1.4 + v.z * 1.2) - 0.5) + (noise2(v.x * 3.4, v.z * 3.1 + seed) - 0.5) * 0.6;
    v.addScaledVector(v.clone().normalize(), n * 0.34);
    v.y += n * 0.07;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const outer = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
    color: 0x8ba2ae, roughness: 0.52, transmission: 0.62, thickness: 2.4, ior: 1.31,
    attenuationColor: new THREE.Color(0x5f7f8f), attenuationDistance: 1.4,
    clearcoat: 0.25, flatShading: true,
    bumpMap: makeIceSurfaceTexture(), bumpScale: 0.5
  }));
  outer.name = `block-${item.id}`;
  const inner = new THREE.Group();
  const centre = item.inner === 'penguin' ? buildPenguin() : buildLinkRings();
  centre.position.y = item.container === 'box' ? -0.55 : -0.5;
  const crystals = buildCrystalCluster(seed * 7 + 1, 0.95, 1.3);
  crystals.position.y = -0.5;
  inner.add(centre, crystals);
  group.add(outer, inner);
  group.userData.itemId = item.id;
  void rng;
  return { group, inner };
}

/* ============================== portal & platform ============================== */

export interface PortalFragment { angle: number; len: number; scatterR: number; scatterRot: number; delay: number }

export function portalLayout(count = 64): PortalFragment[] {
  const rng = mulberry32(31337);
  const out: PortalFragment[] = [];
  let a = 0;
  for (let i = 0; i < count; i++) {
    const len = (Math.PI * 2 / count) * (0.62 + rng() * 0.34);
    out.push({ angle: a, len, scatterR: 1.6 + rng() * 3.4, scatterRot: (rng() - 0.5) * 2.4, delay: rng() * 0.5 });
    a += (Math.PI * 2 / count) * (1 + rng() * 0.3);
  }
  return out;
}

export function buildPlatformDisc(): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 7.6, 0.42, 64),
    new THREE.MeshStandardMaterial({ map: makeSnowTexture(), color: 0xaebbc1, roughness: 0.9 })
  );
  base.position.y = -0.05;
  g.add(base);
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(7.2, 64),
    new THREE.MeshStandardMaterial({ map: makeCrackTexture(), color: 0xffffff, roughness: 0.42, metalness: 0.05 })
  );
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.17;
  g.add(disc);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xbfe6f2, transparent: true, opacity: 0.75 });
  [4.4, 5.6, 6.9].forEach((r, i) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 6, 90), ringMat.clone());
    (ring.material as THREE.MeshBasicMaterial).opacity = 0.8 - i * 0.18;
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.22;
    g.add(ring);
  });
  // broken arc shards on the disc edge
  const rng = mulberry32(99);
  const shardGeo = new THREE.BoxGeometry(0.5, 0.12, 0.3);
  const shards = new THREE.InstancedMesh(shardGeo, icePhysical({ transmission: 0.4, roughness: 0.4 }), 42);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < 42; i++) {
    const a = rng() * Math.PI * 2, r = 6.6 + rng() * 1.1;
    e.set((rng() - 0.5) * 0.4, rng() * Math.PI, (rng() - 0.5) * 0.4);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(Math.cos(a) * r, 0.08, Math.sin(a) * r), q, new THREE.Vector3(0.6 + rng(), 1, 0.7 + rng()));
    shards.setMatrixAt(i, m);
  }
  g.add(shards);
  return g;
}

/* ============================== particle glyphs ============================== */

/** Glyph point clouds in the XY plane (facing +z), centred on origin, ~4.6 units wide. */
export function particleGlyphs(count: number): Float32Array[] {
  const rng = mulberry32(2718);
  const jit = (amt: number) => (rng() - 0.5) * 2 * amt;

  // 0 — the X letterform (two thick strokes)
  const x = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const t = rng(), diag = rng() < 0.5 ? 1 : -1;
    const bx = -2.1 + t * 4.2, by = diag * (2.1 - t * 4.2);
    x[i * 3] = bx + jit(0.16); x[i * 3 + 1] = by + jit(0.16) + 0.4; x[i * 3 + 2] = jit(0.22);
  }

  // 1 — camera glyph: rounded-square body + lens ring + viewfinder nub
  const cam = new Float32Array(count * 3);
  const rr = 1.55, rad = 0.52;
  for (let i = 0; i < count; i++) {
    const u = rng();
    let px = 0, py = 0;
    if (u < 0.52) {                                   // square perimeter (rounded corners approx)
      const per = rng() * 4, side = Math.floor(per), f = per - side;
      const s = (f - 0.5) * 2 * rr;
      if (side === 0) { px = s; py = rr; } else if (side === 1) { px = rr; py = -s; }
      else if (side === 2) { px = -s; py = -rr; } else { px = -rr; py = s; }
    } else if (u < 0.88) {                            // lens ring
      const a = rng() * Math.PI * 2;
      px = Math.cos(a) * rad; py = Math.sin(a) * rad;
    } else {                                          // top nub
      px = -0.5 + rng() * 1.0; py = rr + rng() * 0.28;
    }
    cam[i * 3] = px + jit(0.07); cam[i * 3 + 1] = py + jit(0.07) + 0.4; cam[i * 3 + 2] = jit(0.14);
  }

  // 2 — chat bubble glyph: filled rounded bubble with two eye holes + tail
  const bub = new Float32Array(count * 3);
  let filled = 0, guard = 0;
  while (filled < count && guard++ < count * 40) {
    const px = jit(2.15), py = jit(1.55) + 0.35;
    const inBubble = (px * px) / (2.1 * 2.1) + ((py - 0.35) * (py - 0.35)) / (1.5 * 1.5) < 1;
    const eyeL = Math.hypot(px + 0.75, py - 0.5) < 0.34;
    const eyeR = Math.hypot(px - 0.75, py - 0.5) < 0.34;
    if (!inBubble || eyeL || eyeR) continue;
    bub[filled * 3] = px; bub[filled * 3 + 1] = py + 0.3; bub[filled * 3 + 2] = jit(0.18);
    filled++;
  }
  while (filled < count) {                            // tail triangle
    const t = rng();
    bub[filled * 3] = -1.7 + t * 0.9 + jit(0.1); bub[filled * 3 + 1] = -1.5 - t * 0.7 + 0.3 + jit(0.1); bub[filled * 3 + 2] = jit(0.15);
    filled++;
  }
  // 3 — particle penguin: filled body ellipse + head circle + side flippers + feet
  const pen = new Float32Array(count * 3);
  let pf = 0, pguard = 0;
  const inEll = (px: number, py: number, cx: number, cy: number, rx: number, ry: number) =>
    ((px - cx) * (px - cx)) / (rx * rx) + ((py - cy) * (py - cy)) / (ry * ry) < 1;
  while (pf < count && pguard++ < count * 60) {
    const px = jit(2.3), py = jit(2.5) - 0.2;
    const body = inEll(px, py, 0, -0.55, 1.35, 1.55);
    const head = inEll(px, py, 0, 1.25, 0.82, 0.82);
    const flipL = inEll(px, py, -1.35, -0.35, 0.42, 1.05);
    const flipR = inEll(px, py, 1.35, -0.35, 0.42, 1.05);
    const footL = inEll(px, py, -0.55, -2.25, 0.55, 0.22);
    const footR = inEll(px, py, 0.55, -2.25, 0.55, 0.22);
    if (!(body || head || flipL || flipR || footL || footR)) continue;
    pen[pf * 3] = px; pen[pf * 3 + 1] = py + 0.35; pen[pf * 3 + 2] = jit(0.16);
    pf++;
  }
  while (pf < count) { pen[pf * 3] = jit(1.2); pen[pf * 3 + 1] = jit(1.4); pen[pf * 3 + 2] = 0; pf++; }
  return [x, cam, bub, pen];
}
