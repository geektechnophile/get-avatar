import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { PORTFOLIO, PLATFORMS, type PortfolioItem } from '../data/portfolio';
import { IglooAudio } from './audio';
import {
  BOX_CORNERS, BOX_EDGES, buildCrystalCluster, buildMountains, buildPenguin, buildPlatformDisc,
  buildPortfolioBlock, buildTerrain, iglooLayout, makeFogTexture, makeIceSurfaceTexture, makeSnowTexture, particleGlyphs, portalLayout, updateEdgeLines,
  type IglooBlock
} from './builders';
import { clamp01, easeInOut, easeOut, mulberry32, smoothstep } from './noise';
import { makePostMaterial, particleMaterial, portalGlowMaterial, skyMaterial, snowMaterial } from './shaders';

export interface ExperienceCallbacks {
  onLoad(pct: number, msg: string): void;
  onReady(): void;
  onChapter(i: number): void;
  onHoverBlock(id: string | null): void;
  onPlatformShape(i: number): void;
  onDetail(id: string | null): void;
}

interface CamKey { p: number; pos: THREE.Vector3; look: THREE.Vector3; fov: number }
interface BlockRec { item: PortfolioItem; group: THREE.Group; inner: THREE.Group; base: THREE.Vector3; phase: number; hoverK: number; outer: THREE.Mesh }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** The deterministic camera timeline — position/fov are a pure function of scroll progress. */
const CAM_KEYS: CamKey[] = [
  { p: 0.00, pos: V(-3.1, 3.3, 10.6), look: V(-0.3, 1.55, 0), fov: 53 },
  { p: 0.06, pos: V(-2.1, 2.8, 9.4), look: V(-0.2, 1.5, 0), fov: 52 },
  { p: 0.12, pos: V(-1.1, 2.1, 7.4), look: V(0.5, 1.25, -0.6), fov: 55 },
  { p: 0.16, pos: V(1.25, 1.05, 3.4), look: V(0.9, 0.9, -2.2), fov: 61 },
  { p: 0.20, pos: V(0.4, 1.25, -6.5), look: V(-1.2, 0.8, -14), fov: 58 },
  { p: 0.30, pos: V(-5.2, 1.9, -11.2), look: V(-3.4, 0.9, -16), fov: 54 },
  { p: 0.38, pos: V(-1.1, 2.3, -19.5), look: V(0.4, 0.6, -24), fov: 56 },
  { p: 0.46, pos: V(5.1, 1.5, -22.8), look: V(3.6, 0.1, -27), fov: 54 },
  { p: 0.50, pos: V(1.6, 1.7, -31.5), look: V(0, 1.2, -38), fov: 57 },
  { p: 0.55, pos: V(0, 1.9, -37.5), look: V(0, 1.45, -46), fov: 60 },
  { p: 0.63, pos: V(0, 1.55, -41.5), look: V(0, 1.35, -46), fov: 58 },
  { p: 0.69, pos: V(0, 1.38, -44.8), look: V(0, 1.32, -46), fov: 57 },
  { p: 0.73, pos: V(0, 1.32, -48.2), look: V(0, 1.5, -60), fov: 63 },
  { p: 0.78, pos: V(0, 2.1, -53), look: V(0, 1.9, -66), fov: 52 },
  { p: 0.89, pos: V(3.4, 2.7, -54.5), look: V(0, 2.0, -66), fov: 50 },
  { p: 1.00, pos: V(-2.6, 2.3, -53.5), look: V(0, 2.0, -66), fov: 50 }
];
/** Diagonal-cut windows (progress ranges) — one for each scene change, scrubbed both ways. */
const CUTS: [number, number][] = [[0.145, 0.185], [0.525, 0.565], [0.705, 0.735]];
const CHAPTER_OF = (p: number) => (p < 0.145 ? 0 : p < 0.525 ? 1 : p < 0.705 ? 2 : 3);
export const CHAPTER_NAMES = ['01 · Exterior', '02 · Inside the ice', '03 · Portal', '04 · Particle platform'];

const nextFrame = () => new Promise<void>(r => requestAnimationFrame(() => r()));

export class Experience {
  private canvas!: HTMLCanvasElement;
  private cb: ExperienceCallbacks;
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera!: THREE.PerspectiveCamera;
  private rt!: THREE.WebGLRenderTarget;
  private usePost = true;            // flipped off automatically if the RT/shader ever fail on this GPU
  private framesRendered = 0;
  private probeDone = false;
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private postMat = makePostMaterial();
  private raf = 0;
  private ro: ResizeObserver | null = null;
  private disposed = false;
  private reduced = false;
  private mobile = false;

  /* scroll / camera state */
  targetProgress = 0;
  private progress = 0;
  private prevProgress = 0;
  private velocity = 0;
  private kick = 0;
  private chapter = -1;
  private labelLayer: HTMLElement | null = null;

  /* intro (scene 01) */
  private introT = 0;
  private introDone = false;
  private introStartedAt = 0;

  /* hero igloo */
  private heroBlocks: IglooBlock[] = [];
  private heroMesh!: THREE.InstancedMesh;
  private heroEdges!: THREE.LineSegments;
  private heroEdgeMat!: THREE.LineBasicMaterial;
  private heroMats: THREE.Matrix4[] = [];
  private heroScatter: { off: THREE.Vector3; quat: THREE.Quaternion }[] = [];
  private heroLift: Float32Array = new Float32Array(0);
  private heroHover = -1;
  private iglooLight!: THREE.PointLight;
  private iglooGlow!: THREE.Mesh;
  private wireDome!: THREE.Mesh;
  private scanTag: HTMLElement | null = null;

  /* portfolio */
  private blocks: BlockRec[] = [];
  private tagCode = new Map<string, HTMLElement>();
  private tagTemp = new Map<string, HTMLElement>();
  private tagCta = new Map<string, HTMLElement>();
  private scanPts: HTMLElement[] = [];
  private scanLines: SVGLineElement[] = [];
  private scanSet: number[] = [];
  private hoverBlockId: string | null = null;
  private detailId: string | null = null;
  private detailBlend = 0;
  private frozenProgress = 0;

  /* portal + platform */
  private portalGroup = new THREE.Group();
  private portalMesh!: THREE.InstancedMesh;
  private portalData = portalLayout(64);
  private portalGlowMat = portalGlowMaterial;
  private portalLight!: THREE.PointLight;
  private platformGroup = new THREE.Group();
  private points!: THREE.Points;
  private pointsMat = particleMaterial;
  private shapes: Float32Array[] = [];
  private shapeIdx = 0;
  private morphStart = -10;
  private cursorWorld = new THREE.Vector3(999, 999, 999);
  private cursorStr = 0;
  private snow!: THREE.Points;
  private snowSpeed: Float32Array = new Float32Array(0);   // terminal velocity per flake (from its size)
  private snowVel: Float32Array = new Float32Array(0);
  private snowSeedArr: Float32Array = new Float32Array(0);
  private fogPlanes: { mesh: THREE.Mesh; baseX: number; phase: number; mat: THREE.MeshBasicMaterial }[] = [];
  private groundMistTex: THREE.Texture | null = null;
  private shardMesh!: THREE.InstancedMesh;
  private shardData: { pos: THREE.Vector3; axis: THREE.Vector3; speed: number; phase: number; scl: number }[] = [];
  private portalSpikes!: THREE.InstancedMesh;
  private ringMats: THREE.MeshBasicMaterial[] = [];

  /* pointer */
  private pointerNDC = new THREE.Vector2(0, 0);
  private pointerActive = false;
  private downPos: [number, number] | null = null;
  private touchStart: [number, number] | null = null;
  private raycaster = new THREE.Raycaster();

  /* perf */
  private pr = 1;
  private prCap = 2;
  private fpsEma = 60;
  private perfClock = 0;

  audio = new IglooAudio();
  private time = 0;

  constructor(canvas: HTMLCanvasElement, cb: ExperienceCallbacks) {
    this.canvas = canvas;
    this.cb = cb;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.mobile = innerWidth < 768;
  }

  private async step(pct: number, msg: string) {
    this.cb.onLoad(pct, msg);
    await nextFrame();
    if (this.disposed) throw new Error('disposed');
  }

  async build(labelLayer: HTMLElement) {
    this.labelLayer = labelLayer;
    this.prCap = Math.min(devicePixelRatio || 1, this.mobile ? 1.75 : 2);
    this.pr = this.prCap;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;   // ACES happens in the post shader (scene renders linear into the RT)
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setPixelRatio(this.pr);
    this.scene.fog = new THREE.Fog(0xc9d4d9, 18, 96);
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 260);
    this.camera.position.set(-5.4, 4.4, 15.5);

    await this.step(8, 'Compiling ice…');
    this.scene.add(new THREE.HemisphereLight(0xeaf2f5, 0x7e939e, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 3.1);
    sun.position.set(-14, 22, 10);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.mobile ? 1024 : 2048, this.mobile ? 1024 : 2048);
    sun.shadow.camera.left = -9; sun.shadow.camera.right = 9;
    sun.shadow.camera.top = 9; sun.shadow.camera.bottom = -9;
    sun.shadow.camera.near = 4; sun.shadow.camera.far = 55;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    this.scene.add(sun);
    this.scene.add(sun.target);
    const rim = new THREE.DirectionalLight(0xa8c4de, 1.1);       // cold aurora rim from behind-right
    rim.position.set(12, 7, -18);
    this.scene.add(rim);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(140, 32, 16), skyMaterial);
    this.scene.add(sky);
    { // image-based lighting from a tiny procedural storm-sky scene (real environment reflections on the ice)
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 16, 12), skyMaterial.clone()));
      const gnd = new THREE.Mesh(new THREE.CircleGeometry(40, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.32, 0.37, 0.40) }));
      gnd.rotation.x = -Math.PI / 2; gnd.position.y = -3;
      const sunBall = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 5, 5) }));
      sunBall.position.set(-14, 20, 10);
      envScene.add(gnd, sunBall);
      this.scene.environment = pmrem.fromScene(envScene, 0.05).texture;
      pmrem.dispose();
    }

    await this.step(22, 'Raising mountains…');
    const terrain = buildTerrain();
    terrain.receiveShadow = true;
    this.scene.add(terrain);
    this.scene.add(buildMountains());
    this.buildFogPlanes();

    await this.step(38, 'Growing crystals…');
    this.buildHero();
    this.buildSnow();
    this.buildShards();

    await this.step(56, 'Freezing portfolio…');
    this.buildPortfolio();
    this.makeTags();

    await this.step(74, 'Assembling portal…');
    this.buildPortal();
    this.buildPlatform();

    await this.step(90, 'Seeding particles…');
    this.buildPost();
    this.scene.traverse((o) => {                                  // tame IBL so the ice keeps its contrast
      const mesh = o as THREE.Mesh;
      const mat = mesh.material as THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial | undefined;
      if (mat && 'envMapIntensity' in mat) mat.envMapIntensity = 0.5;
    });
    this.renderer.compile(this.scene, this.camera);

    await this.step(100, 'Ready');
    this.resize();
    addEventListener('resize', this.onResize);
    this.bindPointer();
    addEventListener('keydown', this.onKey);
    this.introStartedAt = performance.now() / 1000;
    if (this.reduced) { this.introT = 1; this.introDone = true; }
    this.cb.onReady();
    this.loop();
  }

  /* ---------------- builders ---------------- */

  private buildHero() {
    this.heroBlocks = iglooLayout();
    const n = this.heroBlocks.length;
    const geo = new RoundedBoxGeometry(1, 1, 1, 3, 0.09);
    const rockTex = makeSnowTexture(); rockTex.repeat.set(2, 2);
    const iceTex = makeIceSurfaceTexture();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x76858f, roughness: 0.92, metalness: 0, bumpMap: iceTex, bumpScale: 0.5, roughnessMap: iceTex
    });
    this.heroMesh = new THREE.InstancedMesh(geo, mat, n);
    this.heroMesh.castShadow = true;
    this.heroMesh.receiveShadow = true;
    this.heroMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const col = new THREE.Color(1, 1, 1);
    for (let i = 0; i < n; i++) this.heroMesh.setColorAt(i, col);
    this.heroMats = this.heroBlocks.map(() => new THREE.Matrix4());
    const rng = mulberry32(1234);
    this.heroScatter = this.heroBlocks.map(b => {
      const dir = b.pos.clone().setY(b.pos.y * 0.4).normalize();
      dir.x += (rng() - 0.5) * 0.8; dir.z += (rng() - 0.5) * 0.8;
      return {
        off: dir.multiplyScalar(4.5 + rng() * 6.5).add(new THREE.Vector3(0, rng() * 3.5, 0)),
        quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(rng() * 6.3, rng() * 6.3, rng() * 6.3))
      };
    });
    this.heroLift = new Float32Array(n);

    const edgePos = new Float32Array(n * BOX_EDGES.length * 2 * 3);
    const edgeGeo = new THREE.BufferGeometry();
    edgeGeo.setAttribute('position', new THREE.BufferAttribute(edgePos, 3).setUsage(THREE.DynamicDrawUsage));
    this.heroEdgeMat = new THREE.LineBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.heroEdges = new THREE.LineSegments(edgeGeo, this.heroEdgeMat);
    this.heroEdges.frustumCulled = false;

    this.iglooGlow = new THREE.Mesh(
      new THREE.SphereGeometry(2.62, 32, 18),
      new THREE.MeshBasicMaterial({ color: 0xeafcff, transparent: true, opacity: 0, side: THREE.BackSide, depthWrite: false })
    );
    this.iglooGlow.scale.y = 0.86;
    this.iglooLight = new THREE.PointLight(0xcfe9ff, 0, 11, 1.8);
    this.iglooLight.position.set(0, 1.7, 0);

    this.wireDome = new THREE.Mesh(
      new THREE.IcosahedronGeometry(3.35, 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0 })
    );
    this.wireDome.scale.y = 0.88; this.wireDome.position.y = 0.18;

    // soft contact shadow disc
    const sc = document.createElement('canvas'); sc.width = sc.height = 128;
    const sg = sc.getContext('2d')!;
    const grd = sg.createRadialGradient(64, 64, 4, 64, 64, 62);
    grd.addColorStop(0, 'rgba(52,74,86,0.5)'); grd.addColorStop(1, 'rgba(52,74,86,0)');
    sg.fillStyle = grd; sg.fillRect(0, 0, 128, 128);
    const shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(4.1, 40),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false })
    );
    shadowDisc.rotation.x = -Math.PI / 2; shadowDisc.position.y = 0.02;

    const group = new THREE.Group();
    group.add(this.heroMesh, this.heroEdges, this.iglooGlow, this.iglooLight, this.wireDome, shadowDisc);
    this.scene.add(group);
    this.updateHeroMatrices();
  }

  private buildSnow() {
    const count = this.mobile ? 1000 : 2400;
    const pos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);
    this.snowSpeed = new Float32Array(count);       // terminal fall speed per flake
    this.snowVel = new Float32Array(count * 3);
    this.snowSeedArr = new Float32Array(count);
    const rng = mulberry32(606);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rng() - 0.5) * 44;
      pos[i * 3 + 1] = rng() * 13;
      pos[i * 3 + 2] = 14 - rng() * 88;                       // whole journey volume, every scene
      const r = 0.35 + Math.pow(rng(), 1.6) * 1.5;            // flake radius distribution (mostly small)
      sizes[i] = r;
      // Stokes-regime terminal velocity grows with cross-section: big flakes fall faster
      this.snowSpeed[i] = 0.55 + r * r * 1.15;
      this.snowVel[i * 3] = 0; this.snowVel[i * 3 + 1] = -this.snowSpeed[i]; this.snowVel[i * 3 + 2] = 0;
      seeds[i] = rng(); this.snowSeedArr[i] = seeds[i];
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    this.snow = new THREE.Points(geo, snowMaterial);
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
  }

  /** Drifting volumetric-feel fog sheets + a ground-mist layer. Billboarded soft planes at depth. */
  private buildFogPlanes() {
    const tex = makeFogTexture();
    const defs: [number, number, number, number, number][] = [
      // x, y, z, width, opacity
      [-7, 3.2, -13, 30, 0.20], [8, 4.2, -22, 36, 0.16], [-5, 3.0, -33, 40, 0.20],
      [6, 3.6, -44, 34, 0.17], [-3, 2.6, -56, 38, 0.19], [4, 2.4, -63, 30, 0.15]
    ];
    defs.forEach(([x, y, z, w, op], i) => {
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: op, depthWrite: false, color: 0xe6eef0, fog: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.36), mat);
      mesh.position.set(x, y, z);
      mesh.renderOrder = 5;
      this.scene.add(mesh);
      this.fogPlanes.push({ mesh, baseX: x, phase: i * 1.7, mat });
    });
    const mistTex = makeFogTexture(); mistTex.repeat.set(3, 2);
    this.groundMistTex = mistTex;
    const mist = new THREE.Mesh(
      new THREE.PlaneGeometry(46, 30),
      new THREE.MeshBasicMaterial({ map: mistTex, transparent: true, opacity: 0.20, depthWrite: false, color: 0xe8f0f2 })
    );
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(0, 0.5, -6);
    mist.renderOrder = 4;
    this.scene.add(mist);
  }

  /** Floating ice shards (foreground/midground depth) + crystal clusters rooted in the
 *  terrain and around the platform disc. */
  private buildShards() {
    const rng = mulberry32(1717);
    const geo = new THREE.OctahedronGeometry(0.15, 0);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xcfe2ea, roughness: 0.3, transmission: 0.55, thickness: 0.5, ior: 1.31,
      emissive: new THREE.Color(0x1d3d4e), emissiveIntensity: 0.5, envMapIntensity: 0.8
    });
    const count = this.mobile ? 70 : 130;
    this.shardMesh = new THREE.InstancedMesh(geo, mat, count);
    this.shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shardMesh.frustumCulled = false;
    const zones: [THREE.Vector3, number][] = [
      [V(0, 1.6, -6), 5], [V(-3.4, 1.2, -16), 4], [V(3.6, 1.0, -27), 4], [V(0, 1.4, -46), 5]
    ];
    for (let i = 0; i < count; i++) {
      const [zc, spread] = zones[i % zones.length];
      const pos = zc.clone().add(V((rng() - 0.5) * 2 * spread, (rng() - 0.5) * 3.4, (rng() - 0.5) * 6));
      this.shardData.push({
        pos,
        axis: V(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize(),
        speed: 0.15 + rng() * 0.5,
        phase: rng() * 6.28,
        scl: 0.5 + rng() * 1.7
      });
    }
    this.scene.add(this.shardMesh);
    // rooted crystal clusters
    const spots: [number, number, number, number][] = [
      [-4.4, 0.1, 3.2, 0.8], [5.0, 0.1, 2.4, 0.65], [-3.2, 0.05, -8.5, 0.55], [4.2, 0.1, -19, 0.7],
      [-4.8, 0.05, -24, 0.6], [3.0, 0.1, -41, 0.75], [-3.6, 0.05, -59, 0.9], [3.9, 0.08, -62, 0.8], [-5.4, 0.1, -5, 0.5]
    ];
    spots.forEach(([x, y, z, s], i) => {
      const cl = buildCrystalCluster(400 + i * 37, 0.8, 1.4);
      cl.position.set(x, y + 0.35 * s, z);
      cl.scale.setScalar(s);
      cl.rotation.y = rng() * 3;
      cl.traverse(o => { const mm = o as THREE.Mesh; if (mm.isMesh) { mm.castShadow = true; mm.receiveShadow = true; } });
      this.scene.add(cl);
    });
  }

  private buildPortfolio() {
    const spots: [THREE.Vector3, number][] = [
      [V(-3.4, 0.7, -16), 101],
      [V(3.6, -0.2, -27), 202]
    ];
    PORTFOLIO.forEach((item, i) => {
      const [at, seed] = spots[i];
      const { group, inner } = buildPortfolioBlock(item, seed);
      group.position.copy(at);
      group.rotation.y = i === 0 ? 0.35 : -0.3;
      const outer = group.children[0] as THREE.Mesh;
      outer.userData.itemId = item.id;
      const fill = new THREE.PointLight(0xbfe0ee, 14, 13, 1.9);
      fill.position.copy(at).add(V(0, 0.4, 2.4));
      this.scene.add(fill);
      this.scene.add(group);
      this.blocks.push({ item, group, inner, base: at.clone(), phase: i * 2.1, hoverK: 0, outer });
    });
    const ghostMat = new THREE.MeshStandardMaterial({ color: 0x93a9b2, roughness: 1, transparent: true, opacity: 0.16 });
    const grng = mulberry32(31);
    [[-7.5, 1.2, -25], [7, 2.2, -21], [-5.5, -1.2, -34], [0.5, 3.2, -39], [8.5, -2, -35]].forEach(([x, y, z]) => {
      const ghost = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 2.4), ghostMat);
      ghost.position.set(x, y, z);
      ghost.rotation.set(grng() * 0.6, grng() * 3, grng() * 0.4);
      this.scene.add(ghost);
    });
  }

  private makeTags() {
    if (!this.labelLayer) return;
    const mk = (cls: string, html: string) => {
      const el = document.createElement('div');
      el.className = cls; el.innerHTML = html;
      this.labelLayer!.appendChild(el);
      return el;
    };
    for (const b of this.blocks) {
      this.tagCode.set(b.item.id, mk('tag tag--code', `${b.item.code}<br>${b.item.name}`));
      this.tagTemp.set(b.item.id, mk('tag tag--temp', b.item.temp));
      this.tagCta.set(b.item.id, mk('tag tag--cta', `${b.item.date}<br><span class="cta-line">CLICK TO EXPLORE</span>`));
    }
    // hero scan polygon: crosshair number tags joined by hairlines (the reference's hover readout)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'scan-svg');
    this.labelLayer.appendChild(svg);
    for (let i = 0; i < 5; i++) {
      const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      ln.setAttribute('class', 'scan-line');
      svg.appendChild(ln);
      this.scanLines.push(ln);
      const el = document.createElement('div');
      el.className = 'scanpt';
      this.labelLayer.appendChild(el);
      this.scanPts.push(el);
    }
  }

  private buildPortal() {
    this.portalGroup.position.set(0, 1.35, -46);
    const geo = new THREE.BoxGeometry(1, 0.52, 0.34);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0xcfe2ea, roughness: 0.28, transmission: 0.45, thickness: 0.9, ior: 1.31,
      emissive: new THREE.Color(0x274b63), emissiveIntensity: 0.35
    });
    this.portalMesh = new THREE.InstancedMesh(geo, mat, this.portalData.length);
    this.portalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const spikeGeo = new THREE.ConeGeometry(0.10, 0.85, 5);
    spikeGeo.translate(0, -0.42, 0);
    this.portalSpikes = new THREE.InstancedMesh(spikeGeo, mat, this.portalData.length);
    this.portalSpikes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(4.0, 48), this.portalGlowMat);
    this.portalLight = new THREE.PointLight(0x9fd8ee, 0, 16, 1.8);
    this.portalGroup.add(this.portalMesh, this.portalSpikes, glow, this.portalLight);
    this.scene.add(this.portalGroup);
  }

  private buildPlatform() {
    this.platformGroup.position.set(0, 0, -66);
    this.platformGroup.add(buildPlatformDisc());
    this.platformGroup.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry?.type === 'TorusGeometry') this.ringMats.push(mesh.material as THREE.MeshBasicMaterial);
    });
    this.scene.add(this.platformGroup);

    const count = this.mobile ? 6500 : 15000;
    const glyphs = particleGlyphs(count);
    const centre = V(0, 2.7, -66);
    this.shapes = glyphs.map(src => {
      const out = new Float32Array(src);
      for (let i = 0; i < count; i++) { out[i * 3] = centre.x + src[i * 3] * 1.45; out[i * 3 + 1] = centre.y + src[i * 3 + 1] * 1.4; out[i * 3 + 2] = centre.z + src[i * 3 + 2] * 1.3; }
      return out;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.shapes[1].slice(), 3));  // base shape = camera glyph
    geo.setAttribute('aTo', new THREE.BufferAttribute(this.shapes[1].slice(), 3).setUsage(THREE.DynamicDrawUsage));
    const seeds = new Float32Array(count);
    const rng = mulberry32(4242);
    for (let i = 0; i < count; i++) seeds[i] = rng();
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    this.points = new THREE.Points(geo, this.pointsMat);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  private buildPost() {
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    const quad = new THREE.Mesh(tri, this.postMat);
    quad.frustumCulled = false;
    this.postScene.add(quad);
    const floatOk = !!this.renderer.extensions.get('EXT_color_buffer_float');
    this.rt = new THREE.WebGLRenderTarget(2, 2, { samples: 4, type: floatOk ? THREE.HalfFloatType : THREE.UnsignedByteType });
    this.postMat.uniforms.tDiffuse.value = this.rt.texture;
  }

  /* ---------------- per-frame updates ---------------- */

  private updateHeroMatrices() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3(), scl = new THREE.Vector3();
    const edgeArr = (this.heroEdges.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array;
    for (let i = 0; i < this.heroBlocks.length; i++) {
      const b = this.heroBlocks[i], sc = this.heroScatter[i];
      const local = clamp01((this.introT * 1.18 - b.delay * 0.62) / 0.5);
      const e = easeOut(local);
      pos.copy(b.pos).addScaledVector(sc.off, 1 - e);
      // cursor lift: radial-out + up, gaussian around the hovered block
      const lift = this.heroLift[i];
      if (lift > 0.001) {
        const radial = V(b.pos.x, 0, b.pos.z).normalize();
        pos.addScaledVector(radial, lift * 0.7); pos.y += lift * 0.5;
      }
      q.copy(sc.quat).slerp(b.quat, e);
      scl.copy(b.scale).multiplyScalar(0.4 + 0.6 * e);
      m.compose(pos, q, scl);
      this.heroMats[i].copy(m);
      this.heroMesh.setMatrixAt(i, m);
      void one;
    }
    this.heroMesh.instanceMatrix.needsUpdate = true;
    updateEdgeLines(this.heroBlocks, this.heroMats, edgeArr);
    (this.heroEdges.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateHeroHover() {
    if (this.introT < 1 || this.chapter !== 0 || this.detailId) { this.setHeroHover(-1); return; }
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hit = this.raycaster.intersectObject(this.heroMesh, false)[0];
    this.setHeroHover(hit && hit.instanceId !== undefined ? hit.instanceId : -1);
  }

  private setHeroHover(id: number) {
    if (id === this.heroHover) return;
    this.heroHover = id;
    if (id >= 0) this.audio.tick();
    const col = new THREE.Color();
    for (let i = 0; i < this.heroBlocks.length; i++) {
      const b = this.heroBlocks[i];
      const d = id >= 0 ? b.pos.distanceTo(this.heroBlocks[id].pos) : 99;
      this.heroLift[i] = id >= 0 ? Math.max(0, 1 - d / 1.5) * 0.22 : 0;
      const glowK = id >= 0 ? Math.max(0, 1 - d / 1.5) : 0;
      col.setRGB(1 + glowK * 0.7, 1 + glowK * 0.75, 1 + glowK * 0.8);
      this.heroMesh.setColorAt(i, col);
    }
    if (this.heroMesh.instanceColor) this.heroMesh.instanceColor.needsUpdate = true;
    if (id >= 0) {
      const hp = this.heroBlocks[id].pos;
      this.scanSet = this.heroBlocks
        .map((b, i) => ({ i, d: b.pos.distanceTo(hp) }))
        .sort((a, b2) => a.d - b2.d)
        .slice(0, 5)
        .map(o => o.i);
    } else this.scanSet = [];
  }

  /** Snowfall integration: each flake's velocity relaxes toward its terminal velocity
 *  (∝ cross-section) under quadratic-ish drag, gets pushed by a gusting wind field
 *  (slow storm swells + travelling turbulence), and flutters. Frame-rate independent. */
  private updateSnow(dt: number) {
    const attr = this.snow.geometry.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const vel = this.snowVel, term = this.snowSpeed, seed = this.snowSeedArr;
    const t = this.time;
    const gust = this.reduced ? 0.45 : 0.75 + 0.55 * Math.sin(t * 0.13) + 0.35 * Math.sin(t * 0.047 + 2.1);
    const windX = -1.5 * gust, windZ = 0.5 * gust;
    const dragK = 1 - Math.exp(-dt * 1.7);
    const n = term.length;
    for (let i = 0; i < n; i++) {
      const ix = i * 3, iy = ix + 1, iz = ix + 2;
      const x = arr[ix], y = arr[iy], z = arr[iz];
      const s = seed[i];
      // wind field: base gust + travelling turbulence (curl-ish sin products)
      const wx = windX + Math.sin(y * 0.7 + t * 1.25 + s * 31.0) * 0.45 + Math.sin(z * 0.45 - t * 0.6 + s * 12.0) * 0.3;
      const wz = windZ + Math.cos(x * 0.55 + t * 0.9 + s * 23.0) * 0.35;
      const flutter = Math.sin(t * (2.2 + s * 2.4) + s * 47.0) * 0.22;
      const vyT = -term[i] * (this.reduced ? 0.55 : 1) + flutter * 0.25;
      vel[ix] += (wx - vel[ix]) * dragK;
      vel[iy] += (vyT - vel[iy]) * dragK * 1.4;
      vel[iz] += (wz - vel[iz]) * dragK;
      arr[ix] += vel[ix] * dt; arr[iy] += vel[iy] * dt; arr[iz] += vel[iz] * dt;
      // respawn at the storm ceiling, recycle around the whole route volume
      if (arr[iy] < -0.3) {
        arr[iy] = 11.5 + Math.random() * 2;
        arr[ix] = (Math.random() - 0.5) * 44;
        arr[iz] = 14 - Math.random() * 88;
        vel[ix] = vel[iz] = 0; vel[iy] = -term[i];
      }
      if (arr[ix] < -24) arr[ix] = 24; else if (arr[ix] > 24) arr[ix] = -24;
      if (arr[iz] > 15) arr[iz] = -72; else if (arr[iz] < -74) arr[iz] = 14;
    }
    attr.needsUpdate = true;
    const u = (snowMaterial.uniforms);
    (u.uTime as THREE.IUniform).value = this.time;
    (u.uPR as THREE.IUniform).value = this.pr;
  }

  /** Fog sheets: slow lateral drift + yaw billboarding toward the camera. */
  private updateFogPlanes() {
    for (const f of this.fogPlanes) {
      f.mesh.position.x = f.baseX + Math.sin(this.time * 0.05 + f.phase) * 2.2;
      f.mesh.rotation.y = Math.atan2(this.camera.position.x - f.mesh.position.x, this.camera.position.z - f.mesh.position.z);
      f.mat.opacity = (0.13 + 0.07 * Math.sin(this.time * 0.11 + f.phase * 2.0)) * (f.phase > 6 ? 1 : 1.25);
    }
    if (this.groundMistTex) {
      this.groundMistTex.offset.set(this.time * 0.004, this.time * 0.0016);
    }
    (skyMaterial.uniforms.uTime as THREE.IUniform).value = this.time;
  }

  /** Floating shards: slow tumble + bob, composed per frame (≤130 instances). */
  private updateShards() {
    if (!this.shardMesh) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < this.shardData.length; i++) {
      const s = this.shardData[i];
      const bob = this.reduced ? 0 : Math.sin(this.time * 0.5 + s.phase) * 0.22;
      q.setFromAxisAngle(s.axis, this.time * s.speed + s.phase);
      void up;
      m.compose(
        V(s.pos.x + Math.sin(this.time * 0.11 + s.phase * 2.0) * 0.35, s.pos.y + bob, s.pos.z),
        q,
        V(s.scl, s.scl * 2.1, s.scl * 0.75)
      );
      this.shardMesh.setMatrixAt(i, m);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
  }

  private updatePortal(assembly: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const R = 4.25;
    for (let i = 0; i < this.portalData.length; i++) {
      const f = this.portalData[i];
      const local = clamp01((assembly - f.delay * 0.45) / 0.55);
      const k = easeInOut(local);
      const r = R + f.scatterR * (1 - k);
      const a = f.angle + (1 - k) * 0.5;
      e.set(f.scatterRot * (1 - k), f.scatterRot * 0.7 * (1 - k), a + Math.PI / 2);
      q.setFromEuler(e);
      m.compose(
        V(Math.cos(a) * r, Math.sin(a) * r, (1 - k) * (i % 5 - 2) * 0.8),
        q,
        V(f.len * R * (0.85 + 0.15 * k), 1, 1)
      );
      this.portalMesh.setMatrixAt(i, m);
      // inward ice tooth anchored at the fragment, growing as the ring assembles
      const dirIn = V(-Math.cos(a), -Math.sin(a), 0);
      const qs = new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), dirIn);
      const ms = new THREE.Matrix4().compose(
        V(Math.cos(a) * (r - 0.28), Math.sin(a) * (r - 0.28), (1 - k) * (i % 5 - 2) * 0.8),
        qs,
        V(1, 0.25 + 0.75 * k, 1)
      );
      this.portalSpikes.setMatrixAt(i, ms);
    }
    this.portalMesh.instanceMatrix.needsUpdate = true;
    this.portalSpikes.instanceMatrix.needsUpdate = true;
    (this.portalGlowMat.uniforms as { uTime: THREE.IUniform }).uTime.value = this.time;
    (this.portalGlowMat.uniforms as { uAmt: THREE.IUniform }).uAmt.value = assembly * (0.55 + 0.45 * Math.sin(this.time * 1.4) * 0.5 + 0.225);
    this.portalLight.intensity = assembly * 40;
  }

  private updateBlocks(dt: number) {
    for (const b of this.blocks) {
      const hovered = this.hoverBlockId === b.item.id || this.detailId === b.item.id;
      b.hoverK += ((hovered ? 1 : 0) - b.hoverK) * Math.min(1, dt * 6);
      const bob = this.reduced ? 0 : Math.sin(this.time * 0.65 + b.phase) * 0.13;
      b.group.position.set(b.base.x, b.base.y + bob + b.hoverK * 0.25, b.base.z);
      b.group.rotation.y += dt * (this.reduced ? 0.01 : 0.045) * (1 + b.hoverK * 0.4);
      const s = 1 + b.hoverK * 0.045;
      b.group.scale.setScalar(s);
      b.inner.rotation.y = Math.sin(this.time * 0.3 + b.phase) * 0.25;
    }
    // hover raycast (portfolio chapter only, every frame is fine at 2 blocks)
    if (this.chapter === 1 && !this.detailId && this.pointerActive) {
      this.raycaster.setFromCamera(this.pointerNDC, this.camera);
      const hits = this.raycaster.intersectObjects(this.blocks.map(b => b.outer), false);
      const id = hits.length ? (hits[0].object.userData.itemId as string) : null;
      if (id !== this.hoverBlockId) {
        this.hoverBlockId = id;
        this.cb.onHoverBlock(id);
        if (id) this.audio.tick();
      }
    } else if (this.hoverBlockId && !this.detailId) {
      this.hoverBlockId = null;
      this.cb.onHoverBlock(null);
    }
  }

  private sampleCamera(p: number): CamKey {
    const keys = CAM_KEYS;
    if (p <= keys[0].p) return keys[0];
    for (let i = 1; i < keys.length; i++) {
      if (p <= keys[i].p) {
        const a = keys[i - 1], b = keys[i];
        const t = smoothstep(a.p, b.p, p);
        return {
          p,
          pos: a.pos.clone().lerp(b.pos, t),
          look: a.look.clone().lerp(b.look, t),
          fov: a.fov + (b.fov - a.fov) * t
        };
      }
    }
    return keys[keys.length - 1];
  }

  private placeLabels() {
    const w = innerWidth, h = innerHeight;
    const proj = (v: THREE.Vector3, el: HTMLElement, visible: boolean, dx = 0, dy = 0) => {
      const p = v.clone().project(this.camera);
      const behind = p.z > 1 || p.z < -1;
      if (!visible || behind) { el.style.opacity = '0'; el.style.pointerEvents = 'none'; return; }
      const x = (p.x * 0.5 + 0.5) * w + dx, y = (-p.y * 0.5 + 0.5) * h + dy;
      el.style.opacity = '1';
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    };
    const inPortfolio = this.chapter === 1 || this.detailId !== null;
    for (const b of this.blocks) {
      const edge = smoothstep(0.17, 0.24, this.progressDist()) * (1 - smoothstep(0.50, 0.56, this.progressDist()));
      const show = inPortfolio && edge > 0.02;
      const put = (el: HTMLElement | undefined, off: THREE.Vector3) => {
        if (!el) return;
        el.classList.toggle('active', this.hoverBlockId === b.item.id || this.detailId === b.item.id);
        proj(b.group.position.clone().add(off), el, show);
        el.style.opacity = String(edge);
      };
      put(this.tagCode.get(b.item.id), V(-1.85, 1.62, 0));
      put(this.tagTemp.get(b.item.id), V(2.05, 0.62, 0));
      put(this.tagCta.get(b.item.id), V(1.35, -1.42, 0));
    }
    // scan polygon (hero hover): crosshair tags + connecting hairlines
    const scanOn = this.heroHover >= 0 && this.chapter === 0 && this.scanSet.length > 0;
    const pts: [number, number][] = [];
    for (let k = 0; k < 5; k++) {
      const el = this.scanPts[k], ln = this.scanLines[k];
      if (!scanOn || k >= this.scanSet.length) { if (el) el.style.opacity = '0'; if (ln) ln.setAttribute('opacity', '0'); continue; }
      const b = this.heroBlocks[this.scanSet[k]];
      const pr = b.pos.clone().add(V(0, 0.15, 0)).project(this.camera);
      const x = (pr.x * 0.5 + 0.5) * w, y = (-pr.y * 0.5 + 0.5) * h;
      pts.push([x, y]);
      el.textContent = `+ ${b.number}`;
      el.style.opacity = pr.z < 1 ? '1' : '0';
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    for (let k = 0; k < pts.length; k++) {
      const [x1, y1] = pts[k], [x2, y2] = pts[(k + 1) % pts.length];
      const ln = this.scanLines[k];
      ln.setAttribute('x1', String(x1)); ln.setAttribute('y1', String(y1));
      ln.setAttribute('x2', String(x2)); ln.setAttribute('y2', String(y2));
      ln.setAttribute('opacity', pts.length > 1 ? '0.8' : '0');
    }
  }

  private progressDist() { return this.detailId ? this.frozenProgress : this.progress; }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now() / 1000;
    const dt = Math.min(0.05, Math.max(0.001, now - (this.lastT || now)));
    this.lastT = now;
    this.time += dt;
    this.fpsEma = this.fpsEma * 0.95 + (1 / Math.max(dt, 0.001)) * 0.05;
    this.perfClock += dt;
    if (this.perfClock > 2.5) {
      this.perfClock = 0;
      if (this.fpsEma < 45 && this.pr > 1) { this.pr = Math.max(1, this.pr - 0.25); this.renderer.setPixelRatio(this.pr); this.resize(); }
      else if (this.fpsEma > 57 && this.pr < this.prCap) { this.pr = Math.min(this.prCap, this.pr + 0.25); this.renderer.setPixelRatio(this.pr); this.resize(); }
    }

    /* intro assembly (scene 01) */
    if (!this.introDone) {
      const dur = this.reduced ? 0.01 : 2.4;
      this.introT = clamp01((now - this.introStartedAt) / dur);
      if (this.introT >= 1) { this.introT = 1; this.introDone = true; }
      this.updateHeroMatrices();
      const ie = easeOut(this.introT);
      (this.wireDome.material as THREE.MeshBasicMaterial).opacity = Math.sin(Math.min(1, this.introT) * Math.PI) * 0.4;
      this.wireDome.scale.setScalar(1 + (1 - ie) * 0.22).setY(0.88 * (1 + (1 - ie) * 0.1));
      this.iglooLight.intensity = ie * 26;
      (this.iglooGlow.material as THREE.MeshBasicMaterial).opacity = ie * 0.95;
      this.heroEdgeMat.opacity = ie * 0.3;
    } else {
      this.heroEdgeMat.opacity += ((this.chapter === 0 ? 0.26 : 0.08) - this.heroEdgeMat.opacity) * Math.min(1, dt * 3);   // bright seams: light in the gaps + rim-lit edges
      (this.wireDome.material as THREE.MeshBasicMaterial).opacity *= 0.9;
      this.iglooGlow.position.y = 0.1;
      // seam light breathes in the hero, flares as the scroll "wakes" the igloo near the dive
      const wake = smoothstep(0.05, 0.145, this.progressDist());
      this.iglooLight.intensity = 24 + wake * 38 + Math.sin(this.time * 1.7) * 1.6;
      (this.iglooGlow.material as THREE.MeshBasicMaterial).opacity = 0.82 + wake * 0.18;
      this.updateHeroHover();
      // lift decay toward targets set by hover
      let dirty = false;
      for (let i = 0; i < this.heroLift.length; i++) {
        const target = this.heroTargetLift(this.heroBlocks[i]);
        const d = target - this.heroLift[i];
        if (Math.abs(d) > 0.002) { this.heroLift[i] += d * Math.min(1, dt * 7); dirty = true; }
      }
      if (dirty || this.heroHover >= 0) this.updateHeroMatrices();
    }

    /* progress + chapter */
    this.prevProgress = this.progress;
    if (!this.detailId) this.progress += (this.targetProgress - this.progress) * (1 - Math.exp(-dt * 3.4));
    const vel = dt > 0 ? (this.progress - this.prevProgress) / dt : 0;
    this.velocity = this.velocity * 0.85 + vel * 0.15;
    this.kick = Math.max(this.kick * Math.exp(-dt * 2.2), clamp01(Math.abs(this.velocity) * 0.55));
    const ch = CHAPTER_OF(this.progressDist());
    if (ch !== this.chapter) {
      const advancing = this.chapter === -1 || ch > this.chapter;
      this.chapter = ch;
      this.cb.onChapter(ch);
      if (advancing) this.audio.whoosh();
    }

    /* camera */
    const base = this.sampleCamera(this.progressDist());
    let pos = base.pos.clone(), look = base.look.clone(), fov = base.fov;
    const aspect = innerWidth / Math.max(innerHeight, 1);
    if (aspect < 1) { const ds = 1 + (1 - aspect) * 0.5; pos = look.clone().add(pos.sub(look).multiplyScalar(ds)); fov += 6; }
    if (!this.introDone) {                                        // dolly-in during the assembly
      const k = easeOut(this.introT);
      pos.lerpVectors(V(-5.4, 4.4, 15.5), pos, 0.25 + 0.75 * k);
      fov += (1 - k) * 7;
    }
    if (this.detailId) {
      this.detailBlend = Math.min(1, this.detailBlend + dt * 1.8);
      const rec = this.blocks.find(b => b.item.id === this.detailId)!;
      const focusPos = rec.base.clone().add(V(2.5, 1.15, 4.6));
      const focusLook = rec.base.clone().add(V(0, 0.15, 0));
      const e = easeInOut(this.detailBlend);
      pos.lerp(focusPos, e); look.lerp(focusLook, e); fov = fov + (46 - fov) * e;
    } else this.detailBlend = Math.max(0, this.detailBlend - dt * 2.2);
    // idle breathing sway (still, cinematic)
    if (!this.reduced) {
      pos.x += Math.sin(this.time * 0.23) * 0.05;
      pos.y += Math.sin(this.time * 0.31 + 1.2) * 0.035;
    }
    this.camera.position.copy(pos);
    this.camera.lookAt(look);
    if (Math.abs(this.camera.fov - fov) > 0.02) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }

    /* world animation */
    this.updateSnow(dt);
    this.updateFogPlanes();
    this.updateShards();
    this.ringMats.forEach((m2, i) => { m2.opacity = (0.8 - i * 0.18) * (0.75 + 0.25 * Math.sin(this.time * 1.3 - i * 0.8)); });
    this.updateBlocks(dt);
    const assembly = smoothstep(0.56, 0.68, this.progressDist());
    this.updatePortal(assembly);
    this.portalGroup.rotation.z = this.reduced ? 0 : this.time * 0.03;

    /* particles */
    const pu = this.pointsMat.uniforms;
    (pu.uTime as THREE.IUniform).value = this.time;
    (pu.uPixelRatio as THREE.IUniform).value = this.pr;
    const morphT = clamp01((this.time - this.morphStart) / 1.5);
    (pu.uT as THREE.IUniform).value = morphT;
    if (this.chapter === 3 && this.pointerActive && !this.detailId) {
      this.raycaster.setFromCamera(this.pointerNDC, this.camera);
      const o = this.raycaster.ray.origin, d = this.raycaster.ray.direction;
      if (Math.abs(d.z) > 0.001) {
        const tHit = (-63.4 - o.z) / d.z;
        if (tHit > 0) this.cursorWorld.copy(o).addScaledVector(d, tHit);
      }
    }
    this.cursorStr += (((this.chapter === 3 && this.pointerActive) ? 1 : 0) - this.cursorStr) * Math.min(1, dt * 5);
    (pu.uCursor as THREE.IUniform).value.copy(this.cursorWorld);
    (pu.uCursorStr as THREE.IUniform).value = this.cursorStr;

    /* post uniforms */
    const fu = this.postMat.uniforms;
    (fu.uTime as THREE.IUniform).value = this.time;
    (fu.uIntro as THREE.IUniform).value = this.introDone ? 0 : 1 - easeOut(this.introT);
    let cut = -10, cutAmt = 0;
    for (const [a, b] of CUTS) {
      if (this.progressDist() >= a && this.progressDist() <= b) {
        const lt = (this.progressDist() - a) / (b - a);
        cut = -0.25 + easeInOut(lt) * 1.7;
        cutAmt = Math.sin(lt * Math.PI);
      }
    }
    (fu.uCut as THREE.IUniform).value = cut;
    (fu.uCutAmt as THREE.IUniform).value = cutAmt * (this.reduced ? 0.5 : 1);
    (fu.uKick as THREE.IUniform).value = this.kick * (this.reduced ? 0.35 : 1);

    this.placeLabels();

    if (this.usePost) {
      this.renderer.setRenderTarget(this.rt);
      this.renderer.render(this.scene, this.camera);
      this.probeFrame();
      this.renderer.setRenderTarget(null);
      if (this.usePost) this.renderer.render(this.postScene, this.postCam);
      else this.renderer.render(this.scene, this.camera);       // probe caught a black post chain: draw direct
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }
  };

  private lastT = 0;

  private heroTargetLift(b: IglooBlock): number {
    if (this.heroHover < 0) return 0;
    const d = b.pos.distanceTo(this.heroBlocks[this.heroHover].pos);
    return Math.max(0, 1 - d / 1.5) * 0.22;
  }

  /* ---------------- public controls ---------------- */

  setProgressTarget(p: number) {
    this.targetProgress = clamp01(p);
    if (this.detailId) this.frozenProgress = this.progress;
  }

  skipIntro() {
    if (this.introDone) return;
    this.introT = 1; this.introDone = true;
    this.updateHeroMatrices();
  }

  openDetail(id: string, instant = false) {
    if (this.detailId === id) return;
    this.skipIntro();
    this.detailId = id;
    this.frozenProgress = this.progress;
    this.detailBlend = instant ? 1 : 0;
    this.hoverBlockId = id;
    this.cb.onHoverBlock(id);
    this.cb.onDetail(id);
    this.audio.chime(2093, 0.12);
    this.audio.chime(2637, 0.08, 0.09);
  }

  closeDetail() {
    if (!this.detailId) return;
    this.detailId = null;
    this.hoverBlockId = null;
    this.cb.onHoverBlock(null);
    this.cb.onDetail(null);
    this.audio.chime(1568, 0.09);
  }

  get detailOpen() { return this.detailId !== null; }
  get currentChapter() { return CHAPTER_OF(this.progressDist()); }

  setPlatformShape(i: number, silent = false) {
    const idx = ((i % PLATFORMS.length) + PLATFORMS.length) % PLATFORMS.length;
    if (idx === this.shapeIdx && this.morphStart > 0) return;
    const geo = this.points.geometry;
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const toAttr = geo.attributes.aTo as THREE.BufferAttribute;
    // current displayed shape becomes the new "from"
    const cur = this.shapes[this.shapeIdx];
    (posAttr.array as Float32Array).set(cur);
    posAttr.needsUpdate = true;
    (toAttr.array as Float32Array).set(this.shapes[idx]);
    toAttr.needsUpdate = true;
    this.shapeIdx = idx;
    this.morphStart = this.time;
    this.cb.onPlatformShape(idx);
    if (!silent) this.audio.morph();
  }

  setSound(on: boolean) { this.audio.setEnabled(on); }
  get soundOn() { return this.audio.enabled; }

  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.detailId) { this.closeDetail(); }
    if (e.key === 'ArrowRight' && this.chapter === 3) this.setPlatformShape(this.shapeIdx + 1);
    if (e.key === 'ArrowLeft' && this.chapter === 3) this.setPlatformShape(this.shapeIdx - 1);
    if (e.key === 'Enter' && this.hoverBlockId && !this.detailId) this.openDetail(this.hoverBlockId);
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && this.chapter === 1 && !this.detailId) {
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const cur = this.blocks.findIndex(b => b.item.id === this.hoverBlockId);
      const next = this.blocks[(cur + dir + this.blocks.length) % this.blocks.length];
      this.hoverBlockId = next.item.id;
      this.cb.onHoverBlock(next.item.id);
      this.audio.tick();
    }
  };

  private bindPointer() {
    const cv = this.canvas;
    const setNDC = (x: number, y: number) => {
      this.pointerNDC.set((x / innerWidth) * 2 - 1, -((y / innerHeight) * 2 - 1));
      this.pointerActive = true;
    };
    addEventListener('pointermove', (e) => setNDC(e.clientX, e.clientY), { passive: true });
    cv.addEventListener('pointerdown', (e) => { this.downPos = [e.clientX, e.clientY]; this.touchStart = [e.clientX, e.clientY]; });
    cv.addEventListener('pointerup', (e) => {
      const d = this.downPos;
      this.downPos = null;
      if (d && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 7 && this.chapter === 1 && !this.detailId) {
        setNDC(e.clientX, e.clientY);
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);
        const hits = this.raycaster.intersectObjects(this.blocks.map(b => b.outer), false);
        if (hits.length) this.openDetail(hits[0].object.userData.itemId as string);
      }
    });
    cv.addEventListener('touchstart', (e) => {
      const t = e.changedTouches[0];
      this.touchStart = [t.clientX, t.clientY];
    }, { passive: true });
    cv.addEventListener('touchend', (e) => {
      const s = this.touchStart; this.touchStart = null;
      if (!s || this.chapter !== 3 || this.detailId) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - s[0];
      if (Math.abs(dx) > 44) this.setPlatformShape(this.shapeIdx + (dx < 0 ? 1 : -1));
    }, { passive: true });
    cv.addEventListener('wheel', () => { if (!this.introDone && performance.now() / 1000 - this.introStartedAt > 0.7) this.skipIntro(); }, { passive: true });
    cv.addEventListener('pointerdown', () => { if (!this.introDone && performance.now() / 1000 - this.introStartedAt > 0.7) this.skipIntro(); });
  }

  private onResize = () => this.resize();

  private resize() {
    // The canvas is position:fixed inset-0 — its parent is the 1700vh scroll track,
    // whose height must NEVER size the framebuffer (it overflows the GPU max texture
    // size and renders black). Always size to the viewport.
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    const maxTex = this.renderer.capabilities.maxTextureSize;
    const rtW = Math.min(Math.floor(w * this.pr), maxTex), rtH = Math.min(Math.floor(h * this.pr), maxTex);
    this.rt.setSize(rtW, rtH);
    this.checkFramebuffer(rtW, rtH);
    (this.postMat.uniforms.uRes as THREE.IUniform).value.set(rtW, rtH);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** If the multisampled target is incomplete on this GPU, degrade samples, then bypass post entirely. */
  private checkFramebuffer(w: number, h: number) {
    const gl = this.renderer.getContext();
    const test = () => {
      this.renderer.setRenderTarget(this.rt);
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      this.renderer.setRenderTarget(null);
      return ok;
    };
    if (test()) return;
    if (this.rt.samples > 0) {
      this.rt.samples = 0;
      this.rt.dispose();
      this.rt.setSize(w, h);
      this.postMat.uniforms.tDiffuse.value = this.rt.texture;
      if (test()) return;
    }
    this.usePost = false;
  }

  /** One-time output probe: renders the post pass into a tiny target and reads it back.
   *  Catches shader-compile failures and dead framebuffers alike — if the post chain
   *  outputs black on this GPU, the whole page switches to direct rendering. */
  private probeFrame() {
    if (this.probeDone || ++this.framesRendered < 45) return;
    this.probeDone = true;
    try {
      const probe = new THREE.WebGLRenderTarget(64, 64);
      this.renderer.setRenderTarget(probe);
      this.renderer.render(this.postScene, this.postCam);
      const buf = new Uint8Array(4);
      this.renderer.readRenderTargetPixels(probe, 32, 32, 1, 1, buf);
      this.renderer.setRenderTarget(null);
      probe.dispose();
      if ((buf[0] as number) + (buf[1] as number) + (buf[2] as number) === 0) this.usePost = false;
    } catch { this.usePost = false; }
    this.renderer.setRenderTarget(null);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    removeEventListener('resize', this.onResize);
    this.ro?.disconnect();
    removeEventListener('keydown', this.onKey);
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach(m2 => m2.dispose()); else mat?.dispose();
    });
    this.rt?.dispose();
    this.renderer?.dispose();
  }

  // keep references used (tree-shaking friendly explicitness)
  static readonly _refs = { buildCrystalCluster, buildPenguin, BOX_CORNERS };
}
