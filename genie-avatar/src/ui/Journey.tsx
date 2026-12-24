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
import { View360, flyHome } from './View360';
/** Where the camera stands in each chapter. ScrollTrigger scrubs between them. */
const STOPS = [
  { az: 0, el: 1, dist: 5.2, y: .02, side: .8, scatter: 0 },
  { az: -24, el: 4, dist: 3.0, y: .47, side: .84, scatter: 0 },
  { az: 27, el: -3, dist: 4.9, y: .0, side: .8, scatter: 0 },
  { az: 180, el: 5, dist: 5.0, y: .02, side: .8, scatter: 0 },
  { az: 350, el: 3, dist: 5.6, y: .1, side: .1, scatter: 1 },
  { az: 360, el: 0, dist: 3.9, y: .3, side: .78, scatter: 0 },
];
const STATES: [Conversation, string][] = [['idle', 'Hover'], ['listening', 'Listen'], ['thinking', 'Think'], ['speaking', 'Talk with its hands']], GESTURES: [Gesture, string][] = [['wave', 'Wave'], ['celebrate', 'Cheer'], ['shrug', 'Shrug'], ['raiseFinger', 'Raise a finger'], ['handOnHeart', 'Hand on heart'], ['bow', 'Bow']];
/** One labelled block of capability, frozen in ice — Igloo's portfolio blocks, Genie edition. */
function IceBlock({ code, meta, children }: { code: string; meta: string; children: React.ReactNode }) {
  return <article className="iceblock"><div className="icehead"><span className="icecode">{code}</span><span className="icemeta">{meta}</span></div>{children}</article>;
}
/**
 * The page as three Igloo scenes over one camera journey:
 * 01 Exterior (hero over the snowfield) -> 02 Inside the ice (capability
 * blocks GENIE_CO_01..03) -> 03 Particle platform (dissolve, command,
 * footer link selector). The GSAP stops still scrub the whole route.
 *
 * Transitions are Igloo's, end to end: the diagonal ice-crack cut sweeps the
 * WebGL frame (gl/post.ts fx.cut) while the DOM section tears in above it
 * (RGB-split text settling, blur clearing); scroll velocity feeds the same
 * shader's aberration; the first scroll out of the exterior fires the
 * wake scatter. Reverse transitions run backwards on scroll up.
 */
export function Journey({ s }: { s: Session }) {
  const root = useRef<HTMLDivElement>(null), smooth = useView(s.ctl, v => v.settings.cameraMoves), emotion = useView(s.ctl, v => v.emotion), started = useView(s.ctl, v => v.messages.length > 0), name = s.config.assistantName, demo = s.config.backend === 'hardcoded', set = useUI(u => u.set);
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger); const lenis = smooth ? new Lenis({ autoRaf: false, lerp: .1, anchors: true }) : null, tick = (t: number) => lenis?.raf(t * 1000); lenis?.on('scroll', ScrollTrigger.update); gsap.ticker.add(tick); gsap.ticker.lagSmoothing(0);
    const el = root.current!, parts = gsap.utils.toArray<HTMLElement>('section', el), ctx = gsap.context(() => {
      let woke = false, chap = 0;
      const cutTo = (down: boolean) => { gsap.killTweensOf(live, 'cutT'); live.cutT = down ? 0 : 1; gsap.to(live, { cutT: down ? 1 : 0, duration: .95, ease: 'power2.inOut', onUpdate: () => { live.cutLine = -.2 + live.cutT * 1.55; }, onComplete: () => { live.cutLine = -2; } }); };   // diagonal crack sweep, bottom-up down / top-down up
      const reveal = (sec: HTMLElement) => { const targets = sec.querySelectorAll('.copy,.iceblock,.platform,.scrollhint'); if (!targets.length) return; gsap.fromTo(targets, { y: 56, opacity: 0, filter: 'blur(7px)' }, { y: 0, opacity: 1, filter: 'blur(0px)', duration: .95, stagger: .1, ease: 'power3.out', overwrite: 'auto', clearProps: 'filter' }); sec.classList.remove('tearing'); void sec.offsetWidth; sec.classList.add('tearing'); gsap.delayedCall(.55, () => sec.classList.remove('tearing')); };   // DOM side of the cut: old section slides up/out, new one tears in and settles
      Object.assign(live.scroll, STOPS[0]); const tl = gsap.timeline({ defaults: { ease: 'sine.inOut', duration: 1 }, scrollTrigger: { trigger: el, start: 'top top', end: 'bottom bottom', scrub: true, onUpdate: t => { live.scroll.progress = t.progress; live.kick = Math.max(live.kick, Math.min(1, Math.abs(t.getVelocity()) / 2400)); if (t.progress > .002 && !woke) { woke = true; gsap.fromTo(live, { wake: 1 }, { wake: 0, duration: 1.4, ease: 'power2.out', overwrite: 'auto' }); } if (t.progress < .0005) woke = false; } } }); STOPS.slice(1).forEach(p => tl.to(live.scroll, p));
      parts.forEach((p, i) => { ScrollTrigger.create({ trigger: p, start: 'top 55%', end: 'bottom 55%', onToggle: t => { if (t.isActive) { set({ chapter: i }); live.orbit.auto = false; flyHome(); if (i !== chap) { chap = i; cutTo(t.direction > 0); } reveal(p); } } }); });
    }, el); return () => { ctx.revert(); gsap.ticker.remove(tick); lenis?.destroy(); };
  }, [smooth, set]);
  const say = (t: string) => <button key={t} className="chip" onClick={() => s.ctl.say(t)}>{t}</button>, talk = PROMPTS.filter(p => !p.move), moves = PROMPTS.filter(p => p.move);
  return <div ref={root} className="journey">
    <section id="scene-ext" className="scene scene--ext" aria-labelledby="c0">
      <div className="copy"><p className="eyebrow">[ 01 · Exterior ]</p><h1 id="c0">Ask {name} anything</h1><p>{demo ? 'It listens, thinks and answers out loud. This demo knows a fixed set of lines, so pick one to start.' : 'It listens, thinks and answers out loud. Type below or use the microphone.'}</p>{demo && <div className="chips">{talk.slice(0, started ? 4 : 6).map(p => say(p.text))}</div>}</div>
      <p className="scrollhint" aria-hidden="true">Scroll down to discover<i /></p>
    </section>
    <section id="scene-ice" className="scene scene--int" aria-labelledby="c1">
      <div className="copy copy--wide"><p className="eyebrow">[ 02 · Inside the ice ]</p><h2 id="c1">Frozen capabilities</h2><p>Keep scrolling and the camera dives inside. Every capability is a block of ice with its own readout — open each one.</p></div>
      <IceBlock code="GENIE_CO_01 — Emotion" meta="10 states · core glow">
        <p>Every mood shows in the crystal face and in the colour of the glow at its core. Pick one.</p>
        <div className="chips" role="group" aria-label="Moods">{EMOTIONS.map((e: Emotion) => <button key={e} className="chip" aria-pressed={emotion === e} onClick={() => s.ctl.showMood(e)}>{MOODS[e].label}</button>)}</div>
      </IceBlock>
      <IceBlock code="GENIE_CO_02 — Body" meta="7 layers · spline rig">
        <p>It leans in to listen and rests its chin to think. Try each posture, then each gesture.</p>
        <div className="chips" role="group" aria-label="States">{STATES.map(([c, l]) => <button key={c} className="chip" onClick={() => s.ctl.preview(c === 'idle' ? null : c)}>{l}</button>)}</div>
        <div className="chips quiet" role="group" aria-label="Gestures">{GESTURES.map(([g, l]) => <button key={g} className="chip" onClick={() => s.ctl.showGesture(g)}>{l}</button>)}</div>
      </IceBlock>
      <IceBlock code="GENIE_CO_03 — Orbit" meta="360° · 6 angles">
        <p>Drag the genie to turn it, build a view with the constructor, or let the turntable walk all the way round. From the side or back it stays put while it talks, so you can inspect the ice.</p>
        <View360 />
      </IceBlock>
    </section>
    <section id="scene-platform" className="scene scene--platform" aria-labelledby="c3">
      <div className="copy"><p className="eyebrow">[ 03 · Particle platform ]</p><h2 id="c3">It is only smoke</h2><p>Keep scrolling and it pulls itself together.</p></div>
      <div className="copy copy--final"><h2 id="c4">Now tell it what to do</h2><p>{demo ? 'These lines make it move. Or type your own below.' : 'Type below or use the microphone.'}</p>{demo && <div className="chips">{moves.map(p => say(p.text))}</div>}</div>
      <nav className="platform" aria-label="Platform">
        <span className="plat-arrow" aria-hidden="true">←</span>
        <a href="#scene-ice">Master Sheet</a>
        <button type="button" onClick={() => set({ chat: true })}>Conversation</button>
        <button type="button" onClick={() => set({ settings: true })}>Settings</button>
        <span className="plat-arrow" aria-hidden="true">→</span>
      </nav>
      <p className="footline">Genie — Ice Protocol · Master Sheet, 35 Blocks · WebGL · Sound Opt-In</p>
    </section>
  </div>;
}
