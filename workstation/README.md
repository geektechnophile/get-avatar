# WORKSTATION 00 — Magical Retro Web Terminal

A separate, self-contained folder: a **Python stdlib-only web page** (no pip
installs, no npm) that gives you a browser terminal for this repo — run
commands like `git pull`, `nvidia-smi`, the 200-step overfit, or full
training, watch output stream live, and stop jobs from the page.

Style: Disney-castle night golds × retro arcade CRT (chunky bezel, screws,
scanlines, phosphor screen, hard-shadow arcade buttons) with a big golden
**0** badge.

## Run it

On your own WSL machine (conda env `garment` activated if you use torch):

```bash
cd ~/ai-space/workstation
python3 workstation/server.py            # http://0.0.0.0:8765
# private localhost only instead:
WORKSTATION_HOST=127.0.0.1 python3 workstation/server.py
```

Then open the printed URL in your browser. In Arena Agent Mode the same
server is exposed through the live-preview URL automatically.

| Env var | Default | Meaning |
|---|---|---|
| `WORKSTATION_HOST` | `0.0.0.0` | bind address (`127.0.0.1` = your machine only) |
| `WORKSTATION_PORT` | `8765` | port |

## What's on the page

1. **Live stats strip — on top of the terminal** (point 4): a ticking
   session timer (HH:MM:SS, plus server uptime), CPU %, GPU util + VRAM +
   temperature/power (via `nvidia-smi`; shows `N/A` where no GPU exists),
   RAM % and disk %. Refreshes every second.
2. **Terminal** (point 2): type any command, `Enter` runs it in fresh
   `bash -lc` inside the selected CWD (repo root / `Sewformer/` / `tools/` /
   `workstation/` — clamped inside this repo). Output streams live while the
   job runs, including multi-hour training; **STOP** or `Ctrl+C` kills the
   job's process group. `↑`/`↓` recall history, `Ctrl+L` clears; built-ins:
   `clear`, `help`. **Paste a multi-line block** (e.g. `git pull` + overfit
   lines): backslash-continuations are joined and lines run sequentially,
   queued behind any running job — a single-line input would otherwise
   collapse newlines and mangle the command. Standalone `cd …` lines move
   the terminal CWD selector (relative to the current CWD; `~/…` paths
   inside this repo resolve against the repo root). The **↵ ENTER badge is
   a real button**, and pressing Enter with focus anywhere on the page
   (e.g. after clicking COPY LOGS, where focus would otherwise sit on that
   button) refocuses the input and runs the typed command.
3. **Quick-fire chips**: `nvidia-smi`, system snapshot, `git pull`,
   synthetic GPU smoke, the full 200-step real overfit command with
   `/mnt/d/hf-dataset/...` paths prefilled, and **📋 COPY LOGS** (right
   after OVERFIT 200) which copies the entire terminal transcript —
   including lines still typing in the queue — to the clipboard.
4. **Retro typewriter printing at human speed**: every output line reveals
   character-by-character with a blinking phosphor cursor. Default is
   **HUMAN (~12 chars/s**, a brisk typist); the **⌨ TYPE** button in the
   terminal top bar cycles HUMAN → RETRO (45 cps) → FAST (180 cps) →
   OFF (instant). Banner/echo/status lines keep a 90 cps floor so they
   never block output for minutes, and speed auto-scales with backlog
   (lag-capped catch-up) so heavy training logs never fall far behind.
5. **Completion alerts**: when a job finishes, a Transformers-style sound
   (servo sweep + metallic locking clunks + deep thunk, with a deep robotic
   voice saying *"Look at me."*) plays, the tab title flashes
   `✓ DONE`/`⚠ FAILED` and the favicon swaps to ✅/❌ until you focus the
   tab — plus a gold/red CRT glow pulse, and a browser Notification if the
   tab is hidden. The 🔔 ALERTS button mutes the sound (visual flash stays).

## API

| Route | Purpose |
|---|---|
| `GET /api/stats` | timer uptime, CPU %, load, RAM, disk, GPU (util/VRAM/temp/power) |
| `GET /api/health` | liveness + uptime |
| `POST /api/jobs` `{command, cwd}` | start job → `{job_id}` |
| `GET /api/jobs/<id>?since=N` | `{lines[], cursor, done, exit_code, elapsed_s}` (poll/stream) |
| `POST /api/jobs/<id>/stop` | SIGTERM (then SIGKILL after 3 s) the process group |

## Safety notes

- This terminal executes arbitrary commands **with your user permissions** —
  it is a trusted-local tool. Do not expose it to untrusted networks; prefer
  `WORKSTATION_HOST=127.0.0.1` on your own machine.
- Server-side denylist blocks a few catastrophic forms (`sudo`, `rm -rf /`,
  `mkfs`, `dd if=`, fork bombs, shutdown/reboot).
- ANSI colour codes in command output are stripped for a clean phosphor look.
- Each command starts a fresh shell (no persistent venv state between
  commands; `cd …` lines are tracked by the terminal CWD selector as above):
  prefix with e.g. `source ~/miniconda3/etc/profile.d/conda.sh && conda activate garment && ...`
  or use the env binary directly (`~/miniconda3/envs/garment/bin/python3 ...`).

## Files

```
workstation/
├── server.py            # stdlib HTTP server: jobs + stats + static files
├── static/
│   ├── index.html       # page layout (hero, stats strip, CRT terminal)
│   ├── style.css        # Disney × retro CSS (castle night + CRT arcade)
│   └── app.js           # live stats polling, job streaming, terminal UX
└── README.md            # this file
```
