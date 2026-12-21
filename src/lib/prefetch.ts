import { useEffect } from "react";
import type { ShelfItem } from "@/lib/innertube/types";
import { WEB_AUDIO } from "@/lib/platform";
import { getStreamBaseUrl } from "@/lib/stream";
import { usePlaybackStore } from "@/lib/store/playback";
import {
  resolveStreamId,
  useTrackSourceStore,
} from "@/lib/store/track-source";

/** Cuántas canciones siguientes se piden por adelantado al servidor de audio. */
const AHEAD = 2;
/** Espera tras empezar una canción, para no competir con su propia descarga. */
const DELAY_MS = 2500;

const asked = new Set<string>();

async function ask(videoId: string) {
  if (asked.has(videoId)) return;
  asked.add(videoId);
  if (asked.size > 200) asked.delete(asked.values().next().value as string);
  try {
    const base = await getStreamBaseUrl();
    await fetch(`${base}/prefetch/${encodeURIComponent(videoId)}`, {
      cache: "no-store",
    });
  } catch {
    asked.delete(videoId); // se reintentará en el próximo cambio
  }
}

/** Pide por adelantado canciones que se ven en pantalla (carruseles, hover). */
export function warmItems(items: ShelfItem[], max = 4) {
  if (!WEB_AUDIO) return;
  const bySource = useTrackSourceStore.getState().byVideoId;
  let n = 0;
  for (const it of items) {
    if (n >= max) break;
    const id =
      it.kind === "song" || it.kind === "video"
        ? it.id
        : it.kind === "playlist"
          ? it.playableVideoId
          : undefined;
    if (!id) continue;
    n++;
    void ask(resolveStreamId(id, bySource));
  }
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
      if (s.index !== prev.index || s.queue !== prev.queue || s.playing !== prev.playing) {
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
