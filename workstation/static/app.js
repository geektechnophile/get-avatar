/* WORKSTATION 00 terminal client: live stats + streaming jobs + history. */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var outputEl = $("output");
  var inputEl = $("cmd-input");
  var cwdSelect = $("cwd-select");
  var promptEl = $("prompt-label");
  var stopBtn = $("btn-stop");
  var clearBtn = $("btn-clear");
  var jobStatusEl = $("job-status");
  var jobTimerEl = $("job-timer");

  var sessionStart = Date.now();
  var currentJob = null;      // {id, cursor, startedAt, timer}
  var history = [];
  var historyIdx = -1;
  var promptPrefix = "user@workstation:~$";
  var commandQueue = [];     // pasted/queued lines run sequentially
  var repoRoot = "";         // filled from /api/stats (for cd resolution)
  var audioCtx = null;
  var soundEnabled = true;
  var notifyTimer = null;
  var origTitle = document.title;

  /* ---------------- helpers ---------------- */
  function fmtHMS(totalSeconds) {
    totalSeconds = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(totalSeconds / 3600);
    var m = Math.floor((totalSeconds % 3600) / 60);
    var s = totalSeconds % 60;
    function p(n) { return String(n).padStart(2, "0"); }
    return p(h) + ":" + p(m) + ":" + p(s);
  }

  function nearBottom() {
    return outputEl.scrollHeight - outputEl.scrollTop - outputEl.clientHeight < 90;
  }

  /* ---- retro typewriter engine: lines reveal char-by-char with a
     blinking phosphor cursor; speed auto-scales with backlog so heavy
     logs (training) never fall minutes behind the real output ---- */
  var typeQueue = [];
  var typingItem = null;
  var pendingChars = 0;
  /* HUMAN ~12 chars/s (a brisk typist; classic typewriters are slower
     still, but logs must stay readable — click TYPE to cycle modes).
     lag = max acceptable display lag in seconds before catch-up speed
     takes over, so long training logs never fall minutes behind. */
  var TYPE_MODES = [
    { name: "HUMAN", cps: 12, lag: 30 },
    { name: "RETRO", cps: 45, lag: 10 },
    { name: "FAST", cps: 180, lag: 4 },
    { name: "OFF", cps: 0, lag: 0 }
  ];
  var typeModeIdx = 0;
  var typeCredit = 0; // fractional char budget (12 cps must not round to 50 cps/tick)

  function appendLine(text, cls) {
    text = String(text);
    typeQueue.push({ text: text, cls: cls || "" });
    pendingChars += text.length + 1;
    if (typeQueue.length > 600) flushTypeQueue(); // safety valve
  }

  function trimDom() {
    while (outputEl.children.length > 4000) outputEl.removeChild(outputEl.firstChild);
  }

  function makeLineDiv(text, cls) {
    var div = document.createElement("div");
    div.className = "line" + (cls ? " " + cls : "");
    div.textContent = text;
    outputEl.appendChild(div);
    return div;
  }

  function finishTypingItem(item) {
    item.div.textContent = item.text; // drops the cursor span
    pendingChars -= item.text.length + 1;
    trimDom();
  }

  function flushTypeQueue() {
    if (typingItem) { var it = typingItem; typingItem = null; finishTypingItem(it); }
    while (typeQueue.length) {
      var q = typeQueue.shift();
      makeLineDiv(q.text, q.cls);
      pendingChars -= q.text.length + 1;
    }
    trimDom();
  }

  function clearTerminal() {
    typeQueue.length = 0;
    typingItem = null;
    pendingChars = 0;
    outputEl.innerHTML = "";
  }

  function startTypingItem(next) {
    var div = document.createElement("div");
    div.className = "line" + (next.cls ? " " + next.cls : "");
    var cursor = document.createElement("span");
    cursor.className = "tw-cursor";
    cursor.textContent = "▌";
    div.textContent = "";
    div.appendChild(cursor);
    outputEl.appendChild(div);
    // banner/echo/status lines keep a lively floor so they never block
    // real output for minutes at HUMAN speed
    var minCps = next.cls ? 90 : 0;
    return { text: next.text, cls: next.cls, div: div, cursor: cursor, pos: 0, minCps: minCps };
  }

  function typeTick() {
    if (!typingItem && !typeQueue.length) return;
    var stick = nearBottom();
    var mode = TYPE_MODES[typeModeIdx];
    var cps;
    if (mode.cps === 0 || pendingChars > 20000) {
      cps = 25000; // OFF, or huge backlog: flush at max speed
    } else {
      cps = Math.max(mode.cps, pendingChars / mode.lag,
                     typingItem ? typingItem.minCps : 0);
      if (pendingChars > 6000) cps = Math.max(cps, 2500);
    }
    typeCredit += cps * 0.02; // ~20ms ticks, fractional accumulation
    var budget = Math.floor(typeCredit);
    typeCredit -= budget;
    if (budget <= 0) return;
    while (budget > 0) {
      if (!typingItem) {
        if (!typeQueue.length) break;
        typingItem = startTypingItem(typeQueue.shift());
      }
      var remain = typingItem.text.length - typingItem.pos;
      var step = Math.min(budget, remain);
      typingItem.pos += step;
      budget -= step;
      typingItem.div.textContent = typingItem.text.slice(0, typingItem.pos);
      typingItem.div.appendChild(typingItem.cursor);
      if (typingItem.pos >= typingItem.text.length) {
        var finished = typingItem;
        typingItem = null;
        finishTypingItem(finished);
      } else if (step === 0) {
        break;
      }
    }
    if (stick) outputEl.scrollTop = outputEl.scrollHeight;
  }
  setInterval(typeTick, 20);

  function cycleTypeSpeed() {
    typeModeIdx = (typeModeIdx + 1) % TYPE_MODES.length;
    var m = TYPE_MODES[typeModeIdx];
    var btn = $("btn-type-speed");
    if (btn) btn.textContent = "⌨ TYPE: " + m.name;
    appendLine("[typewriter speed: " + m.name +
               (m.cps ? " · " + m.cps + " chars/s" : " · instant") + "]", "sys");
    inputEl.focus();
  }

  /* ---- COPY LOGS: full transcript incl. not-yet-typed queued lines ---- */
  function collectLogs() {
    var parts = [];
    for (var i = 0; i < outputEl.children.length; i++) {
      parts.push(outputEl.children[i].textContent.replace(/▌$/, ""));
    }
    if (typingItem && parts.length) parts[parts.length - 1] = typingItem.text;
    typeQueue.forEach(function (it) { parts.push(it.text); });
    return parts.join("\n");
  }

  function copyLogs() {
    inputEl.focus();
    var text = collectLogs();
    var btn = $("btn-copy-logs");
    if (!text.trim()) {
      appendLine("[copy] terminal is empty — nothing to copy yet", "sys");
      return;
    }
    function done() {
      appendLine("[copied " + text.split("\n").length + " lines · " + text.length + " chars to clipboard]", "sys");
      if (btn) {
        var old = btn.innerHTML;
        btn.textContent = "✓ COPIED!";
        setTimeout(function () { btn.innerHTML = old; }, 1400);
      }
    }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
      document.body.removeChild(ta);
      if (ok) done();
      else appendLine("[copy] clipboard blocked by browser — select the text manually", "err");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
  }

  function setRunning(running) {
    stopBtn.disabled = !running;
    if (running) {
      jobStatusEl.textContent = "● RUNNING";
      jobStatusEl.classList.add("running");
    } else {
      jobStatusEl.textContent = "● idle";
      jobStatusEl.classList.remove("running");
      jobTimerEl.textContent = "";
    }
  }

  /* ---------------- live timer + stats (top strip) ---------------- */
  function tickTimer() {
    $("session-timer").textContent = fmtHMS((Date.now() - sessionStart) / 1000);
  }

  function setBar(barId, pct) {
    var bar = $(barId);
    if (pct === null || pct === undefined || isNaN(pct)) { bar.style.width = "0%"; bar.classList.remove("hot"); return; }
    bar.style.width = Math.min(100, Math.max(0, pct)) + "%";
    bar.classList.toggle("hot", pct >= 88);
  }

  var statsBusy = false;
  function refreshStats() {
    if (statsBusy) return;
    statsBusy = true;
    fetch("/api/stats", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (s) {
        promptPrefix = s.user + "@" + s.hostname + ":~$";
        if (s.repo_root) repoRoot = s.repo_root;
        promptEl.textContent = promptPrefix;
        $("foot-host").textContent = s.user + "@" + s.hostname;
        $("foot-time").textContent = s.server_time || "--";
        $("server-clock").textContent =
          "session · server up " + fmtHMS(s.server_uptime_s || 0);

        $("cpu-val").textContent = s.cpu_percent === null ? "--%" : s.cpu_percent.toFixed(0) + "%";
        setBar("cpu-bar", s.cpu_percent);
        $("cpu-sub").textContent = s.load_avg
          ? "load " + s.load_avg.map(function (v) { return v.toFixed(2); }).join(" · ")
          : "load --";

        var gpu = s.gpu;
        if (gpu) {
          $("gpu-val").textContent = gpu.util_percent.toFixed(0) + "%";
          setBar("gpu-bar", gpu.util_percent);
          var memPct = gpu.mem_percent !== undefined ? gpu.mem_percent.toFixed(0) : "--";
          var bits = ["VRAM " + Math.round(gpu.mem_used_mb) + " / " + Math.round(gpu.mem_total_mb) + " MB (" + memPct + "%)"];
          if (gpu.temp_c !== null && gpu.temp_c !== undefined) bits.push(gpu.temp_c.toFixed(0) + "°C");
          if (gpu.power_w) bits.push(gpu.power_w.toFixed(0) + " W");
          $("gpu-sub").textContent = bits.join(" · ");
          $("gpu-sub").title = gpu.name || "";
        } else {
          $("gpu-val").textContent = "N/A";
          setBar("gpu-bar", 0);
          $("gpu-sub").textContent = "no nvidia-smi here (runs on your 4070)";
        }

        if (s.ram && s.ram.percent !== null) {
          $("ram-val").textContent = s.ram.percent.toFixed(0) + "%";
          setBar("ram-bar", s.ram.percent);
          $("ram-sub").textContent =
            Math.round(s.ram.used_mb / 1024) + " / " + Math.round(s.ram.total_mb / 1024) + " GB" +
            (s.disk && s.disk.percent !== null ? " · disk " + s.disk.percent.toFixed(0) + "%" : "");
        } else {
          $("ram-val").textContent = "--%";
          setBar("ram-bar", 0);
        }
      })
      .catch(function () { /* server momentarily unreachable; retry next tick */ })
      .then(function () { statsBusy = false; });
  }

  /* ---- completion alerts: Transformers-style sound + tab flash ---- */
  function ensureAudio() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended") audioCtx.resume();
      return audioCtx;
    } catch (e) { return null; }
  }

  function requestNotifyPermission() {
    try {
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission();
      }
    } catch (e) { /* notifications unsupported/blocked: tab flash still works */ }
  }

  function metallicHit(ctx, t, freq, vol) {
    var osc = ctx.createOscillator();
    var g = ctx.createGain();
    var f = ctx.createBiquadFilter();
    osc.type = "square";
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.4), t + 0.12);
    f.type = "bandpass";
    f.frequency.value = freq * 2;
    f.Q.value = 6;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(f); f.connect(g); g.connect(ctx.destination);
    osc.start(t); osc.stop(t + 0.18);
  }

  function playTransformSound() {
    var ctx = ensureAudio();
    if (!ctx) return;
    var t0 = ctx.currentTime + 0.02;
    // servo sweep up (parts moving into place)
    var sweep = ctx.createOscillator();
    var sg = ctx.createGain();
    var sf = ctx.createBiquadFilter();
    sweep.type = "sawtooth";
    sweep.frequency.setValueAtTime(110, t0);
    sweep.frequency.exponentialRampToValueAtTime(880, t0 + 0.45);
    sf.type = "bandpass"; sf.frequency.value = 1200; sf.Q.value = 2;
    sg.gain.setValueAtTime(0.0001, t0);
    sg.gain.exponentialRampToValueAtTime(0.06, t0 + 0.08);
    sg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.5);
    sweep.connect(sf); sf.connect(sg); sg.connect(ctx.destination);
    sweep.start(t0); sweep.stop(t0 + 0.55);
    // metallic clunks locking in, descending
    metallicHit(ctx, t0 + 0.05, 1400, 0.18);
    metallicHit(ctx, t0 + 0.18, 950, 0.20);
    metallicHit(ctx, t0 + 0.32, 620, 0.22);
    metallicHit(ctx, t0 + 0.48, 340, 0.25);
    // deep locking thunk
    var th = ctx.createOscillator();
    var tg = ctx.createGain();
    th.type = "sine";
    th.frequency.setValueAtTime(110, t0 + 0.55);
    th.frequency.exponentialRampToValueAtTime(42, t0 + 0.8);
    tg.gain.setValueAtTime(0.0001, t0 + 0.55);
    tg.gain.exponentialRampToValueAtTime(0.35, t0 + 0.6);
    tg.gain.exponentialRampToValueAtTime(0.001, t0 + 0.95);
    th.connect(tg); tg.connect(ctx.destination);
    th.start(t0 + 0.55); th.stop(t0 + 1.0);
    // deep robotic voice: "Look at me."
    try {
      var u = new SpeechSynthesisUtterance("Look at me");
      u.rate = 0.82; u.pitch = 0.35; u.volume = 1;
      var vs = window.speechSynthesis.getVoices();
      var v = null;
      for (var i = 0; i < vs.length; i++) {
        if (/^en[-_]/i.test(vs[i].lang) && /male|david|daniel|alex|george|brian/i.test(vs[i].name)) { v = vs[i]; break; }
      }
      if (!v) { for (var j = 0; j < vs.length; j++) { if (/^en[-_]/i.test(vs[j].lang)) { v = vs[j]; break; } } }
      if (v) u.voice = v;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch (e) { /* speechSynthesis unavailable: clunks still play */ }
  }

  function setFavicon(content, isDefault) {
    try {
      var svg = isDefault
        ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="20" fill="#121030"/><text x="50" y="74" font-size="74" font-family="Arial Black,Arial" font-weight="900" text-anchor="middle" fill="#ffd34d">0</text></svg>'
        : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text y="0.9em" font-size="90">' + content + '</text></svg>';
      var link = document.querySelector('link[rel="icon"]');
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        link.type = "image/svg+xml";
        document.head.appendChild(link);
      }
      link.href = "data:image/svg+xml;utf8," + encodeURIComponent(svg);
    } catch (e) { /* favicon unsupported: title flash still works */ }
  }

  function stopNotifyVisual() {
    if (notifyTimer) { clearInterval(notifyTimer); notifyTimer = null; }
    document.title = origTitle;
    setFavicon("0", true);
  }

  function startNotifyVisual(ok) {
    stopNotifyVisual();
    var doneTitle = ok ? "✓ DONE · WORKSTATION 00" : "⚠ FAILED · WORKSTATION 00";
    var flip = false;
    document.title = doneTitle;
    setFavicon(ok ? "✅" : "❌", false);
    notifyTimer = setInterval(function () {
      flip = !flip;
      document.title = flip ? origTitle : doneTitle;
    }, 900);
    try {
      var crt = document.querySelector(".crt");
      if (crt) {
        crt.classList.remove("notify-ok"); crt.classList.remove("notify-bad");
        crt.classList.add(ok ? "notify-ok" : "notify-bad");
        setTimeout(function () { crt.classList.remove("notify-ok"); crt.classList.remove("notify-bad"); }, 2500);
      }
    } catch (e) { /* visual pulse optional */ }
  }

  function notifyExecutionDone(ok, command, elapsed) {
    if (soundEnabled) playTransformSound();
    startNotifyVisual(ok);
    try {
      if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
        new Notification(ok ? "✓ Execution done" : "⚠ Execution failed", {
          body: command + " · " + elapsed + "s",
          tag: "workstation-terminal"
        });
      }
    } catch (e) { /* browser notification optional */ }
  }

  function toggleAlerts() {
    soundEnabled = !soundEnabled;
    var btn = $("btn-alerts");
    if (btn) btn.textContent = soundEnabled ? "🔔 ALERTS ON" : "🔕 MUTED";
    if (soundEnabled) ensureAudio();
    appendLine("[completion alerts: " + (soundEnabled ? "sound ON — “Look at me” armed" : "muted (tab flash still on)") + "]", "sys");
    inputEl.focus();
  }

  /* ---------------- job streaming ---------------- */
  function pollJob(job) {
    fetch("/api/jobs/" + job.id + "?since=" + job.cursor, { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (snap) {
        if (currentJob !== job) return;
        snap.lines.forEach(function (line) { appendLine(line); });
        job.cursor = snap.cursor;
        if (snap.dropped_lines > 0 && !job.droppedNoted) {
          appendLine("[output truncated on server: " + snap.dropped_lines + " earlier lines dropped]", "sys");
          job.droppedNoted = true;
        }
        if (snap.done) {
          clearInterval(job.timer);
          var okExit = snap.exit_code === 0;
          appendLine(
            "[" + (okExit ? "DONE" : "EXIT " + snap.exit_code) + " · " +
            snap.elapsed_s.toFixed(1) + "s · cwd " + snap.cwd + "]",
            okExit ? "done-ok" : "done-bad");
          notifyExecutionDone(okExit, snap.command, snap.elapsed_s);
          currentJob = null;
          setRunning(false);
          processQueue();
          inputEl.focus();
        } else {
          job._pollTimer = setTimeout(function () { pollJob(job); }, 350);
        }
      })
      .catch(function () {
        if (currentJob === job) job._pollTimer = setTimeout(function () { pollJob(job); }, 800);
      });
  }

  function stopCurrentJob() {
    if (!currentJob) return;
    var job = currentJob;
    appendLine("[sending STOP to job " + job.id + " …]", "sys");
    fetch("/api/jobs/" + job.id + "/stop", { method: "POST" }).catch(function () {});
    inputEl.focus();
  }

  function runCommand(cmd, cwd) {
    if (currentJob) {
      appendLine("[busy — queued #" + (commandQueue.length + 1) + "] " + cmd, "sys");
      commandQueue.push({ command: cmd, cwd: cwd });
      return;
    }
    startJob(cmd, cwd);
  }

  function processQueue() {
    while (!currentJob && commandQueue.length) {
      var item = commandQueue.shift();
      if (handleCdOnly(item.command)) continue;
      startJob(item.command, item.cwd);
      break;
    }
  }

  function startJob(cmd, cwd) {
    // leading `cd X && ...` also moves the terminal CWD for later lines
    var leadCd = cmd.match(/^cd\s+(\S+)\s*&&/);
    if (leadCd) {
      var rel = resolveCdTarget(leadCd[1]);
      if (rel !== null) setCwd(rel);
    }
    appendLine(promptPrefix + " " + cmd, "echo");
    setRunning(true);
    jobTimerEl.textContent = "00:00.0";
    var job = { id: null, cursor: 0, timer: null, _pollTimer: null };
    var started = Date.now();
    job.timer = setInterval(function () {
      jobTimerEl.textContent = fmtHMS((Date.now() - started) / 1000) +
        "." + Math.floor(((Date.now() - started) % 1000) / 100);
    }, 100);

    fetch("/api/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: cmd, cwd: cwd || cwdSelect.value || "" })
    })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (!res.ok) {
          clearInterval(job.timer);
          appendLine("[rejected] " + (res.body.error || "server error"), "err");
          setRunning(false);
          processQueue();
          return;
        }
        job.id = res.body.job_id;
        currentJob = job;
        pollJob(job);
      })
      .catch(function (err) {
        clearInterval(job.timer);
        appendLine("[network error] " + err, "err");
        setRunning(false);
        processQueue();
      });
  }

  /* ---------------- built-in client commands ---------------- */
  /* ---- terminal CWD: `cd` lines (pasted or typed) move the selector ---- */
  function setCwd(rel) {
    rel = (rel || "").replace(/^\/+|\/+$/g, "");
    for (var i = 0; i < cwdSelect.options.length; i++) {
      if (cwdSelect.options[i].value === rel) { cwdSelect.value = rel; return; }
    }
    var opt = document.createElement("option");
    opt.value = rel; opt.textContent = rel + "/";
    cwdSelect.appendChild(opt);
    cwdSelect.value = rel;
  }

  function resolveCdTarget(raw) {
    raw = raw.trim().replace(/^["']|["']$/g, "");
    if (!raw || raw === "~") return cwdSelect.value;
    var abs = null;
    if (raw.indexOf("~/") === 0) abs = raw.slice(2);
    else if (raw.charAt(0) === "/") abs = raw;
    if (abs !== null) {
      abs = abs.replace(/\/+$/, "");
      if (repoRoot) {
        if (abs === repoRoot) return "";
        if (abs.indexOf(repoRoot + "/") === 0) return abs.slice(repoRoot.length + 1);
        var parts = abs.split("/");
        for (var k = parts.length; k >= 1; k--) {
          var suf = parts.slice(parts.length - k).join("/");
          if (repoRoot.slice(-(suf.length + 1)) === "/" + suf) return "";
        }
      }
      return null; // outside repo: let the server-side shell deal with it
    }
    var base = cwdSelect.value ? cwdSelect.value.split("/") : [];
    raw.split("/").forEach(function (seg) {
      if (seg === "." || seg === "") return;
      if (seg === "..") base.pop(); else base.push(seg);
    });
    return base.join("/");
  }

  function handleCdOnly(cmd) {
    var m = cmd.match(/^cd\s+(\S+)\s*$/);
    if (!m) return false;
    var rel = resolveCdTarget(m[1]);
    if (rel === null) return false;
    appendLine(promptPrefix + " " + cmd, "echo");
    setCwd(rel);
    appendLine("[terminal cwd -> " + (rel || "repo root") + "]", "sys");
    return true;
  }

  function runLocal(cmd) {
    if (handleCdOnly(cmd)) return true;
    if (cmd === "clear") { clearTerminal(); return true; }
    if (cmd === "help") {
      appendLine(promptPrefix + " " + cmd, "echo");
      [
        "Built-ins : clear · help",
        "Anything else runs in bash -lc inside the selected CWD (repo-clamped).",
        "Long jobs (training / overfit) stream live — press STOP or Ctrl+C to end.",
        "Quick-fire chips above run the full GPU workflow: nvidia-smi → git pull →",
        "synthetic smoke → 200-step real overfit on your RTX 4070.",
        "Stats strip on top refreshes every second: timer · CPU · GPU · RAM/disk."
      ].forEach(function (l) { appendLine(l, "sys"); });
      return true;
    }
    return false;
  }

  function submit(raw) {
    var cmd = (raw || "").trim();
    if (!cmd) return;
    ensureAudio();              // user gesture: unlock WebAudio for the done-sound
    requestNotifyPermission();  // prompt once (harmless if already decided)
    history.unshift(cmd);
    historyIdx = -1;
    if (runLocal(cmd)) return;
    runCommand(cmd);
  }

  /* ---------------- wiring ---------------- */
  inputEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter") {
      var value = inputEl.value;
      inputEl.value = "";
      submit(value);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (historyIdx < history.length - 1) {
        historyIdx += 1;
        inputEl.value = history[historyIdx] || "";
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIdx > 0) {
        historyIdx -= 1;
        inputEl.value = history[historyIdx] || "";
      } else {
        historyIdx = -1;
        inputEl.value = "";
      }
    } else if (e.ctrlKey && (e.key === "l" || e.key === "L")) {
      e.preventDefault();
      clearTerminal();
    } else if (e.ctrlKey && (e.key === "c" || e.key === "C")) {
      if (currentJob) { e.preventDefault(); stopCurrentJob(); }
    }
  });

  document.querySelectorAll(".chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
      if (!chip.getAttribute("data-cmd")) return; // e.g. COPY LOGS chip
      var cwd = chip.getAttribute("data-cwd");
      if (cwd !== null && cwd !== undefined) cwdSelect.value = cwd;
      runCommand(chip.getAttribute("data-cmd"), cwd || undefined);
      inputEl.focus();
    });
  });

  stopBtn.addEventListener("click", stopCurrentJob);
  clearBtn.addEventListener("click", function () { clearTerminal(); inputEl.focus(); });
  $("btn-copy-logs").addEventListener("click", copyLogs);
  $("btn-type-speed").addEventListener("click", cycleTypeSpeed);
  $("btn-alerts").addEventListener("click", toggleAlerts);
  $("btn-enter").addEventListener("click", function () {
    var v = inputEl.value;
    inputEl.value = "";
    submit(v);
    inputEl.focus();
  });
  /* Enter anywhere: if focus sits on a button (e.g. after COPY LOGS) the
     browser would re-click that button instead of running the command.
     Capture Enter at document level, refocus the input, and submit. */
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Enter") return;
    var ae = document.activeElement;
    var tag = ae && ae.tagName ? ae.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    e.preventDefault();
    inputEl.focus();
    if (inputEl.value.trim()) {
      var v = inputEl.value;
      inputEl.value = "";
      submit(v);
    }
  }, true);
  window.addEventListener("focus", stopNotifyVisual);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) stopNotifyVisual(); });
  setFavicon("0", true);
  outputEl.addEventListener("click", function () { inputEl.focus(); });

  /* Multi-line paste: a single-line <input> would collapse newlines and
     mangle commands (e.g. `git pull cd ... --overfit-only`). Intercept the
     paste, join backslash-continuations, and queue each line in order. */
  inputEl.addEventListener("paste", function (e) {
    var text = e.clipboardData ? e.clipboardData.getData("text") : "";
    if (!text || text.indexOf("\n") === -1) return;
    e.preventDefault();
    var rawLines = text.replace(/\r\n/g, "\n").split("\n");
    var logical = [], buf = "";
    rawLines.forEach(function (line) {
      var t = line.replace(/\s+$/, "");
      if (t.slice(-1) === "\\") { buf += t.slice(0, -1).replace(/\s+$/, "") + " "; }
      else { logical.push((buf + t).trim()); buf = ""; }
    });
    if (buf.trim()) logical.push(buf.trim());
    var cmds = logical.filter(function (s) { return s && s.charAt(0) !== "#"; });
    if (!cmds.length) return;
    appendLine("[pasted " + cmds.length + " line(s) — running sequentially]", "sys");
    cmds.forEach(function (c) { submit(c); });
    inputEl.value = "";
    inputEl.focus();
  });

  /* ---------------- welcome banner ---------------- */
  [
    "╔══════════════════════════════════════════════════════════════╗",
    "║   WORKSTATION 00 · MAGICAL RETRO TERMINAL                    ║",
    "║   Disney-castle nights × arcade CRT glow · type `help`       ║",
    "║   Quick-fire chips run the GPU workflow in one click.        ║",
    "║   Live timer/CPU/GPU/RAM sit on top — refreshing every 1s.   ║",
    "║   Paste a multi-line block: lines run one-by-one, queued.    ║",
    "╚══════════════════════════════════════════════════════════════╝"
  ].forEach(function (l) { appendLine(l, "sys"); });

  tickTimer();
  setInterval(tickTimer, 200);
  refreshStats();
  setInterval(refreshStats, 1000);
  inputEl.focus();
})();
