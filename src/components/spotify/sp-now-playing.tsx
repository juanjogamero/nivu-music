import { useEffect, useMemo, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import {
  ChevronDown,
  Heart,
  ListMusic,
  Mic2,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { Thumbnail } from "@/components/shared/thumbnail";
import { ArtistLinks } from "@/components/shared/artist-links";
import { SpIcon } from "@/components/spotify/sp-bits";
import { CarView, KaraokeView } from "@/components/spotify/np-modes";
import { SpMore } from "@/components/spotify/sp-more";
import { NpSeek } from "@/components/spotify/np-seek";
import { LyricsPanel } from "@/components/spotify/sp-lyrics";
import { useNpUi } from "@/lib/store/np-ui";
import { NpVisualizer } from "@/components/spotify/np-visualizer";
import { SpSleep } from "@/components/spotify/sp-sleep";
import { SpAudio } from "@/components/spotify/sp-audio";
import { SpDownloadButton } from "@/components/spotify/sp-download";
import { PlayGlyph, usePlayerState } from "@/components/spotify/sp-player";
import { QueueBody } from "@/components/layout/queue-panel";
import { PlayerMoreMenu } from "@/components/layout/player-more-menu";
import { formatTime, repeatLabel } from "@/components/layout/player-bar";
import { useLibrary } from "@/hooks/useLibrary";
import { toggleLiked } from "@/lib/like-actions";
import { getSavedSongIdsSet } from "@/lib/saved-song";
import { useFullscreenStore } from "@/lib/store/fullscreen";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import { useScrubStore } from "@/lib/store/scrub";
import { bestThumb, useArtColor } from "@/lib/use-art-color";

/** ¿Pantalla de ordenador/tablet horizontal? Ahí la portada y la letra van lado a lado. */
function useWide(): boolean {
  const q = "(min-width: 900px) and (min-height: 560px)";
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

/** iPhone/iPad (incluido iPadOS, que se presenta como Mac con pantalla táctil). */
function isIos(): boolean {
  const ua = navigator.userAgent;
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (ua.includes("Mac") && navigator.maxTouchPoints > 1)
  );
}

/** Reproductor a pantalla completa (móvil y ordenador) (como «Reproduciendo» en la app de Spotify). */
export function SpNowPlaying() {
  const open = useFullscreenStore((s) => s.open);
  const setOpen = useFullscreenStore((s) => s.setOpen);
  const track = usePlaybackStore(currentTrack);
  const {
    playing,
    status,
    position,
    duration,
    shuffle,
    repeat,
    volume,
    muted,
  } = usePlayerState();
  const {
    toggle,
    next,
    prev,
    seek,
    setShuffle,
    cycleRepeat,
    setVolume,
    toggleMute,
  } = usePlaybackStore.getState();
  const scrub = useScrubStore((s) => s.scrub);
  const setScrub = useScrubStore((s) => s.setScrub);
  const { songs, toggleSong } = useLibrary();
  const color = useArtColor(bestThumb(track?.thumbnails), track?.title ?? "");
  const mode = useNpUi((s) => s.mode);
  const tab = useNpUi((s) => s.tab);
  const setTab = useNpUi((s) => s.setTab);
  const wide = useWide();
  const ios = useMemo(isIos, []);
  // La letra y la cola solo salen si las pides; en pantallas anchas se ponen al lado de la portada.
  const panel = tab;

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  useEffect(() => {
    if (!track) setOpen(false);
  }, [track, setOpen]);

  // Al tocar un artista se navega: se cierra para ver su página.
  const path = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    setOpen(false);
  }, [path, setOpen]);

  // Cierre animado: se mantiene montado el tiempo de la animación de salida.
  const [render, setRender] = useState(open);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (open) {
      setRender(true);
      setClosing(false);
      return;
    }
    if (!render) return;
    setClosing(true);
    const id = setTimeout(() => {
      setRender(false);
      setClosing(false);
    }, 260);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Deslizar hacia abajo para cerrar (solo desde arriba del todo y fuera de los deslizadores).
  const rootRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; dy: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const el = rootRef.current;
    if (!el || el.scrollTop > 0 || wide) return;
    if ((e.target as HTMLElement).closest('[role="slider"],input')) return;
    drag.current = { y: e.touches[0].clientY, dy: 0 };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const d = drag.current;
    const el = rootRef.current;
    if (!d || !el) return;
    d.dy = Math.max(0, e.touches[0].clientY - d.y);
    el.style.transition = "none";
    el.style.transform = `translateY(${d.dy}px)`;
    el.style.opacity = String(1 - Math.min(0.5, d.dy / 600));
  };
  const onTouchEnd = () => {
    const d = drag.current;
    const el = rootRef.current;
    drag.current = null;
    if (!d || !el) return;
    el.style.transition = "";
    if (d.dy > 110) {
      setOpen(false);
    } else {
      el.style.transform = "";
      el.style.opacity = "";
    }
  };

  if (!render || !track) return null;
  const liked = getSavedSongIdsSet(songs).has(track.videoId);
  const shown = scrub ?? position;
  const loading = status === "loading" && playing;
  const vol = muted ? 0 : volume;
  const cover = bestThumb(track.thumbnails);

  return (
    <div
      ref={rootRef}
      className={
        "np" +
        (closing ? " is-closing" : "") +
        (ios ? " is-ios" : "") +
        (wide ? " is-wide" : "")
      }
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      role="dialog"
      aria-modal="true"
      aria-label={`Reproduciendo ${track.title}`}
      style={{ "--tint": color } as React.CSSProperties}
    >
      {cover && (
        <div
          className="np-bg"
          style={{ backgroundImage: `url(${cover})` }}
          aria-hidden="true"
        />
      )}
      <div className="np-shade" aria-hidden="true" />

      <header className="np-top">
        <button
          type="button"
          className="np-glass np-round"
          aria-label="Cerrar"
          onClick={() => setOpen(false)}
        >
          <ChevronDown />
        </button>
        <div className="np-tabs np-glass" role="tablist" aria-label="Vista">
          {(["art", "lyrics", "queue"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={panel === t}
              className={panel === t ? "is-on" : ""}
              onClick={() => setTab(t)}
            >
              {t === "art" ? "Portada" : t === "lyrics" ? "Letra" : "Cola"}
            </button>
          ))}
        </div>
        <PlayerMoreMenu
          track={track}
          side="bottom"
          className="np-glass np-round"
        />
      </header>

      <main className="np-main">
        {(wide || panel === "art") && (
          <section className="np-cover">
            <div className="np-cover-box">
              <Thumbnail
                thumbnails={track.thumbnails}
                alt={track.title}
                className="np-img"
                targetSize={720}
                highRes
              />
              <NpVisualizer />
            </div>
          </section>
        )}
        {panel !== "art" && (
          <section
            className={"np-panel" + (panel === "queue" ? " is-queue" : "")}
          >
            {panel === "lyrics" ? <LyricsPanel track={track} /> : <QueueBody />}
          </section>
        )}
      </main>

      <footer className="np-dock np-glass">
        <div className="np-info">
          <div className="np-text">
            <b>{track.title}</b>
            <span>
              <ArtistLinks
                artists={track.artists}
                fallback={track.subtitle ?? ""}
                className=""
              />
            </span>
          </div>
          <SpIcon
            title={liked ? "Quitar de Me gusta" : "Añadir a Me gusta"}
            on={liked}
            className="sp-heart is-lg"
            onClick={() =>
              void toggleLiked({
                toggleSong,
                videoId: track.videoId,
                wasLiked: liked,
                track,
              }).catch((e) => toast.error(String(e)))
            }
          >
            <Heart fill={liked ? "currentColor" : "none"} />
          </SpIcon>
        </div>

        <div className="np-progress">
          <span>{formatTime(shown)}</span>
          <NpSeek
            label="Posición de la canción"
            value={shown}
            max={duration}
            step={0.1}
            disabled={duration <= 0}
            onChange={setScrub}
            onCommit={(v) => {
              seek(v);
              setScrub(null);
            }}
            className="is-np"
          />
          <span>{formatTime(duration)}</span>
        </div>

        <div className="np-controls">
          <SpIcon
            title="Aleatorio"
            on={shuffle}
            className="has-dot is-lg"
            onClick={() => setShuffle(!shuffle)}
          >
            <Shuffle />
          </SpIcon>
          <SpIcon
            title="Anterior"
            className="is-xl"
            onClick={() => (position > 4 ? seek(0) : prev())}
          >
            <SkipBack fill="currentColor" />
          </SpIcon>
          <button
            type="button"
            className="np-play"
            aria-label={playing ? "Pausar" : "Reproducir"}
            onClick={toggle}
          >
            <PlayGlyph loading={loading} playing={playing} />
          </button>
          <SpIcon title="Siguiente" className="is-xl" onClick={next}>
            <SkipForward fill="currentColor" />
          </SpIcon>
          <SpIcon
            title={repeatLabel(repeat)}
            on={repeat !== "off"}
            className="has-dot is-lg"
            onClick={cycleRepeat}
          >
            {repeat === "one" ? <Repeat1 /> : <Repeat />}
          </SpIcon>
        </div>

        <div className="np-tools">
          <SpAudio />
          <SpSleep />
          <SpDownloadButton track={track} />
          <SpIcon
            title="Letra"
            on={panel === "lyrics"}
            className="has-dot"
            onClick={() => setTab(panel === "lyrics" ? "art" : "lyrics")}
          >
            <Mic2 />
          </SpIcon>
          <SpIcon
            title="Cola de reproducción"
            on={panel === "queue"}
            className="has-dot"
            onClick={() => setTab(panel === "queue" ? "art" : "queue")}
          >
            <ListMusic />
          </SpIcon>
          <SpMore track={track} />
          {wide && (
            <div className="np-vol">
              <SpIcon
                title={vol === 0 ? "Activar sonido" : "Silenciar"}
                onClick={toggleMute}
              >
                {vol === 0 ? (
                  <VolumeX />
                ) : vol < 0.5 ? (
                  <Volume1 />
                ) : (
                  <Volume2 />
                )}
              </SpIcon>
              <NpSeek
                label="Volumen"
                value={vol}
                max={1}
                step={0.01}
                onChange={setVolume}
                onCommit={setVolume}
                className="is-volume"
              />
            </div>
          )}
        </div>
      </footer>
      {mode === "karaoke" && <KaraokeView track={track} />}
      {mode === "car" && <CarView track={track} />}
    </div>
  );
}
