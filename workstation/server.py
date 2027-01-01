#!/usr/bin/env python3
"""Workstation web terminal — Python stdlib only, no dependencies.

Serves workstation/static/ and exposes:
  GET  /api/stats               live timer/CPU/GPU/RAM/disk/load snapshot
  GET  /api/health              server liveness + uptime
  POST /api/jobs                start a command job -> {job_id}
  GET  /api/jobs/<id>?since=N   stream new output lines since cursor N
  POST /api/jobs/<id>/stop      terminate the job's process group

Commands run via `bash -lc` with cwd clamped inside the repo root, in their
own session/process-group so long jobs (e.g. full training) stream output
and can be stopped from the browser. A small denylist blocks a few
catastrophic commands; this is a trusted-local tool — see README.md.

Env: WORKSTATION_HOST (default 0.0.0.0), WORKSTATION_PORT (default 8765).
"""
import getpass
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parent
STATIC = HERE / "static"
HOST = os.environ.get("WORKSTATION_HOST", "0.0.0.0")
PORT = int(os.environ.get("WORKSTATION_PORT", "8765"))
STARTED_AT = time.time()
MAX_LINES = 20000  # stored output lines per job (tail kept, rest counted)

ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)|\x1b[@-Z\\-_]")
BLOCKED_PATTERNS = [
    r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*\s+(-[a-zA-Z]*f[a-zA-Z]*\s+)?(/($|\s)|~($|\s)|/\*|\$HOME)",
    r"\brm\s+-[a-zA-Z]*f[a-zA-Z]*\s+(-[a-zA-Z]*r[a-zA-Z]*\s+)?(/($|\s)|~($|\s)|/\*|\$HOME)",
    r"\bsudo\b",
    r"\bmkfs\b",
    r"\bdd\s+if=",
    r":\(\)\s*\{",
    r">\s*/dev/(sd|nvme|hd)",
    r"\b(shutdown|reboot|halt|poweroff)\b",
    r"\bchmod\s+-R\s+777\s+/",
]

# ---------------------------------------------------------------- jobs
_jobs = {}
_jobs_lock = threading.Lock()


class Job:
    def __init__(self, job_id, command, cwd, proc):
        self.id = job_id
        self.command = command
        self.cwd = cwd
        self.proc = proc
        self.lines = []
        self.dropped = 0
        self.done = False
        self.exit_code = None
        self.started = time.time()
        self.finished = None
        self.lock = threading.Lock()

    def elapsed(self):
        end = self.finished if self.finished is not None else time.time()
        return round(end - self.started, 2)

    def snapshot(self, since):
        with self.lock:
            lines = list(self.lines[since:]) if since <= len(self.lines) else []
            return {
                "job_id": self.id,
                "command": self.command,
                "cwd": self.cwd,
                "lines": lines,
                "cursor": len(self.lines),
                "dropped_lines": self.dropped,
                "done": self.done,
                "exit_code": self.exit_code,
                "elapsed_s": self.elapsed(),
            }


def _reader(job):
    try:
        for raw in job.proc.stdout:
            text = ANSI_RE.sub("", raw).rstrip("\n").rstrip("\r")
            with job.lock:
                if len(job.lines) >= MAX_LINES:
                    job.dropped += 1
                else:
                    job.lines.append(text)
    except Exception:
        pass
    finally:
        try:
            job.exit_code = job.proc.wait(timeout=5)
        except Exception:
            job.exit_code = job.proc.poll()
        with job.lock:
            job.done = True
            job.finished = time.time()


def resolve_cwd(value):
    """Clamp requested cwd inside the repo root."""
    value = (value or "").strip()
    candidate = (REPO_ROOT / value) if value else REPO_ROOT
    try:
        resolved = candidate.resolve()
    except Exception:
        return None, "invalid cwd"
    root = REPO_ROOT.resolve()
    if resolved != root and root not in resolved.parents:
        return None, "cwd must be inside the workstation repo"
    if not resolved.is_dir():
        return None, "cwd is not a directory: %s" % resolved
    return resolved, None


def start_job(command, cwd_value):
    for pat in BLOCKED_PATTERNS:
        if re.search(pat, command):
            return None, "command blocked by safety denylist: %s" % pat
    cwd, err = resolve_cwd(cwd_value)
    if err:
        return None, err
    proc = subprocess.Popen(
        ["/bin/bash", "-lc", command],
        cwd=str(cwd),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        errors="replace",
        bufsize=1,
        start_new_session=True,
    )
    job = Job(uuid.uuid4().hex[:12], command, str(cwd), proc)
    with _jobs_lock:
        _jobs[job.id] = job
    threading.Thread(target=_reader, args=(job,), daemon=True).start()
    return job, None


def stop_job(job):
    if job.done or job.proc.poll() is not None:
        return
    try:
        os.killpg(os.getpgid(job.proc.pid), signal.SIGTERM)
    except Exception:
        try:
            job.proc.terminate()
        except Exception:
            pass

    def _force():
        time.sleep(3)
        if job.proc.poll() is None:
            try:
                os.killpg(os.getpgid(job.proc.pid), signal.SIGKILL)
            except Exception:
                pass

    threading.Thread(target=_force, daemon=True).start()


# ---------------------------------------------------------------- stats
_cpu_lock = threading.Lock()
_cpu_last = {"idle": None, "total": None}


def cpu_percent():
    """Instantaneous CPU % from /proc/stat delta since the previous call."""
    try:
        with open("/proc/stat") as f:
            parts = f.readline().split()[1:]
        values = [int(v) for v in parts]
        idle = values[3] + (values[4] if len(values) > 4 else 0)
        total = sum(values)
    except Exception:
        return None
    with _cpu_lock:
        last_idle, last_total = _cpu_last["idle"], _cpu_last["total"]
        _cpu_last["idle"], _cpu_last["total"] = idle, total
    if last_idle is None or total == last_total:
        return 0.0
    idle_delta = idle - last_idle
    total_delta = total - last_total
    if total_delta <= 0:
        return 0.0
    return round(max(0.0, min(100.0, (1.0 - idle_delta / total_delta) * 100.0)), 1)


def ram_stats():
    try:
        info = {}
        with open("/proc/meminfo") as f:
            for line in f:
                key, _, rest = line.partition(":")
                info[key] = int(rest.split()[0])  # kB
        total = info.get("MemTotal", 0)
        avail = info.get("MemAvailable", 0)
        used = total - avail
        pct = round(used / total * 100.0, 1) if total else 0.0
        return {"percent": pct, "used_mb": used // 1024, "total_mb": total // 1024}
    except Exception:
        return {"percent": None, "used_mb": None, "total_mb": None}


_gpu_lock = threading.Lock()
_gpu_cache = {"ts": 0.0, "data": None}


def gpu_stats():
    """GPU util/VRAM/temp/power via nvidia-smi, cached for 2 s. None if absent."""
    now = time.time()
    with _gpu_lock:
        if _gpu_cache["data"] is not None and now - _gpu_cache["ts"] < 2.0:
            return _gpu_cache["data"]
    data = None
    exe = shutil.which("nvidia-smi")
    if exe:
        try:
            out = subprocess.run(
                [exe,
                 "--query-gpu=name,utilization.gpu,memory.used,memory.total,"
                 "temperature.gpu,power.draw",
                 "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=3,
            )
            row = out.stdout.strip().splitlines()[0] if out.stdout.strip() else ""
            fields = [f.strip() for f in row.split(",")]
            if len(fields) >= 6:
                data = {
                    "name": fields[0],
                    "util_percent": float(fields[1]),
                    "mem_used_mb": float(fields[2]),
                    "mem_total_mb": float(fields[3]),
                    "temp_c": float(fields[4]),
                    "power_w": float(fields[5]) if fields[5] != "[N/A]" else None,
                }
                if data["mem_total_mb"] > 0:
                    data["mem_percent"] = round(
                        data["mem_used_mb"] / data["mem_total_mb"] * 100.0, 1)
        except Exception:
            data = None
    with _gpu_lock:
        _gpu_cache["ts"] = now
        _gpu_cache["data"] = data
    return data


def stats_payload():
    try:
        disk = shutil.disk_usage(REPO_ROOT)
        disk_data = {
            "percent": round(disk.used / disk.total * 100.0, 1) if disk.total else None,
            "used_gb": round(disk.used / 1e9, 1),
            "total_gb": round(disk.total / 1e9, 1),
        }
    except Exception:
        disk_data = {"percent": None, "used_gb": None, "total_gb": None}
    try:
        load = [round(v, 2) for v in os.getloadavg()]
    except Exception:
        load = None
    return {
        "server_time": time.strftime("%Y-%m-%d %H:%M:%S"),
        "server_uptime_s": round(time.time() - STARTED_AT, 1),
        "hostname": socket.gethostname(),
        "user": getpass.getuser(),
        "cpu_percent": cpu_percent(),
        "load_avg": load,
        "ram": ram_stats(),
        "disk": disk_data,
        "gpu": gpu_stats(),
        "repo_root": str(REPO_ROOT),
    }


# ---------------------------------------------------------------- HTTP
MIME = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
}


class Handler(BaseHTTPRequestHandler):
    server_version = "WorkstationTerm/1.0"

    def log_message(self, fmt, *args):  # keep terminal output readable
        pass

    def send_json(self, payload, status=200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception:
            return {}

    def serve_static(self, rel_path):
        path = (STATIC / rel_path).resolve()
        if STATIC.resolve() not in path.parents and path != STATIC.resolve():
            self.send_json({"error": "forbidden"}, 403)
            return
        if not path.is_file():
            self.send_json({"error": "not found: %s" % rel_path}, 404)
            return
        body = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", MIME.get(path.suffix, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        route = parsed.path
        if route == "/api/stats":
            self.send_json(stats_payload())
        elif route == "/api/health":
            self.send_json({"ok": True, "uptime_s": round(time.time() - STARTED_AT, 1)})
        elif route.startswith("/api/jobs/"):
            job_id = route[len("/api/jobs/"):]
            with _jobs_lock:
                job = _jobs.get(job_id)
            if job is None:
                self.send_json({"error": "unknown job"}, 404)
                return
            qs = parse_qs(parsed.query)
            try:
                since = int(qs.get("since", ["0"])[0])
            except ValueError:
                since = 0
            self.send_json(job.snapshot(max(0, since)))
        elif route == "/api/jobs":
            with _jobs_lock:
                items = [j.snapshot(len(j.lines)) for j in _jobs.values()]
            self.send_json({"jobs": items})
        elif route in ("/", "/index.html"):
            self.serve_static("index.html")
        elif route.startswith("/static/"):
            self.serve_static(route[len("/static/"):])
        else:
            self.send_json({"error": "not found"}, 404)

    def do_POST(self):
        parsed = urlparse(self.path)
        route = parsed.path
        if route == "/api/jobs":
            data = self.read_json()
            command = str(data.get("command", "")).strip()
            if not command:
                self.send_json({"error": "empty command"}, 400)
                return
            job, err = start_job(command, str(data.get("cwd", "")))
            if err:
                self.send_json({"error": err}, 403)
                return
            self.send_json({"job_id": job.id, "cwd": job.cwd}, 201)
        elif route.startswith("/api/jobs/") and route.endswith("/stop"):
            job_id = route[len("/api/jobs/"):-len("/stop")].strip("/")
            with _jobs_lock:
                job = _jobs.get(job_id)
            if job is None:
                self.send_json({"error": "unknown job"}, 404)
                return
            stop_job(job)
            self.send_json({"ok": True, "job_id": job.id})
        else:
            self.send_json({"error": "not found"}, 404)


def main():
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print("Workstation terminal -> http://%s:%d  (repo: %s)" % (HOST, PORT, REPO_ROOT), flush=True)
    print("Trusted-local tool: commands run with your user permissions. Ctrl+C to stop server.", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
    finally:
        server.shutdown()


if __name__ == "__main__":
    main()
