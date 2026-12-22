/**
 * Listas colaborativas de NIVU Music (Cloudflare Worker + KV, plan gratuito).
 *
 * Cualquiera con el enlace puede VER y AÑADIR canciones. Solo quien creó la
 * lista (tiene la clave de edición) puede quitar canciones, renombrarla o
 * borrarla. No hay cuentas: la clave se guarda en el navegador del creador.
 *
 *   POST   /lists                  {name, songs}   -> {id, key}
 *   GET    /lists/:id                              -> {name, songs, rev, updatedAt}
 *   POST   /lists/:id/songs        {songs}         -> lista actualizada (añade, sin repetir)
 *   DELETE /lists/:id/songs/:song  (X-Key)         -> lista actualizada
 *   PATCH  /lists/:id              {name} (X-Key)  -> lista actualizada
 *   DELETE /lists/:id              (X-Key)         -> {ok:true}
 *
 * KV es de consistencia eventual: dos añadidos en el mismo segundo pueden
 * pisarse. Para listas de amigos es aceptable.
 */
const MAX_SONGS = 300;
const MAX_BODY = 64 * 1024;
const TTL = 60 * 60 * 24 * 365; // se renueva en cada cambio

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Key",
  "Access-Control-Max-Age": "86400",
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });

const rand = (n) => {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  return Array.from(a, (x) => abc[x % abc.length]).join("");
};

const cleanSong = (s) => {
  if (!s || typeof s.id !== "string" || !/^[\w-]{6,20}$/.test(s.id)) return null;
  return {
    id: s.id,
    title: String(s.title ?? "").slice(0, 200),
    artist: String(s.artist ?? "").slice(0, 120),
  };
};
const cleanName = (n) => String(n ?? "").trim().slice(0, 80) || "Lista colaborativa";

async function save(env, id, list) {
  list.rev = (list.rev ?? 0) + 1;
  list.updatedAt = Date.now();
  await env.LISTS.put(`l:${id}`, JSON.stringify(list), { expirationTtl: TTL });
}
const view = (list) => ({
  name: list.name,
  songs: list.songs,
  rev: list.rev,
  updatedAt: list.updatedAt,
});

export async function handle(request, env) {
  if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[0] !== "lists") return json({ error: "No encontrado" }, 404);

  let body = {};
  if (request.method === "POST" || request.method === "PATCH") {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ error: "Petición demasiado grande" }, 413);
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      return json({ error: "JSON no válido" }, 400);
    }
  }

  // Crear
  if (parts.length === 1) {
    if (request.method !== "POST") return json({ error: "Método no permitido" }, 405);
    const songs = [];
    for (const s of Array.isArray(body.songs) ? body.songs : []) {
      const c = cleanSong(s);
      if (c && !songs.some((x) => x.id === c.id)) songs.push(c);
      if (songs.length >= MAX_SONGS) break;
    }
    const id = rand(10);
    const key = rand(24);
    await save(env, id, { name: cleanName(body.name), songs, key });
    return json({ id, key }, 201);
  }

  const id = parts[1];
  if (!/^[a-z2-9]{10}$/.test(id)) return json({ error: "Lista no encontrada" }, 404);
  const raw = await env.LISTS.get(`l:${id}`);
  if (!raw) return json({ error: "Lista no encontrada" }, 404);
  const list = JSON.parse(raw);
  const isOwner = request.headers.get("X-Key") === list.key;

  if (parts.length === 2) {
    if (request.method === "GET") return json(view(list));
    if (!isOwner) return json({ error: "Solo quien creó la lista puede hacer esto" }, 403);
    if (request.method === "PATCH") {
      list.name = cleanName(body.name);
      await save(env, id, list);
      return json(view(list));
    }
    if (request.method === "DELETE") {
      await env.LISTS.delete(`l:${id}`);
      return json({ ok: true });
    }
    return json({ error: "Método no permitido" }, 405);
  }

  if (parts[2] !== "songs") return json({ error: "No encontrado" }, 404);

  if (parts.length === 3 && request.method === "POST") {
    let added = 0;
    for (const s of Array.isArray(body.songs) ? body.songs : []) {
      const c = cleanSong(s);
      if (!c || list.songs.some((x) => x.id === c.id)) continue;
      if (list.songs.length >= MAX_SONGS) return json({ error: "La lista está llena" }, 409);
      list.songs.push(c);
      added++;
    }
    if (added) await save(env, id, list);
    return json(view(list));
  }

  if (parts.length === 4 && request.method === "DELETE") {
    if (!isOwner) return json({ error: "Solo quien creó la lista puede quitar canciones" }, 403);
    list.songs = list.songs.filter((s) => s.id !== decodeURIComponent(parts[3]));
    await save(env, id, list);
    return json(view(list));
  }
  return json({ error: "Método no permitido" }, 405);
}

export default {
  fetch: (request, env) => handle(request, env),
};
