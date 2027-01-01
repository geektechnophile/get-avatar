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

  function appendLine(text, cls) {
    var stick = nearBottom();
    var div = document.createElement("div");
    div.className = "line" + (cls ? " " + cls : "");
    div.textContent = text;
    outputEl.appendChild(div);
    while (outputEl.children.length > 4000) outputEl.removeChild(outputEl.firstChild);
    if (stick) outputEl.scrollTop = outputEl.scrollHeight;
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
          currentJob = null;
          setRunning(false);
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
  }

  function runCommand(cmd, cwd) {
    if (currentJob) {
      appendLine("[busy — a command is running. Ctrl+C / STOP to end it first.]", "err");
      return;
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
      });
  }

  /* ---------------- built-in client commands ---------------- */
  function runLocal(cmd) {
    if (cmd === "clear") { outputEl.innerHTML = ""; return true; }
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
      outputEl.innerHTML = "";
    } else if (e.ctrlKey && (e.key === "c" || e.key === "C")) {
      if (currentJob) { e.preventDefault(); stopCurrentJob(); }
    }
  });

  document.querySelectorAll(".chip").forEach(function (chip) {
    chip.addEventListener("click", function () {
      var cwd = chip.getAttribute("data-cwd");
      if (cwd !== null && cwd !== undefined) cwdSelect.value = cwd;
      runCommand(chip.getAttribute("data-cmd"), cwd || undefined);
      inputEl.focus();
    });
  });

  stopBtn.addEventListener("click", stopCurrentJob);
  clearBtn.addEventListener("click", function () { outputEl.innerHTML = ""; inputEl.focus(); });
  outputEl.addEventListener("click", function () { inputEl.focus(); });

  /* ---------------- welcome banner ---------------- */
  [
    "╔══════════════════════════════════════════════════════════════╗",
    "║   WORKSTATION 00 · MAGICAL RETRO TERMINAL                    ║",
    "║   Disney-castle nights × arcade CRT glow · type `help`       ║",
    "║   Quick-fire chips run the GPU workflow in one click.        ║",
    "║   Live timer/CPU/GPU/RAM sit on top — refreshing every 1s.   ║",
    "╚══════════════════════════════════════════════════════════════╝"
  ].forEach(function (l) { appendLine(l, "sys"); });

  tickTimer();
  setInterval(tickTimer, 200);
  refreshStats();
  setInterval(refreshStats, 1000);
  inputEl.focus();
})();
