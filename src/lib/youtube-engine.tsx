import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { toast } from "sonner";
import { invoke } from "@/lib/platform";
import { useQueueExtension } from "@/lib/queue-extension";
import { useSleepTimerEngine } from "@/lib/store/sleep-timer";
import { startHeatRecorder } from "@/lib/store/listen-heat";
import { usePlaybackStore, type QueueTrack } from "@/lib/store/playback";
import { resolveStreamId, useTrackSourceStore } from "@/lib/store/track-source";
import { usePlaybackSettings } from "@/lib/store/playback-settings";
import { pickThumbnail } from "@/components/shared/thumbnail";

/**
 * Motor de reproducción de la versión web (iPhone, Android, ordenador).
 *
 * Usa el reproductor oficial incrustado de YouTube (IFrame Player API), que
 * es la vía permitida para reproducir en el navegador. Consecuencias:
 *  - el reproductor debe estar visible (lo muestra <YoutubePlayerPanel />);
 *  - YouTube puede mostrar anuncios;
 *  - el sonido con la pantalla bloqueada depende del sistema operativo.
 *
 * El motor de escritorio (audio-engine.ts) no se usa aquí: necesita yt-dlp.
 */

const PLAYER_ELEMENT_ID = "nivu-yt-player";

// Estados de YT.PlayerState
const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;

type YTPlayer = {
  loadVideoById: (o: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (o: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (s: number, allowSeekAhead: boolean) => void;
  setVolume: (v: number) => void;
  mute: () => void;
  unMute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
};

type YTNamespace = {
  Player: new (
    el: string | HTMLElement,
    opts: Record<string, unknown>,
  ) => YTPlayer;
};

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

function loadIframeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (window.YT?.Player) resolve(window.YT);
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error("No se pudo cargar el reproductor de YouTube"));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

/** Curva de volumen percibido, igual que el motor de escritorio. */
const playerVolume = (v: number) =>
  Math.round(Math.max(0, Math.min(1, v)) ** 2 * 100);

const buildArtistLabel = (t: QueueTrack) =>
  t.artists?.length
    ? t.artists.map((a) => a.name).join(", ")
    : (t.subtitle ?? "");

let player: YTPlayer | null = null;
let playerReady: Promise<YTPlayer> | null = null;
let loadedVideoId: string | null = null;
let onPlayerEvent: {
  state: (state: number) => void;
  error: (code: number) => void;
  blocked: () => void;
} | null = null;

function ensurePlayer(): Promise<YTPlayer> {
  if (playerReady) return playerReady;
  playerReady = loadIframeApi().then(
    (YT) =>
      new Promise<YTPlayer>((resolve) => {
        const host = document.getElementById(PLAYER_ELEMENT_ID);
        if (!host) throw new Error("Falta el contenedor del reproductor");
        const instance = new YT.Player(host, {
          width: "100%",
          height: "100%",
          playerVars: {
            playsinline: 1,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              player = instance;
              resolve(instance);
            },
            onStateChange: (e: { data: number }) =>
              onPlayerEvent?.state(e.data),
            onError: (e: { data: number }) => onPlayerEvent?.error(e.data),
            onAutoplayBlocked: () => onPlayerEvent?.blocked(),
          },
        });
      }),
  );
  playerReady.catch(() => {
    playerReady = null;
  });
  return playerReady;
}

export function useYoutubeEngine() {
  useQueueExtension();
  useSleepTimerEngine();
  useEffect(() => startHeatRecorder(), []);

  const consecutiveErrors = useRef(0);
  const recorded = useRef<string | null>(null);
  const resume = useRef<{ videoId: string; seconds: number } | null>(null);

  const { videoId, index, track } = usePlaybackStore(
    useShallow((s) => {
      const t = s.index >= 0 ? s.queue[s.index] : undefined;
      return { videoId: t?.videoId, index: s.index, track: t };
    }),
  );
  const streamVideoId = useTrackSourceStore((s) =>
    videoId ? resolveStreamId(videoId, s.byVideoId) : undefined,
  );
  const playing = usePlaybackStore((s) => s.playing);
  const volume = usePlaybackStore((s) => s.volume);
  const muted = usePlaybackStore((s) => s.muted);
  const pendingSeek = usePlaybackStore((s) => s.pendingSeek);

  // Posición guardada de la sesión anterior (solo la primera carga).
  useEffect(() => {
    const s = usePlaybackStore.getState();
    const t = s.index >= 0 ? s.queue[s.index] : undefined;
    if (t && s.position > 0 && usePlaybackSettings.getState().resumePlayback) {
      resume.current = { videoId: t.videoId, seconds: s.position };
    }
  }, []);

  // Crea el reproductor y enlaza sus eventos con el store.
  useEffect(() => {
    const store = usePlaybackStore.getState;
    onPlayerEvent = {
      state: (state) => {
        if (state === PLAYING) {
          consecutiveErrors.current = 0;
          store().setStatus("ready");
          if (!store().playing) store().setPlaying(true);
          const dur = player?.getDuration() ?? 0;
          if (dur > 0) store().setDuration(dur);
          const cur = store();
          const t = cur.index >= 0 ? cur.queue[cur.index] : undefined;
          if (t && recorded.current !== `${t.videoId}:${cur.index}`) {
            recorded.current = `${t.videoId}:${cur.index}`;
            void invoke("library_record_playback", {
              track: {
                id: t.videoId,
                title: t.title,
                artist: buildArtistLabel(t),
                album: t.album ?? null,
                durationMs: Math.round((t.duration ?? dur) * 1000),
                thumbnailUrl: pickThumbnail(t.thumbnails, 512) ?? null,
                isLiked: false,
                playlistId: null,
                lastPlayedAt: null,
                localCachePath: null,
                updatedAt: Date.now(),
              },
            }).catch(() => {});
          }
        } else if (state === PAUSED) {
          if (store().playing) store().setPlaying(false);
        } else if (state === ENDED) {
          store().next();
        }
      },
      error: (code) => {
        // 101 / 150: el propietario no permite reproducirlo fuera de YouTube.
        const msg =
          code === 101 || code === 150
            ? "Este contenido no se puede reproducir aquí"
            : code === 100
              ? "El vídeo ya no está disponible"
              : "Error de reproducción";
        store().setStatus("error", msg);
        const s = store();
        const hasNext = s.index >= 0 && s.index + 1 < s.queue.length;
        consecutiveErrors.current += 1;
        if (s.playing && hasNext && consecutiveErrors.current <= 3) s.next();
        else {
          s.setPlaying(false);
          toast.error(msg);
        }
      },
      blocked: () => {
        store().setPlaying(false);
        toast.message("Toca ▶ en el reproductor para empezar a escuchar");
      },
    };
    let cancelled = false;
    void ensurePlayer()
      .then((p) => {
        if (cancelled) return;
        p.setVolume(playerVolume(store().volume));
        if (store().muted) p.mute();
      })
      .catch((e) => toast.error(String(e?.message ?? e)));
    return () => {
      cancelled = true;
      onPlayerEvent = null;
    };
  }, []);

  // Cambio de canción.
  useEffect(() => {
    if (!streamVideoId) {
      if (player && loadedVideoId) {
        player.pauseVideo();
        loadedVideoId = null;
      }
      return;
    }
    let cancelled = false;
    void ensurePlayer().then((p) => {
      if (cancelled) return;
      const s = usePlaybackStore.getState();
      const wantsPlay = s.playing;
      const startSeconds =
        resume.current && resume.current.videoId === videoId
          ? resume.current.seconds
          : 0;
      resume.current = null;
      s.setStatus("loading");
      s.setPosition(startSeconds);
      loadedVideoId = streamVideoId;
      const args = { videoId: streamVideoId, startSeconds };
      if (wantsPlay) p.loadVideoById(args);
      else {
        p.cueVideoById(args);
        s.setStatus("ready");
      }
    });
    return () => {
      cancelled = true;
    };
    // `index` fuerza recarga al repetir la misma canción en otra posición.
  }, [streamVideoId, videoId, index]);

  // Reproducir / pausar.
  useEffect(() => {
    if (!player || !loadedVideoId) return;
    const state = player.getPlayerState();
    if (playing && state !== PLAYING && state !== 3) player.playVideo();
    else if (!playing && state === PLAYING) player.pauseVideo();
  }, [playing]);

  // Volumen y silencio.
  useEffect(() => {
    if (!player) return;
    player.setVolume(playerVolume(volume));
    if (muted) player.mute();
    else player.unMute();
  }, [volume, muted]);

  // Saltos en la barra de progreso.
  useEffect(() => {
    if (pendingSeek == null || !player) return;
    player.seekTo(pendingSeek, true);
    usePlaybackStore.getState().setPosition(pendingSeek);
    usePlaybackStore.getState().clearPendingSeek();
  }, [pendingSeek]);

  // Posición y duración mientras suena.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!player || !loadedVideoId) return;
      const s = usePlaybackStore.getState();
      if (player.getPlayerState() === PLAYING) {
        s.setPosition(player.getCurrentTime());
        const d = player.getDuration();
        if (d > 0 && Math.abs(d - s.duration) > 0.5) s.setDuration(d);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  // Controles del sistema (pantalla de bloqueo, auriculares, teclas multimedia).
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const store = usePlaybackStore.getState;
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => store().setPlaying(true)],
      ["pause", () => store().setPlaying(false)],
      ["nexttrack", () => store().next()],
      ["previoustrack", () => store().prev()],
      ["seekto", (d) => d.seekTime != null && store().seek(d.seekTime)],
    ];
    for (const [action, fn] of handlers) {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        /* acción no soportada */
      }
    }
    return () => {
      for (const [action] of handlers) {
        try {
          ms.setActionHandler(action, null);
        } catch {
          /* ignorar */
        }
      }
    };
  }, []);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    if (!track) {
      navigator.mediaSession.metadata = null;
      return;
    }
    const art = pickThumbnail(track.thumbnails, 512);
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: buildArtistLabel(track),
      album: track.album ?? "",
      artwork: art ? [{ src: art, sizes: "512x512" }] : [],
    });
  }, [track]);

  useEffect(() => {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    }
  }, [playing]);
}

/**
 * Contenedor visible del reproductor oficial. YouTube exige que se vea (mínimo
 * 200 × 200 px), por lo que no se oculta: queda anclado sobre la barra del
 * reproductor. Solo se muestra cuando hay una canción en la cola.
 */
export function YoutubePlayerPanel() {
  const hasTrack = usePlaybackStore(
    (s) => s.index >= 0 && s.index < s.queue.length,
  );
  return (
    <div
      className="nivu-yt-panel"
      data-active={hasTrack ? "true" : "false"}
      aria-label="Reproductor de YouTube"
    >
      <div id={PLAYER_ELEMENT_ID} />
    </div>
  );
}
