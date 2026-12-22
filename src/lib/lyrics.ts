import type { QueueTrack } from "@/lib/store/playback";

/** Una línea de letra con su instante de inicio (s); `time` es null en letras sin sincronizar. */
export type LyricLine = { time: number | null; text: string };
export type Lyrics = { synced: boolean; lines: LyricLine[] };

const LRCLIB = "https://lrclib.net/api";

/** Convierte un texto LRC («[01:23.45] letra») en líneas ordenadas por tiempo. */
export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [
      ...raw.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g),
    ];
    if (!stamps.length) continue;
    const text = raw.replace(/\[[^\]]*\]/g, "").trim();
    for (const m of stamps) {
      const frac = m[3] ? Number(`0.${m[3]}`) : 0;
      out.push({ time: Number(m[1]) * 60 + Number(m[2]) + frac, text });
    }
  }
  return out.sort((a, b) => (a.time ?? 0) - (b.time ?? 0));
}

/** Índice de la línea activa en `position` (-1 si aún no ha empezado la primera). */
export function activeLine(lines: LyricLine[], position: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = lines[mid].time;
    if (t !== null && t <= position + 0.15) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

type LrcLibItem = {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  instrumental?: boolean;
};

export function toLyrics(item: LrcLibItem | null | undefined): Lyrics | null {
  if (!item || item.instrumental) return null;
  if (item.syncedLyrics) {
    const lines = parseLrc(item.syncedLyrics);
    if (lines.length) return { synced: true, lines };
  }
  if (item.plainLyrics) {
    const lines = item.plainLyrics
      .split(/\r?\n/)
      .map((text) => ({ time: null, text: text.trim() }));
    if (lines.some((l) => l.text)) return { synced: false, lines };
  }
  return null;
}

/** Quita «(Official Video)», «[Lyrics]», «ft. X»… para acertar más en la búsqueda. */
export function cleanTitle(t: string): string {
  return t
    .replace(
      /[([][^)\]]*(official|video|lyrics?|letra|audio|remaster|hd|4k|visuali[sz]er)[^)\]]*[)\]]/gi,
      "",
    )
    .replace(/\s+/g, " ")
    .trim();
}

async function getJson(url: string): Promise<LrcLibItem | LrcLibItem[] | null> {
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) return null;
  return (await r.json()) as LrcLibItem | LrcLibItem[];
}

/** Busca la letra en LRCLIB (gratuito y abierto): primero exacta, luego búsqueda. */
export async function fetchLyrics(track: QueueTrack): Promise<Lyrics | null> {
  const title = cleanTitle(track.title);
  const artist = track.artists?.[0]?.name ?? track.subtitle ?? "";
  const q = new URLSearchParams({ track_name: title, artist_name: artist });
  if (track.album) q.set("album_name", track.album);
  if (track.duration && track.duration > 0) {
    q.set("duration", String(Math.round(track.duration)));
  }
  try {
    const exact = toLyrics(
      (await getJson(`${LRCLIB}/get?${q}`)) as LrcLibItem | null,
    );
    if (exact) return exact;
  } catch {
    /* sin conexión o sin coincidencia exacta: se prueba la búsqueda */
  }
  const s = new URLSearchParams({ track_name: title });
  if (artist) s.set("artist_name", artist);
  const found = (await getJson(`${LRCLIB}/search?${s}`)) as LrcLibItem[] | null;
  if (!Array.isArray(found)) return null;
  return (
    toLyrics(found.find((f) => f.syncedLyrics)) ??
    toLyrics(found.find((f) => f.plainLyrics))
  );
}
