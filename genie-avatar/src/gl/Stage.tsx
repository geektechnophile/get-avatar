'use client';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei/core/PerformanceMonitor';
import { Component, Suspense, useEffect, useRef, type ReactNode } from 'react';
import type { AvatarController } from '../core/controller';
import { live } from '../state/live';
import { useUI } from '../state/ui';
import { BUDGET, createRenderer } from './renderer';
import { Air, Genie, Post, Rail } from './Scene';
class Guard extends Component<{ children: ReactNode }, { bad: boolean }> { override state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } override componentDidCatch(e: unknown) { console.error('3D stage stopped', e); useUI.getState().set({ stage: 'failed' }); } override render() { return this.state.bad ? null : this.props.children; } }
function Meter() { const gl = useThree(s => s.gl), t = useRef(0), n = useRef(0); useFrame((_, dt) => { t.current += dt; n.current++; if (t.current > .5) { live.fps = n.current / t.current; live.calls = gl.info.render.calls; live.triangles = gl.info.render.triangles; t.current = n.current = 0; } }); return null; }
function Density({ auto }: { auto: boolean }) {
  const tier = useUI(s => s.tier), setDpr = useThree(s => s.setDpr), set = useUI(s => s.set); useEffect(() => { setDpr(Math.min(devicePixelRatio, BUDGET[tier].dpr)); }, [tier, setDpr]);
  return auto ? <PerformanceMonitor bounds={() => [42, 58]} flipflops={2} onDecline={() => { const t = useUI.getState().tier; if (t !== 'low') set({ tier: t === 'high' ? 'medium' : 'low' }); else setDpr(Math.min(1, devicePixelRatio) * .75); }} /> : null;
}
export default function Stage({ ctl }: { ctl: AvatarController }) {
  const quality = ctl.getView().settings.quality;
  return <Guard><Canvas flat dpr={1} camera={{ fov: 32, near: .1, far: 40, position: [0, 0, 5] }} gl={async p => createRenderer(p.canvas as HTMLCanvasElement, quality).catch(e => { console.error('No WebGPU or WebGL 2', e); useUI.getState().set({ stage: 'failed' }); throw e; })} aria-hidden>
    <Suspense fallback={null}><Air /><Genie ctl={ctl} /><Rail ctl={ctl} /><Post /><Meter /><Density auto={quality === 'auto'} /></Suspense>
  </Canvas></Guard>;
}
