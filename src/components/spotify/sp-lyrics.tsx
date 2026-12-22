import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { Mic2 } from "lucide-react";
import { SpIcon } from "@/components/spotify/sp-bits";
import { activeLine, fetchLyrics } from "@/lib/lyrics";
import { openFullscreen } from "@/lib/store/fullscreen";
import { useNpUi } from "@/lib/store/np-ui";
import { usePlaybackStore, type QueueTrack } from "@/lib/store/playback";

/** Botón «Letra» de la barra del reproductor: abre «Reproduciendo» en la pestaña de letra. */
export function SpLyricsButton() {
  return (
    <SpIcon
      title="Letra"
      onClick={() => {
        useNpUi.getState().setTab("lyrics");
        openFullscreen();
      }}
    >
      <Mic2 />
    </SpIcon>
  );
}

/** Letra de la canción y línea que suena ahora. */
export function useTrackLyrics(track: QueueTrack) {
  const position = usePlaybackStore((s) => s.position);
  const { data, isLoading } = useQuery({
    queryKey: ["lyrics", track.videoId],
    queryFn: () => fetchLyrics(track),
    staleTime: Infinity,
    retry: false,
  });
  const idx = useMemo(
    () => (data?.synced ? activeLine(data.lines, position) : -1),
    [data, position],
  );
  return { data, isLoading, idx };
}

/** Letra de la canción: la línea que suena va resaltada y al tocar una se salta a ella. */
export function LyricsPanel({
  track,
  big = false,
}: {
  track: QueueTrack;
  big?: boolean;
}) {
  const seek = usePlaybackStore((s) => s.seek);
  const { data, isLoading, idx } = useTrackLyrics(track);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (idx < 0) return;
    const el = listRef.current?.children[idx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [idx]);

  if (isLoading) return <p className="nv-empty">Buscando la letra…</p>;
  if (!data)
    return (
      <p className="nv-empty">No hemos encontrado la letra de esta canción.</p>
    );
  return (
    <>
      <div className={"nv-lyrics" + (big ? " is-big" : "")} ref={listRef}>
        {data.lines.map((l, i) => (
          <p
            key={i}
            className={
              (data.synced ? "is-sync " : "") +
              (i === idx ? "is-now " : i < idx ? "is-past " : "")
            }
            onClick={() => l.time !== null && seek(l.time)}
          >
            {l.text || "♪"}
          </p>
        ))}
      </div>
      {!data.synced && <small className="nv-note">Letra sin sincronizar</small>}
    </>
  );
}
