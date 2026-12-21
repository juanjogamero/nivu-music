// Pruebas del login y las sesiones: `node --test server/test`
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TOKEN = "0123456789abcdef0123456789abcdef";
const PASSWORD = "clave-de-prueba-123";
const PORT = 18900 + Math.floor(Math.random() * 500);
const BASE = `http://127.0.0.1:${PORT}`;
const ORIGIN = "https://web.ejemplo";
let proc;
let dir;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nivu-"));
  const fake = path.join(dir, "fake-ytdlp");
  fs.writeFileSync(
    fake,
    `#!/bin/bash\nout=""; prev=""\nfor a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done\nprintf 'AUDIO0123456789' > "\${out/\\%(ext)s/webm}"\n`,
    { mode: 0o755 },
  );
  proc = spawn(process.execPath, [path.join(import.meta.dirname, "..", "stream-server.mjs")], {
    env: {
      ...process.env,
      TOKEN,
      ACCESS_PASSWORD: PASSWORD,
      ALLOWED_ORIGINS: ORIGIN,
      PORT: String(PORT),
      CACHE_DIR: path.join(dir, "cache"),
      YTDLP_BIN: fake,
    },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("el servidor no arrancó");
});
after(() => {
  proc?.kill();
  fs.rmSync(dir, { recursive: true, force: true });
});

const login = (password, extra = {}) =>
  fetch(`${BASE}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...extra },
    body: JSON.stringify({ password }),
  });

test("login correcto devuelve una sesión que sirve para audio", async () => {
  const r = await login(PASSWORD);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), ORIGIN);
  const { session, expires } = await r.json();
  assert.match(session, /^s\.\d+\.[A-Za-z0-9_-]{43}$/);
  assert.ok(expires * 1000 > Date.now());
  assert.equal((await fetch(`${BASE}/${session}/check`)).status, 200);
  const a = await fetch(`${BASE}/${session}/stream/dQw4w9WgXcQ`, { headers: { Range: "bytes=0-3" } });
  assert.equal(a.status, 206);
  assert.equal(await a.text(), "AUDI");
});

test("el acceso directo con TOKEN sigue funcionando", async () => {
  assert.equal((await fetch(`${BASE}/${TOKEN}/check`)).status, 200);
});

test("sesión manipulada, caducada o inventada: 404", async () => {
  const { session } = await (await login(PASSWORD, { "X-Real-IP": "9.9.9.1" })).json();
  const [s, exp, sig] = session.split(".");
  const tampered = `${s}.${Number(exp) + 1000}.${sig}`;
  assert.equal((await fetch(`${BASE}/${tampered}/check`)).status, 404);
  const past = Math.floor(Date.now() / 1000) - 10;
  const expired = `s.${past}.${createHmac("sha256", TOKEN).update(`nivu-session|${past}`).digest("base64url")}`;
  assert.equal((await fetch(`${BASE}/${expired}/check`)).status, 404);
  assert.equal((await fetch(`${BASE}/cualquier-cosa/check`)).status, 404);
  assert.equal((await fetch(`${BASE}/%E0%A4%A/check`)).status, 404);
});

test("sesión firmada con otro secreto no vale", async () => {
  const exp = Math.floor(Date.now() / 1000) + 1000;
  const forged = `s.${exp}.${createHmac("sha256", "otro-secreto-distinto-123456").update(`nivu-session|${exp}`).digest("base64url")}`;
  assert.equal((await fetch(`${BASE}/${forged}/check`)).status, 404);
});

test("origen no permitido: 403 en login y en stream", async () => {
  const r = await login(PASSWORD, { Origin: "https://malo.ejemplo", "X-Real-IP": "9.9.9.2" });
  assert.equal(r.status, 403);
  const a = await fetch(`${BASE}/${TOKEN}/stream/dQw4w9WgXcQ`, { headers: { Origin: "https://malo.ejemplo" } });
  assert.equal(a.status, 403);
});

test("preflight de POST /login permitido", async () => {
  const r = await fetch(`${BASE}/login`, {
    method: "OPTIONS",
    headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST" },
  });
  assert.equal(r.status, 204);
  assert.match(r.headers.get("access-control-allow-methods"), /POST/);
  assert.match(r.headers.get("access-control-allow-headers"), /Content-Type/);
});

test("contraseña incorrecta o cuerpo inválido: 401, y bloqueo tras 8 fallos por IP", async () => {
  const ip = { "X-Real-IP": "7.7.7.7" };
  for (let i = 0; i < 8; i++) assert.equal((await login("mala", ip)).status, 401);
  assert.equal((await login("mala", ip)).status, 429);
  // aunque ahora acierte, esa IP sigue bloqueada
  assert.equal((await login(PASSWORD, ip)).status, 429);
  // otra IP no se ve afectada
  assert.equal((await login(PASSWORD, { "X-Real-IP": "7.7.7.8" })).status, 200);
  const bad = await fetch(`${BASE}/login`, { method: "POST", body: "no es json", headers: { "X-Real-IP": "7.7.7.9" } });
  assert.equal(bad.status, 401);
});

test("X-Forwarded-For falso no sirve para esquivar el límite", async () => {
  for (let i = 0; i < 8; i++) await login("mala", { "X-Real-IP": "6.6.6.6", "X-Forwarded-For": `1.1.1.${i}` });
  assert.equal((await login("mala", { "X-Real-IP": "6.6.6.6", "X-Forwarded-For": "2.2.2.2" })).status, 429);
});

test("GET /login y rutas sin token no funcionan", async () => {
  assert.equal((await fetch(`${BASE}/login`)).status, 404);
  assert.equal((await fetch(`${BASE}/stream/dQw4w9WgXcQ`)).status, 404);
  assert.equal((await fetch(`${BASE}/health`)).status, 200);
});
