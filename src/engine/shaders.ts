import * as THREE from 'three';

/** Fullscreen post shader — the transition engine. Composites the scene render with
 *  Igloo's signature stack, all driven by uniforms from the scroll timeline:
 *   · chromatic aberration (radial + scroll-velocity kick)
 *   · frost (creeping crystal whitening from the edges + behind the cut)
 *   · tech displacement (block-cell pixel shift, strongest at the crack + opening)
 *   · diagonal ice-sheet cut that follows scroll progress (jagged crack edge)
 *   · opening resolve (pixel blocks -> clean frame)
 *  At rest all strengths are 0 and the frame passes through untouched. */
export const postVertex = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const postFragment = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uIntro;      // 1 -> 0 over the opening
uniform float uCut;        // diagonal cut line position (-10 = inactive)
uniform float uCutAmt;     // envelope of the active cut
uniform float uKick;       // scroll-velocity aberration envelope
uniform float uExposure;   // ACES exposure
uniform vec2  uRes;

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }

void main(){
  vec2 uv = vUv;
  vec2 centre = vec2(0.5, 0.5);
  vec2 radial = uv - centre;
  float aspect = uRes.x / max(uRes.y, 1.0);

  // ---- diagonal crack coordinate (sweeps bottom -> top as uCut advances) ----
  float diag = uv.y + uv.x * 0.28;
  float crackEdge = diag - uCut;
  // jagged edge from block-cell hash, like the crack data texture on the original
  vec2 cell = floor(uv * vec2(90.0, 54.0));
  float jag = (hash(cell + floor(uTime * 7.0)) - 0.5) * 0.045;
  float band = exp(-pow((crackEdge + jag) * 9.0, 2.0)) * uCutAmt;
  float passed = (1.0 - smoothstep(-0.015, 0.015, crackEdge + jag)) * uCutAmt;

  // ---- tech displacement: cells shift on a stepped clock ----
  vec2 tcell = floor(uv * vec2(120.0, 68.0));
  float stepT = floor(uTime * 9.0);
  vec2 h = vec2(
    hash(tcell + stepT * 17.31),
    hash(tcell + vec2(43.7, 9.17) + stepT * 3.77)
  ) - 0.5;
  float techAmt = uIntro * 0.020 + band * 0.030 + uKick * 0.004;
  vec2 disp = h * techAmt;

  // ---- opening pixel resolve: sample quantized UV early, clean UV late ----
  vec2 grid = vec2(110.0, 62.0);
  vec2 pixUv = (floor(uv * grid) + 0.5) / grid;
  vec2 baseUv = mix(uv + disp, pixUv + disp * 0.6, uIntro * 0.75);

  // ---- chromatic aberration: radial lens split + along-crack split + velocity kick ----
  float ca = uIntro * 0.013 + band * 0.020 + uKick * 0.009;
  vec2 crackNormal = vec2(0.27, 0.96) * band * 0.010;
  vec3 col;
  col.r = texture2D(tDiffuse, baseUv + radial * ca * 1.7 + crackNormal).r;
  col.g = texture2D(tDiffuse, baseUv).g;
  col.b = texture2D(tDiffuse, baseUv - radial * ca * 1.7 - crackNormal).b;

  // ---- frost: crystal noise creeping in from the edges + sheet behind the cut ----
  float fn = hash(floor(uv * vec2(180.0, 100.0)) + floor(uTime * 2.0) * 0.37);
  float frostN = sin(uv.x * 44.0 + uTime * 0.6) * sin(uv.y * 38.0 - uTime * 0.45) * 0.5 + 0.5;
  float edge = smoothstep(0.16, 0.85, length(radial * vec2(aspect, 1.0)));
  float frostAmt = clamp(uIntro * 0.55 + passed * 0.55 + band * 0.30, 0.0, 1.0)
                 * (0.30 + 0.70 * edge)
                 * (0.45 + 0.40 * frostN + 0.30 * fn);
  col = mix(col, vec3(0.80, 0.86, 0.89), clamp(frostAmt, 0.0, 0.85));

  // ---- ACES filmic tone map (cinematic highlight rolloff on the ice glints) ----
  col = aces(col * uExposure);

  // ---- vignette + gate the whole transition stack when idle ----
  float vig = 1.0 - smoothstep(0.45, 1.05, length(radial * vec2(1.0, 0.92))) * 0.28;
  col *= vig;

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

export function makePostMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: postVertex,
    fragmentShader: postFragment,
    uniforms: {
      tDiffuse: { value: null },
      uTime: { value: 0 },
      uIntro: { value: 1 },
      uCut: { value: -10 },
      uCutAmt: { value: 0 },
      uKick: { value: 0 },
      uExposure: { value: 1.12 },
      uRes: { value: new THREE.Vector2(1, 1) }
    },
    depthTest: false,
    depthWrite: false
  });
}

/** Sky dome: pale overcast gradient with a soft bright throat above the hero. */
export const skyMaterial = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: { uTime: { value: 0 } },
  vertexShader: /* glsl */`
    varying vec3 vDir;
    void main(){
      vDir = normalize(position);
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vDir;
    uniform float uTime;
    float hash21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float vnoise(vec2 p){
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash21(i), hash21(i + vec2(1,0)), u.x),
                 mix(hash21(i + vec2(0,1)), hash21(i + vec2(1,1)), u.x), u.y);
    }
    float fbm(vec2 p){
      float v = 0.0, a = 0.55;
      for(int k = 0; k < 4; k++){ v += a * vnoise(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; }
      return v;
    }
    void main(){
      float h = clamp(vDir.y, -1.0, 1.0);
      vec3 horizon = vec3(0.880, 0.900, 0.910);
      vec3 zenith  = vec3(0.715, 0.765, 0.795);
      vec3 below   = vec3(0.770, 0.800, 0.815);
      vec3 col = h > 0.0 ? mix(horizon, zenith, pow(h, 0.55)) : mix(horizon, below, pow(-h, 0.7));
      // drifting storm cloud deck, stronger overhead, thinning at the horizon
      vec2 cuv = vDir.xz / max(0.18 + abs(vDir.y), 0.18);
      float cloud = fbm(cuv * 1.15 + vec2(uTime * 0.016, uTime * 0.004));
      float deck = smoothstep(0.02, 0.45, h) * (1.0 - smoothstep(0.55, 0.95, h) * 0.4);
      col = mix(col, vec3(0.640, 0.695, 0.730), smoothstep(0.42, 0.78, cloud) * deck * 0.42);
      col = mix(col, vec3(0.800, 0.835, 0.850), smoothstep(0.55, 0.25, cloud) * deck * 0.35);
      // diffuse overcast sun throat, upper-left like the reference key light
      vec3 sunDir = normalize(vec3(-0.45, 0.62, 0.35));
      float s = max(dot(vDir, sunDir), 0.0);
      col += vec3(0.16, 0.16, 0.16) * pow(s, 5.0) + vec3(0.10) * pow(s, 28.0);
      gl_FragColor = vec4(col, 1.0);
    }`
});

/** Particle platform points. Per-particle: morph from aFrom -> aTo with seed-delayed
 *  easing, swirl displacement while morphing (speed = glow), cursor repulsion in
 *  world space, colour-by-speed (slate -> frost -> white-hot). */
export const particleMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: {
    uTime: { value: 0 },
    uT: { value: 1 },               // morph progress 0..1 across all particles
    uCursor: { value: new THREE.Vector3(999, 999, 999) },
    uCursorStr: { value: 0 },
    uCentre: { value: new THREE.Vector3(0, 2.7, -66) },
    uPixelRatio: { value: 1 },
    uSize: { value: 1.5 }
  },
  vertexShader: /* glsl */`
    attribute vec3 aTo;
    attribute float aSeed;
    uniform float uTime, uT, uCursorStr, uPixelRatio, uSize;
    uniform vec3 uCursor;
    uniform vec3 uCentre;
    varying float vSpeed;
    varying float vSeed;
    vec3 curlish(vec3 p, float t, float s){
      float a = 0.35;
      return vec3(
        sin(p.y*1.3 + t*1.7 + s*17.0),
        sin(p.z*1.1 + t*1.3 + s*23.0),
        cos(p.x*1.2 + t*1.5 + s*29.0)
      ) * a;
    }
    void main(){
      float delay = fract(aSeed * 7.13) * 0.55;
      float lt = clamp((uT - delay) / max(1.0 - delay, 0.001), 0.0, 1.0);
      float e = lt*lt*(3.0-2.0*lt);
      vec3 pos = mix(position, aTo, e);
      float mid = sin(e * 3.14159);              // 1 at mid-morph: the glow the reference shows
      pos += curlish(pos, uTime, aSeed) * (0.05 + mid * 0.55);
      // slow vortex around the formation centre (strongest mid-morph, breathing at idle)
      vec2 rel = pos.xz - uCentre.xz;
      float ang = mid * 0.85 + sin(uTime * 0.35 + aSeed * 6.28) * 0.045;
      float ca2 = cos(ang), sa2 = sin(ang);
      pos.xz = uCentre.xz + mat2(ca2, -sa2, sa2, ca2) * rel;
      // gentle idle rotation-breath around the formation centre handled by mesh rotation;
      // cursor repulsion (world -> model is identity: points live in world space)
      vec3 toP = pos - uCursor;
      float d = length(toP);
      float push = smoothstep(2.6, 0.0, d) * uCursorStr;
      pos += normalize(toP + vec3(0.0001)) * push * 1.4;
      // velocity proxy: morph speed + seed shimmer
      vSpeed = clamp(mid * 1.2 + push * 0.8 + fract(aSeed*3.7)*0.18, 0.0, 1.4);
      vSeed = aSeed;
      vec4 mv = modelViewMatrix * vec4(pos, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = 0.75 + 0.25 * sin(uTime * (2.0 + fract(aSeed*5.3)*3.0) + aSeed * 40.0);
      gl_PointSize = uSize * uPixelRatio * tw * (30.0 / max(-mv.z, 1.0)) * (0.55 + mid*0.7);   // ~5-9px points at platform distance
    }`,
  fragmentShader: /* glsl */`
    varying float vSpeed;
    varying float vSeed;
    void main(){
      vec2 c = gl_PointCoord - 0.5;
      float d = length(c);
      float alpha = smoothstep(0.5, 0.05, d);
      vec3 slate = vec3(0.42, 0.55, 0.64);
      vec3 frost = vec3(0.78, 0.89, 0.94);
      vec3 hot   = vec3(1.0, 1.0, 1.0);
      vec3 col = mix(slate, frost, smoothstep(0.0, 0.55, vSpeed));
      col = mix(col, hot, smoothstep(0.55, 1.15, vSpeed) * 0.85);
      float a = alpha * (0.5 + vSpeed * 0.55);
      if (a < 0.003) discard;
      gl_FragColor = vec4(col * (0.75 + vSpeed * 0.9), a);
    }`
});

/** Portal centre glow disc. */
export const portalGlowMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  uniforms: { uTime: { value: 0 }, uAmt: { value: 0 } },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    uniform float uTime, uAmt;
    void main(){
      vec2 c = vUv - 0.5;
      float r = length(c) * 2.0;
      float rings = 0.5 + 0.5 * sin(r * 26.0 - uTime * 2.2);
      float core = smoothstep(1.0, 0.0, r);
      float a = (pow(core, 2.2) * 0.85 + rings * 0.10 * core) * uAmt;
      vec3 col = mix(vec3(0.55,0.78,0.92), vec3(1.0), pow(core, 3.0));
      gl_FragColor = vec4(col * a * 1.6, a);
    }`
});

/** Snowfall points: per-flake size + seed; positions integrated by the CPU physics stepper. */
export const snowMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { uPR: { value: 1 }, uTime: { value: 0 } },
  vertexShader: /* glsl */`
    attribute float aSize;
    attribute float aSeed;
    uniform float uPR;
    varying float vA;
    void main(){
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = clamp(aSize * uPR * (30.0 / max(-mv.z, 1.0)), 1.0, 8.0 * uPR);   // aSize≈flake radius: ~2-10px on screen
      vA = 0.35 + fract(aSeed * 7.31) * 0.65;
    }`,
  fragmentShader: /* glsl */`
    varying float vA;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.08, d) * vA * 0.85;
      if (a < 0.004) discard;
      gl_FragColor = vec4(vec3(0.97, 0.99, 1.0), a);
    }`
});
