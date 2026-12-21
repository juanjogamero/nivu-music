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
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { WIcon } from "@/components/wave/wave-bits";
import { Thumbnail } from "@/components/shared/thumbnail";
import { ArtistLinks } from "@/components/shared/artist-links";
import { QueuePopover } from "@/components/layout/queue-panel";
import { PlayerMoreMenu } from "@/components/layout/player-more-menu";
import { formatTime, repeatLabel } from "@/components/layout/player-bar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useLibrary } from "@/hooks/useLibrary";
import { toggleLiked } from "@/lib/like-actions";
import { getSavedSongIdsSet } from "@/lib/saved-song";
import { openFullscreen } from "@/lib/store/fullscreen";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import { useScrubStore } from "@/lib/store/scrub";

/** Reproductor inferior de WAVE conectado al motor de reproducción de NIVU. */
export function WavePlayer() {
  const { playing, status, position, duration, shuffle, repeat, volume, muted, error } =
    usePlaybackStore(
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
  const track = usePlaybackStore(currentTrack);
  const { toggle, next, prev, seek, setShuffle, cycleRepeat, setVolume, toggleMute } =
    usePlaybackStore.getState();
  const scrub = useScrubStore((s) => s.scrub);
  const setScrub = useScrubStore((s) => s.setScrub);
  const { songs, toggleSong } = useLibrary();
  if (!track) return null;

  const liked = getSavedSongIdsSet(songs).has(track.videoId);
  const loading = status === "loading" && playing;
  const shown = scrub ?? position;
  const vol = muted ? 0 : volume;

  return (
    <TooltipProvider delayDuration={800} skipDelayDuration={0}>
      <footer className="player" aria-label="Reproductor">
        {status === "error" && error ? (
          <div role="alert" className="playerError">
            No se pudo reproducir: {error}
          </div>
        ) : null}
        <div className="now">
          <button type="button" className="nowDetail" onClick={() => openFullscreen()}>
            <Thumbnail
              thumbnails={track.thumbnails}
              alt={track.title}
              className="art"
              targetSize={256}
              highRes
            />
            <span>
              <b>{track.title}</b>
              <small>
                <ArtistLinks
                  artists={track.artists}
                  fallback={track.subtitle ?? ""}
                  className=""
                />
              </small>
            </span>
          </button>
          <WIcon
            title={liked ? "Quitar de Me gusta" : "Me gusta"}
            on={liked}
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
          </WIcon>
        </div>
        <div className="transport">
          <div className="controls">
            <WIcon title="Aleatorio" on={shuffle} onClick={() => setShuffle(!shuffle)}>
              <Shuffle />
            </WIcon>
            <WIcon title="Anterior" onClick={() => (position > 4 ? seek(0) : prev())}>
              <SkipBack fill="currentColor" />
            </WIcon>
            <WIcon
              title={playing ? "Pausar" : "Reproducir"}
              className="primaryPlay"
              onClick={toggle}
            >
              {loading ? (
                <i className="spin" />
              ) : playing ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              )}
            </WIcon>
            <WIcon title="Siguiente" onClick={next}>
              <SkipForward fill="currentColor" />
            </WIcon>
            <WIcon title={repeatLabel(repeat)} on={repeat !== "off"} onClick={cycleRepeat}>
              {repeat === "one" ? <Repeat1 /> : <Repeat />}
            </WIcon>
          </div>
          <div className="progress">
            <span>{formatTime(shown)}</span>
            <input
              aria-label="Posición"
              type="range"
              min="0"
              max={duration || 1}
              step=".1"
              value={Math.min(shown, duration || 1)}
              disabled={duration <= 0}
              onChange={(e) => setScrub(+e.target.value)}
              onPointerUp={(e) => {
                seek(+e.currentTarget.value);
                setScrub(null);
              }}
              onKeyUp={(e) => {
                seek(+e.currentTarget.value);
                setScrub(null);
              }}
              style={{ "--value": `${(100 * shown) / (duration || 1)}%` } as React.CSSProperties}
            />
            <span>{formatTime(duration)}</span>
          </div>
        </div>
        <div className="tools">
          <QueuePopover />
          <PlayerMoreMenu track={track} />
          <WIcon title="Silenciar" onClick={toggleMute}>
            {vol ? <Volume2 /> : <VolumeX />}
          </WIcon>
          <input
            aria-label="Volumen"
            type="range"
            min="0"
            max="1"
            step=".01"
            value={vol}
            onChange={(e) => setVolume(+e.target.value)}
            style={{ "--value": `${vol * 100}%` } as React.CSSProperties}
          />
          <WIcon title="Pantalla completa" onClick={() => openFullscreen()}>
            <Maximize2 />
          </WIcon>
        </div>
      </footer>
    </TooltipProvider>
  );
}
