// GLSL compile check for the particle shaders (v13).
//
// `node --check` validates JS syntax only -- it cannot catch GLSL errors
// (precision qualifiers, type mismatches, undeclared identifiers) that
// would otherwise fail silently at runtime in WebGL. This script extracts
// the GPU particle vertex/fragment shaders from src/main.js, wraps them in
// the prefix Three.js injects (built-in attributes/uniforms), and compiles
// them with glslangValidator as ES 1.00 shaders.
//
// Requires glslangValidator on PATH (Khronos glslang tools, e.g.
// `apt install glslang-tools`, `pip install glslang-validator`, or the
// Linux binary from github.com/KhronosGroup/glslang releases).
// Run: npm run check-shaders
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const src = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

function extractShader(keyAfter) {
  const after = src.indexOf(keyAfter);
  if (after < 0) throw new Error(`marker not found: ${keyAfter}`);
  const open = src.indexOf('`', src.indexOf('ShaderMaterial', after));
  const bodyStart = src.indexOf('`', open) + 1;
  const bodyEnd = src.indexOf('`', bodyStart);
  return src.slice(bodyStart, bodyEnd);
}

// pMat is the large ShaderMaterial literal after the pUniforms block.
const pmatIdx = src.indexOf('const pMat');
if (pmatIdx < 0) throw new Error('const pMat not found in src/main.js');
const fromPmat = src.slice(pmatIdx);
function extractFrom(str, key) {
  const open = str.indexOf('`', str.indexOf(key));
  const start = open + 1;
  return str.slice(start, str.indexOf('`', start));
}
const vertBody = extractFrom(fromPmat, 'vertexShader');
const fragBody = extractFrom(fromPmat, 'fragmentShader');

// Minimal Three.js-style built-in prefix (ES 1.00), mirroring what the
// renderer injects before compiling ShaderMaterial sources.
const vertPrefix = /* glsl */`
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 modelMatrix;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform mat3 normalMatrix;
uniform vec3 cameraPosition;
`;
const fragPrefix = 'precision highp float;\n';

const dir = mkdtempSync(join(tmpdir(), 'glslcheck-'));
const vertPath = join(dir, 'particles.vert');
const fragPath = join(dir, 'particles.frag');
writeFileSync(vertPath, vertPrefix + vertBody);
writeFileSync(fragPath, fragPrefix + fragBody);

let failed = false;
for (const [stage, file] of [['vert', vertPath], ['frag', fragPath]]) {
  const r = spawnSync('glslangValidator', ['-S', stage, file], { encoding: 'utf8' });
  if (r.error) {
    if (r.error.code === 'ENOENT') {
      console.error('glslangValidator not found on PATH.');
      console.error('Install it (apt install glslang-tools | pip install glslang-validator | KhronosGroup/glslang release binary), then re-run: npm run check-shaders');
      process.exit(2);
    }
    throw r.error;
  }
  if (r.status !== 0) {
    failed = true;
    console.error(`--- ${stage} shader FAILED ---`);
    console.error(r.stdout || '');
    console.error(r.stderr || '');
  } else {
    console.log(`${stage} shader: OK`);
  }
}
if (failed) process.exit(1);
console.log('particle shaders compile clean (glslangValidator, ES 1.00)');
