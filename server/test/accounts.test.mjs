// Pruebas de cuentas, sincronización, «escuchar juntos» y calidades: `node --test server/test`
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TOKEN = "0123456789abcdef0123456789abcdef";
const CODE = "codigo-de-invitacion-1";
const PORT = 19500 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
let proc;
let dir;
let n = 0;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "nivu-acc-"));
  const fake = path.join(dir, "fake-ytdlp");
  // El «yt-dlp» falso escribe en el audio el formato que se le pidió (-f), para comprobar la calidad.
  fs.writeFileSync(
    fake,
    `#!/bin/bash\nout=""; prev=""; fmt=""\nfor a in "$@"; do [ "$prev" = "-o" ] && out="$a"; [ "$prev" = "-f" ] && fmt="$a"; prev="$a"; done\nprintf 'AUDIO:%s' "$fmt" > "\${out/\\%(ext)s/webm}"\n`,
    { mode: 0o755 },
  );
  proc = spawn(
    process.execPath,
    [path.join(import.meta.dirname, "..", "stream-server.mjs")],
    {
      env: {
        ...process.env,
        TOKEN,
        ACCESS_PASSWORD: CODE,
        GOOGLE_CLIENT_ID: "cliente-de-prueba.apps.googleusercontent.com",
        PORT: String(PORT),
        DATA_DIR: path.join(dir, "data"),
        CACHE_DIR: path.join(dir, "cache"),
        YTDLP_BIN: fake,
        YTDLP_FAST_ARGS: "",
      },
      stdio: "ignore",
    },
  );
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

const post = (p, body, ip = `10.0.0.${++n}`, method = "POST") =>
  fetch(`${BASE}${p}`, {
    method,
    headers: { "Content-Type": "application/json", "X-Real-IP": ip },
    body: JSON.stringify(body),
  });
const reg = (email, extra = {}, ip) =>
  post(
    "/auth/register",
    { name: "Juanjo", email, password: "una-clave-larga", ...extra },
    ip,
  );

test("config pública", async () => {
  const j = await (await fetch(`${BASE}/auth/config`)).json();
  assert.equal(j.google, "cliente-de-prueba.apps.googleusercontent.com");
  assert.equal(j.code, false);
});

test("registro abierto (sin código) y datos válidos", async () => {
  assert.equal((await reg("no-es-correo")).status, 400);
  assert.equal((await reg("b@b.es", { password: "corta" })).status, 400);
  assert.equal((await reg("c@b.es", { name: "" })).status, 400);
  const ok = await reg("ok@b.es");
  assert.equal(ok.status, 200);
  const j = await ok.json();
  assert.match(j.session, /^u\.[A-Za-z0-9_-]{16}\.\d+\.[A-Za-z0-9_-]{43}$/);
  assert.equal(j.user.email, "ok@b.es");
  assert.equal((await reg("OK@b.es")).status, 409);
});

test("login correcto e incorrecto; correo sin distinguir mayúsculas", async () => {
  await reg("login@b.es");
  assert.equal(
    (
      await post("/auth/login", {
        email: "login@b.es",
        password: "mala-clave-xx",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await post("/auth/login", {
        email: "nadie@b.es",
        password: "una-clave-larga",
      })
    ).status,
    401,
  );
  const r = await post("/auth/login", {
    email: "LOGIN@b.es",
    password: "una-clave-larga",
  });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).user.name, "Juanjo");
});

test("la sesión de cuenta sirve para el audio y para /info, y una manipulada no", async () => {
  const { session } = await (await reg("audio@b.es")).json();
  assert.equal((await fetch(`${BASE}/${session}/check`)).status, 200);
  assert.equal((await fetch(`${BASE}/me/${session}/info`)).status, 200);
  const bad = session.slice(0, -3) + "AAA";
  assert.equal((await fetch(`${BASE}/${bad}/check`)).status, 404);
  assert.equal((await fetch(`${BASE}/me/${bad}/info`)).status, 404);
});

test("sincronización: GET vacío, PUT, conflicto 409 y aislamiento entre cuentas", async () => {
  const a = (await (await reg("sa@b.es")).json()).session;
  const b = (await (await reg("sb@b.es")).json()).session;
  const g0 = await (await fetch(`${BASE}/me/${a}/sync`)).json();
  assert.equal(g0.rev, 0);
  const put = (s, rev, blob) =>
    fetch(`${BASE}/me/${s}/sync`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rev, blob }),
    });
  const p1 = await put(a, 0, { hola: "mundo" });
  assert.equal(p1.status, 200);
  assert.equal((await p1.json()).rev, 1);
  const stale = await put(a, 0, { otro: 1 });
  assert.equal(stale.status, 409);
  assert.deepEqual((await stale.json()).blob, { hola: "mundo" });
  assert.equal((await (await fetch(`${BASE}/me/${b}/sync`)).json()).rev, 0);
  assert.equal((await put(a, 1, "texto")).status, 400);
});

test("escuchar juntos: crear, publicar, leer y sesión inexistente", async () => {
  const a = (await (await reg("pa@b.es")).json()).session;
  const b = (await (await reg("pb@b.es", { name: "Raúl" })).json()).session;
  const { code } = await (
    await fetch(`${BASE}/me/${a}/party`, { method: "POST" })
  ).json();
  assert.match(code, /^[A-Z0-9]{5}$/);
  const pub = await fetch(`${BASE}/me/${a}/party/${code}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      state: {
        videoId: "dQw4w9WgXcQ",
        title: "T",
        artist: "A",
        playing: true,
        position: 12,
      },
    }),
  });
  assert.equal(pub.status, 200);
  const seen = await (await fetch(`${BASE}/me/${b}/party/${code}`)).json();
  assert.equal(seen.state.videoId, "dQw4w9WgXcQ");
  assert.equal(seen.state.position, 12);
  assert.equal(seen.members.length, 2);
  assert.equal((await fetch(`${BASE}/me/${b}/party/ZZZZZ`)).status, 404);
});

test("calidades: cada una tiene su propia copia y su formato", async () => {
  const { session } = await (await reg("q@b.es")).json();
  const get = async (q) =>
    await (
      await fetch(`${BASE}/${session}/stream/abcDEF12345${q ? `?q=${q}` : ""}`)
    ).text();
  const high = await get("");
  const low = await get("low");
  const normal = await get("normal");
  assert.match(high, /^AUDIO:bestaudio/);
  assert.match(low, /worstaudio/);
  assert.match(normal, /abr<=96/);
  assert.notEqual(low, high);
  assert.equal(await get("raro"), high); // calidad desconocida = la de siempre
});

test("freno al alta masiva: 5 registros por hora y por IP", async () => {
  const ip = "55.55.55.55";
  for (let i = 0; i < 5; i++)
    assert.equal((await reg(`masa${i}@b.es`, {}, ip)).status, 200);
  assert.equal((await reg("masa5@b.es", {}, ip)).status, 429);
});

// ---------- administración ----------
const adm = (p, { method = "GET", body, session } = {}) =>
  fetch(`${BASE}${p}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Real-IP": `10.9.0.${++n}`,
      ...(session ? { Authorization: `Bearer ${session}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
const adminLogin = async () =>
  (
    await (
      await adm("/admin/login", { method: "POST", body: { password: CODE } })
    ).json()
  ).session;

test("admin: sin sesión o con contraseña mala no se entra", async () => {
  assert.equal((await adm("/admin/users")).status, 401);
  assert.equal(
    (await adm("/admin/users", { session: "a.9999999999.x" })).status,
    401,
  );
  const bad = await adm("/admin/login", {
    method: "POST",
    body: { password: "mala" },
  });
  assert.equal(bad.status, 401);
  // la sesión de una cuenta normal tampoco vale
  const { session } = await (await reg("noadmin@b.es")).json();
  assert.equal((await adm("/admin/users", { session })).status, 401);
});

test("admin: lista personas con método, fechas y estadísticas", async () => {
  await reg("lista@b.es", { name: "Lista" });
  const s = await adminLogin();
  const r = await adm("/admin/users", { session: s });
  assert.equal(r.status, 200);
  const j = await r.json();
  const u = j.users.find((x) => x.email === "lista@b.es");
  assert.equal(u.name, "Lista");
  assert.equal(u.password, true);
  assert.equal(u.google, false);
  assert.equal(u.blocked, false);
  assert.ok(u.created > 0 && u.last > 0);
  assert.equal(j.stats.total, j.users.length);
  assert.equal(j.registration, true);
  assert.equal(j.max, 50);
  assert.equal(JSON.stringify(j).includes("scrypt"), false);
  assert.equal("pass" in u, false);
});

test("admin: bloquear corta el acceso al instante y desbloquear lo devuelve", async () => {
  const { session, user } = await (await reg("bloq@b.es")).json();
  const s = await adminLogin();
  assert.equal((await fetch(`${BASE}/me/${session}/info`)).status, 200);
  const id = (
    await (await adm("/admin/users", { session: s })).json()
  ).users.find((x) => x.email === "bloq@b.es").id;
  assert.equal(id, user.uid);
  assert.equal(
    (
      await adm(`/admin/users/${id}/block`, {
        method: "POST",
        body: { blocked: true },
        session: s,
      })
    ).status,
    200,
  );
  assert.equal((await fetch(`${BASE}/me/${session}/info`)).status, 404);
  assert.equal((await fetch(`${BASE}/${session}/check`)).status, 404);
  const login = await post("/auth/login", {
    email: "bloq@b.es",
    password: "una-clave-larga",
  });
  assert.equal(login.status, 403);
  assert.match(await login.text(), /suspendida/);
  assert.equal((await reg("bloq@b.es")).status, 409); // tampoco puede volver a registrarse
  await adm(`/admin/users/${id}/block`, {
    method: "POST",
    body: { blocked: false },
    session: s,
  });
  assert.equal((await fetch(`${BASE}/me/${session}/info`)).status, 200);
  assert.equal(
    (
      await post("/auth/login", {
        email: "bloq@b.es",
        password: "una-clave-larga",
      })
    ).status,
    200,
  );
});

test("admin: expulsar borra la cuenta y su copia de datos", async () => {
  const { session, user } = await (await reg("fuera@b.es")).json();
  await fetch(`${BASE}/me/${session}/sync`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rev: 0, blob: { x: 1 } }),
  });
  const s = await adminLogin();
  const blob = path.join(dir, "data", "blobs", `${user.uid}.json`);
  assert.ok(fs.existsSync(blob));
  assert.equal(
    (await adm(`/admin/users/${user.uid}`, { method: "DELETE", session: s }))
      .status,
    200,
  );
  assert.equal(fs.existsSync(blob), false);
  assert.equal((await fetch(`${BASE}/me/${session}/info`)).status, 404);
  assert.equal(
    (
      await post("/auth/login", {
        email: "fuera@b.es",
        password: "una-clave-larga",
      })
    ).status,
    401,
  );
  assert.equal(
    (await adm(`/admin/users/${user.uid}`, { method: "DELETE", session: s }))
      .status,
    404,
  );
  assert.equal((await reg("fuera@b.es")).status, 200); // el correo queda libre
});

test("admin: cerrar el registro lo impide (también con Google) y se puede reabrir", async () => {
  const s = await adminLogin();
  assert.equal(
    (
      await adm("/admin/settings", {
        method: "POST",
        body: { registration: false },
        session: s,
      })
    ).status,
    200,
  );
  assert.equal(
    (await (await fetch(`${BASE}/auth/config`)).json()).register,
    false,
  );
  const r = await reg("cerrado@b.es");
  assert.equal(r.status, 403);
  assert.match(await r.text(), /cerrado/);
  // quien ya tiene cuenta sigue entrando
  assert.equal(
    (
      await post("/auth/login", {
        email: "lista@b.es",
        password: "una-clave-larga",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await adm("/admin/settings", {
        method: "POST",
        body: { registration: "si" },
        session: s,
      })
    ).status,
    400,
  );
  await adm("/admin/settings", {
    method: "POST",
    body: { registration: true },
    session: s,
  });
  assert.equal((await reg("abierto@b.es")).status, 200);
});

test("admin: ficha de una persona con cifras (sin lo que escucha), nombre, contraseña y sesiones", async () => {
  const { session, user } = await (
    await reg("ficha@b.es", { name: "Ficha" })
  ).json();
  const s = await adminLogin();
  const blob = {
    library: {
      tracks: { a: {}, b: {}, c: {} },
      entities: {
        "playlist\u0000p1": {},
        "album\u0000a1": {},
        "artist\u0000r1": {},
        "artist\u0000r2": {},
      },
      items: {},
    },
    ls: {
      "nivu-listen-log": JSON.stringify({
        plays: [{ id: "x", title: "SECRETO", artist: "Q", ts: 1 }],
        days: { "2026-12-22": 3600, "2026-12-21": 1800 },
      }),
    },
  };
  await fetch(`${BASE}/me/${session}/sync`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rev: 0, blob }),
  });
  const d = await (
    await adm(`/admin/users/${user.uid}`, { session: s })
  ).json();
  assert.equal(d.library.synced, true);
  assert.deepEqual(
    [
      d.library.tracks,
      d.library.playlists,
      d.library.albums,
      d.library.artists,
      d.library.plays,
      d.library.hours,
    ],
    [3, 1, 1, 2, 1, 1.5],
  );
  assert.equal(JSON.stringify(d).includes("SECRETO"), false);
  assert.equal(
    (
      await adm(`/admin/users/${user.uid}/rename`, {
        method: "POST",
        body: { name: "  " },
        session: s,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await adm(`/admin/users/${user.uid}/rename`, {
        method: "POST",
        body: { name: "Nuevo Nombre" },
        session: s,
      })
    ).status,
    200,
  );
  assert.equal(
    (await (await fetch(`${BASE}/me/${session}/info`)).json()).name,
    "Nuevo Nombre",
  );
  assert.equal(
    (
      await adm(`/admin/users/${user.uid}/password`, {
        method: "POST",
        body: { password: "corta" },
        session: s,
      })
    ).status,
    400,
  );
  // una cuenta sin copia todavía
  const n2 = await (await reg("vacia@b.es")).json();
  assert.equal(
    (await (await adm(`/admin/users/${n2.user.uid}`, { session: s })).json())
      .library.synced,
    false,
  );
});

test("admin: nueva contraseña y cerrar sesiones echan las sesiones abiertas", async () => {
  const { session, user } = await (await reg("claves@b.es")).json();
  const s = await adminLogin();
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(
    (
      await adm(`/admin/users/${user.uid}/sessions`, {
        method: "POST",
        session: s,
      })
    ).status,
    200,
  );
  assert.equal((await fetch(`${BASE}/me/${session}/info`)).status, 404);
  assert.equal((await fetch(`${BASE}/${session}/check`)).status, 404);
  await new Promise((r) => setTimeout(r, 1100));
  const again = await (
    await post("/auth/login", {
      email: "claves@b.es",
      password: "una-clave-larga",
    })
  ).json();
  assert.equal((await fetch(`${BASE}/me/${again.session}/info`)).status, 200);
  assert.equal(
    (
      await adm(`/admin/users/${user.uid}/password`, {
        method: "POST",
        body: { password: "otra-clave-nueva" },
        session: s,
      })
    ).status,
    200,
  );
  assert.equal((await fetch(`${BASE}/me/${again.session}/info`)).status, 404);
  assert.equal(
    (
      await post("/auth/login", {
        email: "claves@b.es",
        password: "una-clave-larga",
      })
    ).status,
    401,
  );
  await new Promise((r) => setTimeout(r, 1100));
  assert.equal(
    (
      await post("/auth/login", {
        email: "claves@b.es",
        password: "otra-clave-nueva",
      })
    ).status,
    200,
  );
});

test("admin: registro de actividad y estado del servidor", async () => {
  const s = await adminLogin();
  const ev = (await (await adm("/admin/activity", { session: s })).json())
    .events;
  const types = new Set(ev.map((e) => e.type));
  for (const t of [
    "alta",
    "suspension",
    "expulsion",
    "registro",
    "nombre",
    "contrasena",
    "sesiones",
  ])
    assert.ok(types.has(t), t);
  assert.ok(ev[0].t >= ev[ev.length - 1].t);
  assert.equal(JSON.stringify(ev).includes("scrypt"), false);
  const sv = await (await adm("/admin/server", { session: s })).json();
  assert.ok(sv.uptime >= 0 && sv.node.startsWith("v"));
  assert.ok(sv.accounts > 5 && sv.max === 50);
  assert.equal(typeof sv.cache.bytes, "number");
  assert.equal((await adm("/admin/server")).status, 401);
  assert.equal((await adm("/admin/activity")).status, 401);
});

// ---------- mensajes, ajustes, registros y salud ----------
const cfg = (body, s) =>
  adm("/admin/config", { method: "POST", body, session: s });
const inbox = (session, method = "GET", body, sub = "") =>
  fetch(`${BASE}/me/${session}/inbox${sub}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });

test("mensajes: la administración escribe, la persona lo lee y responde", async () => {
  const { session, user } = await (
    await reg("msg@b.es", { name: "Msg" })
  ).json();
  const s = await adminLogin();
  assert.deepEqual(await (await inbox(session)).json(), {
    messages: [],
    unread: 0,
  });
  assert.equal(
    (
      await adm(`/admin/messages/${user.uid}`, {
        method: "POST",
        body: { body: "  " },
        session: s,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await adm(`/admin/messages/${user.uid}`, {
        method: "POST",
        body: { body: "Hola, ¿todo bien?" },
        session: s,
      })
    ).status,
    200,
  );
  const mine = await (await inbox(session)).json();
  assert.equal(mine.unread, 1);
  assert.equal(mine.messages[0].from, "admin");
  assert.equal(
    (await (await inbox(session, "POST", null, "/read")).json()).unread,
    0,
  );
  // respuesta de la persona: llega al panel como no leída
  assert.equal(
    (await inbox(session, "POST", { body: "Sí, gracias" })).status,
    200,
  );
  assert.equal((await inbox(session, "POST", { body: "" })).status, 400);
  const list = await (await adm("/admin/messages", { session: s })).json();
  const c = list.conversations.find((x) => x.id === user.uid);
  assert.equal(c.unread, 1);
  assert.equal(c.last.from, "user");
  assert.ok(list.unread >= 1);
  assert.ok(
    (await (await adm("/admin/users", { session: s })).json()).unreadMessages >=
      1,
  );
  const th = await (
    await adm(`/admin/messages/${user.uid}`, { session: s })
  ).json();
  assert.deepEqual(
    th.messages.map((m) => m.from),
    ["admin", "user"],
  );
  const after = await (await adm("/admin/messages", { session: s })).json();
  assert.equal(after.conversations.find((x) => x.id === user.uid).unread, 0);
  // sin sesión de administración no se ve nada, y cada persona solo ve lo suyo
  assert.equal((await adm("/admin/messages")).status, 401);
  const other = (await (await reg("msg2@b.es")).json()).session;
  assert.equal((await (await inbox(other)).json()).messages.length, 0);
});

test("mensajes: anuncio a todos (no a suspendidas), límite por hora y borrado al expulsar", async () => {
  const a = await (await reg("an1@b.es")).json();
  const b = await (await reg("an2@b.es")).json();
  const s = await adminLogin();
  await adm(`/admin/users/${b.user.uid}/block`, {
    method: "POST",
    body: { blocked: true },
    session: s,
  });
  const r = await (
    await adm("/admin/messages/all", {
      method: "POST",
      body: { body: "Mañana hay mantenimiento" },
      session: s,
    })
  ).json();
  assert.ok(r.sent >= 2);
  const mine = await (await inbox(a.session)).json();
  assert.equal(mine.messages.at(-1).body, "Mañana hay mantenimiento");
  assert.equal(mine.messages.at(-1).all, true);
  await adm(`/admin/users/${b.user.uid}/block`, {
    method: "POST",
    body: { blocked: false },
    session: s,
  });
  assert.equal((await (await inbox(b.session)).json()).messages.length, 0);
  for (let i = 0; i < 10; i++)
    assert.equal(
      (await inbox(a.session, "POST", { body: `m${i}` })).status,
      200,
    );
  assert.equal(
    (await inbox(a.session, "POST", { body: "uno más" })).status,
    429,
  );
  await adm(`/admin/users/${a.user.uid}`, { method: "DELETE", session: s });
  const list = await (await adm("/admin/messages", { session: s })).json();
  assert.equal(
    list.conversations.some((x) => x.id === a.user.uid),
    false,
  );
});

test("ajustes: anuncio, mantenimiento y límite de cuentas", async () => {
  const s = await adminLogin();
  const pub = async () => await (await fetch(`${BASE}/app/config`)).json();
  assert.deepEqual((await pub()).maintenance, { on: false, message: "" });
  assert.equal(
    (await cfg({ announcement: { on: true, text: "  " } }, s)).status,
    400,
  );
  assert.equal((await cfg({ maxAccounts: 0 }, s)).status, 400);
  assert.equal((await cfg({ maintenance: { on: "si" } }, s)).status, 400);
  await cfg({ announcement: { on: true, text: "Novedad: modo coche" } }, s);
  const a1 = (await pub()).announcement;
  assert.equal(a1.on, true);
  assert.equal(a1.text, "Novedad: modo coche");
  await cfg({ announcement: { on: true, text: "Novedad: modo coche" } }, s);
  assert.equal((await pub()).announcement.id, a1.id); // mismo texto = mismo aviso (no reaparece)
  await new Promise((r) => setTimeout(r, 5));
  await cfg({ announcement: { on: true, text: "Otro texto" } }, s);
  assert.notEqual((await pub()).announcement.id, a1.id);
  await cfg({ announcement: { on: false, text: "" } }, s);
  assert.equal((await pub()).announcement.on, false);

  // límite de cuentas
  const total = (await (await adm("/admin/users", { session: s })).json()).stats
    .total;
  await cfg({ maxAccounts: total }, s);
  assert.equal((await reg("limite@b.es")).status, 403);
  assert.equal(
    (await (await adm("/admin/users", { session: s })).json()).max,
    total,
  );
  await cfg({ maxAccounts: 50 }, s);

  // mantenimiento: nadie entra ni se registra, el audio responde 503, y el panel sigue
  const { session } = await (await reg("mant@b.es")).json();
  assert.equal(
    (
      await cfg(
        { maintenance: { on: true, message: "Vuelvo en 10 minutos" } },
        s,
      )
    ).status,
    200,
  );
  assert.equal((await pub()).maintenance.message, "Vuelvo en 10 minutos");
  const lg = await post("/auth/login", {
    email: "mant@b.es",
    password: "una-clave-larga",
  });
  assert.equal(lg.status, 503);
  assert.match(await lg.text(), /mantenimiento: Vuelvo en 10 minutos/);
  assert.equal((await reg("mant2@b.es")).status, 503);
  assert.equal(
    (await fetch(`${BASE}/${session}/stream/abcDEF12345`)).status,
    503,
  );
  assert.equal((await adm("/admin/users", { session: s })).status, 200);
  await cfg({ maintenance: { on: false, message: "" } }, s);
  assert.equal(
    (
      await post("/auth/login", {
        email: "mant@b.es",
        password: "una-clave-larga",
      })
    ).status,
    200,
  );
});

test("registros: se ven líneas del servidor, filtradas y sin claves", async () => {
  const s = await adminLogin();
  await adm("/admin/login", { method: "POST", body: { password: "mala" } }); // genera un aviso
  const all = (await (await adm("/admin/logs", { session: s })).json()).lines;
  assert.ok(all.length > 3);
  assert.ok(
    all.every((l) => l.n && l.t && l.level && typeof l.text === "string"),
  );
  assert.ok(all[0].n > all[all.length - 1].n); // más recientes primero
  const warn = (
    await (await adm("/admin/logs?level=warn", { session: s })).json()
  ).lines;
  assert.ok(warn.length >= 1 && warn.every((l) => l.level !== "info"));
  assert.ok(warn.some((l) => /acceso fallido/.test(l.text)));
  const q = (await (await adm("/admin/logs?q=alta", { session: s })).json())
    .lines;
  assert.ok(q.length >= 1 && q.every((l) => /alta/i.test(l.text)));
  const blob = JSON.stringify(all);
  assert.equal(blob.includes(TOKEN), false);
  assert.equal(blob.includes(CODE), false);
  assert.equal(/u\.[A-Za-z0-9_-]{16}\.\d+\./.test(blob), false);
  assert.equal((await adm("/admin/logs")).status, 401);
});

test("salud y operaciones del servidor", async () => {
  const s = await adminLogin();
  const h = await (await adm("/admin/health?force=1", { session: s })).json();
  const ids = h.checks.map((c) => c.id);
  for (const id of [
    "youtube",
    "ytdlp",
    "exit",
    "lrclib",
    "google",
    "memory",
    "cpu",
  ])
    assert.ok(ids.includes(id), id);
  assert.ok(
    h.checks.every(
      (c) => ["ok", "warn", "error"].includes(c.status) && c.detail,
    ),
  );
  assert.equal(typeof h.yt.ok, "number");
  const m = await (await adm("/admin/metrics", { session: s })).json();
  assert.ok(Array.isArray(m.samples) && m.cores > 0);
  assert.equal((await adm("/admin/metrics")).status, 401);
  assert.equal((await adm("/admin/health")).status, 401);
  const r = await (
    await adm("/admin/ops/reset-blocks", { method: "POST", session: s })
  ).json();
  assert.equal(r.ok, true);
  const cc = await (
    await adm("/admin/ops/clear-cache", { method: "POST", session: s })
  ).json();
  assert.equal(typeof cc.removed, "number");
  const pr = await (
    await adm("/admin/ops/probe-youtube", { method: "POST", session: s })
  ).json();
  assert.equal(typeof pr.ok, "boolean");
  assert.equal(typeof pr.ms, "number");
  assert.equal(
    (await adm("/admin/ops/clear-cache", { method: "POST" })).status,
    401,
  );
  assert.equal(
    (await adm("/admin/ops/nada", { method: "POST", session: s })).status,
    404,
  );
});

test("admin: precargar la biblioteca de las cuentas", async () => {
  const { session } = await (await reg("musica@b.es")).json();
  const tracks = {
    jNQXAC9IVRw: { id: "jNQXAC9IVRw", isLiked: true, lastPlayedAt: 5 },
    aaaaaaaaaaa: { id: "aaaaaaaaaaa", isLiked: false, lastPlayedAt: 9 },
    "no-valido": { id: "no-valido", isLiked: true },
  };
  await fetch(`${BASE}/me/${session}/sync`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rev: 0, blob: { library: { tracks } } }),
  });
  const s = await adminLogin();
  assert.equal(
    (await adm("/admin/ops/warm-library", { method: "POST" })).status,
    401,
  );
  const r = await (
    await adm("/admin/ops/warm-library", { method: "POST", session: s })
  ).json();
  assert.ok(r.found >= 2, JSON.stringify(r));
  assert.ok(r.queued >= 0 && typeof r.pending === "number");
});
