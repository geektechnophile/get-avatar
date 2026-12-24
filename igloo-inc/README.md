# Igloo Inc — every UX screen, rebuilt

A faithful, dependency-free recreation of [igloo.inc](https://www.igloo.inc/)
(Awwwards Site of the Year 2024, by abeto × Bureaux) in vanilla HTML/CSS/JS +
Canvas 2D. No build step, no assets to download — the 3D/WebGL original is
rebuilt with layered 2D scenes that keep the same journey, motion language
and instrument-style UI.

```bash
# serve this folder (or the repo root and open /igloo-inc/)
python3 -m http.server 4173 --directory igloo-inc
# or the bundled server (same thing, plus it redirects mistaken
# absolute-path URLs like /home/user/get-avatar/igloo-inc to /):
python3 igloo-inc/server.py
# → http://localhost:4173
```

Open the page and click **SCREENS** (bottom-right) to jump to any screen below,
toggle the phone preview, or replay the intro.

## Screen inventory — original → recreation

| # | Screen (original) | Where | Behaviour reproduced |
|---|---|---|---|
| 01 | Loading screen | boot | blue-grey field `#A0A5B1`, tiny centred progress mark |
| 02 | Intro animation (~6.5 s) | boot | wireframe mesh outlines the igloo → dome of light → particles converge into blocks → surface detail + mountains spread; chrome fades in; click/scroll/key skips |
| 03 | §01 Igloo hero | scroll 0 | snowy mountains, ripple ground, snowfall; upper ice blocks lift/spread/glow near the cursor with numbered callouts, trail the pointer and settle; blocks scatter on scroll (0–40%); doorway arch |
| 04 | Section transition | between §01→§02→§03→§01 | diagonal ice-crack sheet wipes bottom-up with a rainbow fringe; UI text tears with RGB-split chromatic aberration; camera glides on wheel momentum and snaps to the nearest section (~slow-fast-slow ease); journey **loops** past the end back to the igloo |
| 05 | §02 Portfolio ice field | scroll 1 | fog, drifting translucent data-text; two distinct faceted ice blocks (Pudgy `PORTFOLIO_CO_01`, Overpass `PORTFOLIO_CO_02`) with logos frozen inside, crystal streaks, slow bob/rotate; leader-line labels (`TEMP`, `D <date>`, `CLICK TO EXPLORE`) scramble → resolve |
| 06 | Pudgy Penguins page | `/portfolio/pudgy-penguins` (hash `#/portfolio/pudgy-penguins`) | camera centres the block → sinks into dark blue-black page; dim block behind; `////// Summary`, stats table, `/// Discover` `[X]/[IG]/[TT] ↗`, `/// Visit`, bracket-corner `CLOSE`, next-company card; deep links skip the intro |
| 07 | Overpass page | `/portfolio/overpass` (hash `#/portfolio/overpass`) | same system, OverpassIP copy/links, `IP` glyph in the ice |
| 08 | §03 Ring arrival | scroll 2 | curved ice pieces fly together into a glowing ring; camera passes through its centre to the platform |
| 09 | Social · LinkedIn | platform 1 (default) | 2,500-particle penguin sculpture heaped on a round platform, slowly rotating; opening frame = LinkedIn, neighbours dimmed in brackets |
| 10 | Social · X / Twitter | platform → | particle `X`; switch = noise burst → gather + platform slides and settles (3 s) |
| 11 | Social · Medium | platform ← | particle `M` (serif); lower half etc. stirred by cursor → fastest particles glow white, settle when the cursor stops |
| 12 | Manifesto overlay | top-right `////// Manifesto` | frosted dark panel, mission copy, meta table, bracket close, Esc |

### Global states (also part of the original UX)

- **Sound: Off → On** — bottom-left. Starts off; the first click/tap/key turns
  the synthesised wind + pad + room tone on (WebAudio, no audio files).
  Stirring particles raises a noise layer with cursor speed; UI bleeps on
  open/close/switch. `M` toggles too.
- **Controls** — wheel (momentum + snap), ↑/↓ sections, ←/→ platforms
  (or block focus in §02), `1/2/3` jump sections, Enter opens the focused
  block, Esc closes overlays, swipe/tap-halves on touch.
- **Phone portrait** — all three scenes reframe for a tall screen (drawer →
  *Device preview* shows this in a phone frame on desktop).
- **Reduced motion** — `prefers-reduced-motion` shortens the intro, wipes and
  scrambles (deliberate improvement over the original, which ignores it).

## Deliberate differences from the original

- The original draws **everything, including text, in WebGL** inside a closed
  shadow root (screen readers read only the title). This rebuild renders the
  scenes on canvas but keeps real, focusable DOM text/buttons, aria-live
  section announcements and visible focus — same look, usable document.
- Routes use hashes (`#/portfolio/pudgy-penguins`) so deep links work on any
  static host; `portfolio/pudgy-penguins/index.html` and
  `portfolio/overpass/index.html` shims forward the real paths when served
  from this folder.
- 150,000 GPU particles → 2,500 CPU particles sampled from procedural shapes;
  WebGL transmission ice → faceted gradient blocks with frozen glyphs.
- Portfolio/manifesto copy is rewritten from Igloo's public announcements
  (mission, Pudgy Penguins 8,888 / Walmart & Target, OverpassIP licensing).

## Files

| File | Holds |
|---|---|
| `index.html` | loader, chrome, three scene layers, detail/manifesto/drawer shells |
| `styles.css` | palette `#A0A5B1/#B6BAC5/#383E4E`, bracket-corner UI, crack wipe, overlays |
| `app.js` | journey physics, intro timeline, three canvas scenes, particle morphing, WebAudio synth, routing, screen index |
| `portfolio/*/index.html` | deep-link shims for the two company pages |
