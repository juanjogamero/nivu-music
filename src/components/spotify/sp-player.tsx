import {
  Heart,
  Maximize2,
  Pause,
  Play,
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
import { useShallow } from "zustand/react/shallow";
import { SpIcon } from "@/components/spotify/sp-bits";
import { SpSleep } from "@/components/spotify/sp-sleep";
import { SpAudio } from "@/components/spotify/sp-audio";
import { SpDownloadButton } from "@/components/spotify/sp-download";
import { SpLyricsButton } from "@/components/spotify/sp-lyrics";
import { SpHeat } from "@/components/spotify/sp-heat";
import { Thumbnail } from "@/components/shared/thumbnail";
import { ArtistLinks } from "@/components/shared/artist-links";
import { QueuePopover } from "@/components/layout/queue-panel";
import { PlayerMoreMenu } from "@/components/layout/player-more-menu";
import { formatTime, repeatLabel } from "@/components/layout/player-bar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useLibrary } from "@/hooks/useLibrary";
import { useIsMobile } from "@/hooks/use-mobile";
import { toggleLiked } from "@/lib/like-actions";
import { getSavedSongIdsSet } from "@/lib/saved-song";
import { openFullscreen } from "@/lib/store/fullscreen";
import {
  currentTrack,
  usePlaybackStore,
  type QueueTrack,
} from "@/lib/store/playback";
import { useScrubStore } from "@/lib/store/scrub";
import { bestThumb, useArtColor } from "@/lib/use-art-color";

/** Barra de progreso accesible (input range) con relleno por variable CSS. */
export function SpSlider({
  label,
  value,
  max,
  step,
  disabled,
  onChange,
  onCommit,
  className = "",
}: {
  label: string;
  value: number;
  max: number;
  step: number;
  disabled?: boolean;
  onChange: (v: number) => void;
  onCommit?: (v: number) => void;
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, (100 * value) / max) : 0;
  return (
    <input
      className={"sp-range " + className}
      aria-label={label}
      type="range"
      min="0"
      max={max || 1}
      step={step}
      value={Math.min(value, max || 1)}
      disabled={disabled}
      onChange={(e) => onChange(+e.target.value)}
      onPointerUp={(e) => onCommit?.(+e.currentTarget.value)}
      onKeyUp={(e) => onCommit?.(+e.currentTarget.value)}
      style={{ "--pct": `${pct}%` } as React.CSSProperties}
    />
  );
}

function useLike(track: QueueTrack | null) {
  const { songs, toggleSong } = useLibrary();
  const liked = track ? getSavedSongIdsSet(songs).has(track.videoId) : false;
  const toggle = () => {
    if (!track) return;
    void toggleLiked({
      toggleSong,
      videoId: track.videoId,
      wasLiked: liked,
      track,
    }).catch((e) => toast.error(String(e)));
  };
  return { liked, toggle };
}

export function usePlayerState() {
  return usePlaybackStore(
    useShallow((s) => ({
      playing: s.playing,
      status: s.status,
      position: s.position,
      duration: s.duration,
      shuffle: s.shuffle,
      repeat: s.repeat,
      volume: s.volume,
      muted: s.muted,
      error: s.error,
    })),
  );
}

export function PlayGlyph({
  loading,
  playing,
}: {
  loading: boolean;
  playing: boolean;
}) {
  if (loading) return <i className="sp-spin" aria-hidden="true" />;
  return playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />;
}

/** Reproductor: barra completa en escritorio, mini-reproductor flotante en móvil. */
export function SpPlayer() {
  const isMobile = useIsMobile();
  const track = usePlaybackStore(currentTrack);
  if (!track) return null;
  return isMobile ? <MiniPlayer track={track} /> : <PlayerBar track={track} />;
}

function PlayerBar({ track }: { track: QueueTrack }) {
  const {
    playing,
    status,
    position,
    duration,
    shuffle,
    repeat,
    volume,
    muted,
    error,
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
  const { liked, toggle: like } = useLike(track);
  const shown = scrub ?? position;
  const vol = muted ? 0 : volume;
  const loading = status === "loading" && playing;

  return (
    <TooltipProvider delayDuration={700} skipDelayDuration={0}>
      <footer className="sp-player" aria-label="Reproductor">
        {status === "error" && error ? (
          <div role="alert" className="sp-player-error">
            No se pudo reproducir esta canción. {error}
          </div>
        ) : null}
        <div className="sp-now">
          <button
            type="button"
            className="sp-now-art"
            onClick={() => openFullscreen()}
            aria-label="Abrir reproductor"
          >
            <Thumbnail
              thumbnails={track.thumbnails}
              alt=""
              className="sp-cover"
              targetSize={128}
              highRes
            />
          </button>
          <div className="sp-now-text">
            <button
              type="button"
              className="sp-now-title"
              onClick={() => openFullscreen()}
            >
              {track.title}
            </button>
            <small>
              <ArtistLinks
                artists={track.artists}
                fallback={track.subtitle ?? ""}
                className=""
              />
            </small>
          </div>
          <SpIcon
            title={liked ? "Quitar de Me gusta" : "Añadir a Me gusta"}
            on={liked}
            className="sp-heart"
            onClick={like}
          >
            <Heart fill={liked ? "currentColor" : "none"} />
          </SpIcon>
        </div>
        <div className="sp-transport">
          <div className="sp-controls">
            <SpIcon
              title="Aleatorio"
              on={shuffle}
              className="has-dot"
              onClick={() => setShuffle(!shuffle)}
            >
              <Shuffle />
            </SpIcon>
            <SpIcon
              title="Anterior"
              onClick={() => (position > 4 ? seek(0) : prev())}
            >
              <SkipBack fill="currentColor" />
            </SpIcon>
            <button
              type="button"
              className="sp-play"
              aria-label={playing ? "Pausar" : "Reproducir"}
              title={playing ? "Pausar" : "Reproducir"}
              onClick={toggle}
            >
              <PlayGlyph loading={loading} playing={playing} />
            </button>
            <SpIcon title="Siguiente" onClick={next}>
              <SkipForward fill="currentColor" />
            </SpIcon>
            <SpIcon
              title={repeatLabel(repeat)}
              on={repeat !== "off"}
              className="has-dot"
              onClick={cycleRepeat}
            >
              {repeat === "one" ? <Repeat1 /> : <Repeat />}
            </SpIcon>
          </div>
          <div className="sp-progress">
            <span>{formatTime(shown)}</span>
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
            />
            <span>{formatTime(duration)}</span>
            <SpHeat videoId={track.videoId} />
          </div>
        </div>
        <div className="sp-tools">
          <SpLyricsButton />
          <SpDownloadButton track={track} />
          <QueuePopover />
          <PlayerMoreMenu track={track} />
          <SpAudio />
          <SpSleep />
          <SpIcon
            title={vol ? "Silenciar" : "Activar sonido"}
            onClick={toggleMute}
          >
            {vol === 0 ? <VolumeX /> : vol < 0.5 ? <Volume1 /> : <Volume2 />}
          </SpIcon>
          <SpSlider
            label="Volumen"
            value={vol}
            max={1}
            step={0.01}
            onChange={setVolume}
            className="is-volume"
          />
          <SpIcon title="Pantalla completa" onClick={() => openFullscreen()}>
            <Maximize2 />
          </SpIcon>
        </div>
      </footer>
    </TooltipProvider>
  );
}

function MiniPlayer({ track }: { track: QueueTrack }) {
  const { playing, status, position, duration, error } = usePlayerState();
  const { toggle } = usePlaybackStore.getState();
  const { liked, toggle: like } = useLike(track);
  const color = useArtColor(bestThumb(track.thumbnails), track.title);
  const loading = status === "loading" && playing;
  const pct = duration > 0 ? Math.min(100, (100 * position) / duration) : 0;

  return (
    <div
      className="sp-mini"
      style={{ "--tint": color } as React.CSSProperties}
      aria-label="Reproductor"
    >
      {status === "error" && error ? (
        <div role="alert" className="sp-player-error is-mini">
          No se pudo reproducir esta canción.
        </div>
      ) : null}
      <button
        type="button"
        className="sp-mini-main"
        onClick={() => openFullscreen()}
        aria-label={`Abrir ${track.title}`}
        key={track.videoId}
      >
        <Thumbnail
          thumbnails={track.thumbnails}
          alt=""
          className="sp-cover"
          targetSize={96}
        />
        <span className="sp-mini-text">
          <b>{track.title}</b>
          <small>
            {track.artists?.map((a) => a.name).join(", ") || track.subtitle}
          </small>
        </span>
      </button>
      <SpIcon
        title={liked ? "Quitar de Me gusta" : "Añadir a Me gusta"}
        on={liked}
        className="sp-heart"
        onClick={like}
      >
        <Heart fill={liked ? "currentColor" : "none"} />
      </SpIcon>
      <SpIcon
        title={playing ? "Pausar" : "Reproducir"}
        className="sp-mini-play"
        onClick={toggle}
      >
        <PlayGlyph loading={loading} playing={playing} />
      </SpIcon>
      <span className="sp-mini-bar" aria-hidden="true">
        <i style={{ width: `${pct}%` }} />
      </span>
    </div>
  );
}
