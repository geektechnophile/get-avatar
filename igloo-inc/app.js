/* ============================================================
   IGLOO INC — every UX screen of igloo.inc, rebuilt.
   Screen map (mirrored in README.md + the on-site SCREENS drawer):
   01 Loading · 02 Intro build · 03 Igloo hero · 04 Ice-crack transition
   05 Portfolio ice field · 06 /portfolio/pudgy-penguins
   07 /portfolio/overpass · 08 Ring arrival · 09 LinkedIn penguin
   10 X sculpture · 11 Medium sculpture · 12 Manifesto
   + global states: sound on/off, desktop/phone, keyboard/touch.
   ============================================================ */
(() => {
'use strict';
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = s => document.querySelector(s);
const clamp = (v,a,b) => Math.min(b, Math.max(a, v));
const lerp = (a,b,t) => a + (b-a)*t;
const pad = n => String(n).padStart(2,'0');
function mulberry(seed){ return function(){ seed|=0; seed = seed+0x6D2B79F5|0; let t = Math.imul(seed^seed>>>15,1|seed); t = t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
const easeInOut = t => t<.5 ? 4*t*t*t : 1-Math.pow(-2*t+2,3)/2;       /* slow–fast–slow, like the original */
const easeOut = t => 1-Math.pow(1-t,3);
const SCRAMBLE_CHARS = '!<>-_\\/[]{}=+*^?#01';
function scrambleText(text, p){
  if (p >= 1) return text;
  const resolved = Math.floor(p * text.length);
  let out = text.slice(0, resolved);
  for (let i = resolved; i < text.length; i++){
    const ch = text[i];
    out += (ch === ' ') ? ' ' : SCRAMBLE_CHARS[(Math.random()*SCRAMBLE_CHARS.length)|0];
  }
  return out;
}
function scrambleEl(el, dur=900){
  const final = el.dataset.final || el.textContent;
  el.dataset.final = final;
  if (RM){ el.textContent = final; return; }
  const t0 = performance.now();
  (function tick(now){
    const p = clamp((now-t0)/dur, 0, 1);
    el.textContent = scrambleText(final, p === 1 ? 1 : easeOut(p)*0.92 + (p>0.85?0.08:0));
    if (p < 1 && el.isConnected) requestAnimationFrame(tick);
  })(t0);
}

/* ---------------- content: the two portfolio companies ---------------- */
const PAGES = {
  pudgy: {
    route:'pudgy-penguins', code:'PORTFOLIO_CO_01', name:'Pudgy Penguins', glyph:'',
    summary1:'Pudgy Penguins is a collection of 8,888 chubby penguins that grew into a global consumer brand. What began as digital collectibles in July 2021 now lives on shelves at Walmart and Target — plush toys, figurines and clip-ons, each carrying a small piece of Pudgy World inside.',
    summary2:'The penguin sits at the top of the Igloo funnel: a character millions already know, trust, and belong to — the emotional first step into crypto for people who would never arrive there on their own.',
    stats:[['ESTABLISHED','2021'],['COLLECTION','8,888 PENGUINS'],['SECTOR','CONSUMER BRAND'],['STATUS','FROZEN — CLICK TO THAW']],
    discover:[
      ['[X]','@pudgypenguins','https://x.com/pudgypenguins'],
      ['[IG]','@pudgypenguins','https://www.instagram.com/pudgypenguins'],
      ['[TT]','@pudgypenguins','https://www.tiktok.com/@pudgypenguins'],
    ],
    visitLabel:'pudgypenguins.com', visit:'https://www.pudgypenguins.com',
  },
  overpass: {
    route:'overpass', code:'PORTFOLIO_CO_02', name:'OverpassIP', glyph:'IP',
    summary1:'OverpassIP is the licensing layer of the Igloo ecosystem. Holders of Pudgy Penguins and Lil Pudgys submit their characters through OverpassIP, and brands license that IP onchain — transparently, in a couple of clicks.',
    summary2:'When a licensed product ships, royalties flow back automatically to the holder who owns the character. Collectors stop being spectators of the brand and start sharing in what it becomes.',
    stats:[['ESTABLISHED','2023'],['PLATFORM','IP LICENSING'],['SECTOR','ONCHAIN INFRASTRUCTURE'],['STATUS','FROZEN — CLICK TO THAW']],
    discover:[
      ['[X]','@OverpassIP','https://x.com/OverpassIP'],
      ['[IG]','@overpassip','https://www.instagram.com/overpassip'],
      ['[LI]','OverpassIP','https://www.linkedin.com/company/overpassip'],
    ],
    visitLabel:'overpassip.com', visit:'https://overpassip.com',
  },
};
const PAGE_ORDER = ['pudgy','overpass'];

/* ---------------- content: the three social sculptures ---------------- */
const PLATFORMS = [
  { id:'medium',   label:'Medium',     shape:'m',       url:'https://medium.com/@IglooInc' },
  { id:'linkedin', label:'LinkedIn',   shape:'penguin', url:'https://www.linkedin.com/company/igloo-inc' },
  { id:'x',        label:'X / Twitter',shape:'x',       url:'https://x.com/IglooInc' },
];

const SCREENS = [
  { t:'Loading screen',        s:'BLUE-GREY FIELD · PROGRESS MARK',   go:() => replayIntro(true) },
  { t:'Intro — igloo blueprint', s:'WIREFRAME → LIGHT → SOLID · 6.5S', go:() => replayIntro(false) },
  { t:'01 · Igloo hero',       s:'HOVER THE BLOCKS · SCROLL TO DIVE', go:() => { closeIndex(); gotoSection(0,1); } },
  { t:'Ice-crack transition',  s:'CHROMATIC Wipe BETWEEN SECTIONS',   go:() => { closeIndex(); gotoSection(0,0); setTimeout(()=>gotoSection(1,1), 650); } },
  { t:'02 · Portfolio ice field', s:'TWO BLOCKS · CLICK TO OPEN',     go:() => { closeIndex(); gotoSection(1,1); } },
  { t:'Pudgy Penguins page',   s:'/PORTFOLIO/PUDGY-PENGUINS',         go:() => { closeIndex(); openDetail('pudgy', false); } },
  { t:'Overpass page',         s:'/PORTFOLIO/OVERPASS',               go:() => { closeIndex(); S.float = 1; S.section = 1; openDetail('overpass', false); } },
  { t:'03 · Ring arrival',     s:'ICE ARC → RING → FLY-THROUGH',      go:() => { closeIndex(); gotoSection(2,1); } },
  { t:'Social — LinkedIn',     s:'PARTICLE PENGUIN · SCULPTURE',      go:() => { closeIndex(); gotoSection(2,1); setPlatform('linkedin', 0); } },
  { t:'Social — X / Twitter',  s:'PARTICLE “X” · SCULPTURE',          go:() => { closeIndex(); gotoSection(2,1); setPlatform('x', 0); } },
  { t:'Social — Medium',       s:'PARTICLE “M” · SCULPTURE',          go:() => { closeIndex(); gotoSection(2,1); setPlatform('medium', 0); } },
  { t:'Manifesto overlay',     s:'TOP-RIGHT · ////// MANIFESTO',      go:() => { closeIndex(); openManifesto(); } },
];

/* ---------------- state ---------------- */
const stage = $('#stage'), app = $('#app');
const layers = [$('#layer-hero'), $('#layer-portfolio'), $('#layer-social')];
const S = {
  float: 0, section: 0, velocity: 0, snap: null, lastWheel: 0,
  introStart: 0, introDone: false, introP: RM ? 1 : 0,
  screen: 'home', detailId: null,
  platform: 1, /* LinkedIn (penguin) — the original opens framed on LinkedIn */
  socialEnterT: 0, portfolioEnterT: 0,
  sound: false, audio: null, audioStarted: false,
  mouse: { x: innerWidth/2, y: innerHeight/2, tx: innerWidth/2, ty: innerHeight/2, speed: 0 },
  follow: { x: innerWidth/2, y: innerHeight/2 },
  hoverBlock: -1, heroScatter: 0,
};
const SECT_META = [
  { label:'01 — IGLOO',     hint:'Scroll down to discover ↓',        say:'Section 1 of 3. The igloo on the snowy mountain. Move near the igloo to lift its ice blocks.' },
  { label:'02 — PORTFOLIO', hint:'Inside the ice — two companies frozen ↓', say:'Section 2 of 3. Portfolio ice field. Pudgy Penguins and OverpassIP, frozen in blocks of ice. Activate a block to open its page.' },
  { label:'03 — SOCIAL',    hint:'← → or tap to switch platform',    say:'Section 3 of 3. Social platform. A particle sculpture morphs between LinkedIn, X and Medium.' },
];

/* ---------------- audio (synthesised wind + pad, like the original's room tone) ---------------- */
function ensureAudio(){
  if (S.audio) return S.audio;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  const ctx = new AC();
  const master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
  /* wind: looped filtered noise with a slow breathing LFO */
  const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i=0;i<len;i++) d[i] = Math.random()*2-1;
  const windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
  const windFil = ctx.createBiquadFilter(); windFil.type='lowpass'; windFil.frequency.value = 420;
  const windGain = ctx.createGain(); windGain.gain.value = 0.05;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08;
  const lfoG = ctx.createGain(); lfoG.gain.value = 0.022;
  lfo.connect(lfoG); lfoG.connect(windGain.gain);
  windSrc.connect(windFil); windFil.connect(windGain); windGain.connect(master);
  windSrc.start(); lfo.start();
  /* pad: quiet detuned chord */
  const padFil = ctx.createBiquadFilter(); padFil.type='lowpass'; padFil.frequency.value = 750;
  const padGain = ctx.createGain(); padGain.gain.value = 0.016; padFil.connect(padGain); padGain.connect(master);
  [110, 164.81, 220, 329.63].forEach((f,i) => {
    const o = ctx.createOscillator(); o.type = i%2 ? 'sine' : 'triangle'; o.frequency.value = f; o.detune.value = (i-1.5)*4;
    o.connect(padFil); o.start();
  });
  const stirGain = ctx.createGain(); stirGain.gain.value = 0;
  const stirSrc = ctx.createBufferSource(); stirSrc.buffer = buf; stirSrc.loop = true; stirSrc.playbackRate.value = 1.7;
  const stirFil = ctx.createBiquadFilter(); stirFil.type='bandpass'; stirFil.frequency.value = 1800;
  stirSrc.connect(stirFil); stirFil.connect(stirGain); stirGain.connect(master); stirSrc.start();
  S.audio = { ctx, master, stirGain };
  return S.audio;
}
function setSound(on){
  S.sound = on;
  $('#soundBtn').setAttribute('aria-pressed', String(on));
  $('#soundLabel').textContent = on ? 'Sound: On' : 'Sound: Off';
  const tv = $('#tglSoundVal'); if (tv) tv.textContent = on ? 'ON' : 'OFF';
  if (!on){ if (S.audio) S.audio.master.gain.setTargetAtTime(0, S.audio.ctx.currentTime, 0.15); return; }
  const a = ensureAudio(); if (!a) return;
  if (a.ctx.state === 'suspended') a.ctx.resume();
  a.master.gain.setTargetAtTime(0.85, a.ctx.currentTime, 0.6);
}
function blip(freq=660, dur=0.09, vol=0.05){
  if (!S.sound || !S.audio) return;
  const { ctx, master } = S.audio, t = ctx.currentTime;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type='sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t+dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t+dur+0.02);
}
/* the original starts sound on the visitor's first interaction */
function firstGesture(){ if (!S.audioStarted){ S.audioStarted = true; setSound(true); } }

/* ---------------- canvases ---------------- */
const DPR = Math.min(devicePixelRatio || 1, 1.75);
const cvHero = $('#cvHero'), cvPort = $('#cvPortfolio'), cvSoc = $('#cvSocial');
const ctxH = cvHero.getContext('2d'), ctxP = cvPort.getContext('2d'), ctxS = cvSoc.getContext('2d');
let W = 0, H = 0, U = 1; /* logical stage size + unit scale */
function fitCanvases(){
  W = stage.clientWidth; H = stage.clientHeight; if (!W || !H) return;
  U = clamp(Math.min(W/1150, H/760) * 1.25, 0.5, 1.2);
  [cvHero, cvPort, cvSoc].forEach(cv => { cv.width = W*DPR; cv.height = H*DPR; });
  [ctxH, ctxP, ctxS].forEach(c => c.setTransform(DPR,0,0,DPR,0,0));
  buildHero(); buildSnow();
  S.follow.x = S.mouse.tx = W/2; S.follow.y = S.mouse.ty = H/2;
}
new ResizeObserver(() => { fitCanvases(); if (typeof buildPortfolio === 'function') buildPortfolio(); }).observe(stage);

/* pre-rendered grain for the snowy surface detail */
const grain = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 160;
  const g = c.getContext('2d'), img = g.createImageData(160,160);
  for (let i=0;i<img.data.length;i+=4){ const v = 200 + (Math.random()*55|0); img.data[i]=img.data[i+1]=img.data[i+2]=v; img.data[i+3]=26; }
  g.putImageData(img,0,0); return c;
})();
function grainFill(c, alpha){
  c.save(); c.globalAlpha = alpha; c.fillStyle = c.createPattern(grain,'repeat'); c.fillRect(0,0,W,H); c.restore();
}

/* ============================ SCREEN 03 · hero igloo ============================ */
const hero = { blocks:[], ridges:[], flakes:[], introDots:[], cx:0, groundY:0, R:200 };
function buildSnow(){
  const rnd = mulberry(7);
  hero.flakes = Array.from({length: Math.min(170, W/9|0)}, () => ({ x:rnd()*W, y:rnd()*H, r:.7+rnd()*1.8, s:.25+rnd()*.9, drift:rnd()*6.28 }));
}
function buildHero(){
  const rnd = mulberry(42);
  hero.cx = W * (W < 640 ? 0.5 : 0.55);
  hero.groundY = H * 0.80;
  hero.R = Math.min(W*0.30, H*0.40) * (W < 640 ? 1.25 : 1);
  /* mountain ridges: three seeded jagged layers */
  hero.ridges = [0.42,0.52,0.63].map((baseY, li) => {
    const pts = []; const n = 26;
    for (let i=0;i<=n;i++){ const x = i/n*W*1.2 - W*0.1; const peak = (rnd()*0.5+ (i%2? rnd()*0.7:0)) * H*0.16; pts.push([x, H*baseY - peak + (li*H*0.02)]); }
    return pts;
  });
  /* igloo blocks: rows of bricks following a dome chord */
  hero.blocks = [];
  const rows = 9, R = hero.R, bh = R*0.80/rows, bw = R/6.4;
  let idx = 0;
  for (let r=0;r<rows;r++){
    const yy = hero.groundY - r*bh - bh/2;
    const t = (r+0.5)/rows;
    const half = R * Math.sqrt(Math.max(0.05, 1 - t*t*0.92));
    const seg = Math.max(2, Math.round(half*2/bw));
    for (let sIdx=0;sIdx<seg;sIdx++){
      const xx = hero.cx - half + (sIdx+0.5)*(half*2/seg);
      /* doorway arch carved at the base centre */
      if (r < 3 && Math.abs(xx-hero.cx) < R*0.17) continue;
      const dx = xx-hero.cx, dy = yy-hero.groundY;
      const len = Math.hypot(dx,dy) || 1;
      hero.blocks.push({
        x:xx, y:yy, w:(half*2/seg)-4, h:bh-4, row:r, rowNorm:r/(rows-1),
        ux:dx/len, uy:dy/len, num:pad(++idx),
        seed:rnd()*6.28, scatter: 0.5+rnd()*1.3, rot:(rnd()-.5)*0.16,
        shade: 0.86+rnd()*0.26,
      });
    }
  }
  /* intro particles that converge into the blocks */
  hero.introDots = Array.from({length:700}, () => {
    const b = hero.blocks[(rnd()*hero.blocks.length)|0]; if (!b) return null;
    return { tx:b.x+(rnd()-.5)*b.w, ty:b.y+(rnd()-.5)*b.h, r:.8+rnd()*1.6,
             ox:b.x+(rnd()-.5)*W*.7, oy:b.y+(rnd()-.5)*H*.5, rowNorm:b.rowNorm };
  }).filter(Boolean);
}
function rr(c,x,y,w,h,r){
  c.beginPath();
  c.moveTo(x+r,y); c.arcTo(x+w,y,x+w,y+h,r); c.arcTo(x+w,y+h,x,y+h,r);
  c.arcTo(x,y+h,x,y,r); c.arcTo(x,y,x+w,y,r); c.closePath();
}
function drawHero(now){
  const c = ctxH, t = now/1000;
  const mx = (S.mouse.x/W - .5), my = (S.mouse.y/H - .5);
  const introP = S.introP;
  const wireP = clamp(introP/0.32,0,1), revealP = clamp((introP-0.30)/0.42,0,1), detailP = clamp((introP-0.62)/0.38,0,1);
  /* sky */
  const sky = c.createLinearGradient(0,0,0,H);
  sky.addColorStop(0,'#9aa1b0'); sky.addColorStop(.45,'#b6bac5'); sky.addColorStop(.78,'#ccd1da'); sky.addColorStop(1,'#e6eaef');
  c.fillStyle = sky; c.fillRect(0,0,W,H);
  /* mountains (spread out from centre during the intro) */
  const spread = (1-detailP) * W*0.05;
  const mCols = ['rgba(126,136,154,.55)','rgba(104,114,134,.65)','rgba(84,94,114,.8)'];
  hero.ridges.forEach((pts,li) => {
    c.beginPath(); c.moveTo(-W*0.12, H);
    pts.forEach(([x,y],i) => c.lineTo(x + (x-W/2)*spread/W*2 - mx*(4+li*7), y - my*(2+li*3)));
    c.lineTo(W*1.12, H); c.closePath();
    c.fillStyle = mCols[li]; c.globalAlpha = 0.35 + 0.65*Math.max(detailP, wireP*0.6); c.fill(); c.globalAlpha = 1;
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1; c.stroke();
  });
  /* snow field */
  const gnd = c.createLinearGradient(0,hero.groundY-40,0,H);
  gnd.addColorStop(0,'#dfe4eb'); gnd.addColorStop(1,'#f2f4f7');
  c.beginPath(); c.moveTo(0,H);
  for (let x=0;x<=W;x+=24) c.lineTo(x, hero.groundY + Math.sin(x*0.012+2)*10 - mx*4);
  c.lineTo(W,H); c.closePath(); c.fillStyle = gnd; c.globalAlpha = 0.4+0.6*Math.max(detailP,0.25); c.fill(); c.globalAlpha = 1;
  /* snow ripples */
  c.strokeStyle = 'rgba(90,104,128,.14)'; c.lineWidth = 1;
  for (let i=0;i<5;i++){
    c.beginPath();
    for (let x=0;x<=W;x+=30){ const y = hero.groundY+26+i*22 + Math.sin(x*0.02+i*1.7)*3; x===0?c.moveTo(x,y):c.lineTo(x,y); }
    c.stroke();
  }
  /* doorway shadow */
  if (revealP > 0.05){
    c.save(); c.globalAlpha = revealP;
    c.fillStyle = '#222938';
    c.beginPath();
    c.moveTo(hero.cx-hero.R*0.16, hero.groundY+2);
    c.lineTo(hero.cx-hero.R*0.16, hero.groundY-hero.R*0.30);
    c.quadraticCurveTo(hero.cx, hero.groundY-hero.R*0.46, hero.cx+hero.R*0.16, hero.groundY-hero.R*0.30);
    c.lineTo(hero.cx+hero.R*0.16, hero.groundY+2); c.closePath(); c.fill();
    c.restore();
  }
  /* wireframe phase: mesh outlines the igloo first */
  if (wireP > 0 && wireP < 1.4){
    c.save();
    c.strokeStyle = 'rgba(240,248,255,.85)'; c.lineWidth = 1.1;
    c.beginPath();
    c.arc(hero.cx, hero.groundY, hero.R, Math.PI, 0);
    c.stroke();
    const rows = 9, bh = hero.R*0.80/rows;
    for (let r=1;r<rows;r++){
      const yy = hero.groundY - r*bh, tt = r/rows;
      const half = hero.R*Math.sqrt(Math.max(.05,1-tt*tt*0.92));
      const endX = hero.cx - half + half*2*wireP;
      c.beginPath(); c.moveTo(hero.cx-half, yy); c.lineTo(endX, yy); c.stroke();
    }
    for (let i=0;i<14;i++){
      const a = Math.PI + (i/13)*Math.PI;
      const x2 = hero.cx + Math.cos(a)*hero.R*0.55, y2 = hero.groundY + Math.sin(a)*hero.R*0.55;
      c.globalAlpha = wireP*0.5;
      c.beginPath(); c.moveTo(hero.cx+Math.cos(a)*hero.R, hero.groundY+Math.sin(a)*hero.R); c.lineTo(x2,y2); c.stroke();
    }
    /* dome of light at the centre */
    const glowR = hero.R * (0.25 + 0.75*wireP);
    const gl = c.createRadialGradient(hero.cx,hero.groundY-H*0.12,0,hero.cx,hero.groundY-H*0.12,glowR);
    gl.addColorStop(0,'rgba(255,255,255,.55)'); gl.addColorStop(1,'rgba(255,255,255,0)');
    c.globalAlpha = 1; c.fillStyle = gl; c.fillRect(hero.cx-glowR, hero.groundY-H*0.12-glowR, glowR*2, glowR*2);
    c.restore();
  }
  /* intro particles converging into blocks */
  if (revealP > 0 && revealP < 1){
    c.fillStyle = 'rgba(255,255,255,.9)';
    hero.introDots.forEach(d => {
      const rp = clamp(revealP*1.5 - d.rowNorm*0.5, 0, 1);
      const x = lerp(d.ox, d.tx, easeOut(rp)), y = lerp(d.oy, d.ty, easeOut(rp));
      c.globalAlpha = 0.25 + 0.75*(1-rp);
      c.beginPath(); c.arc(x,y,d.r,0,6.29); c.fill();
    });
    c.globalAlpha = 1;
  }
  /* the blocks themselves */
  const fx = S.follow.x, fy = S.follow.y;
  for (const b of hero.blocks){
    const rp = clamp(revealP*1.45 - b.rowNorm*0.45, 0, 1);
    if (rp <= 0) continue;
    let lift = 0, pushX = 0, pushY = 0;
    if (b.rowNorm > 0.28){ /* only the upper half can lift */
      lift += Math.sin(t*1.5 + b.x*0.02 + b.seed) * 3.5 * b.rowNorm; /* idle wave */
      const d = Math.hypot(b.x-fx, b.y-fy);
      const near = clamp(1 - d/(hero.R*0.95), 0, 1);
      const push = near*near * hero.R*0.34;
      pushX = b.ux*push; pushY = b.uy*push - near*6;
      b._near = near;
    } else b._near = 0;
    const scat = S.heroScatter * hero.R * 0.55 * b.scatter * b.rowNorm;
    const x = b.x + pushX + b.ux*(lift+scat), y = b.y + pushY + b.uy*(lift+scat) - (b._near||0)*4;
    const base = 226 * b.shade;
    c.save();
    c.translate(x, y); c.rotate(b.rot * (b._near||0) + Math.sin(t+b.seed)*0.012);
    c.globalAlpha = rp;
    rr(c, -b.w/2, -b.h/2, b.w, b.h, 4);
    const bg = c.createLinearGradient(0,-b.h/2,0,b.h/2);
    const glow = b._near || 0;
    bg.addColorStop(0, `rgb(${base+glow*29|0},${base+8+glow*18|0},${242})`);
    bg.addColorStop(1, `rgb(${base-38|0},${base-26|0},${232})`);
    c.fillStyle = bg; c.fill();
    c.strokeStyle = `rgba(70,84,108,${0.35 + glow*0.5})`; c.lineWidth = 1; c.stroke();
    if (detailP > 0.3){ c.clip(); grainFillLocal(c, b.w, b.h, detailP*0.5); }
    c.restore();
    /* numbered callouts when a block is lifted toward the cursor */
    if ((b._near||0) > 0.32 && b.num.charCodeAt(1) % 2 === 0){
      const lx = x + b.ux*hero.R*0.34, ly = y + b.uy*hero.R*0.34 - 8;
      c.save(); c.globalAlpha = (b._near-0.32)*1.8;
      c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(x,y); c.lineTo(lx,ly); c.stroke();
      c.fillStyle = '#fff'; c.font = `500 ${Math.max(9,11*U)}px "IBM Plex Mono",monospace`;
      c.fillText(b.num, lx+5, ly+3); c.restore();
    }
  }
  if (detailP > 0) grainFill(c, detailP*0.35);
  /* falling snow */
  c.fillStyle = '#fff';
  hero.flakes.forEach(f => {
    f.y += f.s; f.x += Math.sin(t+f.drift)*0.35;
    if (f.y > H+4){ f.y = -4; f.x = Math.random()*W; }
    c.globalAlpha = 0.5 + 0.4*Math.sin(f.drift + t*2);
    c.beginPath(); c.arc(f.x, f.y, f.r, 0, 6.29); c.fill();
  });
  c.globalAlpha = 1;
}
function grainFillLocal(c, w, h, alpha){
  c.save(); c.globalAlpha = alpha; c.fillStyle = c.createPattern(grain,'repeat');
  c.fillRect(-w/2,-h/2,w,h); c.restore();
}

/* ====================== SCREEN 05 · portfolio ice field ====================== */
const port = { blocks: [], fogs: [] };
const BLOCK_SHAPES = [
  [[.50,.02],[.86,.14],[.97,.46],[.84,.82],[.52,.98],[.16,.90],[.03,.52],[.14,.16]],   /* pudgy: rounder cube */
  [[.34,.04],[.78,.10],[.96,.38],[.88,.80],[.58,.97],[.20,.88],[.05,.55],[.10,.20]],   /* overpass: taller shard */
];
function buildPortfolio(){
  const rnd = mulberry(99);
  port.fogs = Array.from({length:9}, () => ({ x:rnd(), y:rnd(), r:0.16+rnd()*0.24, s:0.004+rnd()*0.01, ph:rnd()*6.28 }));
  const mobile = W < 640;
  const bw = Math.min(W*(mobile?0.52:0.27), H*0.42);
  port.blocks = PAGE_ORDER.map((id,i) => {
    const cx = mobile ? W*0.5 : W*(i===0 ? 0.30 : 0.70);
    const cy = mobile ? H*(i===0?0.33:0.69) : H*0.53;
    const shape = BLOCK_SHAPES[i];
    const streaks = Array.from({length:26}, () => { const a=rnd(), b=rnd(); return [a,b,a+(rnd()-.5)*.35,b+(rnd()-.5)*.35]; });
    const facets = [[0,4],[4,1],[2,5],[6,3],[1,6]];
    return { id, cx, cy, w:bw, h:bw*(i===0?0.92:1.06), shape, streaks, facets, ph:i*2.2,
             temp: i===0 ? -18.4 : -16.9, ref: i===0 ? '07.2021' : '06.01.2023' };
  });
}
function blockPath(c, b, x, y, s){
  c.beginPath();
  b.shape.forEach(([px,py],i) => i===0 ? c.moveTo(x+px*s, y+py*s) : c.lineTo(x+px*s, y+py*s));
  c.closePath();
}
function drawPenguinGlyph(c, x, y, s, alpha){
  c.save(); c.translate(x,y); c.scale(s,s); c.globalAlpha = alpha;
  c.fillStyle = '#eef3fa';
  c.beginPath(); c.ellipse(0,0.10,0.30,0.38,0,0,6.29); c.fill();          /* body */
  c.beginPath(); c.arc(0,-0.34,0.22,0,6.29); c.fill();                    /* head */
  c.beginPath(); c.ellipse(-0.20,0.46,0.13,0.05,-0.3,0,6.29); c.fill();   /* feet */
  c.beginPath(); c.ellipse( 0.20,0.46,0.13,0.05, 0.3,0,6.29); c.fill();
  c.fillStyle = '#ffffff';
  c.beginPath(); c.ellipse(0,0.16,0.19,0.27,0,0,6.29); c.fill();          /* belly */
  c.fillStyle = '#f2a541';                                                 /* beak */
  c.beginPath(); c.moveTo(-0.07,-0.32); c.lineTo(0.07,-0.32); c.lineTo(0,-0.24); c.closePath(); c.fill();
  c.fillStyle = '#223046';                                                 /* eyes */
  c.beginPath(); c.arc(-0.09,-0.38,0.025,0,6.29); c.arc(0.09,-0.38,0.025,0,6.29); c.fill();
  c.restore();
}
function drawOverpassGlyph(c, x, y, s, alpha){
  c.save(); c.translate(x,y); c.scale(s,s); c.globalAlpha = alpha;
  c.strokeStyle = '#eef3fa'; c.lineWidth = 0.09; c.lineCap='round';
  c.beginPath(); c.arc(0,-0.02,0.34,Math.PI,0); c.stroke();               /* bridge arch */
  c.beginPath(); c.moveTo(-0.34,-0.02); c.lineTo(-0.34,0.30); c.moveTo(0.34,-0.02); c.lineTo(0.34,0.30); c.stroke();
  c.fillStyle = '#eef3fa'; c.font = '800 0.34px "Baloo 2",sans-serif';
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('IP', 0, 0.10);
  c.restore();
}
function drawPortfolio(now){
  const c = ctxP, t = now/1000;
  const bg = c.createLinearGradient(0,0,0,H);
  bg.addColorStop(0,'#8d95a5'); bg.addColorStop(.5,'#a8aeb9'); bg.addColorStop(1,'#c6cbd4');
  c.fillStyle = bg; c.fillRect(0,0,W,H);
  const enterP = RM ? 1 : clamp((now - S.portfolioEnterT)/1300, 0, 1);
  const mobile = W < 640;
  /* drifting translucent data-text in the background */
  c.save();
  c.textAlign = 'center';
  const big = [
    { txt:'PUDGY PENGUINS', x:W*0.30, y:H*0.30, a:.07 }, { txt:'OVERPASS', x:W*0.70, y:H*0.66, a:.07 },
    { txt:'PORTFOLIO_CO_01', x:W*0.32, y:H*0.74, a:.05 }, { txt:'PORTFOLIO_CO_02', x:W*0.62, y:H*0.24, a:.05 },
  ];
  big.forEach((b,i) => {
    c.globalAlpha = b.a * (0.6 + 0.4*Math.sin(t*.4+i));
    c.fillStyle = '#fff'; c.font = `500 ${Math.max(20, W*0.052)}px "IBM Plex Mono",monospace`;
    c.shadowColor = 'rgba(255,255,255,.6)'; c.shadowBlur = 18;
    c.fillText(b.txt, b.x + Math.sin(t*.16+i*2)*14, b.y);
  });
  c.restore(); c.globalAlpha = 1;
  /* fog banks */
  port.fogs.forEach(f => {
    const x = ((f.x + t*f.s) % 1.3 - 0.15) * W, y = f.y*H + Math.sin(t*.3+f.ph)*12;
    const r = f.r*Math.min(W,H)*1.4;
    const fg = c.createRadialGradient(x,y,0,x,y,r);
    fg.addColorStop(0,'rgba(235,240,246,.20)'); fg.addColorStop(1,'rgba(235,240,246,0)');
    c.fillStyle = fg; c.beginPath(); c.arc(x,y,r,0,6.29); c.fill();
  });
  /* blocks + instrument labels */
  const hits = [$('#hitPudgy'), $('#hitOverpass')];
  port.blocks.forEach((b,bi) => {
    const bob = Math.sin(t*0.7 + b.ph)*7*U;
    const hover = S.hoverBlock === bi;
    const lift = hover ? 1 : 0; b._lift = lerp(b._lift||0, lift, 0.12);
    const bx = b.cx - b.w/2, by = b.cy - b.h/2 + bob - b._lift*14*U;
    const s = b.w;
    c.save();
    c.translate(b.cx, b.cy + bob); c.rotate(Math.sin(t*.4+b.ph)*0.015); c.translate(-b.cx, -(b.cy+bob));
    if (hover){ c.shadowColor = 'rgba(255,255,255,.75)'; c.shadowBlur = 34; }
    blockPath(c, b, bx, by - b._lift*14*U, s);
    const ice = c.createLinearGradient(bx,by,bx+b.w,by+b.h);
    ice.addColorStop(0,'rgba(226,238,248,.42)'); ice.addColorStop(.55,'rgba(170,192,220,.30)'); ice.addColorStop(1,'rgba(120,142,176,.38)');
    c.fillStyle = ice; c.fill();
    c.shadowBlur = 0;
    c.save(); blockPath(c,b,bx,by-b._lift*14*U,s); c.clip();
    c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 1;
    b.streaks.forEach(([x1,y1,x2,y2]) => { c.beginPath(); c.moveTo(bx+x1*s, by-b._lift*14*U+y1*s); c.lineTo(bx+x2*s, by-b._lift*14*U+y2*s); c.stroke(); });
    b.facets.forEach(([a,bb]) => {
      const A=b.shape[a], B=b.shape[bb]; if(!A||!B) return;
      c.beginPath(); c.moveTo(bx+A[0]*s, by-b._lift*14*U+A[1]*s); c.lineTo(bx+B[0]*s, by-b._lift*14*U+B[1]*s); c.stroke();
    });
    /* frozen logo, glowing through the ice */
    const gx = b.cx, gy = b.cy + bob - b._lift*14*U;
    c.shadowColor = 'rgba(255,255,255,.8)'; c.shadowBlur = 16;
    if (b.id === 'pudgy') drawPenguinGlyph(c, gx, gy, s*0.52, 0.92);
    else drawOverpassGlyph(c, gx, gy, s*0.52, 0.92);
    c.restore();
    blockPath(c, b, bx, by - b._lift*14*U, s);
    c.strokeStyle = hover ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.7)';
    c.lineWidth = hover ? 1.6 : 1.1; c.stroke();
    c.restore();
    /* hit button tracking (a11y + clicks) */
    const hit = hits[bi];
    if (hit){
      hit.style.width = b.w*1.18+'px'; hit.style.height = b.h*1.18+'px';
      hit.style.transform = `translate(${b.cx - b.w*0.59}px,${b.cy - b.h*0.59 + bob - b._lift*14*U}px)`;
    }
    /* leader lines + labels (scramble → resolve on entry) */
    const page = PAGES[b.id];
    const fs = Math.max(9, 11.5*U);
    const side = mobile ? (bi===0 ? 1 : 1) : (bi===0 ? 1 : -1);
    const anchorX = b.cx + side*b.w*0.40, anchorY = b.cy + bob - b.h*0.18;
    let labelX = clamp(anchorX + side*(b.w*0.30 + 46*U), 14, W-150);
    if (!mobile){ /* keep label text in the fog gap, clear of the neighbouring block */
      const need = 15*fs*0.62;
      if (side > 0){ const o = port.blocks[1]; const maxX = o.cx - o.w/2 - 26 - need; if (maxX > anchorX + 36) labelX = Math.min(labelX, maxX); }
      else { const o = port.blocks[0]; const minX = o.cx + o.w/2 + 26 + need; if (minX < anchorX - 36) labelX = Math.max(labelX, minX); }
    }
    const elbowX = anchorX + side*26*U;
    const lines = [
      { txt:page.code, bold:true },
      { txt:page.name.toUpperCase(), bold:true, big:true },
      { txt:`TEMP ${(b.temp + Math.sin(t*.8+bi)*0.3).toFixed(1)}°C` },
      { txt:`D ${b.ref}` },
      { txt:'CLICK TO EXPLORE ↗' },
    ];
    c.save();
    c.strokeStyle = `rgba(255,255,255,${hover?0.9:0.55})`; c.lineWidth = 1;
    c.beginPath(); c.moveTo(anchorX, anchorY);
    c.lineTo(elbowX, anchorY); c.lineTo(labelX, anchorY - lines.length*fs*0.4); c.stroke();
    c.font = `500 ${fs}px "IBM Plex Mono",monospace`;
    lines.forEach((L,i) => {
      const p = RM ? 1 : clamp(enterP*1.5 - i*0.16 - bi*0.08, 0, 1);
      const ly = anchorY - lines.length*fs*0.4 + i*fs*1.75;
      c.fillStyle = hover || i<2 ? '#fff' : 'rgba(255,255,255,.82)';
      c.font = `${L.bold?500:400} ${L.big?fs*1.25:fs}px "IBM Plex Mono",monospace`;
      const txt = scrambleText(L.txt, p);
      if (side >= 0) c.fillText(txt, labelX, ly); else { c.textAlign='right'; c.fillText(txt, labelX, ly); c.textAlign='left'; }
      if (i===4) c.fillRect(0,0,0,0);
    });
    c.restore();
  });
  grainFill(c, 0.22);
}

/* ===================== SCREENS 08–11 · particle social sculpture ===================== */
function sampleShape(shape){
  const S2 = 220, cv = document.createElement('canvas'); cv.width = cv.height = S2;
  const g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (shape === 'x'){
    g.font = '900 185px Arial, sans-serif'; g.fillText('X', S2/2, S2/2 + 8);
  } else if (shape === 'm'){
    g.font = '700 180px Georgia, "Times New Roman", serif'; g.fillText('M', S2/2, S2/2 + 8);
  } else { /* penguin silhouette */
    g.beginPath(); g.ellipse(110,128,64,80,0,0,6.29); g.fill();
    g.beginPath(); g.arc(110,64,45,0,6.29); g.fill();
    g.beginPath(); g.ellipse(84,202,24,9,-0.3,0,6.29); g.fill();
    g.beginPath(); g.ellipse(136,202,24,9,0.3,0,6.29); g.fill();
    g.beginPath(); g.moveTo(97,68); g.lineTo(123,68); g.lineTo(110,84); g.closePath(); g.fill();
    g.globalCompositeOperation = 'destination-out';      /* eyes */
    g.beginPath(); g.arc(96,58,6,0,6.29); g.arc(124,58,6,0,6.29); g.fill();
  }
  const data = g.getImageData(0,0,S2,S2).data, pts = [];
  for (let y=0;y<S2;y+=2) for (let x=0;x<S2;x+=2) if (data[(y*S2+x)*4+3] > 120) pts.push([x,y]);
  return pts;
}
const soc = { N: 0, pos:null, vel:null, energy:null, targets:{}, cur:null, sx:null, sy:null, morphT:1, platT0:0, rotOff:0 };
function initSocial(){
  const N = (W < 640 ? 1500 : 2500);
  soc.N = N;
  soc.pos = new Float32Array(N*3); soc.vel = new Float32Array(N*3); soc.energy = new Float32Array(N);
  soc.sx = new Float32Array(N); soc.sy = new Float32Array(N);
  PLATFORMS.forEach(p => {
    const pts = sampleShape(p.shape);
    const arr = new Float32Array(N*3), depth = p.shape==='penguin' ? 0.55 : 0.20;
    for (let i=0;i<N;i++){
      const [px,py] = pts[(Math.random()*pts.length)|0];
      arr[i*3]   = (px-110)/110 * 1.5;
      arr[i*3+1] = -(py-110)/110 * 1.5;
      arr[i*3+2] = (Math.random()+Math.random()-1) * depth;
    }
    soc.targets[p.id] = arr;
  });
  setPlatformTarget(PLATFORMS[S.platform].id, true);
}
function setPlatformTarget(id, instant){
  soc.cur = soc.targets[id];
  if (instant) for (let i=0;i<soc.N*3;i++) soc.pos[i] = soc.cur[i];
  soc.morphT = instant ? 1 : 0; soc.platT0 = performance.now();
  if (!instant){ /* noise burst, then gather (original behaviour) */
    for (let i=0;i<soc.N;i++){
      soc.vel[i*3]   = (Math.random()-.5)*0.22;
      soc.vel[i*3+1] = (Math.random()-.5)*0.22;
      soc.vel[i*3+2] = (Math.random()-.5)*0.22;
      soc.energy[i] = 1;
    }
  }
}
function drawSocial(now){
  const c = ctxS, t = now/1000;
  const bg = c.createRadialGradient(W/2,H*0.42,0,W/2,H*0.5,Math.max(W,H)*0.75);
  bg.addColorStop(0,'#98a0ae'); bg.addColorStop(.55,'#7d8595'); bg.addColorStop(1,'#565f70');
  c.fillStyle = bg; c.fillRect(0,0,W,H);
  const entryP = RM ? 1 : clamp((now - S.socialEnterT)/2800, 0, 1);
  const cx = W/2, cy = H*0.44;
  const SC = Math.min(W,H) * (W<640 ? 0.40 : 0.36);
  /* faded ring pieces fly together, then the camera passes through the ring */
  if (entryP < 1){
    c.save(); c.translate(cx,cy);
    const fly = clamp((entryP-0.45)/0.55, 0, 1);
    const rr2 = SC*1.5 * (0.55 + 0.45*easeOut(clamp(entryP/0.45,0,1))) * (1 + fly*2.4);
    c.globalAlpha = (1-fly*0.85) * clamp(entryP/0.2,0,1);
    c.strokeStyle = 'rgba(240,248,255,.9)'; c.lineWidth = 2.2; c.shadowColor='rgba(255,255,255,.8)'; c.shadowBlur = 16;
    for (let i=0;i<9;i++){
      const a0 = t*0.22 + i*(Math.PI*2/9) + (1-clamp(entryP/0.45,0,1))*(i%2?1.4:-1.4);
      c.beginPath(); c.arc(0,0,rr2,a0,a0+0.42); c.stroke();
    }
    /* glowing centre the camera dives through */
    const gl = c.createRadialGradient(0,0,0,0,0,rr2*0.4*(1+fly));
    gl.addColorStop(0,`rgba(255,255,255,${0.5*(1-fly)})`); gl.addColorStop(1,'rgba(255,255,255,0)');
    c.fillStyle = gl; c.beginPath(); c.arc(0,0,rr2*0.4*(1+fly),0,6.29); c.fill();
    c.restore();
  }
  const sculptA = clamp((entryP-0.42)/0.35, 0, 1);
  /* platform disc (slides and settles on every switch) */
  const pe = clamp((now - soc.platT0)/3000, 0, 1);
  const platOff = RM ? 0 : Math.sin(pe*Math.PI*3) * Math.exp(-pe*3) * W*0.035;
  const py = H*0.80;
  c.save(); c.translate(cx + platOff, py);
  for (let i=0;i<3;i++){
    c.beginPath(); c.ellipse(0, i*9*U, W*0.27*U + i*2, W*0.27*U*0.20, 0, 0, 6.29);
    c.fillStyle = i===0 ? 'rgba(28,34,48,.55)' : 'rgba(255,255,255,.10)'; c.fill();
    c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 1; c.stroke();
  }
  const pglow = c.createRadialGradient(0,0,0,0,0,W*0.3*U);
  pglow.addColorStop(0,'rgba(255,255,255,.22)'); pglow.addColorStop(1,'rgba(255,255,255,0)');
  c.fillStyle = pglow; c.beginPath(); c.ellipse(0,0,W*0.3*U,W*0.06*U,0,0,6.29); c.fill();
  c.restore();
  /* particles */
  if (!soc.pos || sculptA <= 0) { grainFill(c, .18); return; }
  soc.morphT = clamp(soc.morphT + 0.016, 0, 1);
  const ease = 0.045 + 0.05*easeOut(soc.morphT);
  const rotY = t*0.28 + soc.rotOff;
  const cosR = Math.cos(rotY), sinR = Math.sin(rotY);
  const stirring = S.section === 2 && S.screen === 'home';
  for (let i=0;i<soc.N;i++){
    const j = i*3;
    const tx = soc.cur[j], ty = soc.cur[j+1], tz = soc.cur[j+2];
    const rx = tx*cosR - tz*sinR, rz = tx*sinR + tz*cosR;
    soc.pos[j]   += (rx - soc.pos[j])  *ease + soc.vel[j];
    soc.pos[j+1] += (ty - soc.pos[j+1])*ease + soc.vel[j+1];
    soc.pos[j+2] += (rz - soc.pos[j+2])*ease + soc.vel[j+2];
    soc.vel[j]*=0.88; soc.vel[j+1]*=0.88; soc.vel[j+2]*=0.88;
    soc.sx[i] = cx + soc.pos[j]*SC; soc.sy[i] = cy + soc.pos[j+1]*SC;
    if (stirring){
      const dx = soc.sx[i]-S.mouse.x, dy = soc.sy[i]-S.mouse.y, d2 = dx*dx+dy*dy;
      if (d2 < 8100 && d2 > 0.01){
        const d = Math.sqrt(d2), f = (1 - d/90) * 0.05 * (0.4 + clamp(S.mouse.speed*0.02,0,1.6));
        soc.vel[j] += (dx/d)*f; soc.vel[j+1] += (dy/d)*f;
        soc.energy[i] = Math.min(1, soc.energy[i] + f*9);
      }
    }
    soc.energy[i] *= 0.985;
  }
  /* sound follows the stir, like the original */
  if (S.audio && S.sound){
    let tot = 0; for (let i=0;i<soc.N;i+=7) tot += soc.energy[i];
    S.audio.stirGain.gain.setTargetAtTime(clamp(tot/(soc.N/7)*0.5,0,0.10), S.audio.ctx.currentTime, 0.08);
  }
  c.save(); c.globalAlpha = sculptA;
  c.globalCompositeOperation = 'lighter';
  for (let i=0;i<soc.N;i++){
    const e = soc.energy[i];
    const tw = 0.55 + 0.45*Math.sin(t*2 + i*1.7);
    c.globalAlpha = sculptA * clamp(0.30 + e*0.7, 0, 1) * tw;
    c.fillStyle = e > 0.35 ? '#ffffff' : '#c9d4e4';
    const r = 1.1 + e*1.7;
    c.beginPath(); c.arc(soc.sx[i], soc.sy[i], r*(1+(i%3)*0.18), 0, 6.29); c.fill();
  }
  c.restore();
  /* faint halo ring behind the sculpture */
  c.save(); c.translate(cx,cy); c.rotate(Math.PI/2.4);
  c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 1.2;
  c.beginPath(); c.arc(0,0,SC*1.62,0,6.29); c.stroke(); c.restore();
  grainFill(c, .16);
}

/* ============================ journey physics ============================ */
function visiblePair(f){
  const fl = Math.floor(f), frac = f - fl;
  const base = ((fl % 3) + 3) % 3;
  return { base, next:(base+1)%3, frac };
}
function applyTransforms(){
  const { base, next, frac } = visiblePair(S.float);
  layers.forEach((el,i) => {
    const isBase = i===base, isNext = i===next && frac > 0.001;
    el.classList.toggle('on', isBase || isNext);
    if (el.classList.contains('zooming')) return; /* camera-centre zoom owns this transform */
    if (isBase && !isNext) el.style.transform = '';
    else if (isBase) el.style.transform = `translateY(${-frac*52}%)`;
    else if (isNext) el.style.transform = `translateY(${(1-frac)*100}%)`;
    else el.style.transform = '';
    el.style.zIndex = isNext ? 3 : isBase ? 2 : 1;
  });
  const crack = $('#crack');
  const tearing = frac > 0.015 && frac < 0.985;
  crack.style.opacity = tearing ? String(clamp(frac*3,0,1)*clamp((1-frac)*3,0,1)) : 0;
  if (tearing) crack.style.top = (frac*100) + '%';
  document.body.classList.toggle('tearing', tearing);
  S.heroScatter = base === 0 ? clamp(frac/0.4,0,1) : 0;
  const active = frac > 0.5 ? next : base;
  if (active !== S.section && S.screen === 'home'){
    S.section = active;
    document.body.dataset.section = active;
    $('#sectLabel').firstElementChild.textContent = SECT_META[active].label;
    $('#hint').textContent = SECT_META[active].hint;
    document.querySelectorAll('#sectionDots button').forEach(b => b.setAttribute('aria-current', String(+b.dataset.goto === active)));
    $('#announcer').textContent = SECT_META[active].say;
    if (active === 1) S.portfolioEnterT = performance.now();
    if (active === 2) S.socialEnterT = performance.now();
  }
}
function startSnap(targetFloat, dur=1350){
  S.snap = { from:S.float, to:targetFloat, t0:performance.now(), dur: RM ? 1 : dur };
  S.velocity = 0;
}
function gotoSection(n, dir=1){
  if (S.screen !== 'home') return;
  const pos = Math.floor(S.float + 0.5);              /* nearest section boundary */
  const cur = ((pos % 3) + 3) % 3;
  const delta = dir < 0
    ? -(((cur - n) % 3 + 3) % 3)                      /* travel backwards */
    : (((n - cur) % 3) + 3) % 3;                      /* travel forward (the journey loops) */
  if (delta === 0){ startSnap(pos, 700); return; }
  startSnap(pos + delta, 1500);
}
function stepJourney(now, dtMs){
  if (S.screen !== 'home' || !S.introDone) return;
  const step = dtMs/16.667;
  if (S.snap){
    const p = clamp((now - S.snap.t0)/S.snap.dur, 0, 1);
    S.float = lerp(S.snap.from, S.snap.to, easeInOut(p));
    if (p >= 1){ S.snap = null; S.float = ((S.float % 3) + 3) % 3; }
  } else {
    S.velocity *= Math.pow(0.94, step);
    S.float += S.velocity * step;
    if (Math.abs(S.velocity) < 0.00012 && performance.now() - S.lastWheel > 380){
      const near = Math.round(S.float);
      if (Math.abs(S.float - near) > 0.001) startSnap(near, 1250);
    }
  }
  S.float = ((S.float % 3) + 3) % 3;
  applyTransforms();
}

/* ============================ platform switching ============================ */
function setPlatform(id, dir=1){
  const idx = PLATFORMS.findIndex(p => p.id === id);
  if (idx < 0 || idx === S.platform) { renderSelector(); return; }
  S.platform = idx;
  setPlatformTarget(id, false);
  soc.rotOff += dir * 0.9;
  blip(id==='x' ? 880 : id==='medium' ? 440 : 620, 0.12, 0.05);
  renderSelector();
}
function cyclePlatform(dir){
  const n = (S.platform + dir + PLATFORMS.length) % PLATFORMS.length;
  setPlatform(PLATFORMS[n].id, dir);
}
function renderSelector(){
  const wrap = $('#selItems'); wrap.innerHTML = '';
  const order = [-1, 0, 1].map(o => PLATFORMS[(S.platform + o + PLATFORMS.length) % PLATFORMS.length]);
  order.forEach((p, i) => {
    if (i === 1){
      const a = document.createElement('a');
      a.className = 'sel-item current'; a.href = p.url; a.target = '_blank'; a.rel = 'noopener';
      a.setAttribute('aria-label', `Open Igloo on ${p.label} (external)`);
      a.innerHTML = `<span class="framed">${p.label}<span class="c tl"></span><span class="c tr"></span><span class="c bl"></span><span class="c br"></span></span><span class="sel-sub">OPEN ↗</span>`;
      wrap.appendChild(a);
    } else {
      const b = document.createElement('button');
      b.className = 'sel-item'; b.textContent = p.label;
      b.setAttribute('aria-label', `Show the ${p.label} sculpture`);
      b.onclick = () => setPlatform(p.id, i===0 ? -1 : 1);
      wrap.appendChild(b);
    }
  });
}

/* ============================ detail pages (06 / 07) ============================ */
function fillDetail(id){
  const p = PAGES[id];
  $('#dCode').textContent = p.code;
  $('#dName').textContent = p.name;
  const dg = $('#dGlyph'); dg.textContent = p.glyph; dg.style.display = p.glyph ? '' : 'none';
  $('#dSummary1').textContent = p.summary1;
  $('#dSummary2').textContent = p.summary2;
  $('#dStats').innerHTML = p.stats.map(([k,v]) => `<div><span>${k}</span><span>${v}</span></div>`).join('');
  $('#dDiscover').innerHTML = p.discover.map(([tag,handle,url]) =>
    `<li><a href="${url}" target="_blank" rel="noopener"><span>[${tag.replace(/[\[\]]/g,'')}]</span><span class="handle">${handle}</span><span class="arrow" aria-hidden="true">↗</span></a></li>`).join('');
  const visit = $('#dVisit'); visit.href = p.visit; $('#dVisitLabel').textContent = p.visitLabel;
  const other = PAGE_ORDER.find(x => x !== id), op = PAGES[other];
  $('#dNextName').textContent = op.name;
  $('#dNextCode').textContent = `NEXT — ${op.code}`;
  $('#dNext').onclick = () => { blip(520,.1,.05); fillDetail(other); S.detailId = other; const d=$('#detail'); d.scrollTop = 0; scrambleDetailHeads(); setHash('#/portfolio/'+op.route, true); };
}
function scrambleDetailHeads(){
  document.querySelectorAll('#detail [data-scramble]').forEach((el,i) => setTimeout(() => scrambleEl(el, 850), i*130));
}
let suppressHash = false;
function setHash(h, replace){
  suppressHash = true;
  if (replace) history.replaceState(null,'',h); else history.pushState(null,'',h);
  setTimeout(() => suppressHash = false, 60);
}
function openDetail(id, zoomFromBlock=true, pushHash=true){
  if (S.screen === 'detail' && S.detailId === id) return;
  const doOpen = () => {
    S.screen = 'detail'; S.detailId = id;
    fillDetail(id);
    const d = $('#detail'); d.hidden = false; d.scrollTop = 0;
    document.body.classList.add('detail-open');
    requestAnimationFrame(() => d.classList.add('show'));
    scrambleDetailHeads();
    $('#closeBtn').focus({ preventScroll:true });
    $('#announcer').textContent = `${PAGES[id].name} portfolio page. Summary, discover links, and visit link.`;
    blip(330, .16, .06);
  };
  if (zoomFromBlock && S.screen === 'home'){
    /* camera centres the block, then the picture sinks into the dark page */
    const idx = PAGE_ORDER.indexOf(id), b = port.blocks[idx];
    const layer = layers[1];
    if (b && W){
      layer.classList.add('zooming');
      layer.style.transformOrigin = `${b.cx}px ${b.cy}px`;
      layer.style.transform = 'scale(1.55)';
    }
    setTimeout(() => {
      doOpen();
      layer.classList.remove('zooming'); layer.style.transform = ''; layer.style.transformOrigin = '';
    }, RM ? 60 : 720);
  } else doOpen();
  if (pushHash) setHash('#/portfolio/' + PAGES[id].route);
}
function closeDetail(pushHash=true){
  const d = $('#detail');
  d.classList.remove('show');
  document.body.classList.remove('detail-open');
  S.screen = 'home'; S.detailId = null;
  setTimeout(() => { d.hidden = true; }, RM ? 30 : 450);
  if (pushHash) setHash('#/');
  blip(240, .14, .05);
  const back = S._lastHit; if (back) back.focus({ preventScroll:true });
}

/* ============================ manifesto (12) ============================ */
let lastFocus = null;
function openManifesto(pushHash=true){
  lastFocus = document.activeElement;
  const m = $('#manifesto'), scrim = $('#scrim');
  m.hidden = false; scrim.hidden = false;
  requestAnimationFrame(() => { m.classList.add('show'); scrim.classList.add('show'); });
  $('#manifestoClose').focus({ preventScroll:true });
  if (pushHash) setHash('#/manifesto');
  blip(440, .1, .05);
  document.querySelectorAll('#manifesto p, #manifesto h2').forEach((el,i) => setTimeout(() => scrambleEl(el, 700), i*60));
}
function closeManifesto(pushHash=true){
  const m = $('#manifesto'), scrim = $('#scrim');
  m.classList.remove('show'); scrim.classList.remove('show');
  setTimeout(() => { m.hidden = true; scrim.hidden = true; }, RM ? 30 : 500);
  if (pushHash) setHash('#/');
  if (lastFocus) lastFocus.focus({ preventScroll:true });
}

/* ============================ screen index drawer ============================ */
function buildScreenList(){
  const ol = $('#screenList'); ol.innerHTML = '';
  SCREENS.forEach((s,i) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.innerHTML = `<span class="no"></span><span class="t">${s.t}<small>${s.s}</small></span><span class="go" aria-hidden="true">GO →</span>`;
    b.onclick = () => s.go();
    li.appendChild(b); ol.appendChild(li);
  });
  $('#screenCount').textContent = SCREENS.length;
}
function openIndex(){
  lastFocus = document.activeElement;
  const d = $('#indexDrawer'), scrim = $('#scrim');
  d.hidden = false; scrim.hidden = false;
  requestAnimationFrame(() => { d.classList.add('show'); scrim.classList.add('show'); });
  $('#indexClose').focus({ preventScroll:true });
  blip(560,.08,.04);
}
function closeIndex(){
  const d = $('#indexDrawer'), scrim = $('#scrim');
  if (d.hidden) return;
  d.classList.remove('show'); scrim.classList.remove('show');
  setTimeout(() => { if(!document.querySelector('#manifesto.show')) { d.hidden = true; if (!$('#manifesto').classList.contains('show')) scrim.hidden = true; } }, RM ? 30 : 450);
  if (lastFocus) lastFocus.focus({ preventScroll:true });
}

/* ============================ intro / loader (01 / 02) ============================ */
function finishIntro(){
  if (S.introDone) return;
  S.introP = 1; S.introDone = true;
  document.body.classList.remove('intro-playing');
  document.body.classList.add('ready');
  applyTransforms();
}
function replayIntro(fullLoad){
  closeIndex();
  if (S.screen === 'detail') closeDetail(false);
  S.float = 0; S.section = 0; S.velocity = 0; S.snap = null;
  document.body.dataset.section = '0';
  setHash('#/');
  if (fullLoad){
    const l = $('#loader'); l.classList.remove('done');
    document.body.classList.remove('ready'); document.body.classList.remove('intro-playing');
    S.introDone = false; S.introP = 0;
    runLoader(() => startIntro());
  } else {
    document.body.classList.remove('ready');
    S.introDone = false; S.introP = 0;
    startIntro();
  }
}
function startIntro(){
  if (RM){ finishIntro(); return; }
  S.introStart = performance.now();
  document.body.classList.add('intro-playing');
}
function runLoader(done){
  const pct = $('#loadPct'), bar = $('#loadBar');
  let v = 0;
  const stepMs = RM ? 30 : 95;
  const iv = setInterval(() => {
    v = clamp(v + 3 + Math.random()*9, 0, 100);
    pct.textContent = Math.round(v) + '%'; bar.style.width = v + '%';
    if (v >= 100){ clearInterval(iv); setTimeout(() => { $('#loader').classList.add('done'); done(); }, RM?20:220); }
  }, stepMs);
}

/* ============================ events ============================ */
function stagePos(e){
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
stage.addEventListener('pointermove', e => {
  const p = stagePos(e);
  const dx = p.x - S.mouse.tx, dy = p.y - S.mouse.ty;
  S.mouse.speed = lerp(S.mouse.speed, Math.hypot(dx,dy), 0.4);
  S.mouse.tx = p.x; S.mouse.ty = p.y;
});
stage.addEventListener('wheel', e => {
  firstGesture();
  if (S.screen !== 'home') return;               /* detail scrolls itself */
  e.preventDefault();
  if (!S.introDone){ finishIntro(); return; }
  S.snap = null;
  S.velocity = clamp(S.velocity + e.deltaY * 0.000016, -0.045, 0.045);
  S.lastWheel = performance.now();
}, { passive:false });

stage.addEventListener('pointerdown', e => {
  firstGesture();
  if (S.screen !== 'home') return;
  if (!S.introDone){ finishIntro(); return; }
  S._downX = e.clientX; S._downY = e.clientY;
});
stage.addEventListener('pointerup', e => {
  if (S.screen !== 'home' || !S.introDone) return;
  const dx = e.clientX - (S._downX||e.clientX), dy = e.clientY - (S._downY||e.clientY);
  if (Math.hypot(dx,dy) > 42){                    /* swipe */
    if (Math.abs(dx) > Math.abs(dy) && S.section === 2) cyclePlatform(dx < 0 ? 1 : -1);
    else if (dy < 0) startSnap(Math.floor(S.float)+1, 1250);
    else if (dy > 0) startSnap(Math.ceil(S.float)-1, 1250);
    return;
  }
  if (S.section === 2){                            /* tap left/right half, like the original */
    const p = stagePos(e);
    if (document.body.dataset.section === '2') cyclePlatform(p.x > W/2 ? 1 : -1);
  }
});
addEventListener('keydown', e => {
  firstGesture();
  const tag = (e.target.tagName||'').toLowerCase();
  if (tag === 'input' || tag === 'textarea') return;
  if (e.key === 'Escape'){
    if (!$('#indexDrawer').hidden && $('#indexDrawer').classList.contains('show')) closeIndex();
    else if (!$('#manifesto').hidden) closeManifesto();
    else if (S.screen === 'detail') closeDetail();
    return;
  }
  if (!S.introDone){ finishIntro(); return; }
  if (S.screen === 'detail') return;
  if (e.key === 'ArrowDown' || e.key === 'PageDown'){ e.preventDefault(); startSnap(Math.floor(S.float)+1, 1250); }
  else if (e.key === 'ArrowUp'){ e.preventDefault(); startSnap(Math.ceil(S.float)-1, 1250); }
  else if (e.key === 'ArrowRight'){
    if (S.section === 2) cyclePlatform(1);
    else if (S.section === 1) S.hoverBlock = 1;
  } else if (e.key === 'ArrowLeft'){
    if (S.section === 2) cyclePlatform(-1);
    else if (S.section === 1) S.hoverBlock = 0;
  } else if (['1','2','3'].includes(e.key)) gotoSection(+e.key - 1, 1);
  else if (e.key.toLowerCase() === 'm') setSound(!S.sound);
  else if (e.key === 'Enter' && S.section === 1 && S.hoverBlock >= 0) openDetail(PAGE_ORDER[S.hoverBlock]);
});
addEventListener('pointerup', () => { S.mouse.speed = 0; });

/* block hover (canvas proximity drives the hit buttons' glow + cursor) */
stage.addEventListener('pointermove', e => {
  if (S.section !== 1 || S.screen !== 'home'){ S.hoverBlock = -1; stage.style.cursor = ''; return; }
  const p = stagePos(e); let hov = -1, best = 1e9;
  port.blocks.forEach((b,i) => {
    const d = Math.hypot(p.x-b.cx, p.y-b.cy);
    if (d < best){ best = d; hov = i; }
  });
  S.hoverBlock = (best < Math.max(port.blocks[0]?.w||0, 120)*0.62) ? hov : -1;
  stage.style.cursor = S.hoverBlock >= 0 ? 'pointer' : '';
});
$('#hitPudgy').addEventListener('click', e => { S._lastHit = e.currentTarget; firstGesture(); openDetail('pudgy'); });
$('#hitOverpass').addEventListener('click', e => { S._lastHit = e.currentTarget; firstGesture(); openDetail('overpass'); });
$('#hitPudgy').addEventListener('mouseenter', () => S.hoverBlock = 0);
$('#hitOverpass').addEventListener('mouseenter', () => S.hoverBlock = 1);
$('#hitPudgy').addEventListener('mouseleave', () => { if (S.hoverBlock===0) S.hoverBlock = -1; });
$('#hitOverpass').addEventListener('mouseleave', () => { if (S.hoverBlock===1) S.hoverBlock = -1; });

$('#closeBtn').addEventListener('click', () => closeDetail());
$('#logoHome').addEventListener('click', e => {
  if (S.screen === 'detail'){ e.preventDefault(); closeDetail(); return; }
  e.preventDefault(); gotoSection(0, -1);
});
$('#manifestoBtn').addEventListener('click', () => { firstGesture(); openManifesto(); });
$('#manifestoClose').addEventListener('click', () => closeManifesto());
$('#soundBtn').addEventListener('click', e => { e.stopPropagation(); S.audioStarted = true; setSound(!S.sound); });
$('#indexBtn').addEventListener('click', openIndex);
$('#indexClose').addEventListener('click', closeIndex);
$('#scrim').addEventListener('click', () => { closeIndex(); if (!$('#manifesto').hidden) closeManifesto(false); });
$('#selPrev').addEventListener('click', () => cyclePlatform(-1));
$('#selNext').addEventListener('click', () => cyclePlatform(1));
document.querySelectorAll('#sectionDots button').forEach(b => b.addEventListener('click', () => gotoSection(+b.dataset.goto, 1)));
$('#tglSound').addEventListener('click', () => { S.audioStarted = true; setSound(!S.sound); });
$('#tglDevice').addEventListener('click', () => {
  const on = document.body.classList.toggle('phone');
  $('#tglDeviceVal').textContent = on ? 'PHONE 400×830' : 'DESKTOP';
  setTimeout(() => { fitCanvases(); buildPortfolio(); }, 650);
});
$('#tglReplay').addEventListener('click', () => replayIntro(true));

/* routing: deep links land straight on the page, skipping the intro (original behaviour) */
function routeFromHash(){
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('portfolio/')){
    const slug = h.slice('portfolio/'.length);
    const id = PAGE_ORDER.find(x => PAGES[x].route === slug);
    if (id) return { type:'detail', id };
  }
  if (h === 'manifesto') return { type:'manifesto' };
  return { type:'home' };
}
addEventListener('hashchange', () => {
  if (suppressHash) return;
  const r = routeFromHash();
  if (r.type === 'detail' && S.detailId !== r.id){
    if (S.screen === 'detail') { fillDetail(r.id); S.detailId = r.id; scrambleDetailHeads(); $('#detail').scrollTop = 0; }
    else openDetail(r.id, false, false);
  } else if (r.type === 'manifesto' && $('#manifesto').hidden) openManifesto(false);
  else if (r.type === 'home'){
    if (S.screen === 'detail') closeDetail(false);
    if (!$('#manifesto').hidden) closeManifesto(false);
  }
});

/* ============================ main loop ============================ */
let lastT = performance.now();
function loop(now){
  requestAnimationFrame(loop);
  const dt = Math.min(now - lastT, 50); lastT = now;
  S.mouse.x = lerp(S.mouse.x, S.mouse.tx, 0.35);
  S.mouse.y = lerp(S.mouse.y, S.mouse.ty, 0.35);
  S.mouse.speed *= 0.9;
  S.follow.x = lerp(S.follow.x, S.mouse.x, 0.07);
  S.follow.y = lerp(S.follow.y, S.mouse.y, 0.07);
  if (!S.introDone && S.introStart){
    S.introP = clamp((now - S.introStart)/(RM?1:5200), 0, 1);
    if (S.introP > 0.72 && !document.body.classList.contains('ready')) document.body.classList.add('ready');
    if (S.introP >= 1){ S.introDone = true; document.body.classList.remove('intro-playing'); document.body.classList.add('ready'); }
  }
  stepJourney(now, dt);
  if (S.screen === 'home'){
    const { base, next, frac } = visiblePair(S.float);
    if (base === 0 || next === 0) drawHero(now);
    if (base === 1 || next === 1) drawPortfolio(now);
    if (base === 2 || next === 2) drawSocial(now);
  } else {
    drawPortfolio(now); drawHero(now); /* keep the dimmed world alive behind the page */
  }
}

/* ============================ boot ============================ */
fitCanvases(); buildPortfolio(); initSocial(); renderSelector(); buildScreenList();
applyTransforms();
requestAnimationFrame(loop);
const bootRoute = routeFromHash();
if (bootRoute.type === 'detail'){
  S.introP = 1; S.introDone = true;
  $('#loader').classList.add('done');
  document.body.classList.add('ready');
  openDetail(bootRoute.id, false);
} else if (bootRoute.type === 'manifesto'){
  runLoader(() => { finishIntro(); openManifesto(); });
} else {
  runLoader(() => { $('#loader').classList.add('done'); startIntro(); });
  $('#loader').classList.remove('done');
}
})();
