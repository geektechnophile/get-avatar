import { create } from 'zustand';
export type Tier = 'high' | 'medium' | 'low';
export type Backend = 'WebGPU' | 'WebGL 2';
interface UI {
  settings: boolean; chat: boolean; chapter: number; backend: Backend | null; tier: Tier; stage: 'loading' | 'ready' | 'failed';
  set(p: Partial<Omit<UI, 'set'>>): void;
}
/** Overlay state. Everything here changes at human speed. */
export const useUI = create<UI>(set => ({ settings: false, chat: false, chapter: 0, backend: null, tier: 'medium', stage: 'loading', set: p => set(p) }));
