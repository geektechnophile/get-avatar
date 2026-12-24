'use client';
import { useEffect, useState } from 'react';
/** Igloo's exact opening, mapped onto the Genie: blue-grey loading field with a tiny
 *  centre progress mark, then thin lines join into a wire mesh in mid-air outlining the
 *  figure's dome, scan points pop with numbers (25/29/61/63/64), a dome of white light
 *  glows in the middle, and the overlay frost-dissolves into the live scene as the post
 *  pass finishes its tech-resolve (gl/post.ts fx.intro, same 2.4 s window).
 *  Phases: 0 loading · 1 lines draw · 2 points + glow · 3 frost dissolve. */
const PTS: [number, number, string][] = [[400, 84, '64'], [248, 168, '25'], [552, 168, '29'], [176, 318, '61'], [624, 318, '63']];
export function Opening({ ready, reduced }: { ready: boolean; reduced: boolean }) {
  const [phase, setPhase] = useState(0), [pct, setPct] = useState(0), [gone, setGone] = useState(false);
  useEffect(() => {
    if (ready) return;
    const id = setInterval(() => setPct(p => Math.min(94, p + Math.random() * 7 + 2)), 120);
    return () => clearInterval(id);
  }, [ready]);
  useEffect(() => {
    if (!ready) { setPhase(0); return; }
    if (reduced) { setGone(true); return; }
    setPct(100);
    const ts = [setTimeout(() => setPhase(1), 60), setTimeout(() => setPhase(2), 1500), setTimeout(() => setPhase(3), 2050), setTimeout(() => setGone(true), 2600)];
    return () => ts.forEach(clearTimeout);
  }, [ready, reduced]);
  if (gone) return null;
  const arc = (r: number) => `M ${400 - r} 340 A ${r} ${r} 0 0 1 ${400 + r} 340`;
  return <div className="opening" data-phase={phase} aria-hidden="true">
    <img src="genie/poster.webp" alt="" />
    <div className="opening-field" />
    <div className="opening-glow" />
    <svg className="opening-mesh" viewBox="0 0 800 620" role="presentation">
      {[260, 200, 140, 80].map((r, i) => <path key={r} className="draw" d={arc(r)} pathLength={100} style={{ animationDelay: `${i * 160}ms` }} />)}
      <path className="draw" d="M 120 340 H 680" pathLength={100} style={{ animationDelay: '520ms' }} />
      <line className="draw" x1={400} y1={340} x2={400} y2={84} pathLength={100} style={{ animationDelay: '680ms' }} />
      <line className="draw" x1={260} y1={340} x2={248} y2={188} pathLength={100} style={{ animationDelay: '780ms' }} />
      <line className="draw" x1={540} y1={340} x2={552} y2={188} pathLength={100} style={{ animationDelay: '880ms' }} />
      <line className="draw" x1={215} y1={340} x2={176} y2={318} pathLength={100} style={{ animationDelay: '980ms' }} />
      <line className="draw" x1={585} y1={340} x2={624} y2={318} pathLength={100} style={{ animationDelay: '1080ms' }} />
      {PTS.map(([x, y, n], i) => <g key={n} className="scanpt" style={{ animationDelay: `${1500 + i * 110}ms` }}><circle cx={x} cy={y} r={3.5} /><text x={x + 10} y={y - 8}>{n}</text></g>)}
    </svg>
    <p className="opening-mark">{ready ? '100%' : `${Math.floor(pct)}%`}</p>
  </div>;
}
