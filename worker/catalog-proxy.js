/**
 * Proxy de catálogo de NIVU Music (Cloudflare Worker, plan gratuito).
 *
 * El navegador no puede hablar directamente con YouTube Music por CORS. Este
 * Worker reenvía SOLO las consultas de catálogo (búsqueda, exploración, cola
 * "siguiente") y añade las cabeceras necesarias. No guarda datos ni cuentas.
 *
 * Variables:
 *   ALLOWED_ORIGINS  Orígenes permitidos separados por comas, p. ej.
 *                    "https://nivu.example.com,http://localhost:1420".
 *                    Si no se define, se permite cualquier origen (solo pruebas).
 */
const UPSTREAM = "https://music.youtube.com/youtubei/v1/";
const ALLOWED_ENDPOINTS = new Set([
  "browse",
  "search",
  "next",
  "music/get_search_suggestions",
]);
const CLIENT_VERSION = "1.20260510.02.00";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const list = (env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = list.length === 0 ? "*" : list.includes(origin) ? origin : "";
  return {
    "Access-Control-Allow-Origin": allowed || "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Goog-Visitor-Id",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (cors["Access-Control-Allow-Origin"] === "null") {
      return new Response("Origen no permitido", { status: 403, headers: cors });
    }
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/innertube\/(.+)$/);
    if (request.method !== "POST" || !match || !ALLOWED_ENDPOINTS.has(match[1])) {
      return new Response("No encontrado", { status: 404, headers: cors });
    }
    const body = await request.text();
    if (body.length > 20000) {
      return new Response("Petición demasiado grande", { status: 413, headers: cors });
    }
    const headers = {
      "Content-Type": "application/json",
      "User-Agent": UA,
      "X-YouTube-Client-Name": "67",
      "X-YouTube-Client-Version": CLIENT_VERSION,
      Origin: "https://music.youtube.com",
      Referer: "https://music.youtube.com/",
      "Accept-Language": "en-US,en;q=0.9",
      "X-Origin": "https://music.youtube.com",
    };
    const visitor = request.headers.get("X-Goog-Visitor-Id");
    if (visitor) headers["X-Goog-Visitor-Id"] = visitor;

    const upstream = await fetch(
      `${UPSTREAM}${match[1]}?prettyPrint=false${url.search ? "&" + url.search.slice(1) : ""}`,
      { method: "POST", headers, body },
    );
    return new Response(upstream.body, {
      status: upstream.status,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  },
};
