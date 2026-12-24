import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Session } from '../platform/session';
import type { Settings } from '../core/settings';
import { live } from '../state/live';
import { useUI } from '../state/ui';
import { useView } from './hooks';
import { Icon } from './bits';
const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <label className="row"><span>{label}{hint && <small>{hint}</small>}</span>{children}</label>;
export function SettingsDialog({ s, open, onClose }: { s: Session; open: boolean; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null), o = useView(s.ctl, v => v.settings), brain = useView(s.ctl, v => v.brain), gpu = useUI(u => u.backend), tier = useUI(u => u.tier), set = (p: Partial<Settings>) => s.ctl.setSettings(p), [sure, setSure] = useState(false);
  useEffect(() => { const d = ref.current!; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); setSure(false); }, [open]);
  const [perf, setPerf] = useState({ fps: 0, particles: 0, calls: 0, triangles: 0 });
  useEffect(() => { if (!open) return; const read = () => setPerf({ fps: Math.round(live.fps), particles: live.particles, calls: live.calls, triangles: live.triangles }); read(); const id = setInterval(read, 500); return () => clearInterval(id); }, [open]);
  const pick = <K extends keyof Settings>(k: K, opts: [string, string][]) => <select value={String(o[k])} onChange={e => set({ [k]: (typeof o[k] === 'number' ? Number(e.target.value) : e.target.value) } as Partial<Settings>)}>{opts.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>;
  const tick = (k: 'muted' | 'captions' | 'cameraMoves' | 'keepHistory', inv = false) => <input type="checkbox" role="switch" checked={inv ? !o[k] : o[k]} onChange={e => set({ [k]: inv ? !e.target.checked : e.target.checked })} />;
  return <dialog ref={ref} className="settings" onClose={onClose} aria-labelledby="set-h" onClick={e => { if (e.target === ref.current) onClose(); }}><div className="sheet">
    <header><h2 id="set-h">Settings</h2><button className="icon" onClick={onClose} aria-label="Close settings"><Icon n="close" /></button></header>
    <h3>Sound</h3>
    <Row label="Speak replies aloud">{tick('muted', true)}</Row>
    <Row label="Volume"><input type="range" min={0} max={1} step={.05} value={o.volume} onChange={e => set({ volume: +e.target.value })} /></Row>
    <Row label="Captions">{tick('captions')}</Row>
    <h3>Microphone</h3>
    <Row label="How to talk">{pick('mic', [['hold', 'Hold or tap the button'], ['handsfree', 'Hands-free']])}</Row>
    <h3>Movement</h3>
    <Row label="Motion">{pick('motion', [['full', 'Full'], ['calm', 'Calm'], ['reduced', 'Reduced']])}</Row>
    <Row label="Expression strength"><input type="range" min={0} max={1.3} step={.05} value={o.emotion} onChange={e => set({ emotion: +e.target.value })} /></Row>
    <Row label="Falls asleep after">{pick('sleepMinutes', [['1', '1 minute'], ['5', '5 minutes'], ['15', '15 minutes'], ['0', 'Never']])}</Row>
    <h3>Picture</h3>
    <Row label="Smooth scrolling and camera">{tick('cameraMoves')}</Row>
    <Row label="Detail" {...(gpu ? { hint: `Drawing with ${gpu}, ${tier} detail` } : {})}>{pick('quality', [['auto', 'Automatic'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']])}</Row>
    <div className="row"><span>Frame rate<small>Live · target 60 fps</small></span><strong>{perf.fps} fps · {perf.particles.toLocaleString()} wisps · {perf.calls} calls · {(perf.triangles / 1000).toFixed(0)}k tris</strong></div>
    <h3>Privacy</h3>
    <Row label="Remember this conversation" hint="Text only, stored on this device">{tick('keepHistory')}</Row>
    <div className="row"><span>Delete conversation</span>{sure ? <span className="confirm"><button className="danger" onClick={() => { s.ctl.clearData(); onClose(); }}>Delete</button><button onClick={() => setSure(false)}>Keep</button></span> : <button onClick={() => setSure(true)}>Delete</button>}</div>
    <p className="credit">Connected to: {brain}. Voice: Cori Samuel, from Hi-Fi TTS (NVIDIA, CC BY 4.0), made with Piper. Lip-sync: HeadAudio and TalkingHead by Mika Suominen (MIT).</p>
  </div></dialog>;
}
