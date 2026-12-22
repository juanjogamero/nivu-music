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
 * El registro es abierto (con freno por IP y límite de cuentas, MAX_ACCOUNTS). Si quieres
 * cerrarlo, pon REQUIRE_CODE=1: entonces hace falta el «código de acceso» (ACCESS_PASSWORD).
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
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
  requireCode,
  googleClientId,
  sessionDays,
  safeEqual,
  sha256,
}) {
  await fsp.mkdir(path.join(dataDir, "blobs"), { recursive: true });
  const usersFile = path.join(dataDir, "users.json");
  /** @type {{users: Record<string, any>}} */
  let db = { users: {} };
  try {
    db = JSON.parse(await fsp.readFile(usersFile, "utf8"));
    if (!db.users) db = { users: {} };
  } catch {
    /* primera vez */
  }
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
    return db.users[m[1]] ? m[1] : null;
  }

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
  const MAX_USERS = Number(process.env.MAX_ACCOUNTS || 50);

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

    if (req.method === "GET" && p === "/auth/config") {
      json(200, {
        google: googleClientId || "",
        register: true,
        code: needCode,
      });
      return true;
    }

    if (
      req.method === "POST" &&
      (p === "/auth/register" || p === "/auth/login" || p === "/auth/google")
    ) {
      if (originBlocked) return (text(403, "origen no permitido"), true);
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
        if (Object.keys(db.users).length >= MAX_USERS)
          return (text(403, "límite de cuentas alcanzado"), true);
        const u = {
          id: newUid(),
          name,
          email,
          pass: await hashPassword(pw),
          created: Date.now(),
        };
        db.users[u.id] = u;
        byEmail.set(email, u);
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
        if (!codeOk(body.code))
          return (text(403, "necesita código de acceso"), true);
        if (Object.keys(db.users).length >= MAX_USERS)
          return (text(403, "límite de cuentas alcanzado"), true);
        u = {
          id: newUid(),
          name: str(info.name, 40) || email.split("@")[0],
          email,
          pass: "",
          created: Date.now(),
          google: true,
        };
        db.users[u.id] = u;
        byEmail.set(email, u);
        await saveUsers();
      }
      json(200, { ...makeSession(u.id), user: publicUser(u) });
      return true;
    }

    const m = /^\/me\/([^/]+)\/(info|sync|party)(?:\/([A-Z0-9]{5}))?$/.exec(p);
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

  return { handle, userOf, makeSession };
}
