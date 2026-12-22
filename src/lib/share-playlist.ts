/**
 * Compartir una lista sin servidor: el enlace lleva dentro el nombre y las
 * canciones (id, título y artista). Quien lo abre la ve y la guarda en su
 * biblioteca. Con un máximo de canciones para que el enlace no sea enorme.
 */
export const SHARE_MAX_SONGS = 120;

export type SharedSong = { id: string; title: string; artist: string };
export type SharedPlaylist = { name: string; songs: SharedSong[] };

const b64 = {
  enc: (s: string) =>
    btoa(String.fromCharCode(...new TextEncoder().encode(s)))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, ""),
  dec: (s: string) => {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(
      Uint8Array.from(bin, (c) => c.charCodeAt(0)),
    );
  },
};

export function encodeShared(p: SharedPlaylist): string {
  const songs = p.songs
    .slice(0, SHARE_MAX_SONGS)
    .map((s) => [s.id, s.title, s.artist]);
  return b64.enc(JSON.stringify({ n: p.name, s: songs }));
}

/** Devuelve null si el enlace está mal formado o no trae canciones válidas. */
export function decodeShared(data: string): SharedPlaylist | null {
  try {
    const raw = JSON.parse(b64.dec(data)) as { n?: unknown; s?: unknown };
    if (typeof raw.n !== "string" || !Array.isArray(raw.s)) return null;
    const songs: SharedSong[] = [];
    for (const row of raw.s.slice(0, SHARE_MAX_SONGS)) {
      if (!Array.isArray(row)) continue;
      const [id, title, artist] = row;
      // Los ids de YouTube son de 11 caracteres; se descarta cualquier otra cosa.
      if (typeof id !== "string" || !/^[\w-]{11}$/.test(id)) continue;
      songs.push({
        id,
        title: String(title ?? "").slice(0, 200),
        artist: String(artist ?? "").slice(0, 200),
      });
    }
    if (!songs.length) return null;
    return { name: raw.n.slice(0, 100) || "Lista compartida", songs };
  } catch {
    return null;
  }
}

export function shareUrl(p: SharedPlaylist): string {
  return `${location.origin}/shared?d=${encodeShared(p)}`;
}
