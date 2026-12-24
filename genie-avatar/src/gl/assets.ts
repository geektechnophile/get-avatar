import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, type CompressedTexture, type Texture, type WebGPURenderer } from 'three/webgpu';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
export type Maps = Record<'genie_color' | 'genie_face' | 'curl' | 'noise' | 'puff', Texture>;
export const MODEL = 'genie/genie.glb';
let cache: { r: WebGPURenderer; p: Promise<Maps> } | null = null;
/** Every texture is KTX2: colour in sRGB, direction and noise fields in linear. The loader turns each into what this graphics card can sample directly (BC7, ASTC, ETC2 or plain RGBA). */
export function loadMaps(r: WebGPURenderer): Promise<Maps> {
  if (cache?.r === r) return cache.p;
  const l = new KTX2Loader().setTranscoderPath('basis/').detectSupport(r), get = async (n: keyof Maps, colour: boolean) => { const t: CompressedTexture = await l.loadAsync(`genie/${n}.ktx2`); if ((t.colorSpace === SRGBColorSpace) !== colour) t.colorSpace = colour ? SRGBColorSpace : NoColorSpace; t.minFilter = t.mipmaps && t.mipmaps.length > 1 ? LinearMipmapLinearFilter : LinearFilter; t.magFilter = LinearFilter; t.anisotropy = 4; if (n === 'noise' || n === 'curl') t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; return [n, t] as const; };
  const p = Promise.all([get('genie_color', true), get('genie_face', true), get('curl', false), get('noise', false), get('puff', true)]).then(a => Object.fromEntries(a) as unknown as Maps).finally(() => l.dispose()); cache = { r, p }; return p;
}
