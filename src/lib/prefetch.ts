import { useEffect } from "react";
import type { ShelfItem } from "@/lib/innertube/types";
import { invoke, WEB_AUDIO } from "@/lib/platform";
import { getStreamBaseUrl } from "@/lib/stream";
import { streamQuality } from "@/lib/store/audio-quality";
import { usePlaybackStore } from "@/lib/store/playback";
import { resolveStreamId, useTrackSourceStore } from "@/lib/store/track-source";

/** Cuántas canciones siguientes se piden por adelantado al servidor de audio. */
const AHEAD = 2;
/** Espera tras empezar una canción, para no competir con su propia descarga. */
const DELAY_MS = 2500;

const asked = new Set<string>();

async function ask(videoId: string, urgent = true) {
  const q = streamQuality();
  const mark = `${videoId}|${q}`;
  if (asked.has(mark)) return;
  asked.add(mark);
  if (asked.size > 200) asked.delete(asked.values().next().value as string);
  try {
    const base = await getStreamBaseUrl();
    await fetch(
      `${base}/prefetch/${encodeURIComponent(videoId)}?q=${q}${urgent ? "&p=1" : ""}`,
      {
        cache: "no-store",
      },
    );
  } catch {
    asked.delete(mark); // se reintentará en el próximo cambio
  }
}

/** Pide por adelantado canciones que se ven en pantalla (carruseles, búsqueda). */
export function warmItems(items: ShelfItem[], max = 4) {
  if (!WEB_AUDIO) return;
  const bySource = useTrackSourceStore.getState().byVideoId;
  const ids: string[] = [];
  for (const it of items) {
    if (ids.length >= max) break;
    const id =
      it.kind === "song" || it.kind === "video"
        ? it.id
        : it.kind === "playlist"
          ? it.playableVideoId
          : undefined;
    if (id) ids.push(resolveStreamId(id, bySource));
  }
  // Las urgentes se colocan al principio de la cola: al revés para que la 1.ª quede la 1.ª.
  for (const id of ids.reverse()) void ask(id);
}

/** Una sola canción (al pasar el ratón o tocar la tarjeta). */
export function warmOne(item: ShelfItem) {
  warmItems([item], 1);
}

/**
 * Web con servidor de audio: pide al servidor las próximas canciones de la
 * cola mientras suena la actual, así cuando llegan ya están descargadas.
 */
export function usePrefetchNext() {
  useEffect(() => {
    if (!WEB_AUDIO) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const s = usePlaybackStore.getState();
        if (!s.playing || s.index < 0) return;
        const bySource = useTrackSourceStore.getState().byVideoId;
        for (let i = 1; i <= AHEAD; i++) {
          const t = s.queue[s.index + i];
          if (t) void ask(resolveStreamId(t.videoId, bySource));
        }
      }, DELAY_MS);
    };
    const unsub = usePlaybackStore.subscribe((s, prev) => {
      if (
        s.index !== prev.index ||
        s.queue !== prev.queue ||
        s.playing !== prev.playing
      ) {
        schedule();
      }
    });
    schedule();
    return () => {
      unsub();
      clearTimeout(timer);
    };
  }, []);
}

type Played = { id: string; lastPlayedAt: number | null };

/**
 * Web con servidor de audio: con la app en reposo, deja listas en el servidor tus
 * últimas escuchas y tus «Me gusta», que es lo que más vas a volver a pulsar.
 */
export function useWarmLibrary(uid: string | undefined) {
  useEffect(() => {
    if (!WEB_AUDIO || !uid) return;
    const timer = setTimeout(async () => {
      try {
        const bySource = useTrackSourceStore.getState().byVideoId;
        const [all, liked] = await Promise.all([
          invoke<{ items: Played[] }>("library_list", {
            limit: 100000,
            cursor: null,
            likedOnly: false,
          }),
          invoke<{ items: Played[] }>("library_list", {
            limit: 100000,
            cursor: null,
            likedOnly: true,
          }),
        ]);
        const recent = all.items
          .filter((t) => t.lastPlayedAt)
          .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
          .slice(0, 15);
        const ids = [...recent, ...liked.items.slice(0, 30)].map((t) =>
          resolveStreamId(t.id, bySource),
        );
        for (const id of [...new Set(ids)]) void ask(id, false);
      } catch {
        /* sin biblioteca todavía: nada que precargar */
      }
    }, 8000);
    return () => clearTimeout(timer);
  }, [uid]);
}
