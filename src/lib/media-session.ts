import { useEffect } from "react";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import { bestThumb } from "@/lib/use-art-color";

/**
 * Pantalla de bloqueo y notificación multimedia (iPhone, Android y teclas del
 * ordenador): portada, título, botones y barra de posición.
 */
export function useMediaSession(): void {
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const st = () => usePlaybackStore.getState();
    const set = (
      a: MediaSessionAction,
      h: MediaSessionActionHandler | null,
    ) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        /* acción no disponible en este navegador */
      }
    };
    set("play", () => {
      if (!st().playing) st().toggle();
    });
    set("pause", () => {
      if (st().playing) st().toggle();
    });
    set("nexttrack", () => st().next());
    set("previoustrack", () => st().prev());
    set("seekto", (d) => {
      if (typeof d.seekTime === "number") st().seek(d.seekTime);
    });
    set("seekforward", (d) => st().seek(st().position + (d.seekOffset ?? 10)));
    set("seekbackward", (d) =>
      st().seek(Math.max(0, st().position - (d.seekOffset ?? 10))),
    );

    let lastId: string | undefined;
    let lastPos = 0;
    const update = () => {
      const s = st();
      const t = currentTrack(s);
      if (!t) {
        ms.metadata = null;
        ms.playbackState = "none";
        lastId = undefined;
        return;
      }
      if (t.videoId !== lastId) {
        lastId = t.videoId;
        const art = bestThumb(t.thumbnails);
        ms.metadata = new MediaMetadata({
          title: t.title,
          artist: t.artists?.map((a) => a.name).join(", ") || t.subtitle || "",
          album: t.album ?? "NIVU Music",
          artwork: art
            ? [96, 256, 512].map((n) => ({
                src: art,
                sizes: `${n}x${n}`,
              }))
            : [],
        });
      }
      ms.playbackState = s.playing ? "playing" : "paused";
      const now = Date.now();
      if (s.duration > 0 && now - lastPos > 1000) {
        lastPos = now;
        try {
          ms.setPositionState({
            duration: s.duration,
            position: Math.min(s.position, s.duration),
            playbackRate: 1,
          });
        } catch {
          /* valores fuera de rango durante la carga */
        }
      }
    };
    update();
    const un = usePlaybackStore.subscribe(update);
    return () => {
      un();
      for (const a of [
        "play",
        "pause",
        "nexttrack",
        "previoustrack",
        "seekto",
        "seekforward",
        "seekbackward",
      ] as MediaSessionAction[])
        set(a, null);
    };
  }, []);
}
