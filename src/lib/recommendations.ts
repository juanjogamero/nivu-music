import { invoke } from "@/lib/platform";
import { fetchRadio } from "@/lib/innertube/radio";
import type { Shelf, ShelfItem } from "@/lib/innertube/types";
import { useDiscoveryStore } from "@/lib/store/discovery";
import { useDislikesStore } from "@/lib/store/dislikes";

type LocalTrack = {
  id: string;
  title: string;
  artist: string;
  isLiked: boolean;
  lastPlayedAt: number | null;
};

const MAX_SEEDS = 5;
const MAX_RESULTS = 24;
const HISTORY_WINDOW = 60;

/** Elige las canciones "semilla": lo más reciente y lo que te gusta, con artistas variados. */
export function pickSeeds(
  tracks: LocalTrack[],
  now = Date.now(),
): LocalTrack[] {
  const scored = tracks
    .filter((t) => t.isLiked || t.lastPlayedAt)
    .map((t) => {
      const ageDays = t.lastPlayedAt
        ? (now - t.lastPlayedAt) / 86_400_000
        : 365;
      // Lo escuchado hace poco pesa más; un "me gusta" suma siempre.
      const score =
        (t.lastPlayedAt ? 1 / (1 + ageDays / 7) : 0.15) + (t.isLiked ? 0.8 : 0);
      return { t, score };
    })
    .sort((a, b) => b.score - a.score);
  const seeds: LocalTrack[] = [];
  const artists = new Set<string>();
  for (const { t } of scored) {
    const key = t.artist.trim().toLowerCase();
    if (key && artists.has(key)) continue;
    artists.add(key);
    seeds.push(t);
    if (seeds.length === MAX_SEEDS) break;
  }
  return seeds;
}

/**
 * Une las radios de cada semilla sin lo que ya conoces. `discover` (0..1) mueve
 * el reparto: 0 favorece lo más repetido y los artistas que ya escuchas; 1 deja
 * arriba los artistas nuevos. Sin opciones se mantiene el orden clásico.
 */
export function mergeRadios(
  radios: ShelfItem[][],
  known: Set<string>,
  opts: {
    discover?: number;
    familiarArtists?: Set<string>;
    random?: () => number;
  } = {},
): ShelfItem[] {
  const byId = new Map<
    string,
    { item: ShelfItem; count: number; pos: number }
  >();
  radios.forEach((tracks) => {
    tracks.forEach((item, pos) => {
      if (item.kind !== "song" && item.kind !== "video") return;
      if (known.has(item.id)) return;
      const cur = byId.get(item.id);
      if (cur) {
        cur.count += 1;
        cur.pos = Math.min(cur.pos, pos);
      } else byId.set(item.id, { item, count: 1, pos });
    });
  });
  const entries = [...byId.values()];
  const d = opts.discover;
  if (d === undefined) {
    return entries
      .sort((a, b) => b.count - a.count || a.pos - b.pos)
      .slice(0, MAX_RESULTS)
      .map((x) => x.item);
  }
  const rnd = opts.random ?? Math.random;
  const fam = opts.familiarArtists ?? new Set<string>();
  const isFamiliar = (it: ShelfItem) => {
    const a = (it as { artists?: { name: string }[] }).artists?.[0]?.name;
    return !!a && fam.has(a.trim().toLowerCase());
  };
  const score = (e: (typeof entries)[number]) => {
    const familiar = isFamiliar(e.item);
    const popular = e.count + (familiar ? 1 : 0);
    const novel = familiar ? 0 : 2;
    // El azar crece con «descubrir» para que el resultado no sea siempre el mismo.
    return (1 - d) * (popular - e.pos / 100) + d * (novel + rnd() * 1.5);
  };
  return entries
    .map((e) => ({ e, s: score(e) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, MAX_RESULTS)
    .map((x) => x.e.item);
}

/** «Para ti»: recomendaciones a partir del historial y los favoritos del usuario activo. */
export async function fetchForYouShelf(): Promise<Shelf | null> {
  const { items } = await invoke<{ items: LocalTrack[] }>("library_list", {
    limit: 100000,
    cursor: null,
    likedOnly: false,
  });
  const recent = [...items]
    .filter((t) => t.lastPlayedAt)
    .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
    .slice(0, HISTORY_WINDOW);
  const liked = items.filter((t) => t.isLiked);
  const seeds = pickSeeds([
    ...new Map([...recent, ...liked].map((t) => [t.id, t])).values(),
  ]);
  if (seeds.length === 0) return null;

  const radios = (
    await Promise.allSettled(seeds.map((s) => fetchRadio(s.id)))
  ).flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const disliked = useDislikesStore.getState().ids;
  const known = new Set([...items.map((t) => t.id), ...Object.keys(disliked)]);
  const familiarArtists = new Set(
    items.map((t) => t.artist.trim().toLowerCase()).filter(Boolean),
  );
  const tracks = mergeRadios(radios, known, {
    discover: useDiscoveryStore.getState().level,
    familiarArtists,
  });
  if (tracks.length === 0) return null;
  return {
    id: "nivu-for-you",
    title: "Para ti",
    subtitle: "Según lo que escuchas y te gusta",
    items: tracks,
    display: "card",
  };
}
