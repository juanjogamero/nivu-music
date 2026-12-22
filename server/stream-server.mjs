/**
 * Servidor de audio de NIVU Music (equivalente al servidor local de ARMORY).
 *
 * Hace en la nube lo que la app de escritorio hace en tu ordenador: descarga el
 * audio de una canción con yt-dlp y lo sirve al reproductor con soporte de
 * rangos (saltar a mitad de canción) y CORS (para ecualizador y crossfade).
 * Así iPhone, Android y navegadores reproducen solo el audio, sin vídeo.
 *
 * Sin dependencias: solo Node 20+ y el binario yt-dlp.
 *
 * Variables de entorno
 *   TOKEN            (obligatoria) secreto maestro: firma las sesiones y sirve como acceso
 *                    directo /TOKEN/stream/ID (para pruebas con curl; no va en la web)
 *   ACCESS_PASSWORD  contraseña para entrar desde la web (POST /login -> sesión firmada).
 *                    Sin definir, el login queda desactivado
 *   SESSION_DAYS     validez de una sesión, por defecto 90
 *   ALLOWED_ORIGINS  orígenes web permitidos, separados por comas (sin definir = todos)
 *   PORT             por defecto 8787
 *   CACHE_DIR        por defecto ./cache
 *   CACHE_MAX_MB     tamaño máximo de la caché, por defecto 2048
 *   CACHE_TTL_MIN    minutos que se conserva una canción, por defecto 360
 *   YTDLP_BIN        por defecto "yt-dlp"
 *   YTDLP_COOKIES    ruta opcional a un cookies.txt (ver README si YouTube pide verificación)
 *   YTDLP_EXTRA_ARGS argumentos extra para yt-dlp (p. ej. "--js-runtimes node")
 *   DATA_DIR         dónde se guardan cuentas y copias de seguridad, por defecto ./data
 *   GOOGLE_CLIENT_ID ID de cliente de Google (opcional): activa «Entrar con Google»
 *   MAX_DOWNLOADS    descargas simultáneas, por defecto 4
 *   RATE_PER_MIN     peticiones por minuto y por IP, por defecto 120
 */
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createAccounts } from "./accounts.mjs";
import {
  fetchAudio,
  enabled as fallbackOn,
  fallbackStats,
  instances as fallbackInstances,
} from "./fallback.mjs";
import { hit, startMetrics, getMetrics } from "./metrics.mjs";
import { installLog, addSecret, getLogs, redact } from "./serverlog.mjs";
import os from "node:os";
import net from "node:net";

const env = process.env;
const TOKEN = env.TOKEN || "";
if (TOKEN.length < 16) {
  console.error("Define TOKEN con al menos 16 caracteres aleatorios.");
  process.exit(1);
}
installLog();
addSecret(TOKEN);
addSecret(env.ACCESS_PASSWORD);
addSecret(env.ADMIN_PASSWORD);
addSecret(env.TS_AUTHKEY);
const PORT = Number(env.PORT || 8787);
const CACHE_DIR = path.resolve(env.CACHE_DIR || "./cache");
const CACHE_MAX = Number(env.CACHE_MAX_MB || 2048) * 1024 * 1024;
const CACHE_TTL = Number(env.CACHE_TTL_MIN || 360) * 60_000;
const YTDLP = env.YTDLP_BIN || "yt-dlp";
const COOKIES = env.YTDLP_COOKIES || "";
const EXTRA = (env.YTDLP_EXTRA_ARGS || "").split(/\s+/).filter(Boolean);
// Cliente de YouTube rápido (un solo desafío JS). Vacío = desactivado.
const FAST = (
  env.YTDLP_FAST_ARGS ?? "--extractor-args youtube:player_client=tv_simply"
)
  .split(/\s+/)
  .filter(Boolean);
const ACCESS_PASSWORD = env.ACCESS_PASSWORD || "";
const SESSION_DAYS = Number(env.SESSION_DAYS || 90);
const DATA_DIR = path.resolve(env.DATA_DIR || "./data");
const GOOGLE_CLIENT_ID = env.GOOGLE_CLIENT_ID || "";
const MAX_DOWNLOADS = Number(env.MAX_DOWNLOADS || 4);
const RATE = Number(env.RATE_PER_MIN || 120);
const ORIGINS = (env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const DOWNLOAD_TIMEOUT_MS = 120_000;

const ID_RE = /^[A-Za-z0-9_-]{1,31}$/;
/** id -> Promise<boolean> de descargas en curso (evita duplicarlas). */
const inflight = new Map();
let active = 0;
const waiting = [];

await fsp.mkdir(CACHE_DIR, { recursive: true });
// La caché es persistente (volumen): solo se limpian restos de descargas a medias.
for (const name of await fsp.readdir(CACHE_DIR)) {
  if (name.startsWith(".dl-") || name.endsWith(".part")) {
    await fsp.rm(path.join(CACHE_DIR, name), { recursive: true, force: true });
  }
}

// Calidades: «high» es la caché de siempre (Opus, lo mejor que da YouTube sin Premium);
// «normal» y «low» son versiones más ligeras que se guardan aparte (clave "<id>~<q>").
const QUALITIES = {
  high: "bestaudio[ext=webm][protocol^=http]/bestaudio[protocol^=http]/bestaudio",
  normal:
    "bestaudio[ext=webm][abr<=96][protocol^=http]/bestaudio[ext=webm][abr<=96]/worstaudio[ext=webm]/bestaudio[ext=webm]/bestaudio",
  low: "worstaudio[ext=webm][protocol^=http]/worstaudio[ext=webm]/bestaudio[ext=webm][abr<=60]/worstaudio",
};
const cacheKey = (id, q) => (q === "low" || q === "normal" ? `${id}~${q}` : id);
const keyQuality = (key) => key.split("~")[1] || "high";
const filePath = (key) => path.join(CACHE_DIR, `${key}.webm`);

function acquireSlot() {
  if (active < MAX_DOWNLOADS) {
    active++;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}
function releaseSlot() {
  const next = waiting.shift();
  if (next) next();
  else active--;
}

// Descargas en curso: permiten empezar a servir el audio mientras yt-dlp aún
// lo está bajando (solo si se conoce el tamaño exacto, para que Safari/iOS
// reciba siempre un Content-Length y soporte Range).
const live = new Map();

// Cola de precarga (ver /prefetch): hasta PREFETCH_CONC extracciones a la vez y
// nunca mientras haya una descarga pedida por el usuario (la CPU es lo escaso).
const PREFETCH_CONC = Number(env.PREFETCH_CONC || 2);
// Si el cliente rápido falla (YouTube lo bloquea a ratos), durante este tiempo se va directo
// al modo normal en lugar de perder ~3 s en cada canción con un intento que fallará.
const FAST_COOLDOWN_MS = Number(env.FAST_COOLDOWN_MIN || 10) * 60_000;
let fastBadUntil = 0;
/** Contadores de extracciones (para el panel de administración). */
const ytStats = { ok: 0, fail: 0, lastOk: 0, lastFail: 0, lastError: "" };
const prefetchQueue = [];
/** Precarga masiva (biblioteca de las cuentas): solo avanza cuando no hay nada más que hacer. */
const bulkQueue = [];
const prefetching = new Set();
// Ritmo: una precarga nueva como mucho cada PREFETCH_GAP_MS (muchas extracciones seguidas desde
// una sola IP parecen un bot). Y si YouTube empieza a bloquear (403 / "no eres un bot"), las
// precargas se pausan unos minutos; las canciones que pide el usuario nunca se frenan.
const PREFETCH_GAP_MS = Number(env.PREFETCH_GAP_MS ?? 6000);
const PREFETCH_PAUSE_MS = Number(env.PREFETCH_PAUSE_MIN || 10) * 60_000;
let nextPrefetchAt = 0;
let prefetchPausedUntil = 0;
let pumpTimer = null;
// Con bloqueos activos, las canciones nuevas piden un respiro: se responde 503 al momento
// (sin gastar ~10 s de CPU en una extracción condenada) y pasado el respiro se prueba una.
const USER_BLOCK_MS = Number(env.USER_BLOCK_COOLDOWN_MS ?? 60_000);
let userBlockedUntil = 0;
const blockHits = [];
function noteBlock() {
  const now = Date.now();
  blockHits.push(now);
  while (blockHits.length && now - blockHits[0] > 120_000) blockHits.shift();
  if (blockHits.length >= 3)
    userBlockedUntil = Math.max(userBlockedUntil, now + USER_BLOCK_MS);
  if (blockHits.length >= 3 && now >= prefetchPausedUntil) {
    prefetchPausedUntil = now + PREFETCH_PAUSE_MS;
    console.error(
      `[stream] YouTube está bloqueando (${blockHits.length} avisos en 2 min): precargas en pausa ${PREFETCH_PAUSE_MS / 60000} min`,
    );
  }
}
function pumpPrefetch() {
  const now = Date.now();
  const wait = Math.max(prefetchPausedUntil, nextPrefetchAt) - now;
  if (wait > 0) {
    if ((prefetchQueue.length || bulkQueue.length) && !pumpTimer) {
      pumpTimer = setTimeout(() => {
        pumpTimer = null;
        pumpPrefetch();
      }, wait + 5);
    }
    return;
  }
  while (
    (prefetchQueue.length || bulkQueue.length) &&
    prefetching.size < PREFETCH_CONC &&
    inflight.size === prefetching.size
  ) {
    const id = prefetchQueue.length ? prefetchQueue.shift() : bulkQueue.shift();
    if (fs.existsSync(filePath(id)) || inflight.has(id)) continue;
    prefetching.add(id);
    nextPrefetchAt = Date.now() + PREFETCH_GAP_MS;
    void download(id, true).finally(() => {
      prefetching.delete(id);
      pumpPrefetch();
    });
    if (PREFETCH_GAP_MS > 0) break; // el siguiente espera su turno
  }
  if (
    (prefetchQueue.length || bulkQueue.length) &&
    PREFETCH_GAP_MS > 0 &&
    !pumpTimer
  ) {
    pumpTimer = setTimeout(() => {
      pumpTimer = null;
      pumpPrefetch();
    }, PREFETCH_GAP_MS + 5);
  }
}

function download(id, low = false) {
  if (inflight.has(id)) return inflight.get(id);
  const entry = {
    low,
    start: Date.now(),
    size: 0,
    ext: "",
    file: "",
    done: false,
    ok: false,
    listeners: new Set(),
  };
  const notify = () => {
    for (const fn of entry.listeners) fn();
    entry.listeners.clear();
  };
  entry.notify = notify;
  entry.id = id;
  live.set(id, entry);
  const job = (async () => {
    await acquireSlot();
    // yt-dlp decide la extensión final, así que descarga en una carpeta propia
    // y después se localiza el fichero resultante.
    const work = path.join(CACHE_DIR, `.dl-${id}`);
    const final = filePath(id);
    try {
      const baseArgs = [
        "-f",
        QUALITIES[keyQuality(id)] || QUALITIES.high,
        "--no-playlist",
        "--no-warnings",
        "--no-part",
        "-q",
        "--retries",
        "5",
        "--extractor-retries",
        "3",
        "--socket-timeout",
        "15",
        "--print",
        "before_dl:NIVU_META %(filesize)s %(ext)s",
        "--no-simulate",
        "-o",
        path.join(work, "audio.%(ext)s"),
      ];
      await fsp.rm(work, { recursive: true, force: true });
      await fsp.mkdir(work, { recursive: true });
      // yt-dlp reescribe el fichero de cookies al terminar: se le da una copia
      // por descarga (el original puede estar montado en solo lectura).
      let cookieArgs = [];
      if (COOKIES) {
        try {
          if ((await fsp.stat(COOKIES)).size > 0) {
            const copy = path.join(work, "cookies.txt");
            await fsp.copyFile(COOKIES, copy);
            cookieArgs = ["--cookies", copy];
          }
        } catch (e) {
          console.error(
            `[stream] cookies no utilizables (${e.code || e.message})`,
          );
        }
      }
      const runOnce = (fastArgs) =>
        new Promise((resolve) => {
          const args = [
            ...baseArgs,
            ...EXTRA,
            ...fastArgs,
            ...cookieArgs,
            `https://www.youtube.com/watch?v=${id.split("~")[0]}`,
          ];
          // Las precargas van con la prioridad más baja (nice 19): si el usuario pide una
          // canción mientras hay precargas, su extracción se queda con casi toda la CPU.
          const stdio = ["ignore", "pipe", "pipe"];
          const child = entry.low
            ? spawn("nice", ["-n", "19", YTDLP, ...args], { stdio })
            : spawn(YTDLP, args, { stdio });
          child.stderr.on("data", (chunk) => {
            process.stderr.write(chunk);
            const err = /ERROR:.*/.exec(chunk.toString("utf8"));
            if (err) ytStats.lastError = redact(err[0]).slice(0, 240);
            if (
              /HTTP Error 403|not a bot|Sign in to confirm/i.test(
                chunk.toString("utf8"),
              )
            )
              noteBlock();
          });
          let outBuf = "";
          child.stdout.on("data", (chunk) => {
            outBuf += chunk.toString("utf8");
            if (outBuf.length > 4096) outBuf = outBuf.slice(-4096);
            const m = /NIVU_META (\d+) (\w+)/.exec(outBuf);
            if (m && !entry.size) {
              const size = Number(m[1]);
              // Solo webm: no se reescribe al terminar (m4a pasa por ffmpeg y cambiaría).
              if (m[2] === "webm" && size > 0) {
                entry.size = size;
                entry.ext = m[2];
                entry.file = path.join(work, `audio.${m[2]}`);
                console.log(
                  `[stream] ${id}: extracción ${Date.now() - entry.start} ms, ${size} B`,
                );
                notify();
              }
            }
          });
          const timer = setTimeout(() => {
            console.error(`[stream] ${id}: tiempo agotado, se cancela yt-dlp`);
            child.kill("SIGKILL");
          }, DOWNLOAD_TIMEOUT_MS);
          child.on("error", (e) => {
            console.error(`[stream] no se pudo lanzar ${YTDLP}: ${e.message}`);
            clearTimeout(timer);
            resolve(false);
          });
          child.on("close", (code) => {
            clearTimeout(timer);
            resolve(code === 0);
          });
        });
      // Primer intento con el cliente rápido (una sola resolución de desafío JS);
      // si falla antes de conocer el tamaño, se reintenta con el modo normal.
      let ok;
      if (FAST.length && Date.now() >= fastBadUntil) {
        ok = await runOnce(FAST);
        if (!ok && !entry.size) {
          fastBadUntil = Date.now() + FAST_COOLDOWN_MS;
          console.error(
            `[stream] ${id}: falló el modo rápido, se reintenta en modo normal (el rápido se salta ${FAST_COOLDOWN_MS / 60000} min)`,
          );
          await fsp.rm(work, { recursive: true, force: true });
          await fsp.mkdir(work, { recursive: true });
          if (cookieArgs.length)
            await fsp.copyFile(COOKIES, cookieArgs[1]).catch(() => {});
          ok = await runOnce([]);
        }
      } else {
        ok = await runOnce([]);
      }
      if (!ok && fallbackOn(env)) {
        console.error(
          `[stream] ${id}: yt-dlp falló, se prueba la alternativa gratuita (Piped)`,
        );
        await fsp.rm(work, { recursive: true, force: true });
        await fsp.mkdir(work, { recursive: true });
        ok = await fetchAudio({
          videoId: id.split("~")[0],
          quality: keyQuality(id),
          dir: work,
          env,
          log: (m) => console.log(`[stream] ${id}: ${m}`),
        });
      }
      if (!ok) return false;
      const out = (await fsp.readdir(work)).find(
        (n) => n.startsWith("audio.") && !n.endsWith(".part"),
      );
      if (!out) {
        console.error(`[stream] ${id}: yt-dlp terminó sin generar audio`);
        return false;
      }
      await fsp.rename(path.join(work, out), final);
      blockHits.length = 0;
      userBlockedUntil = 0;
      prefetchPausedUntil = 0;
      if (entry.size) {
        const got = (await fsp.stat(final)).size;
        if (got !== entry.size)
          console.error(
            `[stream] ${id}: tamaño anunciado ${entry.size} ≠ final ${got}`,
          );
      }
      entry.ok = true;
      console.log(`[stream] ${id}: completa en ${Date.now() - entry.start} ms`);
      return true;
    } catch (e) {
      console.error(`[stream] ${id}: ${e.message}`);
      return false;
    } finally {
      await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
      releaseSlot();
      inflight.delete(id);
      entry.done = true;
      if (entry.ok) {
        ytStats.ok++;
        ytStats.lastOk = Date.now();
      } else {
        ytStats.fail++;
        ytStats.lastFail = Date.now();
      }
      notify();
      queueMicrotask(pumpPrefetch);
      setTimeout(() => live.delete(id), 2000).unref();
    }
  })();
  inflight.set(id, job);
  return job;
}

async function sniffMime(file) {
  const fh = await fsp.open(file, "r");
  try {
    const buf = Buffer.alloc(16);
    await fh.read(buf, 0, 16, 0);
    if (buf.subarray(4, 8).toString("latin1") === "ftyp") return "audio/mp4";
    if (buf.readUInt32BE(0) === 0x1a45dfa3) return "audio/webm";
    if (buf.subarray(0, 3).toString("latin1") === "ID3") return "audio/mpeg";
    return "audio/webm";
  } finally {
    await fh.close();
  }
}

function corsHeaders(req) {
  const origin = req.headers.origin || "";
  const allowed =
    ORIGINS.length === 0 ? "*" : ORIGINS.includes(origin) ? origin : "";
  const h = {
    "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers":
      "Range, Content-Type, If-Match, Authorization",
    "Access-Control-Expose-Headers":
      "Content-Length, Content-Range, Accept-Ranges",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
  if (allowed) h["Access-Control-Allow-Origin"] = allowed;
  return h;
}

const buckets = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const b = buckets.get(ip) || { start: now, n: 0 };
  if (now - b.start > 60_000) {
    b.start = now;
    b.n = 0;
  }
  b.n++;
  buckets.set(ip, b);
  return b.n > RATE;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, b] of buckets)
    if (now - b.start > 120_000) buckets.delete(ip);
}, 60_000).unref();

const safeEqual = (a, b) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

/** Sesión firmada: "s.<caducidad>.<HMAC>". Cambiar TOKEN invalida todas. */
const signSession = (exp) =>
  createHmac("sha256", TOKEN).update(`nivu-session|${exp}`).digest("base64url");
function makeSession() {
  const expires = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
  return { session: `s.${expires}.${signSession(expires)}`, expires };
}
function validSession(seg) {
  const m = /^s\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(seg);
  if (!m) return false;
  const exp = Number(m[1]);
  if (exp * 1000 < Date.now()) return false;
  return safeEqual(m[2], signSession(exp));
}
/** Un segmento de ruta es válido si es el TOKEN maestro o una sesión vigente. */
const authorized = (seg) =>
  safeEqual(seg, TOKEN) || validSession(seg) || !!accounts.userOf(seg);

/** IP real: nginx la fija en X-Real-IP (X-Forwarded-For lo puede falsear el cliente). */
const clientIp = (req) =>
  (req.headers["x-real-ip"] || req.socket.remoteAddress || "")
    .toString()
    .trim();

/** Frena la fuerza bruta del login: por IP (8 fallos / 15 min) y global (300 / hora). */
const failures = new Map();
let globalFails = { start: Date.now(), n: 0 };
function loginBlocked(ip) {
  const now = Date.now();
  if (now - globalFails.start > 3_600_000) globalFails = { start: now, n: 0 };
  if (globalFails.n >= 300) return true;
  const f = failures.get(ip);
  if (!f) return false;
  if (now - f.start > 900_000) {
    failures.delete(ip);
    return false;
  }
  return f.n >= 8;
}
function loginFailed(ip) {
  const now = Date.now();
  globalFails.n++;
  const f = failures.get(ip);
  if (!f || now - f.start > 900_000) failures.set(ip, { start: now, n: 1 });
  else f.n++;
}
setInterval(() => {
  const now = Date.now();
  for (const [ip, f] of failures)
    if (now - f.start > 900_000) failures.delete(ip);
}, 60_000).unref();

function readJson(req, limit = 2048) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        resolve(null);
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

// Espera a que se conozca el tamaño (descarga progresiva) o a que acabe la descarga.
function waitMetaOrDone(entry, ms = DOWNLOAD_TIMEOUT_MS) {
  return new Promise((resolve) => {
    if (entry.size || entry.done) return resolve();
    const timer = setTimeout(resolve, ms);
    entry.listeners.add(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function parseRange(range, size) {
  if (!range) return { start: 0, end: size - 1, status: 200 };
  const m = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start;
  let end = size - 1;
  if (m[1] === "") start = Math.max(0, size - Number(m[2]));
  else {
    start = Number(m[1]);
    if (m[2] !== "") end = Math.min(end, Number(m[2]));
  }
  if (start > end || start >= size) return null;
  return { start, end, status: 206 };
}

// Sirve el fichero mientras yt-dlp lo escribe: lee con un descriptor abierto
// (sigue válido tras el rename final) y espera si aún no hay bytes.
async function serveLive(req, res, entry, headers) {
  const r = parseRange(req.headers.range, entry.size);
  if (!r) {
    res.writeHead(416, {
      ...headers,
      "Content-Range": `bytes */${entry.size}`,
    });
    return res.end();
  }
  const out = {
    ...headers,
    "Content-Type": "audio/webm",
    "Accept-Ranges": "bytes",
    "Content-Length": r.end - r.start + 1,
    "Cache-Control": "private, max-age=3600",
  };
  if (r.status === 206)
    out["Content-Range"] = `bytes ${r.start}-${r.end}/${entry.size}`;
  res.writeHead(r.status, out);
  if (req.method === "HEAD") return res.end();
  let closed = false;
  res.on("close", () => (closed = true));
  let fh;
  try {
    let pos = r.start;
    let idleSince = Date.now();
    const buf = Buffer.allocUnsafe(256 * 1024);
    while (pos <= r.end && !closed) {
      if (!fh) {
        try {
          fh = await fsp.open(entry.file, "r");
        } catch {
          // Aún no existe (o ya se renombró): si terminó, se usa el definitivo.
          if (entry.done) fh = await fsp.open(filePath(entry.id), "r");
        }
      }
      let avail = 0;
      if (fh) avail = Math.min((await fh.stat()).size, r.end + 1) - pos;
      if (avail > 0) {
        const n = (await fh.read(buf, 0, Math.min(buf.length, avail), pos))
          .bytesRead;
        if (n > 0) {
          pos += n;
          idleSince = Date.now();
          if (!res.write(buf.subarray(0, n)))
            await new Promise((ok) => res.once("drain", ok));
          continue;
        }
      }
      if (entry.done && !entry.ok) return res.destroy();
      if (Date.now() - idleSince > 30_000) return res.destroy();
      await new Promise((ok) => setTimeout(ok, 40));
    }
    if (!closed) res.end();
  } catch {
    res.destroy();
  } finally {
    await fh?.close().catch(() => {});
  }
}

function serveFile(req, res, file, mime, headers) {
  const size = fs.statSync(file).size;
  const range = req.headers.range;
  let start = 0;
  let end = size - 1;
  let status = 200;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (m[1] === "" && m[2] === "")) {
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` });
      return res.end();
    }
    if (m[1] === "") {
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1]);
      if (m[2] !== "") end = Math.min(end, Number(m[2]));
    }
    if (start > end || start >= size) {
      res.writeHead(416, { ...headers, "Content-Range": `bytes */${size}` });
      return res.end();
    }
    status = 206;
  }
  const out = {
    ...headers,
    "Content-Type": mime,
    "Accept-Ranges": "bytes",
    "Content-Length": end - start + 1,
    "Cache-Control": "private, max-age=3600",
  };
  if (status === 206) out["Content-Range"] = `bytes ${start}-${end}/${size}`;
  res.writeHead(status, out);
  if (req.method === "HEAD") return res.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

let cacheInfo = { t: 0, files: 0, bytes: 0 };
async function cacheStats() {
  if (Date.now() - cacheInfo.t < 30_000) return cacheInfo;
  let files = 0;
  let bytes = 0;
  try {
    for (const n of await fsp.readdir(CACHE_DIR)) {
      if (!n.endsWith(".webm")) continue;
      files++;
      bytes += (await fsp.stat(path.join(CACHE_DIR, n))).size;
    }
  } catch {
    /* caché aún vacía */
  }
  return (cacheInfo = { t: Date.now(), files, bytes });
}

// ---------- operaciones y salud (panel de administración) ----------
const tcpOk = (host, port, ms = 3000) =>
  new Promise((resolve) => {
    const t0 = Date.now();
    const sock = net.connect({ host, port });
    const done = (ok) => {
      sock.destroy();
      resolve({ ok, ms: Date.now() - t0 });
    };
    sock.setTimeout(ms, () => done(false));
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
const httpProbe = async (url, ms = 5000) => {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(ms) });
    return { ok: r.status < 500, ms: Date.now() - t0, status: r.status };
  } catch (e) {
    return {
      ok: false,
      ms: Date.now() - t0,
      error: e.name === "TimeoutError" ? "tiempo agotado" : e.message,
    };
  }
};
let ytdlpVer = { t: 0, v: "" };
const ytdlpVersion = () =>
  new Promise((resolve) => {
    if (Date.now() - ytdlpVer.t < 600_000) return resolve(ytdlpVer.v);
    let out = "";
    let child;
    try {
      child = spawn(YTDLP, ["--version"], {
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      return resolve("");
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), 8000);
    child.stdout.on("data", (c) => (out += c));
    child.on("error", () => (clearTimeout(timer), resolve("")));
    child.on("close", () => {
      clearTimeout(timer);
      ytdlpVer = { t: Date.now(), v: out.trim() };
      resolve(ytdlpVer.v);
    });
  });

let healthCache = { t: 0, v: null };
async function health(force = false) {
  if (!force && healthCache.v && Date.now() - healthCache.t < 15_000)
    return healthCache.v;
  const now = Date.now();
  const checks = [];
  const add = (id, name, status, detail, extra = {}) =>
    checks.push({ id, name, status, detail, ...extra });

  // YouTube
  const retryIn = Math.max(0, Math.ceil((userBlockedUntil - now) / 1000));
  const pausedIn = Math.max(0, Math.ceil((prefetchPausedUntil - now) / 1000));
  const fastIn = FAST.length
    ? Math.max(0, Math.ceil((fastBadUntil - now) / 1000))
    : 0;
  if (retryIn > 0)
    add(
      "youtube",
      "Extracción de YouTube",
      "error",
      `YouTube está bloqueando las canciones nuevas (reintento en ${retryIn} s).`,
      {
        fix: "Espera unos minutos o pulsa «Reintentar ahora». Si pasa a menudo, usa el móvil de casa como salida (guía MOVIL-CASA).",
        actions: ["reset-blocks", "probe-youtube"],
      },
    );
  else if (pausedIn > 0)
    add(
      "youtube",
      "Extracción de YouTube",
      "warn",
      `Las precargas están en pausa ${pausedIn} s por avisos de bloqueo.`,
      {
        fix: "Las canciones que pide la gente siguen funcionando. Pulsa «Reintentar ahora» para reanudar las precargas.",
        actions: ["reset-blocks", "probe-youtube"],
      },
    );
  else if (fastIn > 0)
    add(
      "youtube",
      "Extracción de YouTube",
      "warn",
      `El modo rápido está desactivado ${fastIn} s tras un fallo (va en modo normal).`,
      {
        fix: "Es temporal. Suena igual, solo tarda algo más en empezar.",
        actions: ["reset-blocks"],
      },
    );
  else if (ytStats.fail >= 3 && ytStats.lastFail > ytStats.lastOk)
    add(
      "youtube",
      "Extracción de YouTube",
      "warn",
      `Las últimas extracciones han fallado${ytStats.lastError ? `: ${ytStats.lastError}` : ""}.`,
      {
        fix: "Prueba la extracción. Si falla, actualiza yt-dlp en el servidor (docker compose build --no-cache && docker compose up -d).",
        actions: ["probe-youtube"],
      },
    );
  else
    add(
      "youtube",
      "Extracción de YouTube",
      "ok",
      ytStats.lastOk
        ? `Funciona. Última canción extraída hace ${Math.round((now - ytStats.lastOk) / 1000)} s.`
        : "Sin bloqueos. Aún no se ha extraído ninguna canción desde el arranque.",
      {
        actions: ["probe-youtube"],
      },
    );

  // yt-dlp
  const ver = await ytdlpVersion();
  if (!ver)
    add("ytdlp", "yt-dlp", "error", "No se pudo ejecutar yt-dlp.", {
      fix: "Reconstruye la imagen del servidor: docker compose build --no-cache && docker compose up -d.",
    });
  else {
    const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(ver);
    const age = m ? (now - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86400_000 : 0;
    add(
      "ytdlp",
      "yt-dlp",
      age > 60 ? "warn" : "ok",
      `Versión ${ver}${m ? ` (de hace ${Math.round(age)} días)` : ""}.`,
      age > 60
        ? {
            fix: "YouTube cambia a menudo y una versión antigua falla más. Reconstruye la imagen: docker compose build --no-cache && docker compose up -d.",
          }
        : {},
    );
  }

  // Alternativa gratuita (Piped)
  if (!fallbackOn(env))
    add("piped", "Alternativa gratuita (Piped)", "ok", "Desactivada.");
  else {
    const f = fallbackStats;
    const n = fallbackInstances(env).length;
    if (f.ok + f.fail === 0)
      add(
        "piped",
        "Alternativa gratuita (Piped)",
        "ok",
        `Lista como último recurso (${n} servidores). Aún no se ha usado.`,
      );
    else
      add(
        "piped",
        "Alternativa gratuita (Piped)",
        f.lastOk >= f.lastFail ? "ok" : "warn",
        f.lastOk >= f.lastFail
          ? `Funciona: ${f.ok} canciones salvadas${f.lastInstance ? ` (última vía ${f.lastInstance})` : ""}.`
          : `Sin éxito reciente (${f.fail} intentos fallidos): ${f.lastError}`,
        f.lastOk >= f.lastFail
          ? {}
          : {
              fix: "Son servidores públicos de terceros y YouTube también los bloquea. Puedes cambiar la lista con PIPED_INSTANCES en .env.",
            },
      );
  }

  // Salida a YouTube
  const proxy = String(env.YTDLP_PROXY || "");
  const pm = /^(?:socks5h?|socks4|https?):\/\/(?:[^@/]*@)?([^:/]+):(\d+)/.exec(
    proxy,
  );
  if (!proxy)
    add("exit", "Salida a YouTube", "ok", "Directa desde el servidor.");
  else if (pm) {
    const r = await tcpOk(pm[1], Number(pm[2]));
    const kind = /tailscale/.test(proxy)
      ? "tu móvil (Tailscale)"
      : "Cloudflare WARP";
    add(
      "exit",
      "Salida a YouTube",
      r.ok ? "ok" : "error",
      r.ok ? `Por ${kind}. Responde en ${r.ms} ms.` : `No responde ${kind}.`,
      r.ok
        ? {}
        : {
            fix: /tailscale/.test(proxy)
              ? "Comprueba que el móvil esté en casa, con datos o wifi y con Tailscale conectado (sudo sh check-exit.sh)."
              : "Reinicia el contenedor de WARP: docker compose restart warp.",
          },
    );
  } else
    add(
      "exit",
      "Salida a YouTube",
      "warn",
      "Hay un proxy configurado con un formato que no se puede comprobar.",
    );

  // Proveedor de tokens (bgutil)
  const bg = /base_url=(https?:\/\/\S+)/.exec(EXTRA.join(" "));
  if (bg) {
    const r = await httpProbe(bg[1].replace(/\/$/, "") + "/ping", 4000);
    add(
      "bgutil",
      "Proveedor de tokens (PO token)",
      r.ok ? "ok" : "error",
      r.ok ? `Responde en ${r.ms} ms.` : "No responde.",
      r.ok
        ? {}
        : { fix: "Reinicia el servicio: docker compose restart bgutil." },
    );
  }

  // APIs externas, en paralelo
  const [lr, go] = await Promise.all([
    httpProbe("https://lrclib.net/api/get?artist_name=a&track_name=a"),
    GOOGLE_CLIENT_ID
      ? httpProbe("https://oauth2.googleapis.com/tokeninfo?id_token=x")
      : Promise.resolve(null),
  ]);
  add(
    "lrclib",
    "LRCLIB (letras)",
    lr.ok ? "ok" : "warn",
    lr.ok
      ? `Responde en ${lr.ms} ms.`
      : `No responde${lr.error ? ` (${lr.error})` : ""}.`,
    lr.ok
      ? {}
      : {
          fix: "Es un servicio externo gratuito. Si cae, las letras no cargan; no afecta a la música.",
        },
  );
  if (go)
    add(
      "google",
      "Google (iniciar sesión)",
      go.ok ? "ok" : "error",
      go.ok ? `Responde en ${go.ms} ms.` : "El servidor no llega a Google.",
      go.ok
        ? {}
        : {
            fix: "Sin Google solo se podrá entrar con correo y contraseña. Revisa la conexión del servidor.",
          },
    );
  else
    add(
      "google",
      "Google (iniciar sesión)",
      "warn",
      "No está configurado (falta GOOGLE_CLIENT_ID).",
    );

  // Recursos
  try {
    const st = await fsp.statfs(CACHE_DIR);
    const dfree = st.bavail * st.bsize;
    const dtotal = st.blocks * st.bsize;
    const low = dfree / dtotal < 0.1 || dfree < 2 * 1024 ** 3;
    add(
      "disk",
      "Disco",
      dfree < 500 * 1024 * 1024 ? "error" : low ? "warn" : "ok",
      `${(dfree / 1024 ** 3).toFixed(1)} GB libres de ${(dtotal / 1024 ** 3).toFixed(1)} GB.`,
      low
        ? {
            fix: "Vacía la caché de audio desde aquí o baja CACHE_MAX_MB.",
            actions: ["clear-cache"],
          }
        : {},
    );
  } catch {
    /* sin statfs */
  }
  const free = os.freemem();
  const total = os.totalmem();
  add(
    "memory",
    "Memoria",
    free / total < 0.08 ? "warn" : "ok",
    `${(free / 1024 ** 3).toFixed(1)} GB libres de ${(total / 1024 ** 3).toFixed(1)} GB (el servidor usa ${Math.round(process.memoryUsage().rss / 1048576)} MB).`,
  );
  const load = os.loadavg()[0];
  const cores = os.cpus().length || 1;
  add(
    "cpu",
    "Carga del procesador",
    load / cores > 1.2 ? "warn" : "ok",
    `${load.toFixed(2)} con ${cores} núcleos.`,
    load / cores > 1.2
      ? {
          fix: "Hay muchas extracciones a la vez. Baja MAX_DOWNLOADS o PREFETCH_CONC si se repite.",
        }
      : {},
  );

  const v = {
    checks,
    yt: {
      ok: ytStats.ok,
      fail: ytStats.fail,
      lastOk: ytStats.lastOk,
      lastFail: ytStats.lastFail,
      lastError: ytStats.lastError,
      active,
      waiting: waiting.length,
      prefetchQueue: prefetchQueue.length + bulkQueue.length,
    },
    checkedAt: now,
  };
  healthCache = { t: now, v };
  return v;
}

function warmBulk(ids, quality = "high") {
  let n = 0;
  for (const raw of ids) {
    if (!/^[\w-]{11}$/.test(raw)) continue;
    const key = cacheKey(raw, quality);
    if (fs.existsSync(filePath(key)) || inflight.has(key)) continue;
    if (bulkQueue.includes(key) || prefetchQueue.includes(key)) continue;
    if (bulkQueue.length >= 400) break;
    bulkQueue.push(key);
    n++;
  }
  pumpPrefetch();
  return { queued: n, pending: bulkQueue.length };
}

async function probeYoutube() {
  const t0 = Date.now();
  const args = [
    "--simulate",
    "--no-warnings",
    "-q",
    "--no-playlist",
    "--socket-timeout",
    "15",
    "--print",
    "%(title)s",
    ...EXTRA,
    "https://www.youtube.com/watch?v=jNQXAC9IVRw",
  ];
  return await new Promise((resolve) => {
    let out = "";
    let err = "";
    let child;
    try {
      child = spawn(YTDLP, args, { stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      return resolve({ ok: false, ms: 0, error: e.message });
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), 40_000);
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (err += c));
    child.on(
      "error",
      (e) => (
        clearTimeout(timer),
        resolve({
          ok: false,
          ms: Date.now() - t0,
          error: `no se pudo lanzar yt-dlp: ${e.message}`,
        })
      ),
    );
    child.on("close", (code) => {
      clearTimeout(timer);
      const ms = Date.now() - t0;
      if (code === 0 && out.trim()) return resolve({ ok: true, ms });
      const line = (
        err
          .split("\n")
          .reverse()
          .find((l) => /ERROR/.test(l)) ||
        err.trim().split("\n").pop() ||
        "sin detalle"
      ).slice(0, 240);
      resolve({ ok: false, ms, error: redact(line) });
    });
  });
}

async function clearCache() {
  let removed = 0;
  let bytes = 0;
  try {
    for (const n of await fsp.readdir(CACHE_DIR)) {
      if (!n.endsWith(".webm")) continue;
      if (inflight.has(n.slice(0, -5))) continue;
      const p = path.join(CACHE_DIR, n);
      try {
        const st = await fsp.stat(p);
        await fsp.rm(p, { force: true });
        removed++;
        bytes += st.size;
      } catch {
        /* ya no estaba */
      }
    }
  } catch {
    /* caché inexistente */
  }
  cacheInfo = { t: 0, files: 0, bytes: 0 };
  healthCache = { t: 0, v: null };
  return { removed, bytes };
}

function resetBlocks() {
  userBlockedUntil = 0;
  prefetchPausedUntil = 0;
  fastBadUntil = 0;
  blockHits.length = 0;
  healthCache = { t: 0, v: null };
  setTimeout(pumpPrefetch, 0);
  return { ok: true };
}

const accounts = await createAccounts({
  token: TOKEN,
  dataDir: DATA_DIR,
  accessPassword: ACCESS_PASSWORD,
  adminPassword: env.ADMIN_PASSWORD || ACCESS_PASSWORD,
  ops: {
    health,
    probeYoutube,
    clearCache,
    resetBlocks,
    logs: getLogs,
    metrics: getMetrics,
    warmBulk,
  },
  info: async () => {
    const c = await cacheStats();
    return {
      uptime: Math.round(process.uptime()),
      node: process.version,
      cache: { files: c.files, bytes: c.bytes, max: CACHE_MAX },
    };
  },
  requireCode: env.REQUIRE_CODE === "1",
  googleClientId: GOOGLE_CLIENT_ID,
  sessionDays: SESSION_DAYS,
  safeEqual,
  sha256,
});

const server = http.createServer(async (req, res) => {
  const t0 = Date.now();
  res.on("finish", () => {
    if (!(req.url || "").startsWith("/admin"))
      hit(res.statusCode, Date.now() - t0);
  });
  const cors = corsHeaders(req);
  const text = (code, body) => {
    res.writeHead(code, {
      ...cors,
      "Content-Type": "text/plain; charset=utf-8",
    });
    res.end(body);
  };
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    const url = new URL(req.url, "http://x");
    const ip = clientIp(req);
    // Si hay lista de orígenes, el navegador debe enviar uno permitido.
    const originBlocked =
      ORIGINS.length &&
      req.headers.origin &&
      !cors["Access-Control-Allow-Origin"];

    if (req.method === "POST" && url.pathname === "/login") {
      if (!ACCESS_PASSWORD) return text(404, "no encontrado");
      if (originBlocked) return text(403, "origen no permitido");
      if (loginBlocked(ip))
        return text(429, "demasiados intentos, espera unos minutos");
      const body = await readJson(req);
      const pw =
        body && typeof body.password === "string"
          ? body.password.slice(0, 200)
          : "";
      if (!pw || !safeEqual(sha256(pw), sha256(ACCESS_PASSWORD))) {
        loginFailed(ip);
        await new Promise((r) => setTimeout(r, 400));
        return text(401, "contraseña incorrecta");
      }
      failures.delete(ip);
      res.writeHead(200, {
        ...cors,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      return res.end(JSON.stringify(makeSession()));
    }

    if (
      url.pathname.startsWith("/auth/") ||
      url.pathname.startsWith("/me/") ||
      url.pathname.startsWith("/admin/") ||
      url.pathname.startsWith("/app/")
    ) {
      const handled = await accounts.handle({
        req,
        res,
        url,
        ip,
        json: (code, obj) => {
          res.writeHead(code, {
            ...cors,
            "Content-Type": "application/json",
            "Cache-Control": "no-store",
          });
          res.end(JSON.stringify(obj));
        },
        text,
        readJson,
        loginBlocked,
        loginFailed,
        originBlocked,
      });
      if (handled) return;
      return text(404, "no encontrado");
    }

    if (req.method !== "GET" && req.method !== "HEAD")
      return text(405, "método no permitido");
    if (url.pathname === "/health") return text(200, "ok");

    const m = /^\/([^/]+)\/(stream|prefetch|check|status)(?:\/([^/]+))?$/.exec(
      url.pathname,
    );
    let seg = "";
    try {
      seg = m ? decodeURIComponent(m[1]) : "";
    } catch {
      /* segmento mal codificado: se trata como no válido */
    }
    if (!m || !seg || !authorized(seg)) return text(404, "no encontrado");
    if (originBlocked) return text(403, "origen no permitido");
    if (rateLimited(ip)) return text(429, "demasiadas peticiones");
    const [, , kind, id] = m;
    if (kind === "check") return text(200, "ok");
    if ((kind === "stream" || kind === "prefetch") && accounts.maintenance().on)
      return text(503, "en mantenimiento");
    if (kind === "status") {
      const retryIn = Math.max(
        0,
        Math.ceil((userBlockedUntil - Date.now()) / 1000),
      );
      const proxy = String(env.YTDLP_PROXY || "");
      const exit = /tailscale/.test(proxy)
        ? "movil"
        : proxy
          ? "warp"
          : "directo";
      return text(200, JSON.stringify({ blocked: retryIn > 0, retryIn, exit }));
    }
    if (!id) return text(404, "no encontrado");
    if (!ID_RE.test(id)) return text(400, "videoId no válido");
    // Calidad pedida (?q=low|normal|high): cada una tiene su propia copia en la caché.
    const q = url.searchParams.get("q");
    const key = cacheKey(id, q === "low" || q === "normal" ? q : "high");

    const file = filePath(key);
    if (kind === "prefetch") {
      if (fs.existsSync(file)) return text(200, "ok");
      // La precarga va de una en una y solo con el servidor libre: varias extracciones
      // a la vez se pelean por la CPU y retrasan la canción que se está pidiendo de verdad.
      if (!inflight.has(key)) {
        const qi = prefetchQueue.indexOf(key);
        if (qi >= 0) prefetchQueue.splice(qi, 1); // se recoloca (p. ej. como urgente)
        if (url.searchParams.get("p") === "1") prefetchQueue.unshift(key);
        else if (prefetchQueue.length < 80) prefetchQueue.push(key);
        if (prefetchQueue.length > 80) prefetchQueue.length = 80;
        pumpPrefetch();
      }
      return text(202, "en cola");
    }
    if (!fs.existsSync(file)) {
      const qi = prefetchQueue.indexOf(key);
      if (qi >= 0) prefetchQueue.splice(qi, 1);
      if (Date.now() < userBlockedUntil && !inflight.has(key))
        return text(503, "bloqueo temporal de YouTube");
      prefetching.delete(key); // si ya se estaba precargando, ahora es una petición real
      const job = download(key);
      const entry = live.get(key);
      if (entry) {
        await waitMetaOrDone(entry);
        if (entry.size && !entry.done)
          return void (await serveLive(req, res, entry, cors));
      }
      const ok = await job;
      if (!ok || !fs.existsSync(file)) return text(502, "descarga fallida");
    }
    const now = new Date();
    fsp.utimes(file, now, now).catch(() => {});
    serveFile(req, res, file, await sniffMime(file), cors);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) text(500, "error interno");
    else res.destroy();
  }
});

async function pruneCache() {
  try {
    const names = (await fsp.readdir(CACHE_DIR)).filter((n) =>
      n.endsWith(".webm"),
    );
    const items = [];
    for (const n of names) {
      const p = path.join(CACHE_DIR, n);
      const st = await fsp.stat(p);
      items.push({ p, size: st.size, t: st.mtimeMs, id: n.slice(0, -5) });
    }
    items.sort((a, b) => a.t - b.t);
    let total = items.reduce((s, i) => s + i.size, 0);
    const now = Date.now();
    for (const it of items) {
      if (inflight.has(it.id)) continue;
      if (total > CACHE_MAX || now - it.t > CACHE_TTL) {
        await fsp.rm(it.p, { force: true });
        total -= it.size;
      }
    }
  } catch (e) {
    console.error("limpieza de caché:", e.message);
  }
}
setInterval(pruneCache, 5 * 60_000).unref();

startMetrics(() => ({
  active,
  waiting: waiting.length,
  queue: prefetchQueue.length,
}));
server.listen(PORT, () =>
  console.log(`NIVU stream server en :${PORT} (caché ${CACHE_DIR})`),
);
