import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import {
  ChevronDown,
  Heart,
  ListMusic,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { toast } from "sonner";
import { Thumbnail } from "@/components/shared/thumbnail";
import { ArtistLinks } from "@/components/shared/artist-links";
import { SpIcon } from "@/components/spotify/sp-bits";
import { SpSleep } from "@/components/spotify/sp-sleep";
import { SpAudio } from "@/components/spotify/sp-audio";
import { SpDownloadButton } from "@/components/spotify/sp-download";
import { SpLyricsButton } from "@/components/spotify/sp-lyrics";
import {
  PlayGlyph,
  SpSlider,
  usePlayerState,
} from "@/components/spotify/sp-player";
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

/** Reproductor a pantalla completa para móvil (como «Reproduciendo» en la app de Spotify). */
export function SpNowPlaying() {
  const open = useFullscreenStore((s) => s.open);
  const setOpen = useFullscreenStore((s) => s.setOpen);
  const track = usePlaybackStore(currentTrack);
  const { playing, status, position, duration, shuffle, repeat } =
    usePlayerState();
  const { toggle, next, prev, seek, setShuffle, cycleRepeat } =
    usePlaybackStore.getState();
  const scrub = useScrubStore((s) => s.scrub);
  const setScrub = useScrubStore((s) => s.setScrub);
  const { songs, toggleSong } = useLibrary();
  const color = useArtColor(bestThumb(track?.thumbnails), track?.title ?? "");
  const [queue, setQueue] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (queue) setQueue(false);
        else setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, queue, setOpen]);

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
    if (!el || el.scrollTop > 0 || queue) return;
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

  return (
    <div
      ref={rootRef}
      className={"sp-np" + (closing ? " is-closing" : "")}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      role="dialog"
      aria-modal="true"
      aria-label={`Reproduciendo ${track.title}`}
      style={{ "--tint": color } as React.CSSProperties}
    >
      <div className="sp-np-top">
        <SpIcon title="Cerrar" onClick={() => setOpen(false)}>
          <ChevronDown />
        </SpIcon>
        <span className="sp-np-ctx">
          <small>Reproduciendo</small>
          <b>{track.album ?? "NIVU Music"}</b>
        </span>
        <PlayerMoreMenu track={track} side="bottom" className="sp-ic" />
      </div>

      <div className="sp-np-art">
        <Thumbnail
          thumbnails={track.thumbnails}
          alt={track.title}
          className="sp-np-img"
          targetSize={720}
          highRes
        />
      </div>

      <div className="sp-np-info">
        <div className="sp-np-text">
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

      <div className="sp-np-progress">
        <SpSlider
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
        <div className="sp-np-times">
          <span>{formatTime(shown)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>

      <div className="sp-np-controls">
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
          className="sp-np-play"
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

      <div className="sp-np-bottom">
        <SpAudio />
        <SpSleep />
        <SpLyricsButton />
        <SpDownloadButton track={track} />
        <SpIcon title="Cola de reproducción" onClick={() => setQueue(true)}>
          <ListMusic />
        </SpIcon>
      </div>

      {queue && (
        <div
          className="sp-sheet"
          role="dialog"
          aria-label="Cola de reproducción"
        >
          <button
            type="button"
            className="sp-sheet-scrim"
            aria-label="Cerrar cola"
            onClick={() => setQueue(false)}
          />
          <div className="sp-sheet-body">
            <span className="sp-sheet-grip" aria-hidden="true" />
            <QueueBody onClose={() => setQueue(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
