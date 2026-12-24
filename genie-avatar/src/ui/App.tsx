'use client';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { loadConfig } from '../backend';
import { createSession, type Session } from '../platform/session';
import { live } from '../state/live';
import { useUI } from '../state/ui';
import { Chat, Dock, SoundToggle, Status } from './Dock';
import { useView } from './hooks';
import { Journey } from './Journey';
import { Opening } from './Opening';
import { SettingsDialog } from './SettingsDialog';
const Stage = dynamic(() => import('../gl/Stage'), { ssr: false });
/** Drag anywhere that is not a control to walk around the genie. On touch, up and down still scrolls the page. */
function orbitByDrag() {
  let id = -1, x = 0, y = 0, t = 0; const o = live.orbit, blocked = 'button,a,input,textarea,select,dialog,.dock,.chat,.bar';
  const down = (e: PointerEvent) => { if (e.button !== 0 || !(e.target instanceof Element) || e.target.closest(blocked)) return; id = e.pointerId; x = e.clientX; y = e.clientY; t = e.timeStamp; o.goal = null; o.speed = 0; };
  const move = (e: PointerEvent) => { if (e.pointerId !== id) return; const dx = e.clientX - x, dy = e.clientY - y; if (!o.held) { if (Math.abs(dx) < 6) return; o.held = true; document.documentElement.classList.add('turning'); getSelection()?.removeAllRanges(); } const k = 260 / Math.min(innerWidth, 900), dt = Math.max(.004, (e.timeStamp - t) / 1000); o.yaw -= dx * k; o.speed += (-dx * k / dt - o.speed) * .4; if (e.pointerType === 'mouse') o.pitch = Math.max(-30, Math.min(40, o.pitch + dy * .18)); x = e.clientX; y = e.clientY; t = e.timeStamp; };
  const up = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; if (o.held && e.timeStamp - t > 80) o.speed = 0; o.held = false; document.documentElement.classList.remove('turning'); };
  addEventListener('pointerdown', down); addEventListener('pointermove', move, { passive: true }); addEventListener('pointerup', up); addEventListener('pointercancel', up); return () => { removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
}
function Shell({ s }: { s: Session }) {
  const stage = useUI(u => u.stage), settings = useUI(u => u.settings), set = useUI(u => u.set), smooth = useView(s.ctl, v => v.settings.cameraMoves), [reduced] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => { const on = stage === 'ready' || stage === 'failed'; document.documentElement.classList.toggle('booted', on); return () => document.documentElement.classList.remove('booted'); }, [stage]);   // Igloo chrome tears in once the opening dome lands
  useEffect(() => { let idle: ReturnType<typeof setTimeout>; const f = (e: PointerEvent) => { live.pointer.x = e.clientX / innerWidth * 2 - 1 - live.scroll.side * .5; live.pointer.y = -(e.clientY / innerHeight * 2 - 1) - .25; live.pointer.active = true; clearTimeout(idle); idle = setTimeout(() => { live.pointer.active = false; }, 4000); }; addEventListener('pointermove', f, { passive: true }); return () => { removeEventListener('pointermove', f); clearTimeout(idle); }; }, []);
  useEffect(() => orbitByDrag(), []);
  return <><div className="stage" data-state={stage} data-smooth={smooth}><Stage ctl={s.ctl} />{stage !== 'ready' && <div className="poster"><img src="genie/poster.webp" alt="" width="640" height="960" />{stage === 'loading' && <p role="status">Gathering smoke</p>}</div>}<Opening ready={stage !== 'loading'} reduced={reduced} />   // failed WebGL still plays the dissolve into the poster fallback</div>{stage === 'failed' && <p className="flatnote">This browser cannot draw the 3D figure, so you see a picture. Talking and typing still work.</p>}
    <Status s={s} /><SoundToggle s={s} /><main><Journey s={s} /></main><Chat s={s} /><Dock s={s} /><SettingsDialog s={s} open={settings} onClose={() => set({ settings: false })} /></>;
}
export function App() {
  const [s, set] = useState<Session | null>(null);
  useEffect(() => { let on = true, made: Session | null = null; void loadConfig().then(c => { if (!on) return; made = createSession(c); (window as unknown as { genie: unknown }).genie = { ...made, live, ui: useUI }; set(made); }); return () => { on = false; made?.dispose(); }; }, []);
  useEffect(() => { if (process.env.NODE_ENV === 'production' && 'serviceWorker' in navigator) void navigator.serviceWorker.register('sw.js').catch(() => {}); }, []);
  return s ? <Shell s={s} /> : null;
}
