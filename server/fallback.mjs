// Alternativa gratuita cuando yt-dlp está bloqueado: pide el audio a instancias públicas
// de Piped (otros servidores con IP distinta que extraen y reenvían el audio).
// Es frágil por naturaleza (YouTube también las bloquea), por eso solo se usa como último recurso.
import fsp from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import path from "node:path";

export const fallbackStats = {
  ok: 0,
  fail: 0,
  lastOk: 0,
  lastFail: 0,
  lastError: "",
  lastInstance: "",
};

const DEFAULTS = [
  "https://pipedapi.kavin.rocks",
  "https://api.piped.private.coffee",
  "https://pipedapi.adminforge.de",
  "https://pipedapi.leptons.xyz",
  "https://pipedapi.nosebs.ru",
];

export function instances(env) {
  const list = String(env.PIPED_INSTANCES || "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter((s) =>
      /^(https:\/\/[\w.-]+|http:\/\/127\.0\.0\.1)(:\d+)?$/.test(s),
    );
  return list.length ? list : DEFAULTS;
}

let listCache = { t: 0, v: [] };

/** Lista viva de instancias (la publica el propio proyecto Piped); se cachea 1 h. */
async function liveInstances() {
  if (Date.now() - listCache.t < 3600_000) return listCache.v;
  listCache = { t: Date.now(), v: listCache.v };
  try {
    const arr = await getJson("https://piped-instances.kavin.rocks/", 8000);
    const v = (Array.isArray(arr) ? arr : [])
      .filter((i) => i && typeof i.api_url === "string")
      .sort((a, b) => (b.uptime_30d || 0) - (a.uptime_30d || 0))
      .map((i) => i.api_url.replace(/\/+$/, ""))
      .filter((u) => /^https:\/\/[\w.-]+(:\d+)?$/.test(u))
      .slice(0, 8);
    listCache = { t: Date.now(), v };
  } catch {
    /* sin lista viva: se usan las fijas */
  }
  return listCache.v;
}

export const enabled = (env) => env.FALLBACK_PIPED === "1";

function pick(streams, quality) {
  const a = streams
    .filter(
      (s) =>
        s &&
        typeof s.url === "string" &&
        /^(https:\/\/|http:\/\/127\.0\.0\.1)/.test(s.url) &&
        /^audio\//.test(String(s.mimeType || "")) &&
        !s.videoOnly,
    )
    .sort((x, y) => (y.bitrate || 0) - (x.bitrate || 0));
  if (!a.length) return null;
  if (quality === "low") return a[a.length - 1];
  if (quality === "normal")
    return a.find((s) => (s.bitrate || 0) <= 130_000) || a[a.length - 1];
  return a[0];
}

async function getJson(url, ms) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(ms),
    headers: { "user-agent": "Mozilla/5.0 NIVU", accept: "application/json" },
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** Descarga el audio de `videoId` a `dir/audio.<ext>`. Devuelve true si lo consigue. */
export async function fetchAudio({ videoId, quality, dir, env, log }) {
  if (!/^[\w-]{11}$/.test(videoId)) return false;
  const errs = [];
  const custom = String(env.PIPED_INSTANCES || "").trim();
  const list = custom
    ? instances(env)
    : [...new Set([...(await liveInstances()), ...instances(env)])].slice(
        0,
        10,
      );
  for (const base of list) {
    try {
      const info = await getJson(`${base}/streams/${videoId}`, 12_000);
      if (info.error) throw new Error(String(info.message || info.error));
      const s = pick(info.audioStreams || [], quality);
      if (!s) throw new Error("sin audio");
      const res = await fetch(s.url, {
        signal: AbortSignal.timeout(90_000),
        headers: { "user-agent": "Mozilla/5.0 NIVU" },
      });
      if (!res.ok || !res.body) throw new Error(`audio HTTP ${res.status}`);
      const ext = /mp4|m4a/.test(String(s.mimeType)) ? "m4a" : "webm";
      const file = path.join(dir, `audio.${ext}`);
      await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
      const size = (await fsp.stat(file)).size;
      if (size < 20_000) throw new Error("audio vacío");
      fallbackStats.ok++;
      fallbackStats.lastOk = Date.now();
      fallbackStats.lastInstance = new URL(base).host;
      log?.(`alternativa gratuita OK vía ${new URL(base).host} (${size} B)`);
      return true;
    } catch (e) {
      errs.push(
        `${new URL(base).host}: ${e.cause?.code || e.cause?.message || e.message}`,
      );
      await fsp.rm(path.join(dir, "audio.m4a"), { force: true });
      await fsp.rm(path.join(dir, "audio.webm"), { force: true });
    }
  }
  fallbackStats.fail++;
  fallbackStats.lastFail = Date.now();
  const lastErr = errs.join(" | ") || "sin instancias";
  fallbackStats.lastError = lastErr.slice(0, 600);
  log?.(`alternativa gratuita sin éxito (${lastErr.slice(0, 600)})`);
  return false;
}
