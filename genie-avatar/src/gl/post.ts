import { RenderPipeline, type PerspectiveCamera, type Scene, type WebGPURenderer } from 'three/webgpu';
import { float, pass, screenUV, smoothstep, vec2, vec4 } from 'three/tsl';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { film } from 'three/examples/jsm/tsl/display/FilmNode.js';
import { smoke } from './smoke';
/** Bloom for the glow, vignette for depth, grain against banding in the dark gradients.
 *  Bloom strength follows smoke energy: .45 at rest, brighter as the smoke surges (smoke_energy > 1). */
export function createPost(r: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, withBloom: boolean) {
  const p = new RenderPipeline(r), s = pass(scene, camera, { samples: withBloom ? 4 : 0 }), colour = s.getTextureNode(), lit = withBloom ? colour.add(bloom(colour, smoke.energy.mul(.24).add(.15) as never, .55, .80)) : colour;   // Igloo: higher threshold, tighter radius — frost glow, not neon bloom
  const d = screenUV.sub(.5).mul(vec2(1, .92)).length(), shade = float(1).sub(smoothstep(.34, .95, d).mul(.68)); p.outputNode = film(vec4(lit.rgb.mul(shade), 1), float(.12)); return p;
}
