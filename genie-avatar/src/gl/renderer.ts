import { NoToneMapping, WebGPURenderer } from 'three/webgpu';
import { useUI, type Tier } from '../state/ui';
export interface Budget { particles: number; shells: number; bloom: boolean; dpr: number }
export const BUDGET: Record<Tier, Budget> = { high: { particles: 40000, shells: 10, bloom: true, dpr: 2 }, medium: { particles: 14000, shells: 6, bloom: true, dpr: 1.5 }, low: { particles: 3500, shells: 3, bloom: false, dpr: 1 } };
/** WebGPU first. three.js falls back to its WebGL 2 backend by itself when there is no adapter; the same TSL and compute code runs on both. */
export async function createRenderer(canvas: HTMLCanvasElement, quality: 'auto' | Tier): Promise<WebGPURenderer> {
  const forceWebGL = new URLSearchParams(location.search).get('gpu') === 'webgl2';
  const r = new WebGPURenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', forceWebGL }); await r.init(); r.toneMapping = NoToneMapping; r.shadowMap.enabled = false;
  const b = r.backend as unknown as { isWebGPUBackend?: boolean; device?: { adapterInfo?: { architecture?: string; isFallbackAdapter?: boolean } }; gl?: WebGL2RenderingContext }, gpu = !!b.isWebGPUBackend, name = gpu ? b.device?.adapterInfo?.architecture ?? '' : String(b.gl?.getParameter((b.gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | null)?.UNMASKED_RENDERER_WEBGL ?? 0x1f01) ?? '');
  const software = /swiftshader|llvmpipe|basic render/i.test(name), small = matchMedia('(pointer: coarse)').matches; useUI.getState().set({ backend: gpu ? 'WebGPU' : 'WebGL 2', tier: quality !== 'auto' ? quality : software ? 'low' : gpu && !small ? 'high' : 'medium' }); return r;
}
