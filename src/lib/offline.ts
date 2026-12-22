import { toast } from "sonner";
import { getStreamBaseUrl } from "@/lib/stream";
import { resolveStreamId, useTrackSourceStore } from "@/lib/store/track-source";
import {
  offlineSupported,
  putOffline,
  removeOffline,
  useOffline,
} from "@/lib/offline-store";

import { useAudioQuality } from "@/lib/store/audio-quality";

export type DownloadTrack = { id: string; title: string; artist: string };

/** Id con el que se pide el audio al servidor (puede ser la versión «vídeo» elegida). */
export const streamIdFor = (id: string): string =>
  resolveStreamId(id, useTrackSourceStore.getState().byVideoId);

const MIN_BYTES = 50_000;

export async function downloadTrack(t: DownloadTrack): Promise<void> {
  const id = streamIdFor(t.id);
  const st = useOffline.getState();
  if (st.items[id] || id in st.active) return;
  st.setActive(id, -1);
  try {
    const base = await getStreamBaseUrl();
    const res = await fetch(
      `${base}/stream/${encodeURIComponent(id)}?ephemeral=1&q=${useAudioQuality.getState().download}`,
    );
    if (!res.ok) {
      throw new Error(
        res.status === 503
          ? "YouTube está bloqueando canciones nuevas ahora mismo"
          : `El servidor respondió ${res.status}`,
      );
    }
    const total = Number(res.headers.get("content-length") ?? 0);
    const reader = res.body?.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        got += value.length;
        if (total > 0)
          useOffline.getState().setActive(id, Math.min(0.99, got / total));
      }
    }
    const blob = reader
      ? new Blob(chunks as BlobPart[], {
          type: res.headers.get("content-type") ?? "audio/mp4",
        })
      : await res.blob();
    if (blob.size < MIN_BYTES) throw new Error("La descarga llegó incompleta");
    await putOffline(id, blob);
    useOffline.getState().setItem({
      id,
      title: t.title,
      artist: t.artist,
      size: blob.size,
      ts: Date.now(),
    });
    void navigator.storage?.persist?.();
  } finally {
    useOffline.getState().setActive(id, null);
  }
}

/** Descarga varias canciones de dos en dos y avisa del resultado. */
export async function downloadMany(
  tracks: DownloadTrack[],
  opts: { silent?: boolean } = {},
): Promise<void> {
  if (!offlineSupported()) {
    toast.error("Este navegador no permite guardar música sin conexión");
    return;
  }
  const todo = tracks.filter(
    (t) => !useOffline.getState().items[streamIdFor(t.id)],
  );
  if (todo.length === 0) {
    if (!opts.silent) toast.message("Ya está todo descargado");
    return;
  }
  if (!opts.silent)
    toast.message(
      `Descargando ${todo.length} ${todo.length === 1 ? "canción" : "canciones"}…`,
    );
  let ok = 0;
  let firstError = "";
  const queue = [...todo];
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      try {
        await downloadTrack(t);
        ok++;
      } catch (e) {
        firstError ||= e instanceof Error ? e.message : String(e);
      }
    }
  };
  await Promise.all([worker(), worker()]);
  const failed = todo.length - ok;
  if (opts.silent) return;
  if (failed === 0)
    toast.success(`Descargadas ${ok} para escuchar sin conexión`);
  else toast.error(`${ok} descargadas, ${failed} con error: ${firstError}`);
}

export async function removeTrack(id: string): Promise<void> {
  await removeOffline(streamIdFor(id));
}

export const fmtSize = (bytes: number): string =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toFixed(1).replace(".", ",")} GB`
    : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
