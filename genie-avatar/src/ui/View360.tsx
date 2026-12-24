'use client';
import { useEffect, useState } from 'react';
import { VIEW360, ZOOM_MAX, ZOOM_MIN, clampZoom, goalFor, nearestPreset, normalize360 } from '../core/view360';
import { live } from '../state/live';
/** Glide the camera to a turnaround angle, the short way round, and stop the turntable. */
export function flyTo(deg: number) { const o = live.orbit; o.auto = false; o.speed = 0; o.goal = goalFor(o.yaw, deg, live.scroll.az); }
/** Undo only what dragging/the constructor did: back to the scroll chapter's own framing. */
export function flyHome() { flyTo(live.scroll.az); }
/**
 * The 360° view constructor: the reconstruction spec's six turnaround angles
 * (block 06), a cinematic turntable, and a zoom. The readout follows the real
 * camera (scroll azimuth + orbit yaw) a few times a second; nothing here
 * renders per frame.
 */
export function View360() {
  const [deg, setDeg] = useState(0), [spinning, setSpinning] = useState(false), [zoom, setZoom] = useState(100);
  useEffect(() => { const read = () => { const o = live.orbit; setDeg(Math.round(normalize360(live.scroll.az + o.yaw))); setSpinning(o.auto); setZoom(Math.round(o.zoom * 100)); }; read(); const id = setInterval(read, 200); return () => clearInterval(id); }, []);
  const near = nearestPreset(deg);
  const toggle = () => { const o = live.orbit; o.auto = !o.auto; if (o.auto) { o.goal = null; o.speed = 0; } setSpinning(o.auto); };
  return <div className="view360" aria-label="360 degree view constructor">
    <div className="v360top">
      <span className="dial" aria-hidden="true"><i style={{ transform: `rotate(${deg}deg)` }} /></span>
      <p><strong>AZ {String(deg).padStart(3, '0')}°</strong><span>{near ? near.label : spinning ? 'Turntable' : 'Free orbit'} · drag the genie to spin it</span></p>
      <button type="button" className="chip" aria-pressed={spinning} onClick={toggle}>{spinning ? 'Stop turntable' : '360° turntable'}</button>
    </div>
    <div className="chips" role="group" aria-label="Turnaround angles from the reconstruction spec">{VIEW360.map(p => <button key={p.deg} type="button" className="chip" aria-pressed={near?.deg === p.deg} onClick={() => flyTo(p.deg)}>{p.label} {p.deg}°</button>)}</div>
    <label className="v360zoom">Zoom<input type="range" min={Math.round(ZOOM_MIN * 100)} max={Math.round(ZOOM_MAX * 100)} step={1} value={zoom} onChange={e => { const v = Number(e.target.value); live.orbit.zoom = clampZoom(v / 100); setZoom(v); }} aria-label="Camera zoom" /><span>{zoom}%</span></label>
  </div>;
}
