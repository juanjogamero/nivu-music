// Latidos del servidor: una muestra cada 5 s (30 min de historia) con CPU, memoria,
// retraso del bucle de eventos, peticiones, errores, latencia y descargas.
import os from "node:os";

const EVERY = 5000;
const KEEP = 360;
const samples = [];
let reqs = 0;
let errs = 0;
let lat = [];
let prevCpu = null;
let expected = Date.now() + EVERY;

export function hit(status, ms) {
  reqs++;
  if (status >= 500) errs++;
  if (lat.length < 2000) lat.push(ms);
}

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    for (const [k, v] of Object.entries(c.times)) {
      total += v;
      if (k === "idle") idle += v;
    }
  }
  return { idle, total };
}

export function startMetrics(live) {
  prevCpu = cpuTimes();
  const tick = () => {
    const now = Date.now();
    const lag = Math.max(0, now - expected);
    expected = now + EVERY;
    const c = cpuTimes();
    const dt = c.total - prevCpu.total;
    const cpu =
      dt > 0 ? Math.round((1 - (c.idle - prevCpu.idle) / dt) * 100) : 0;
    prevCpu = c;
    lat.sort((a, b) => a - b);
    const p95 = lat.length ? lat[Math.floor(lat.length * 0.95)] : 0;
    const l = live();
    samples.push({
      t: now,
      cpu,
      load: Math.round(os.loadavg()[0] * 100) / 100,
      mem: Math.round((1 - os.freemem() / os.totalmem()) * 100),
      rss: process.memoryUsage().rss,
      lag,
      req: reqs,
      err: errs,
      p95: Math.round(p95),
      active: l.active,
      waiting: l.waiting,
      queue: l.queue,
    });
    if (samples.length > KEEP) samples.shift();
    reqs = errs = 0;
    lat = [];
    setTimeout(tick, EVERY).unref();
  };
  setTimeout(tick, EVERY).unref();
}

export function getMetrics() {
  return {
    every: EVERY,
    cores: os.cpus().length,
    samples,
    now: Date.now(),
  };
}
