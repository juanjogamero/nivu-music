/**
 * Cuentas, copia de seguridad/sincronización y «escuchar juntos».
 *
 * Todo vive en el propio servidor (sin servicios externos, sin dependencias):
 *   DATA_DIR/users.json        cuentas (contraseñas con scrypt, nunca en claro)
 *   DATA_DIR/blobs/<uid>.json  copia de la biblioteca y ajustes de cada cuenta
 *
 * Rutas (todas con CORS; el cuerpo es JSON):
 *   GET  /auth/config                 -> { google: "<clientId>" | "" }
 *   POST /auth/register               { name, email, password, code }
 *   POST /auth/login                  { email, password }
 *   POST /auth/google                 { credential, code? }
 *   GET  /me/<sesión>/info            -> { name, email }
 *   GET  /me/<sesión>/sync            -> { rev, blob }
 *   PUT  /me/<sesión>/sync            { rev, blob } -> { rev } | 409 { rev, blob }
 *   POST /me/<sesión>/party           -> { code }            (crea una sesión de «escuchar juntos»)
 *   GET  /me/<sesión>/party/<código>  -> { rev, state, members, now }
 *   POST /me/<sesión>/party/<código>  { state }              (publica lo que suena)
 *
 * Administración (solo la persona que gestiona el servidor; cabecera Authorization: Bearer <sesión admin>):
 *   POST   /admin/login                { password }       -> { session, expires }
 *   GET    /admin/users                -> { users, stats, registration, requireCode, max }
 *   POST   /admin/users/<id>/block     { blocked }        (suspende o reactiva una cuenta)
 *   DELETE /admin/users/<id>           (borra la cuenta y su copia de datos)
 *   GET    /admin/users/<id>           -> ficha con cifras de su biblioteca (sin lo que escucha)
 *   POST   /admin/users/<id>/rename    { name }
 *   POST   /admin/users/<id>/password  { password }       (nueva contraseña; cierra sus sesiones)
 *   POST   /admin/users/<id>/sessions  (cierra todas sus sesiones abiertas)
 *   GET    /admin/activity             -> { events }      (altas, entradas y acciones del panel)
 *   GET    /admin/server               -> { uptime, cache, accounts, ... }
 *   POST   /admin/settings             { registration }   (abre o cierra el registro)
 *   GET    /admin/config               -> ajustes de la plataforma (mantenimiento, anuncio, límite de cuentas)
 *   POST   /admin/config               { registration?, maintenance?, announcement?, maxAccounts? }
 *   GET    /admin/messages             -> conversaciones; GET/POST/DELETE /admin/messages/<id>; POST /admin/messages/all
 *   GET    /admin/logs                 -> últimas líneas del registro del servidor
 *   GET    /admin/metrics              -> latidos: serie de CPU, memoria, peticiones, latencia, descargas
 *   GET    /admin/health               -> comprobaciones de salud (YouTube, yt-dlp, APIs, disco…)
 *   POST   /admin/ops/<probe-youtube|clear-cache|reset-blocks>
 *
 * Públicas: GET /app/config -> { maintenance, announcement }. Con sesión: GET/POST /me/<sesión>/inbox (mensajes).
 *
 * El registro es abierto (con freno por IP y límite de cuentas, MAX_ACCOUNTS). Si quieres
 * cerrarlo, pon REQUIRE_CODE=1: entonces hace falta el «código de acceso» (ACCESS_PASSWORD).
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { note } from "./serverlog.mjs";
import {
  createHmac,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual,
} from "node:crypto";

const scrypt = (pw, salt) =>
  new Promise((resolve, reject) =>
    scryptCb(
      pw,
      salt,
      64,
      { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (e, k) => (e ? reject(e) : resolve(k)),
    ),
  );

const MAX_BLOB = 8 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PARTY_TTL = 6 * 3600_000;

export async function createAccounts({
  token,
  dataDir,
  accessPassword,
  adminPassword,
  ops,
  info,
  requireCode,
  googleClientId,
  sessionDays,
  safeEqual,
  sha256,
}) {
  await fsp.mkdir(path.join(dataDir, "blobs"), { recursive: true });
  const usersFile = path.join(dataDir, "users.json");
  /** @type {{users: Record<string, any>, settings: Record<string, any>}} */
  let db = { users: {}, settings: {} };
  try {
    db = JSON.parse(await fsp.readFile(usersFile, "utf8"));
    if (!db.users) db = { users: {}, settings: {} };
  } catch {
    /* primera vez */
  }
  if (!db.settings || typeof db.settings !== "object") db.settings = {};
  const registrationOpen = () => db.settings.registrationOpen !== false;
  /** Registro de actividad (últimos 300 sucesos): altas, entradas y acciones del panel. */
  const logEvent = (type, u, info = "") => {
    const log = (db.settings.log ||= []);
    log.push({
      t: Date.now(),
      type,
      id: u?.id || "",
      name: u?.name || "",
      email: u?.email || "",
      info,
    });
    if (log.length > 300) log.splice(0, log.length - 300);
    note(
      "info",
      `[cuentas] ${type} ${u ? u.name || u.email : ""} ${info}`.trim(),
    );
  };
  const byEmail = new Map(Object.values(db.users).map((u) => [u.email, u]));

  // Guardado atómico y en serie.
  let saving = Promise.resolve();
  const atomicWrite = (file, data) =>
    (saving = saving
      .then(async () => {
        const tmp = `${file}.${process.pid}.tmp`;
        await fsp.writeFile(tmp, data, { mode: 0o600 });
        await fsp.rename(tmp, file);
      })
      .catch((e) => console.error("[cuentas] no se pudo guardar:", e.message)));
  const saveUsers = () => atomicWrite(usersFile, JSON.stringify(db));

  const sign = (uid, exp) =>
    createHmac("sha256", token)
      .update(`nivu-user|${uid}|${exp}`)
      .digest("base64url");
  function makeSession(uid) {
    const expires = Math.floor(Date.now() / 1000) + sessionDays * 86400;
    return { session: `u.${uid}.${expires}.${sign(uid, expires)}`, expires };
  }
  /** Devuelve el uid si la sesión de cuenta es válida y la cuenta existe. */
  function userOf(seg) {
    const m = /^u\.([A-Za-z0-9_-]{16})\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(
      seg || "",
    );
    if (!m) return null;
    if (Number(m[2]) * 1000 < Date.now()) return null;
    if (!safeEqual(m[3], sign(m[1], Number(m[2])))) return null;
    const u = db.users[m[1]];
    if (!u || u.blocked) return null;
    // Sesiones anteriores al «cerrar sesiones» del administrador ya no valen.
    if (Number(m[2]) - sessionDays * 86400 < (u.sessionsFrom || 0)) return null;
    // Última actividad (se guarda como mucho una vez por minuto y cuenta).
    if (Date.now() - (u.last || 0) > 60_000) {
      u.last = Date.now();
      void saveUsers();
    }
    return m[1];
  }

  // Sesión de administración (firmada con el token del servidor, 8 horas).
  const adminSign = (exp) =>
    createHmac("sha256", token).update(`nivu-admin|${exp}`).digest("base64url");
  const adminSession = () => {
    const expires = Math.floor(Date.now() / 1000) + 8 * 3600;
    return { session: `a.${expires}.${adminSign(expires)}`, expires };
  };
  const adminOk = (req) => {
    const h = String(req.headers.authorization || "");
    const m = /^Bearer a\.(\d{1,12})\.([A-Za-z0-9_-]{43})$/.exec(h);
    return (
      !!m &&
      Number(m[1]) * 1000 > Date.now() &&
      safeEqual(m[2], adminSign(Number(m[1])))
    );
  };

  /** Anota una entrada; en el registro solo aparece si hace más de una hora de la anterior. */
  const noteLogin = (u, how) => {
    const now = Date.now();
    if (how === "google" && !u.google) {
      u.google = true;
      logEvent("vinculo", u, "Google");
    }
    if (now - (u.login || 0) > 3600_000) logEvent("entrada", u, how);
    u.login = now;
    u.last = now;
    void saveUsers();
  };
  const newUid = () => randomBytes(12).toString("base64url").slice(0, 16);
  const publicUser = (u) => ({ uid: u.id, name: u.name, email: u.email });
  // Registro abierto salvo que se active REQUIRE_CODE=1 (entonces hace falta ACCESS_PASSWORD).
  const needCode = !!requireCode && !!accessPassword;
  const codeOk = (code) =>
    !needCode ||
    (typeof code === "string" &&
      safeEqual(sha256(code.slice(0, 200)), sha256(accessPassword)));
  // Freno al alta masiva: pocas cuentas nuevas por hora y por IP, y un máximo total.
  const regs = new Map();
  const regLimited = (ip) => {
    const now = Date.now();
    const r = regs.get(ip);
    if (!r || now - r.start > 3600_000) {
      regs.set(ip, { start: now, n: 1 });
      return false;
    }
    return ++r.n > 5;
  };
  setInterval(() => {
    const now = Date.now();
    for (const [ip, r] of regs) if (now - r.start > 3600_000) regs.delete(ip);
  }, 600_000).unref();
  const ENV_MAX = Number(process.env.MAX_ACCOUNTS || 50);
  const maxUsers = () =>
    Number(db.settings.maxAccounts) > 0
      ? Number(db.settings.maxAccounts)
      : ENV_MAX;
  // Ajustes de la plataforma que se cambian desde el panel.
  const maintenance = () => ({
    on: !!db.settings.maintenance?.on,
    message: String(db.settings.maintenance?.message || ""),
  });
  const announcement = () => ({
    on: !!db.settings.announcement?.on && !!db.settings.announcement?.text,
    text: String(db.settings.announcement?.text || ""),
    id: String(db.settings.announcement?.id || ""),
  });

  // ---------- mensajes entre la administración y cada persona ----------
  const msgFile = path.join(dataDir, "messages.json");
  /** @type {Record<string, any[]>} */
  let msgs = {};
  try {
    msgs = JSON.parse(await fsp.readFile(msgFile, "utf8")) || {};
  } catch {
    /* aún sin mensajes */
  }
  const saveMsgs = () => atomicWrite(msgFile, JSON.stringify(msgs));
  const addMsg = (uid, from, body, all = false) => {
    const t = (msgs[uid] ||= []);
    const m = {
      id: randomBytes(6).toString("base64url"),
      t: Date.now(),
      from,
      body,
      all,
      rd: false,
    };
    t.push(m);
    if (t.length > 200) t.splice(0, t.length - 200);
    return m;
  };
  const userSends = new Map();
  const cleanBody = (v) =>
    typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, 1000) : "";
  const pubMsg = (m) => ({
    id: m.id,
    t: m.t,
    from: m.from,
    body: m.body,
    all: !!m.all,
  });
  const unreadFor = (uid) =>
    (msgs[uid] || []).filter((m) => m.from === "admin" && !m.rd).length;

  async function hashPassword(pw) {
    const salt = randomBytes(16);
    return `${salt.toString("hex")}:${(await scrypt(pw, salt)).toString("hex")}`;
  }
  async function checkPassword(pw, stored) {
    const [s, h] = String(stored || "").split(":");
    if (!s || !h) return false;
    const got = await scrypt(pw, Buffer.from(s, "hex"));
    const want = Buffer.from(h, "hex");
    return got.length === want.length && timingSafeEqual(got, want);
  }

  // ---------- «escuchar juntos» (en memoria) ----------
  const parties = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [c, p] of parties)
      if (now - p.touched > PARTY_TTL) parties.delete(c);
  }, 600_000).unref();
  const partyCode = () => {
    const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
    let c = "";
    const b = randomBytes(5);
    for (let i = 0; i < 5; i++) c += A[b[i] % A.length];
    return c;
  };

  /**
   * Atiende las rutas de cuentas. Devuelve true si la petición era suya.
   * `ctx`: { req, res, url, ip, json(code, obj), text(code, msg), readJson, loginBlocked, loginFailed, originBlocked }
   */
  async function handle(ctx) {
    const {
      req,
      res,
      url,
      ip,
      json,
      text,
      readJson,
      loginBlocked,
      loginFailed,
      originBlocked,
    } = ctx;
    const p = url.pathname;

    if (req.method === "GET" && p === "/app/config") {
      json(200, { maintenance: maintenance(), announcement: announcement() });
      return true;
    }

    if (req.method === "GET" && p === "/auth/config") {
      json(200, {
        google: googleClientId || "",
        register: registrationOpen(),
        code: needCode,
      });
      return true;
    }

    if (
      req.method === "POST" &&
      (p === "/auth/register" || p === "/auth/login" || p === "/auth/google")
    ) {
      if (originBlocked) return (text(403, "origen no permitido"), true);
      if (maintenance().on)
        return (
          text(
            503,
            `en mantenimiento${maintenance().message ? `: ${maintenance().message}` : ""}`,
          ),
          true
        );
      if (loginBlocked(ip))
        return (text(429, "demasiados intentos, espera unos minutos"), true);
      const body = (await readJson(req, 8192)) || {};
      const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
      const fail = async (code, msg) => {
        loginFailed(ip);
        await new Promise((r) => setTimeout(r, 400));
        text(code, msg);
      };

      if (p === "/auth/register") {
        const name = str(body.name, 40);
        const email = str(body.email, 254).toLowerCase();
        const pw =
          typeof body.password === "string" ? body.password.slice(0, 200) : "";
        if (!registrationOpen())
          return (text(403, "el registro está cerrado"), true);
        if (!codeOk(body.code))
          return (await fail(403, "código de acceso incorrecto"), true);
        if (regLimited(ip))
          return (
            text(429, "demasiados registros desde aquí, prueba más tarde"),
            true
          );
        if (!name) return (text(400, "escribe tu nombre"), true);
        if (!EMAIL_RE.test(email)) return (text(400, "correo no válido"), true);
        if (pw.length < 8)
          return (
            text(400, "la contraseña debe tener al menos 8 caracteres"),
            true
          );
        if (byEmail.has(email))
          return (text(409, "ese correo ya tiene cuenta"), true);
        if (Object.keys(db.users).length >= maxUsers())
          return (text(403, "límite de cuentas alcanzado"), true);
        const u = {
          id: newUid(),
          name,
          email,
          pass: await hashPassword(pw),
          created: Date.now(),
          last: Date.now(),
        };
        db.users[u.id] = u;
        byEmail.set(email, u);
        logEvent("alta", u, "password");
        await saveUsers();
        json(200, { ...makeSession(u.id), user: publicUser(u) });
        return true;
      }

      if (p === "/auth/login") {
        const email = str(body.email, 254).toLowerCase();
        const pw =
          typeof body.password === "string" ? body.password.slice(0, 200) : "";
        const u = byEmail.get(email);
        // Se calcula el hash aunque la cuenta no exista, para no delatarlo por el tiempo.
        const ok = u?.pass
          ? await checkPassword(pw, u.pass)
          : (await scrypt(pw, Buffer.alloc(16)), false);
        if (!u || !ok)
          return (await fail(401, "correo o contraseña incorrectos"), true);
        if (u.blocked) return (text(403, "esta cuenta está suspendida"), true);
        noteLogin(u, "password");
        json(200, { ...makeSession(u.id), user: publicUser(u) });
        return true;
      }

      // Google: se valida el token de identidad con Google y se comprueba que es para esta web.
      if (!googleClientId)
        return (text(404, "Google no está configurado"), true);
      const credential = str(body.credential, 4096);
      let info;
      try {
        const r = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
          {
            signal: AbortSignal.timeout(8000),
          },
        );
        if (r.ok) info = await r.json();
      } catch {
        return (text(502, "no se pudo contactar con Google"), true);
      }
      const valid =
        info &&
        info.aud === googleClientId &&
        (info.email_verified === true || info.email_verified === "true") &&
        /^(accounts\.google\.com|https:\/\/accounts\.google\.com)$/.test(
          info.iss || "",
        ) &&
        EMAIL_RE.test(String(info.email || ""));
      if (!valid)
        return (
          await fail(401, "no se pudo validar la cuenta de Google"),
          true
        );
      const email = String(info.email).toLowerCase();
      let u = byEmail.get(email);
      if (!u) {
        if (!registrationOpen())
          return (text(403, "el registro está cerrado"), true);
        if (!codeOk(body.code))
          return (text(403, "necesita código de acceso"), true);
        if (Object.keys(db.users).length >= maxUsers())
          return (text(403, "límite de cuentas alcanzado"), true);
        u = {
          id: newUid(),
          name: str(info.name, 40) || email.split("@")[0],
          email,
          pass: "",
          created: Date.now(),
          last: Date.now(),
          google: true,
        };
        db.users[u.id] = u;
        byEmail.set(email, u);
        logEvent("alta", u, "google");
        await saveUsers();
      }
      if (u.blocked) return (text(403, "esta cuenta está suspendida"), true);
      noteLogin(u, "google");
      json(200, { ...makeSession(u.id), user: publicUser(u) });
      return true;
    }

    // ---------- administración ----------
    if (p.startsWith("/admin/")) {
      if (originBlocked) return (text(403, "origen no permitido"), true);
      if (!adminPassword) return (text(404, "no encontrado"), true);
      if (req.method === "POST" && p === "/admin/login") {
        if (loginBlocked(ip))
          return (text(429, "demasiados intentos, espera unos minutos"), true);
        const b = (await readJson(req, 2048)) || {};
        const pw =
          typeof b.password === "string" ? b.password.slice(0, 200) : "";
        if (!pw || !safeEqual(sha256(pw), sha256(adminPassword))) {
          loginFailed(ip);
          note("warn", `[admin] intento de acceso fallido desde ${ip}`);
          await new Promise((r) => setTimeout(r, 400));
          return (text(401, "contraseña incorrecta"), true);
        }
        note("info", `[admin] sesión iniciada desde ${ip}`);
        json(200, adminSession());
        return true;
      }
      if (!adminOk(req))
        return (text(401, "sesión de administración no válida"), true);

      if (req.method === "GET" && p === "/admin/users") {
        const now = Date.now();
        const users = await Promise.all(
          Object.values(db.users).map(async (u) => {
            let bytes = 0;
            try {
              bytes = (
                await fsp.stat(path.join(dataDir, "blobs", `${u.id}.json`))
              ).size;
            } catch {
              /* sin copia todavía */
            }
            return {
              id: u.id,
              name: u.name,
              email: u.email,
              google: !!u.google,
              password: !!u.pass,
              created: u.created || 0,
              last: u.last || 0,
              blocked: !!u.blocked,
              bytes,
            };
          }),
        );
        users.sort((a, b) => b.created - a.created);
        json(200, {
          users,
          stats: {
            total: users.length,
            google: users.filter((u) => u.google).length,
            password: users.filter((u) => u.password).length,
            blocked: users.filter((u) => u.blocked).length,
            online: users.filter((u) => now - u.last < 180_000).length,
            active7d: users.filter((u) => now - u.last < 7 * 86400_000).length,
          },
          registration: registrationOpen(),
          requireCode: needCode,
          max: maxUsers(),
          unreadMessages: Object.entries(msgs).reduce(
            (n, [uid, t]) =>
              db.users[uid]
                ? n + t.filter((m) => m.from === "user" && !m.rd).length
                : n,
            0,
          ),
        });
        return true;
      }

      if (req.method === "GET" && p === "/admin/activity") {
        json(200, {
          events: [...(db.settings.log || [])].reverse().slice(0, 150),
        });
        return true;
      }

      if (req.method === "GET" && p === "/admin/server") {
        let blobBytes = 0;
        let blobs = 0;
        try {
          for (const n of await fsp.readdir(path.join(dataDir, "blobs"))) {
            blobs++;
            blobBytes += (await fsp.stat(path.join(dataDir, "blobs", n))).size;
          }
        } catch {
          /* aún sin copias */
        }
        const extra = info ? await info() : {};
        json(200, {
          ...extra,
          accounts: Object.keys(db.users).length,
          max: maxUsers(),
          blobs,
          blobBytes,
          parties: parties.size,
          google: !!googleClientId,
        });
        return true;
      }

      if (req.method === "GET" && p === "/admin/config") {
        json(200, {
          registration: registrationOpen(),
          requireCode: needCode,
          maxAccounts: maxUsers(),
          envMax: ENV_MAX,
          maintenance: maintenance(),
          announcement: announcement(),
        });
        return true;
      }

      if (req.method === "POST" && p === "/admin/config") {
        const b = (await readJson(req, 4096)) || {};
        const txt = (v) =>
          typeof v === "string" ? v.trim().slice(0, 280) : "";
        if (b.registration !== undefined) {
          if (typeof b.registration !== "boolean")
            return (text(400, "cuerpo no válido"), true);
          db.settings.registrationOpen = b.registration;
          logEvent("registro", null, b.registration ? "abierto" : "cerrado");
        }
        if (b.maxAccounts !== undefined) {
          const n = Number(b.maxAccounts);
          if (!Number.isInteger(n) || n < 1 || n > 500)
            return (text(400, "el límite debe estar entre 1 y 500"), true);
          db.settings.maxAccounts = n;
          logEvent("ajuste", null, `límite de cuentas: ${n}`);
        }
        if (b.maintenance !== undefined) {
          if (typeof b.maintenance?.on !== "boolean")
            return (text(400, "cuerpo no válido"), true);
          db.settings.maintenance = {
            on: b.maintenance.on,
            message: txt(b.maintenance.message),
          };
          logEvent(
            "ajuste",
            null,
            b.maintenance.on
              ? "mantenimiento activado"
              : "mantenimiento desactivado",
          );
        }
        if (b.announcement !== undefined) {
          if (typeof b.announcement?.on !== "boolean")
            return (text(400, "cuerpo no válido"), true);
          const text_ = txt(b.announcement.text);
          if (b.announcement.on && !text_)
            return (text(400, "escribe el texto del anuncio"), true);
          const prev = db.settings.announcement || {};
          db.settings.announcement = {
            on: b.announcement.on,
            text: text_,
            id: prev.text === text_ && prev.id ? prev.id : String(Date.now()),
          };
          logEvent(
            "ajuste",
            null,
            b.announcement.on ? "anuncio publicado" : "anuncio retirado",
          );
        }
        await saveUsers();
        json(200, {
          registration: registrationOpen(),
          maxAccounts: maxUsers(),
          maintenance: maintenance(),
          announcement: announcement(),
        });
        return true;
      }

      // ----- mensajes -----
      if (req.method === "GET" && p === "/admin/messages") {
        const conv = Object.entries(msgs)
          .filter(([uid, t]) => db.users[uid] && t.length)
          .map(([uid, t]) => {
            const last = t[t.length - 1];
            return {
              id: uid,
              name: db.users[uid].name,
              email: db.users[uid].email,
              last: {
                t: last.t,
                from: last.from,
                body: last.body.slice(0, 120),
              },
              unread: t.filter((m) => m.from === "user" && !m.rd).length,
              total: t.length,
            };
          })
          .sort((a, b) => b.last.t - a.last.t);
        json(200, {
          conversations: conv,
          unread: conv.reduce((n, c) => n + c.unread, 0),
        });
        return true;
      }
      const mm = /^\/admin\/messages\/(all|[A-Za-z0-9_-]{16})$/.exec(p);
      if (mm) {
        const b =
          req.method === "POST" ? (await readJson(req, 4096)) || {} : {};
        if (mm[1] === "all") {
          if (req.method !== "POST")
            return (text(405, "método no permitido"), true);
          const body = cleanBody(b.body);
          if (!body) return (text(400, "escribe el mensaje"), true);
          let sent = 0;
          for (const u of Object.values(db.users)) {
            if (u.blocked) continue;
            addMsg(u.id, "admin", body, true);
            sent++;
          }
          logEvent("anuncio", null, `a ${sent} personas`);
          await saveMsgs();
          json(200, { sent });
          return true;
        }
        const u = db.users[mm[1]];
        if (!u) return (text(404, "no encontrado"), true);
        if (req.method === "GET") {
          let changed = false;
          for (const m of msgs[u.id] || [])
            if (m.from === "user" && !m.rd) ((m.rd = true), (changed = true));
          if (changed) await saveMsgs();
          json(200, {
            user: {
              id: u.id,
              name: u.name,
              email: u.email,
              blocked: !!u.blocked,
            },
            messages: (msgs[u.id] || []).map((m) => ({
              ...pubMsg(m),
              rd: m.rd,
            })),
          });
          return true;
        }
        if (req.method === "POST") {
          const body = cleanBody(b.body);
          if (!body) return (text(400, "escribe el mensaje"), true);
          const m = addMsg(u.id, "admin", body);
          await saveMsgs();
          json(200, { ...pubMsg(m), rd: false });
          return true;
        }
        if (req.method === "DELETE") {
          delete msgs[u.id];
          await saveMsgs();
          json(200, { deleted: u.id });
          return true;
        }
        return (text(405, "método no permitido"), true);
      }

      // ----- registros, salud y operaciones -----
      if (req.method === "GET" && p === "/admin/logs") {
        const lv = url.searchParams.get("level") || "all";
        json(200, {
          lines: ops
            ? ops.logs({
                level: ["info", "warn", "error"].includes(lv) ? lv : "all",
                q: url.searchParams.get("q") || "",
                limit: url.searchParams.get("limit") || 300,
              })
            : [],
        });
        return true;
      }
      if (req.method === "GET" && p === "/admin/metrics") {
        if (!ops?.metrics) return (text(404, "no encontrado"), true);
        json(200, ops.metrics());
        return true;
      }
      if (req.method === "GET" && p === "/admin/health") {
        if (!ops) return (text(404, "no encontrado"), true);
        json(200, await ops.health(url.searchParams.get("force") === "1"));
        return true;
      }
      if (req.method === "POST" && p === "/admin/ops/warm-library") {
        if (!ops?.warmBulk) return (text(404, "no encontrado"), true);
        const seen = new Map();
        let names = [];
        try {
          names = await fsp.readdir(path.join(dataDir, "blobs"));
        } catch {
          /* sin copias todavía */
        }
        for (const n of names) {
          try {
            const b = JSON.parse(
              await fsp.readFile(path.join(dataDir, "blobs", n), "utf8"),
            );
            for (const t of Object.values(b?.blob?.library?.tracks || {})) {
              if (!t || typeof t.id !== "string") continue;
              const w = (t.isLiked ? 2e13 : 0) + (Number(t.lastPlayedAt) || 0);
              if (w > (seen.get(t.id) || -1)) seen.set(t.id, w);
            }
          } catch {
            /* copia ilegible: se salta */
          }
        }
        const ids = [...seen.entries()]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 300)
          .map(([id]) => id);
        const r = ops.warmBulk(ids);
        logEvent("operacion", null, "warm-library");
        await saveUsers();
        json(200, { found: ids.length, ...r });
        return true;
      }
      const om =
        /^\/admin\/ops\/(probe-youtube|clear-cache|reset-blocks)$/.exec(p);
      if (om && req.method === "POST") {
        if (!ops) return (text(404, "no encontrado"), true);
        let r;
        if (om[1] === "probe-youtube") r = await ops.probeYoutube();
        else if (om[1] === "clear-cache") r = await ops.clearCache();
        else r = ops.resetBlocks();
        logEvent("operacion", null, om[1]);
        await saveUsers();
        json(200, r);
        return true;
      }

      if (req.method === "POST" && p === "/admin/settings") {
        const b = (await readJson(req, 1024)) || {};
        if (typeof b.registration !== "boolean")
          return (text(400, "cuerpo no válido"), true);
        db.settings.registrationOpen = b.registration;
        logEvent("registro", null, b.registration ? "abierto" : "cerrado");
        await saveUsers();
        json(200, { registration: registrationOpen() });
        return true;
      }

      const am =
        /^\/admin\/users\/([A-Za-z0-9_-]{16})(?:\/(block|rename|password|sessions))?$/.exec(
          p,
        );
      const target = am ? db.users[am[1]] : null;
      if (!target) return (text(404, "no encontrado"), true);
      const act = am[2];

      if (req.method === "GET" && !act) {
        const file = path.join(dataDir, "blobs", `${target.id}.json`);
        let lib = { synced: false };
        try {
          const cur = JSON.parse(await fsp.readFile(file, "utf8"));
          const l = cur.blob?.library || {};
          const ents = Object.keys(l.entities || {});
          const count = (t) =>
            ents.filter((k) => k.startsWith(`${t}\u0000`)).length;
          // Solo cifras: lo que escucha cada persona no se muestra.
          let secs = 0;
          let plays = 0;
          try {
            const log = JSON.parse(cur.blob?.ls?.["nivu-listen-log"] || "null");
            if (log) {
              plays = Array.isArray(log.plays) ? log.plays.length : 0;
              secs = Object.values(log.days || {}).reduce(
                (t, v) => t + (Number(v) || 0),
                0,
              );
            }
          } catch {
            /* historial ilegible: sin cifras */
          }
          lib = {
            synced: true,
            at: cur.blob?.at || 0,
            tracks: Object.keys(l.tracks || {}).length,
            playlists: count("playlist"),
            albums: count("album"),
            artists: count("artist"),
            plays,
            hours: Math.round(secs / 360) / 10,
          };
        } catch {
          /* sin copia todavía */
        }
        json(200, {
          id: target.id,
          name: target.name,
          email: target.email,
          google: !!target.google,
          password: !!target.pass,
          created: target.created || 0,
          last: target.last || 0,
          blocked: !!target.blocked,
          library: lib,
        });
        return true;
      }

      if (req.method === "POST" && act) {
        const b = (await readJson(req, 1024)) || {};
        if (act === "block") {
          if (typeof b.blocked !== "boolean")
            return (text(400, "cuerpo no válido"), true);
          target.blocked = b.blocked;
          logEvent(b.blocked ? "suspension" : "reactivacion", target);
          await saveUsers();
          json(200, { id: target.id, blocked: target.blocked });
          return true;
        }
        if (act === "rename") {
          const name =
            typeof b.name === "string" ? b.name.trim().slice(0, 40) : "";
          if (!name) return (text(400, "escribe un nombre"), true);
          logEvent("nombre", target, `${target.name} → ${name}`);
          target.name = name;
          await saveUsers();
          json(200, { id: target.id, name });
          return true;
        }
        if (act === "password") {
          const pw =
            typeof b.password === "string" ? b.password.slice(0, 200) : "";
          if (pw.length < 8)
            return (
              text(400, "la contraseña debe tener al menos 8 caracteres"),
              true
            );
          target.pass = await hashPassword(pw);
          target.sessionsFrom = Math.floor(Date.now() / 1000) + 1;
          logEvent("contrasena", target);
          await saveUsers();
          json(200, { id: target.id });
          return true;
        }
        if (act === "sessions") {
          target.sessionsFrom = Math.floor(Date.now() / 1000) + 1;
          logEvent("sesiones", target);
          await saveUsers();
          json(200, { id: target.id });
          return true;
        }
      }
      if (req.method === "DELETE" && !act) {
        logEvent("expulsion", target);
        delete db.users[target.id];
        if (msgs[target.id]) {
          delete msgs[target.id];
          await saveMsgs();
        }
        byEmail.delete(target.email);
        await saveUsers();
        await fsp.rm(path.join(dataDir, "blobs", `${target.id}.json`), {
          force: true,
        });
        json(200, { deleted: target.id });
        return true;
      }
      return (text(405, "método no permitido"), true);
    }

    const m =
      /^\/me\/([^/]+)\/(info|sync|party|inbox)(?:\/([A-Z0-9]{5}|read))?$/.exec(
        p,
      );
    if (!m) return false;
    if (originBlocked) return (text(403, "origen no permitido"), true);
    let seg = "";
    try {
      seg = decodeURIComponent(m[1]);
    } catch {
      /* se trata como no válido */
    }
    const uid = userOf(seg);
    if (!uid) return (text(404, "no encontrado"), true);
    const user = db.users[uid];

    if (m[2] === "inbox") {
      const view = () => ({
        messages: (msgs[uid] || []).slice(-100).map(pubMsg),
        unread: unreadFor(uid),
      });
      if (req.method === "GET" && !m[3]) {
        json(200, view());
        return true;
      }
      if (req.method === "POST" && m[3] === "read") {
        let changed = false;
        for (const x of msgs[uid] || [])
          if (x.from === "admin" && !x.rd) ((x.rd = true), (changed = true));
        if (changed) await saveMsgs();
        json(200, view());
        return true;
      }
      if (req.method === "POST" && !m[3]) {
        const b = (await readJson(req, 4096)) || {};
        const body = cleanBody(b.body);
        if (!body) return (text(400, "escribe el mensaje"), true);
        const now = Date.now();
        const recent = (userSends.get(uid) || []).filter(
          (t) => now - t < 3600_000,
        );
        if (recent.length >= 10)
          return (
            text(429, "has enviado muchos mensajes, prueba más tarde"),
            true
          );
        recent.push(now);
        userSends.set(uid, recent);
        addMsg(uid, "user", body);
        await saveMsgs();
        note("info", `[mensajes] nuevo mensaje de ${user.name}`);
        json(200, view());
        return true;
      }
      return (text(405, "método no permitido"), true);
    }

    if (m[2] === "info" && req.method === "GET") {
      json(200, publicUser(user));
      return true;
    }

    if (m[2] === "sync") {
      const file = path.join(dataDir, "blobs", `${uid}.json`);
      let cur = { rev: 0, blob: null };
      try {
        cur = JSON.parse(await fsp.readFile(file, "utf8"));
      } catch {
        /* aún sin copia */
      }
      if (req.method === "GET") {
        json(200, cur);
        return true;
      }
      if (req.method === "PUT") {
        const body = await readJson(req, MAX_BLOB);
        if (!body || typeof body.blob !== "object" || body.blob === null)
          return (text(400, "cuerpo no válido"), true);
        if (Number(body.rev) !== cur.rev) {
          json(409, cur);
          return true;
        }
        cur = { rev: cur.rev + 1, blob: body.blob };
        await atomicWrite(file, JSON.stringify(cur));
        json(200, { rev: cur.rev });
        return true;
      }
      return (text(405, "método no permitido"), true);
    }

    // party
    if (req.method === "POST" && !m[3]) {
      if (parties.size >= 200)
        return (text(503, "demasiadas sesiones activas"), true);
      let code = partyCode();
      while (parties.has(code)) code = partyCode();
      parties.set(code, {
        rev: 0,
        state: null,
        members: new Map(),
        touched: Date.now(),
      });
      json(200, { code });
      return true;
    }
    const party = m[3] ? parties.get(m[3]) : null;
    if (!party) return (text(404, "esa sesión no existe o ha caducado"), true);
    party.touched = Date.now();
    party.members.set(uid, { name: user.name, seen: Date.now() });
    for (const [k, v] of party.members)
      if (Date.now() - v.seen > 15_000) party.members.delete(k);
    if (req.method === "POST") {
      const body = await readJson(req, 16384);
      const s = body && body.state;
      if (
        !s ||
        typeof s !== "object" ||
        typeof s.videoId !== "string" ||
        s.videoId.length > 40
      ) {
        return (text(400, "estado no válido"), true);
      }
      party.rev++;
      party.state = {
        videoId: s.videoId,
        title: String(s.title || "").slice(0, 200),
        artist: String(s.artist || "").slice(0, 200),
        thumbnail:
          typeof s.thumbnail === "string" ? s.thumbnail.slice(0, 500) : "",
        playing: !!s.playing,
        position: Math.max(0, Number(s.position) || 0),
        at: Date.now(),
        by: uid,
        byName: user.name,
      };
    }
    json(200, {
      rev: party.rev,
      state: party.state,
      members: [...party.members.values()].map((x) => x.name),
      now: Date.now(),
      me: uid,
    });
    return true;
  }

  return { handle, userOf, makeSession, maintenance };
}
