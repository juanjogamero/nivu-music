import { createFileRoute } from "@tanstack/react-router";
import { Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { clearOffline, useOffline } from "@/lib/offline-store";
import { fmtSize } from "@/lib/offline";
import { removeOffline } from "@/lib/offline-store";
import { useAutoDownload } from "@/lib/auto-download";
import { usePlaybackStore } from "@/lib/store/playback";

export const Route = createFileRoute("/downloads")({
  component: DownloadsPage,
});

const thumb = (id: string) => [
  { url: `https://i.ytimg.com/vi/${id}/mqdefault.jpg` },
];

function DownloadsPage() {
  const items = useOffline((s) => s.items);
  const active = useOffline((s) => s.active);
  const auto = useAutoDownload();
  const list = Object.values(items).sort((a, b) => b.ts - a.ts);
  const total = list.reduce((n, x) => n + x.size, 0);
  const playAll = (from = 0) => {
    const queue = list.map((m) => ({
      videoId: m.id,
      title: m.title,
      artists: m.artist ? [{ name: m.artist }] : [],
      thumbnails: thumb(m.id),
    }));
    usePlaybackStore.getState().setQueue(queue, from);
  };

  return (
    <div className="sp-stats px-6 pb-8 pt-3">
      <h1 className="text-3xl font-bold tracking-tight">Descargas</h1>
      <p className="sp-stats-sub">
        Música guardada en este dispositivo: suena sin conexión y sin depender
        de YouTube.
        {list.length > 0 && (
          <>
            {" "}
            · {list.length} canciones · {fmtSize(total)}
          </>
        )}
      </p>
      <div className="sp-auto-dl">
        <label>
          <input
            type="checkbox"
            checked={auto.enabled}
            onChange={(e) => auto.setEnabled(e.target.checked)}
          />
          <span>
            <b>Descargar automáticamente mis «Me gusta»</b>
            <small>
              Guarda las últimas 100 para que suenen aunque YouTube bloquee.
            </small>
          </span>
        </label>
        <label className={auto.enabled ? "" : "is-off"}>
          <input
            type="checkbox"
            checked={auto.wifiOnly}
            disabled={!auto.enabled}
            onChange={(e) => auto.setWifiOnly(e.target.checked)}
          />
          <span>
            <b>Solo con wifi</b>
            <small>
              En iPhone el navegador no indica el tipo de red: allí se
              descargará siempre.
            </small>
          </span>
        </label>
      </div>
      {Object.keys(active).length > 0 && (
        <p className="sp-stats-sub">
          Descargando {Object.keys(active).length}…
        </p>
      )}
      {list.length === 0 ? (
        <p className="sp-stats-empty">
          Todavía no has descargado nada. Pulsa la flecha ↓ del reproductor o de
          una playlist.
        </p>
      ) : (
        <>
          <div className="sp-stats-chips">
            <button
              type="button"
              className="sp-chip is-on"
              onClick={() => playAll(0)}
            >
              <Play /> Reproducir todo
            </button>
            <button
              type="button"
              className="sp-chip"
              onClick={() => {
                if (
                  window.confirm(
                    "¿Borrar todas las descargas de este dispositivo?",
                  )
                ) {
                  void clearOffline().then(() =>
                    toast.message("Descargas borradas"),
                  );
                }
              }}
            >
              Borrar todo
            </button>
          </div>
          <ol className="sp-dl-list">
            {list.map((m, i) => (
              <li key={m.id}>
                <button
                  type="button"
                  className="sp-dl-row"
                  onClick={() => playAll(i)}
                >
                  <img src={thumb(m.id)[0].url} alt="" />
                  <span>
                    <b>{m.title}</b>
                    <small>{m.artist}</small>
                  </span>
                  <em>{fmtSize(m.size)}</em>
                </button>
                <button
                  type="button"
                  className="sp-ic"
                  aria-label={`Quitar ${m.title}`}
                  title="Quitar de las descargas"
                  onClick={() => void removeOffline(m.id)}
                >
                  <Trash2 />
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
