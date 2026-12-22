// Descarga progresiva: `node --test server/test/progressive.test.mjs`
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TOKEN = "fedcba9876543210fedcba9876543210";
const PORT = 19500 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const SIZE = 400_000; // el falso yt-dlp escribe 4 trozos de 100 000 B con pausas
let proc;
let dir;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nivu-prog-"));
  const fake = path.join(dir, "fake-ytdlp");
  fs.writeFileSync(
    fake,
    `#!/bin/bash
out=""; prev=""
for a in "$@"; do [ "$prev" = "-o" ] && out="\${a/\\%(ext)s/webm}"; prev="$a"; done
echo "$*" >> "\${CALLS_LOG}"
case "$*" in *retryme*tv_simply*|*tv_simply*retryme*) exit 1;; esac
case "$*" in *failme*) echo "NIVU_META ${SIZE} webm"; head -c 1000 /dev/zero > "$out"; sleep 0.3; exit 1;; esac
echo "NIVU_META ${SIZE} webm"
: > "$out"
for i in 1 2 3 4; do head -c 100000 /dev/zero | tr '\\0' "$(printf "\\\\$(printf %o $((64+i)))")" >> "$out"; sleep 0.4; done
`,
    { mode: 0o755 },
  );
  proc = spawn(process.execPath, [path.join(import.meta.dirname, "..", "stream-server.mjs")], {
    env: { ...process.env, TOKEN, PORT: String(PORT), CACHE_DIR: path.join(dir, "cache"), YTDLP_BIN: fake, CALLS_LOG: path.join(dir, "calls.log") },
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

test("empieza a servir antes de que termine la descarga y con Content-Length exacto", async () => {
  const t0 = Date.now();
  const r = await fetch(`${BASE}/${TOKEN}/stream/AAAAAAAAAAA`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-length"), String(SIZE));
  const reader = r.body.getReader();
  const first = await reader.read();
  const tFirst = Date.now() - t0;
  assert.ok(first.value.length > 0);
  assert.ok(tFirst < 1200, `primer byte tardó ${tFirst} ms (la descarga completa tarda ~1600 ms)`);
  let total = first.value.length;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
  }
  assert.equal(total, SIZE);
});

test("Range sobre una descarga en curso devuelve 206 con el trozo pedido", async () => {
  const id = "BBBBBBBBBBB";
  const warm = fetch(`${BASE}/${TOKEN}/prefetch/${id}`);
  await warm;
  await new Promise((r) => setTimeout(r, 300));
  const r = await fetch(`${BASE}/${TOKEN}/stream/${id}`, { headers: { Range: "bytes=150000-150009" } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get("content-range"), `bytes 150000-150009/${SIZE}`);
  const body = Buffer.from(await r.arrayBuffer());
  assert.equal(body.length, 10);
  assert.equal(body.toString(), "BBBBBBBBBB");
});

test("segunda petición con la descarga ya terminada sirve del disco", async () => {
  await new Promise((r) => setTimeout(r, 2200));
  const r = await fetch(`${BASE}/${TOKEN}/stream/AAAAAAAAAAA`, { headers: { Range: "bytes=0-3" } });
  assert.equal(r.status, 206);
  assert.equal(Buffer.from(await r.arrayBuffer()).toString(), "BBBB".replace(/B/g, "A"));
});

test("si yt-dlp falla a medias la conexión se corta (no se sirve basura)", async () => {
  const r = await fetch(`${BASE}/${TOKEN}/stream/failmeXXXXX`);
  let err = null;
  try {
    await r.arrayBuffer();
  } catch (e) {
    err = e;
  }
  assert.ok(err || r.status === 502, "debe fallar o devolver 502");
});

test("si falla el modo rápido se reintenta en modo normal y después se salta un rato", async () => {
  const r = await fetch(`${BASE}/${TOKEN}/stream/retryme_000`);
  assert.equal(r.status, 200);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.length, SIZE);
  const r2 = await fetch(`${BASE}/${TOKEN}/stream/retryme_001`);
  assert.equal(r2.status, 200);
  assert.equal(Buffer.from(await r2.arrayBuffer()).length, SIZE);
  const calls = fs.readFileSync(path.join(dir, "calls.log"), "utf8").split("\n");
  const fast = (id) => calls.filter((l) => l.includes(id) && l.includes("tv_simply")).length;
  const all = (id) => calls.filter((l) => l.includes(id)).length;
  assert.equal(fast("retryme_000"), 1, "la primera canción prueba el modo rápido");
  assert.equal(all("retryme_000"), 2, "y se reintenta en modo normal");
  assert.equal(fast("retryme_001"), 0, "la segunda se salta el modo rápido");
  assert.equal(all("retryme_001"), 1);
});

test("si YouTube bloquea: precargas en pausa, 503 inmediato con /status y recuperación tras el respiro", async () => {
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "nivu-block-"));
  const fake2 = path.join(d2, "fake-ytdlp");
  fs.writeFileSync(
    fake2,
    `#!/bin/bash
out=""; prev=""
for a in "$@"; do [ "$prev" = "-o" ] && out="\${a/\\%(ext)s/webm}"; prev="$a"; done
echo "$*" >> "${path.join(d2, "calls.log")}"
case "$*" in *bad_*) echo "WARNING: [youtube] Unable to download API page: HTTP Error 403: Forbidden" >&2; exit 1;; esac
echo "NIVU_META 1000 webm"; head -c 1000 /dev/zero > "$out"
`,
    { mode: 0o755 },
  );
  const port = PORT + 7;
  const p2 = spawn(process.execPath, [path.join(import.meta.dirname, "..", "stream-server.mjs")], {
    env: { ...process.env, TOKEN, PORT: String(port), CACHE_DIR: path.join(d2, "cache"), YTDLP_BIN: fake2, PREFETCH_GAP_MS: "0", YTDLP_FAST_ARGS: "", USER_BLOCK_COOLDOWN_MS: "2500" },
    stdio: "ignore",
  });
  try {
    for (let i = 0; i < 50; i++) {
      try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    const b = `http://127.0.0.1:${port}/${TOKEN}`;
    for (const id of ["bad_1", "bad_2", "bad_3"]) await fetch(`${b}/stream/${id}`).then((r) => r.arrayBuffer());
    await fetch(`${b}/prefetch/okpre_1`);
    await new Promise((r) => setTimeout(r, 1200));
    const calls = fs.readFileSync(path.join(d2, "calls.log"), "utf8");
    assert.ok(!calls.includes("okpre_1"), "con bloqueos activos la precarga no debe lanzar yt-dlp");
    const st = await (await fetch(`${b}/status`)).json();
    assert.equal(st.blocked, true, "/status avisa del bloqueo");
    const r0 = await fetch(`${b}/stream/user_1`);
    assert.equal(r0.status, 503, "durante el respiro se responde 503 sin lanzar yt-dlp");
    assert.ok(!fs.readFileSync(path.join(d2, "calls.log"), "utf8").includes("user_1"));
    await new Promise((r) => setTimeout(r, 1500));
    const r = await fetch(`${b}/stream/user_1`);
    assert.equal(r.status, 200, "pasado el respiro se prueba y funciona");
    await r.arrayBuffer();
    const st2 = await (await fetch(`${b}/status`)).json();
    assert.equal(st2.blocked, false, "tras un éxito se limpia el bloqueo");
  } finally {
    p2.kill();
  }
});
