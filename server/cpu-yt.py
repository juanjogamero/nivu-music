#!/usr/bin/env python3
"""Desglosa la CPU de una extracción en frío por proceso (python, node...). Uso: python3 cpu-yt.py [ID]"""
import os, subprocess, sys, time
ID = sys.argv[1] if len(sys.argv) > 1 else "tQSWfFkfcfw"
BIN = os.environ.get("YTDLP_BIN", "/opt/ytdlp/yt-dlp")
JSRT = os.environ.get("JSRT", "node")
cmd = [BIN, "--js-runtimes", JSRT, "--extractor-args", "youtubepot-bgutilhttp:base_url=http://bgutil:4416",
       "--proxy", os.environ.get("YTDLP_PROXY", "socks5://warp:1080"), "--extractor-args", "youtube:player_client=tv_simply",
       "-f", "bestaudio", "-g", "-v", f"https://www.youtube.com/watch?v={ID}"]
TICK = os.sysconf("SC_CLK_TCK")
def procs():
    out = {}
    for p in os.listdir("/proc"):
        if not p.isdigit(): continue
        try:
            s = open(f"/proc/{p}/stat").read()
            comm = s[s.index("(") + 1:s.rindex(")")]
            f = s[s.rindex(")") + 2:].split()
            out[int(p)] = (int(f[1]), comm, (int(f[11]) + int(f[12])) / TICK)
        except Exception:
            pass
    return out
t0 = time.time()
child = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
seen = {}
import threading
log = []
def reader():
    for l in child.stderr:
        log.append((time.time() - t0, l.rstrip()))
threading.Thread(target=reader, daemon=True).start()
timed_out = False
while child.poll() is None:
    if time.time() - t0 > 60:
        child.kill(); timed_out = True; break
    pr = procs(); tree = {child.pid}; changed = True
    while changed:
        changed = False
        for pid, (pp, _, _) in pr.items():
            if pp in tree and pid not in tree: tree.add(pid); changed = True
    for pid in tree:
        if pid in pr: seen[pid] = (pr[pid][1], max(seen.get(pid, ("", 0))[1], pr[pid][2]))
    time.sleep(0.04)
real = time.time() - t0
by = {}
for comm, cpu in seen.values(): by[comm] = by.get(comm, 0) + cpu
print(f"motor JS: {JSRT}" + ("   *** SIN RESPUESTA EN 60 s (se cancela) ***" if timed_out else ""))
print(f"real={real:.1f}s  CPU por proceso (las medidas muy cortas pueden perder algo):")
for k, v in sorted(by.items(), key=lambda x: -x[1]): print(f"  {k:<14} {v:.1f}s")
model = [l.split(":", 1)[1].strip() for l in open("/proc/cpuinfo") if l.startswith("model name")][:1]
print("CPU:", model[0] if model else "?", "| núcleos:", os.cpu_count())
print("Fases largas (>0,5 s sin salida):")
prev = 0.0
for t, l in log:
    if t - prev > 0.5 and not l.startswith("http"): print(f"  +{t-prev:.1f}s antes de: {l[:100]}")
    prev = t
