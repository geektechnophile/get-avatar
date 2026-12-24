import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { useCallback, useEffect, useRef, useState } from 'react';
import { MANIFESTO, PLATFORMS, PORTFOLIO } from './data/portfolio';
import { CHAPTER_NAMES, Experience } from './engine/Experience';

/** Character-scramble for detail titles (the reference scrambles its WebGL glyphs;
 *  we scramble real DOM text — same performance trick, accessible output). */
function useScramble(text: string, run: boolean) {
  const [out, setOut] = useState(text);
  useEffect(() => {
    if (!run || !text) { setOut(text); return; }
    const glyphs = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/\\-';
    let frame = 0;
    const id = setInterval(() => {
      frame++;
      const settled = Math.floor(frame / 2);
      let s = '';
      for (let i = 0; i < text.length; i++) {
        s += i < settled || text[i] === ' ' ? text[i] : glyphs[(Math.random() * glyphs.length) | 0];
      }
      setOut(s);
      if (settled >= text.length) { setOut(text); clearInterval(id); }
    }, 28);
    return () => clearInterval(id);
  }, [text, run]);
  return out;
}

const routeId = () => {
  const m = location.hash.match(/^#\/portfolio\/([\w-]+)/);
  return m ? m[1] : null;
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Experience | null>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const hudRef = useRef<HTMLSpanElement>(null);

  const [loadPct, setLoadPct] = useState(0);
  const [loadMsg, setLoadMsg] = useState('Initialising…');
  const [ready, setReady] = useState(false);
  const [loadGone, setLoadGone] = useState(false);
  const [introActive, setIntroActive] = useState(false);
  const [chapter, setChapter] = useState(0);
  const [hoverBlock, setHoverBlock] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [shapeIdx, setShapeIdx] = useState(1);
  const [manifestoOpen, setManifestoOpen] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  const detail = PORTFOLIO.find(p => p.id === detailId) ?? null;
  const scrambledName = useScramble(detail?.name ?? '', !!detail);

  const openDetailUI = useCallback((id: string, instant = false) => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.openDetail(id, instant);
    setDetailId(id);
    history.pushState(null, '', `#/portfolio/${id}`);
    lenisRef.current?.stop();
  }, []);

  const closeDetailUI = useCallback(() => {
    engineRef.current?.closeDetail();
    setDetailId(null);
    if (location.hash.startsWith('#/portfolio')) history.pushState(null, '', '#/');
    lenisRef.current?.start();
  }, []);

  /* ---- engine + scroll boot ---- */
  useEffect(() => {
    const canvas = canvasRef.current!, labels = labelsRef.current!;
    gsap.registerPlugin(ScrollTrigger);
    const lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 1.0 });
    lenisRef.current = lenis;
    const eng = new Experience(canvas, {
      onLoad: (pct, msg) => { setLoadPct(pct); setLoadMsg(msg); },
      onReady: () => {
        setReady(true);
        setIntroActive(true);
        setSoundOn(eng.soundOn);
        const id = routeId();
        if (id && PORTFOLIO.some(p => p.id === id)) {
          // direct portfolio link: skip the opening, land on the block, run the same transition
          eng.skipIntro();
          setIntroActive(false);
          const max = document.documentElement.scrollHeight - innerHeight;
          lenis.scrollTo(max * 0.34, { immediate: true });
          eng.setProgressTarget(0.34);
          eng.openDetail(id, true);
          setDetailId(id);
          lenis.stop();
        }
      },
      onChapter: (i) => setChapter(i),
      onHoverBlock: (id) => setHoverBlock(id),
      onPlatformShape: (i) => setShapeIdx(i),
      onDetail: (id) => {
        setDetailId(id);
        if (id) lenis.stop(); else lenis.start();
      }
    });
    engineRef.current = eng;
    eng.build(labels).catch((e) => {
      console.error('Igloo reconstruction failed to initialise', e);
      setWebglFailed(true);
      setLoadGone(true);
    });

    const onScrollProg = (self: ScrollTrigger) => {
      eng.setProgressTarget(self.progress);
      if (hudRef.current) hudRef.current.textContent = `SCROLL ${String(Math.round(self.progress * 100)).padStart(3, '0')}%`;
    };
    const st = ScrollTrigger.create({ start: 0, end: 'max', onUpdate: onScrollProg });
    const raf = (time: number) => lenis.raf(time * 1000);
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    const onHash = () => {
      const id = routeId();
      if (id && PORTFOLIO.some(p => p.id === id)) openDetailUI(id, true);
      else if (!id && engineRef.current?.detailOpen) closeDetailUI();
    };
    addEventListener('hashchange', onHash);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setManifestoOpen(false); } };
    addEventListener('keydown', onKey);

    return () => {
      removeEventListener('hashchange', onHash);
      removeEventListener('keydown', onKey);
      st.kill();
      gsap.ticker.remove(raf);
      lenis.destroy();
      eng.dispose();
      engineRef.current = null;
    };
  }, [closeDetailUI, openDetailUI]);

  useEffect(() => {
    if (!ready) return;
    const t1 = setTimeout(() => setLoadGone(true), 650);
    const t2 = setTimeout(() => setIntroActive(false), 3600);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [ready]);

  const toggleSound = () => {
    const eng = engineRef.current;
    if (!eng) return;
    const next = !soundOn;
    eng.setSound(next);
    setSoundOn(next);
  };

  const setShape = (i: number) => engineRef.current?.setPlatformShape(i);

  return (
    <div className="app">
      <canvas ref={canvasRef} className="gl" aria-hidden="true" />
      <div ref={labelsRef} className="labels" aria-hidden="true" />

      {/* ---------- loading field (scene 01 front door; the assembly itself is real 3D) ---------- */}
      {!loadGone && (
        <div className={`loader ${ready ? 'loader--done' : ''}`} aria-live="polite">
          <p className="loader-mark">{ready ? 100 : loadPct}%</p>
          <p className="loader-msg">{loadMsg}</p>
        </div>
      )}
      {introActive && ready && (
        <p className="introhint" aria-hidden="true">Assembling — click or scroll to enter</p>
      )}

      {/* ---------- pinned chrome ---------- */}
      <header className="bar">
        <div className="brand">
          <p className="wordmark">IGLOO</p>
          <p className="copyline">// Copyright © 2026<br />Igloo, Inc.<br />All Rights Reserved.</p>
        </div>
        <div className="manifesto">
          <button className="manifesto-btn" onClick={() => setManifestoOpen(true)} aria-haspopup="dialog">////// Manifesto</button>
          <p className="manifesto-text">{MANIFESTO}</p>
        </div>
      </header>

      <button className="soundtoggle" onClick={toggleSound} aria-pressed={soundOn} aria-label={`Sound ${soundOn ? 'on' : 'off'}`}>
        <svg className="sound-icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" focusable="false">
          <path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" />
          {soundOn
            ? <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M16 9c1.2 1.6 1.2 4.4 0 6" /><path d="M18.6 6.8c2.4 3.2 2.4 7.2 0 10.4" /></g>
            : <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M16 9.5l5 5M21 9.5l-5 5" /></g>}
        </svg>
        Sound: {soundOn ? 'On' : 'Off'}
      </button>

      <p className={`scrollhint ${chapter === 0 && ready ? 'on' : ''}`} aria-hidden="true">
        <span>Scroll down to<br />discover.</span><span className="scrollhint-line" />
      </p>

      {/* ---------- platform selector (scene 04) ---------- */}
      <nav className={`platform ${chapter === 3 ? 'on' : ''}`} aria-label="Particle platform shapes">
        <span aria-hidden="true">←</span>
        {PLATFORMS.map((p, i) => (
          <a
            key={p.id}
            href={p.href}
            target="_blank"
            rel="noreferrer"
            className={shapeIdx === i ? 'active' : undefined}
            aria-current={shapeIdx === i ? 'true' : undefined}
            onMouseEnter={() => setShape(i)}
            onFocus={() => setShape(i)}
            onClick={() => setShape(i)}
          >[ {p.label} ]</a>
        ))}
        <span aria-hidden="true">→</span>
      </nav>

      {/* ---------- portfolio detail (scene 05) ---------- */}
      {detail && (
        <aside className="detail" role="dialog" aria-modal="true" aria-labelledby="detail-name">
          <button className="detail-close" onClick={closeDetailUI} aria-label="Close">Close ×</button>
          <p className="detail-code">{detail.code}</p>
          <h2 id="detail-name" className="detail-name">{scrambledName}</h2>
          <p className="detail-tag">{detail.tagline}</p>
          <p className="detail-summary">{detail.summary}</p>
          <p className="detail-meta">{detail.temp} · {detail.date}<br />FROZEN IN SITU — SEED {detail.id.toUpperCase()}</p>
          <div className="detail-links">
            <a className="detail-site" href={detail.website} target="_blank" rel="noreferrer">[ Visit Website ]</a>
            {detail.socials.map(s => (
              <a key={s.label} href={s.href} target="_blank" rel="noreferrer">[ {s.label} ]</a>
            ))}
          </div>
          <p className="detail-foot">Press ESC or Close to return to the block.</p>
        </aside>
      )}

      {/* ---------- manifesto overlay ---------- */}
      {manifestoOpen && (
        <aside className="detail manifesto-panel" role="dialog" aria-modal="true" aria-labelledby="manifesto-title">
          <button className="detail-close" onClick={() => setManifestoOpen(false)} aria-label="Close manifesto">Close ×</button>
          <p className="detail-code">////// MANIFESTO</p>
          <h2 id="manifesto-title" className="detail-name">IGLOO, INC.</h2>
          <p className="detail-summary">{MANIFESTO}</p>
          <p className="detail-meta">IGLOO INC — PARENT COMPANY OF PUDGY PENGUINS AND OVERPASSIP.<br />INTRODUCED 24 JUNE 2024.</p>
        </aside>
      )}

      {webglFailed && (
        <div className="flatnote" role="alert">
          <p>This browser could not start WebGL, so the ice world cannot be drawn. The portfolio is still here:</p>
          {PORTFOLIO.map(p => (
            <p key={p.id}><a href={p.website} target="_blank" rel="noreferrer">{p.code} — {p.name}</a></p>
          ))}
        </div>
      )}

      {/* accessible portfolio index for keyboard/screen-reader navigation */}
      <nav className="sr-only" aria-label="Portfolio">
        {PORTFOLIO.map(p => (
          <a key={p.id} href={`#/portfolio/${p.id}`} onClick={(e) => { e.preventDefault(); openDetailUI(p.id); }}>
            {p.code} — {p.name}
          </a>
        ))}
      </nav>

      {/* ---------- the scroll track ---------- */}
      <main className="track">
        <section className="track-ext" aria-label="Exterior — the igloo in the snow">
          <h1 className="sr-only">Igloo Inc — scroll down to discover</h1>
        </section>
        <section className="track-int" aria-label="Inside the ice — portfolio">
          <h2 className="sr-only">Inside the ice — portfolio blocks. Use left and right arrows to choose a block, Enter to open it.</h2>
        </section>
        <section className="track-portal" aria-label="Portal — the ice ring">
          <h2 className="sr-only">Portal — pass through the ice ring.</h2>
        </section>
        <section className="track-platform" aria-label="Particle platform">
          <h2 className="sr-only">Particle platform — move your cursor through the particles; hover a platform link to change the formation.</h2>
          <p className="footline">Igloo, Inc. — Community · AI · Crypto · WebGL · Sound Opt-In</p>
        </section>
      </main>

      <span className="sr-only" aria-live="polite">
        {detail ? `${detail.name} detail open.` : hoverBlock ? `${PORTFOLIO.find(p => p.id === hoverBlock)?.name} — click to explore.` : ''}
      </span>
      <span className="sr-only">{CHAPTER_NAMES[chapter]}</span>
    </div>
  );
}
