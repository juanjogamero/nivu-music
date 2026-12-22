import { useEffect } from "react";
import { Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { LyricsPanel, useTrackLyrics } from "@/components/spotify/sp-lyrics";
import { NpSeek } from "@/components/spotify/np-seek";
import { useNpUi } from "@/lib/store/np-ui";
import { usePlaybackStore, type QueueTrack } from "@/lib/store/playback";

/** Mantiene la pantalla encendida mientras la vista está abierta (si el navegador lo permite). */
function useWakeLock() {
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const req = async () => {
      try {
        const wl = (
          navigator as unknown as {
            wakeLock?: { request: (t: "screen") => Promise<typeof lock> };
          }
        ).wakeLock;
        lock = (await wl?.request("screen")) ?? null;
      } catch {
        /* sin permiso o sin soporte */
      }
    };
    void req();
    const vis = () => document.visibilityState === "visible" && void req();
    document.addEventListener("visibilitychange", vis);
    return () => {
      document.removeEventListener("visibilitychange", vis);
      void lock?.release();
    };
  }, []);
}

function useModeKeys(close: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [close]);
}

function Transport({ size }: { size: "md" | "xl" }) {
  const playing = usePlaybackStore((s) => s.playing);
  const { toggle, next, prev, seek, position } = usePlaybackStore.getState();
  return (
    <div className={"nm-transport is-" + size}>
      <button
        type="button"
        aria-label="Anterior"
        onClick={() => (position > 4 ? seek(0) : prev())}
      >
        <SkipBack fill="currentColor" />
      </button>
      <button
        type="button"
        className="is-play"
        aria-label={playing ? "Pausar" : "Reproducir"}
        onClick={toggle}
      >
        {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
      </button>
      <button type="button" aria-label="Siguiente" onClick={next}>
        <SkipForward fill="currentColor" />
      </button>
    </div>
  );
}

function ProgressBar() {
  const position = usePlaybackStore((s) => s.position);
  const duration = usePlaybackStore((s) => s.duration);
  const seek = usePlaybackStore((s) => s.seek);
  return (
    <NpSeek
      label="Posición de la canción"
      value={position}
      max={duration}
      step={0.1}
      disabled={duration <= 0}
      onChange={() => undefined}
      onCommit={seek}
    />
  );
}

/** Modo karaoke: la letra a pantalla completa, grande y animada. */
export function KaraokeView({ track }: { track: QueueTrack }) {
  const close = () => useNpUi.getState().setMode(null);
  useWakeLock();
  useModeKeys(close);
  return (
    <div className="nm nm-karaoke" role="dialog" aria-label="Modo karaoke">
      <button
        type="button"
        className="nm-x"
        aria-label="Salir del modo karaoke"
        onClick={close}
      >
        <X />
      </button>
      <div className="nm-head">
        <b>{track.title}</b>
        <span>{track.artists?.map((a) => a.name).join(", ")}</span>
      </div>
      <div className="nm-lyrics">
        <LyricsPanel track={track} big />
      </div>
      <div className="nm-foot">
        <ProgressBar />
        <Transport size="md" />
      </div>
    </div>
  );
}

/** Modo coche: botones enormes y la línea de letra que suena. */
export function CarView({ track }: { track: QueueTrack }) {
  const close = () => useNpUi.getState().setMode(null);
  const { data, idx } = useTrackLyrics(track);
  const line = data?.synced && idx >= 0 ? data.lines[idx]?.text : "";
  useWakeLock();
  useModeKeys(close);
  return (
    <div className="nm nm-car" role="dialog" aria-label="Modo coche">
      <button
        type="button"
        className="nm-x is-big"
        aria-label="Salir del modo coche"
        onClick={close}
      >
        <X /> Salir
      </button>
      <div className="nm-car-info">
        <b>{track.title}</b>
        <span>{track.artists?.map((a) => a.name).join(", ")}</span>
      </div>
      <p className="nm-car-line" aria-live="off">
        {line}
      </p>
      <div className="nm-foot">
        <ProgressBar />
        <Transport size="xl" />
      </div>
    </div>
  );
}
