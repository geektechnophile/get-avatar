'use client';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { useEffect, useRef } from 'react';
import { PROMPTS } from '../backend/hardcoded/HardcodedBackend';
import { MOODS } from '../core/presets';
import { EMOTIONS, type Conversation, type Emotion, type Gesture } from '../core/protocol';
import type { Session } from '../platform/session';
import { live } from '../state/live';
import { useUI } from '../state/ui';
import { useView } from './hooks';
/** Where the camera stands in each chapter. ScrollTrigger scrubs between them. */
const STOPS = [
  { az: 0, el: 1, dist: 5.2, y: .02, side: .8, scatter: 0 },
  { az: -24, el: 4, dist: 3.0, y: .47, side: .84, scatter: 0 },
  { az: 27, el: -3, dist: 4.9, y: .0, side: .8, scatter: 0 },
  { az: 180, el: 5, dist: 5.0, y: .02, side: .8, scatter: 0 },
  { az: 350, el: 3, dist: 5.6, y: .1, side: .1, scatter: 1 },
  { az: 360, el: 0, dist: 3.9, y: .3, side: .78, scatter: 0 },
];
/** Glide to one side of the genie: 0 front, 90 its left, 180 back. With `home`, only undo what dragging did. */
function face(deg: number, home = false) { const o = live.orbit, want = home ? 0 : deg - live.scroll.az; o.speed = 0; o.goal = want + 360 * Math.round((o.yaw - want) / 360); }
const SIDES: [number, string][] = [[0, 'Front'], [90, 'Left side'], [180, 'Back'], [270, 'Right side']], STATES: [Conversation, string][] = [['idle', 'Hover'], ['listening', 'Listen'], ['thinking', 'Think'], ['speaking', 'Talk with its hands']], GESTURES: [Gesture, string][] = [['wave', 'Wave'], ['celebrate', 'Cheer'], ['shrug', 'Shrug'], ['raiseFinger', 'Raise a finger'], ['handOnHeart', 'Hand on heart'], ['bow', 'Bow']];
export function Journey({ s }: { s: Session }) {
  const root = useRef<HTMLDivElement>(null), smooth = useView(s.ctl, v => v.settings.cameraMoves), emotion = useView(s.ctl, v => v.emotion), started = useView(s.ctl, v => v.messages.length > 0), name = s.config.assistantName, demo = s.config.backend === 'hardcoded', set = useUI(u => u.set);
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger); const lenis = smooth ? new Lenis({ autoRaf: false, lerp: .1, anchors: true }) : null, tick = (t: number) => lenis?.raf(t * 1000); lenis?.on('scroll', ScrollTrigger.update); gsap.ticker.add(tick); gsap.ticker.lagSmoothing(0);
    const el = root.current!, parts = gsap.utils.toArray<HTMLElement>('section', el), ctx = gsap.context(() => {
      Object.assign(live.scroll, STOPS[0]); const tl = gsap.timeline({ defaults: { ease: 'sine.inOut', duration: 1 }, scrollTrigger: { trigger: el, start: 'top top', end: 'bottom bottom', scrub: true, onUpdate: t => { live.scroll.progress = t.progress; } } }); STOPS.slice(1).forEach(p => tl.to(live.scroll, p));
      parts.forEach((p, i) => { ScrollTrigger.create({ trigger: p, start: 'top 55%', end: 'bottom 55%', onToggle: t => { if (t.isActive) { set({ chapter: i }); face(0, true); } } }); });
    }, el); return () => { ctx.revert(); gsap.ticker.remove(tick); lenis?.destroy(); };
  }, [smooth, set]);
  const say = (t: string) => <button key={t} className="chip" onClick={() => s.ctl.say(t)}>{t}</button>, talk = PROMPTS.filter(p => !p.move), moves = PROMPTS.filter(p => p.move);
  return <div ref={root} className="journey">
    <section aria-labelledby="c0"><div className="copy"><h1 id="c0">Ask {name} anything</h1><p>{demo ? 'It listens, thinks and answers out loud. This demo knows a fixed set of lines, so pick one to start.' : 'It listens, thinks and answers out loud. Type below or use the microphone.'}</p>{demo && <div className="chips">{talk.slice(0, started ? 4 : 6).map(p => say(p.text))}</div>}</div></section>
    <section aria-labelledby="c1"><div className="copy"><h2 id="c1">Every mood shows in the smoke</h2><p>Pick one. The face changes, and so do the colour and speed of the air around it.</p><div className="chips" role="group" aria-label="Moods">{EMOTIONS.map((e: Emotion) => <button key={e} className="chip" aria-pressed={emotion === e} onClick={() => s.ctl.showMood(e)}>{MOODS[e].label}</button>)}</div></div></section>
    <section aria-labelledby="c2"><div className="copy"><h2 id="c2">You can tell when it is listening</h2><p>It leans in to listen and rests its chin to think. Try each one.</p><div className="chips" role="group" aria-label="States">{STATES.map(([c, l]) => <button key={c} className="chip" onClick={() => s.ctl.preview(c === 'idle' ? null : c)}>{l}</button>)}</div><div className="chips quiet" role="group" aria-label="Gestures">{GESTURES.map(([g, l]) => <button key={g} className="chip" onClick={() => s.ctl.showGesture(g)}>{l}</button>)}</div></div></section>
    <section aria-labelledby="c5"><div className="copy"><h2 id="c5">Look at it from any side</h2><p>Drag the genie to turn it, or pick a side. Speak to it and it turns round to face you.</p><div className="chips" role="group" aria-label="Sides">{SIDES.map(([d, l]) => <button key={d} className="chip" onClick={() => face(d)}>{l}</button>)}</div></div></section>
    <section aria-labelledby="c3" className="mid"><div className="copy"><h2 id="c3">It is only smoke</h2><p>Keep scrolling and it pulls itself together.</p></div></section>
    <section aria-labelledby="c4"><div className="copy"><h2 id="c4">Now tell it what to do</h2><p>{demo ? 'These lines make it move. Or type your own below.' : 'Type below or use the microphone.'}</p>{demo && <div className="chips">{moves.map(p => say(p.text))}</div>}</div></section>
  </div>;
}
