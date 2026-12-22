import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Mic2 } from "lucide-react";
import { SpIcon } from "@/components/spotify/sp-bits";
import { activeLine, fetchLyrics } from "@/lib/lyrics";
import { useLyricsUi } from "@/lib/store/lyrics-ui";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";

/** Botón «Letra» para las barras del reproductor. */
export function SpLyricsButton() {
  const open = useLyricsUi((s) => s.open);
  const setOpen = useLyricsUi((s) => s.setOpen);
  return (
    <SpIcon
      title="Letra"
      on={open}
      className="has-dot"
      onClick={() => setOpen(!open)}
    >
      <Mic2 />
    </SpIcon>
  );
}

/** Letra a pantalla completa; la línea que suena va resaltada y al tocar una se salta a ella. */
export function SpLyrics() {
  const open = useLyricsUi((s) => s.open);
  const setOpen = useLyricsUi((s) => s.setOpen);
  const track = usePlaybackStore(currentTrack);
  const position = usePlaybackStore((s) => s.position);
  const seek = usePlaybackStore((s) => s.seek);

  const { data, isLoading } = useQuery({
    queryKey: ["lyrics", track?.videoId],
    queryFn: () => fetchLyrics(track!),
    enabled: open && !!track,
    staleTime: Infinity,
    retry: false,
  });

  const idx = useMemo(
    () => (data?.synced ? activeLine(data.lines, position) : -1),
    [data, position],
  );
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open || idx < 0) return;
    const el = listRef.current?.children[idx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [idx, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  if (!open || !track) return null;
  return (
    <div
      className="sp-lyrics"
      role="dialog"
      aria-label={`Letra de ${track.title}`}
    >
      <div className="sp-lyrics-top">
        <SpIcon title="Cerrar letra" onClick={() => setOpen(false)}>
          <ChevronDown />
        </SpIcon>
        <span>
          <b>{track.title}</b>
          <small>
            {track.artists?.map((a) => a.name).join(", ") || track.subtitle}
          </small>
        </span>
      </div>
      {isLoading ? (
        <p className="sp-lyrics-msg">Buscando la letra…</p>
      ) : !data ? (
        <p className="sp-lyrics-msg">
          No hemos encontrado la letra de esta canción.
        </p>
      ) : (
        <div className="sp-lyrics-body" ref={listRef}>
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
      )}
      {data && !data.synced && (
        <small className="sp-lyrics-note">Letra sin sincronizar</small>
      )}
    </div>
  );
}
