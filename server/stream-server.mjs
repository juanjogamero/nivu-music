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
 *   TOKEN            (obligatoria) secreto que forma parte de la URL: /TOKEN/stream/ID
 *   ALLOWED_ORIGINS  orígenes web permitidos, separados por comas (sin definir = todos)
 *   PORT             por defecto 8787
 *   CACHE_DIR        por defecto ./cache
 *   CACHE_MAX_MB     tamaño máximo de la caché, por defecto 2048
 *   CACHE_TTL_MIN    minutos que se conserva una canción, por defecto 360
 *   YTDLP_BIN        por defecto "yt-dlp"
 *   YTDLP_COOKIES    ruta opcional a un cookies.txt (ver README si YouTube pide verificación)
 *   YTDLP_EXTRA_ARGS argumentos extra para yt-dlp (p. ej. "--js-runtimes node")
 *   MAX_DOWNLOADS    descargas simultáneas, por defecto 4
 *   RATE_PER_MIN     peticiones por minuto y por IP, por defecto 120
 */
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";

const env = process.env;
const TOKEN = env.TOKEN || "";
if (TOKEN.length < 16) {
  console.error("Define TOKEN con al menos 16 caracteres aleatorios.");
  process.exit(1);
}
const PORT = Number(env.PORT || 8787);
const CACHE_DIR = path.resolve(env.CACHE_DIR || "./cache");
const CACHE_MAX = Number(env.CACHE_MAX_MB || 2048) * 1024 * 1024;
const CACHE_TTL = Number(env.CACHE_TTL_MIN || 360) * 60_000;
const YTDLP = env.YTDLP_BIN || "yt-dlp";
const COOKIES = env.YTDLP_COOKIES || "";
const EXTRA = (env.YTDLP_EXTRA_ARGS || "").split(/\s+/).filter(Boolean);
const MAX_DOWNLOADS = Number(env.MAX_DOWNLOADS || 4);
const RATE = Number(env.RATE_PER_MIN || 120);
const ORIGINS = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
const DOWNLOAD_TIMEOUT_MS = 120_000;

const ID_RE = /^[A-Za-z0-9_-]{1,31}$/;
/** id -> Promise<boolean> de descargas en curso (evita duplicarlas). */
const inflight = new Map();
let active = 0;
const waiting = [];

// Vaciar el contenido (no la carpeta: en Docker es un punto de montaje y no se puede borrar).
await fsp.mkdir(CACHE_DIR, { recursive: true });
for (const name of await fsp.readdir(CACHE_DIR)) {
  await fsp.rm(path.join(CACHE_DIR, name), { recursive: true, force: true });
}

const filePath = (id) => path.join(CACHE_DIR, `${id}.webm`);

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

function download(id) {
  if (inflight.has(id)) return inflight.get(id);
  const job = (async () => {
    await acquireSlot();
    // yt-dlp decide la extensión final, así que descarga en una carpeta propia
    // y después se localiza el fichero resultante.
    const work = path.join(CACHE_DIR, `.dl-${id}`);
    const final = filePath(id);
    try {
      const args = [
        "-f", "bestaudio[ext=webm][protocol^=http]/bestaudio[protocol^=http]/bestaudio",
        "--no-playlist", "--no-warnings", "--no-part", "-q",
        "--retries", "5", "--extractor-retries", "3", "--socket-timeout", "15",
        "-o", path.join(work, "audio.%(ext)s"),
      ];
      args.push(...EXTRA);
      args.push(`https://www.youtube.com/watch?v=${id}`);
      await fsp.rm(work, { recursive: true, force: true });
      await fsp.mkdir(work, { recursive: true });
      // yt-dlp reescribe el fichero de cookies al terminar: se le da una copia
      // por descarga (el original puede estar montado en solo lectura).
      if (COOKIES) {
        try {
          if ((await fsp.stat(COOKIES)).size > 0) {
            const copy = path.join(work, "cookies.txt");
            await fsp.copyFile(COOKIES, copy);
            args.splice(args.length - 1, 0, "--cookies", copy);
          }
        } catch (e) {
          console.error(`[stream] cookies no utilizables (${e.code || e.message})`);
        }
      }
      const child = spawn(YTDLP, args, { stdio: ["ignore", "ignore", "inherit"] });
      const ok = await new Promise((resolve) => {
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
      if (!ok) return false;
      const out = (await fsp.readdir(work)).find((n) => n.startsWith("audio.") && !n.endsWith(".part"));
      if (!out) {
        console.error(`[stream] ${id}: yt-dlp terminó sin generar audio`);
        return false;
      }
      await fsp.rename(path.join(work, out), final);
      return true;
    } catch (e) {
      console.error(`[stream] ${id}: ${e.message}`);
      return false;
    } finally {
      await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
      releaseSlot();
      inflight.delete(id);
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
  const allowed = ORIGINS.length === 0 ? "*" : ORIGINS.includes(origin) ? origin : "";
  const h = {
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range",
    "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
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
  for (const [ip, b] of buckets) if (now - b.start > 120_000) buckets.delete(ip);
}, 60_000).unref();

function sameToken(a) {
  const x = Buffer.from(a);
  const y = Buffer.from(TOKEN);
  return x.length === y.length && timingSafeEqual(x, y);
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

const server = http.createServer(async (req, res) => {
  const cors = corsHeaders(req);
  const text = (code, body) => {
    res.writeHead(code, { ...cors, "Content-Type": "text/plain; charset=utf-8" });
    res.end(body);
  };
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    if (req.method !== "GET" && req.method !== "HEAD") return text(405, "método no permitido");
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/health") return text(200, "ok");

    const m = /^\/([^/]+)\/(stream|prefetch)\/([^/]+)$/.exec(url.pathname);
    if (!m || !sameToken(decodeURIComponent(m[1]))) return text(404, "no encontrado");
    // Si hay lista de orígenes, el navegador debe enviar uno permitido.
    if (ORIGINS.length && req.headers.origin && !cors["Access-Control-Allow-Origin"]) {
      return text(403, "origen no permitido");
    }
    const ip = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").toString().split(",")[0].trim();
    if (rateLimited(ip)) return text(429, "demasiadas peticiones");
    const [, , kind, id] = m;
    if (!ID_RE.test(id)) return text(400, "videoId no válido");

    const file = filePath(id);
    if (kind === "prefetch") {
      if (fs.existsSync(file)) return text(200, "ok");
      void download(id);
      return text(202, "descargando");
    }
    if (!fs.existsSync(file)) {
      const ok = await download(id);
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
    const names = (await fsp.readdir(CACHE_DIR)).filter((n) => n.endsWith(".webm"));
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

server.listen(PORT, () => console.log(`NIVU stream server en :${PORT} (caché ${CACHE_DIR})`));
