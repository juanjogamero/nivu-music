import { ArrowDownToLine, CircleCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { SpIcon } from "@/components/spotify/sp-bits";
import {
  downloadMany,
  removeTrack,
  streamIdFor,
  type DownloadTrack,
} from "@/lib/offline";
import { offlineSupported, useOffline } from "@/lib/offline-store";
import type { QueueTrack } from "@/lib/store/playback";

export const toDownloadTrack = (t: QueueTrack): DownloadTrack => ({
  id: t.videoId,
  title: t.title,
  artist: t.artists?.[0]?.name ?? t.subtitle ?? "",
});

/** Botón «Descargar» de la canción que suena: descarga, estado y quitar. */
export function SpDownloadButton({ track }: { track: QueueTrack }) {
  const id = streamIdFor(track.videoId);
  const done = useOffline((s) => !!s.items[id]);
  const busy = useOffline((s) => id in s.active);
  if (!offlineSupported()) return null;
  return (
    <SpIcon
      title={
        done
          ? "Descargada: quitar del dispositivo"
          : busy
            ? "Descargando…"
            : "Descargar para escuchar sin conexión"
      }
      on={done}
      disabled={busy}
      onClick={() => {
        if (done) {
          void removeTrack(track.videoId).then(() =>
            toast.message("Quitada de las descargas"),
          );
        } else {
          void downloadMany([toDownloadTrack(track)]);
        }
      }}
    >
      {busy ? (
        <Loader2 className="sp-rotate" />
      ) : done ? (
        <CircleCheck />
      ) : (
        <ArrowDownToLine />
      )}
    </SpIcon>
  );
}

/** Botón para descargar una lista entera; muestra cuántas canciones llevan descargadas. */
export function DownloadListButton({
  tracks,
  label,
}: {
  tracks: DownloadTrack[];
  label: string;
}) {
  const items = useOffline((s) => s.items);
  const active = useOffline((s) => s.active);
  if (!offlineSupported()) return null;
  const have = tracks.filter((t) => items[streamIdFor(t.id)]).length;
  const busy = tracks.some((t) => streamIdFor(t.id) in active);
  const complete = tracks.length > 0 && have === tracks.length;
  return (
    <button
      type="button"
      className={"sp-hero-btn sp-dl-btn" + (complete ? " is-on" : "")}
      aria-label={complete ? `${label}: descargada` : `Descargar ${label}`}
      title={
        complete
          ? "Toda la lista está descargada"
          : `Descargar (${have}/${tracks.length})`
      }
      disabled={busy || tracks.length === 0}
      onClick={() => {
        if (complete) {
          toast.message(
            "La lista ya está descargada. Puedes quitar canciones desde «Descargas».",
          );
          return;
        }
        void downloadMany(tracks);
      }}
    >
      {busy ? (
        <Loader2 className="sp-rotate" />
      ) : complete ? (
        <CircleCheck />
      ) : (
        <ArrowDownToLine />
      )}
      {have > 0 && !complete && (
        <small>
          {have}/{tracks.length}
        </small>
      )}
    </button>
  );
}
