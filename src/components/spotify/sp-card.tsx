import { warmOne } from "@/lib/prefetch";
import { useState, type MouseEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pause, Play } from "lucide-react";
import { Thumbnail } from "@/components/shared/thumbnail";
import { TrackContextMenu } from "@/components/shared/track-context-menu";
import { useAlbumMenuController } from "@/components/shared/album-menu";
import { ExplicitBadge } from "@/components/shared/explicit-badge";
import { playPlaylistNow } from "@/lib/play-playlist";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import type { ShelfItem } from "@/lib/innertube/types";

const subtitleOf = (item: ShelfItem) =>
  item.subtitle ??
  item.artists?.map((a) => a.name).join(", ") ??
  item.album ??
  "";

function RoundPlay({
  label,
  playing,
  onPlay,
}: {
  label: string;
  playing?: boolean;
  onPlay: () => void | Promise<unknown>;
}) {
  const [busy, setBusy] = useState(false);
  const click = async (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    try {
      await onPlay();
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      aria-label={label}
      className="sp-fab"
      onClick={(e) => void click(e)}
    >
      {busy ? (
        <Loader2 className="animate-spin" />
      ) : playing ? (
        <Pause fill="currentColor" />
      ) : (
        <Play fill="currentColor" />
      )}
    </button>
  );
}

function PlaylistPlay({ id, title }: { id: string; title: string }) {
  const qc = useQueryClient();
  return (
    <RoundPlay
      label={`Reproducir ${title}`}
      onPlay={async () => {
        try {
          if (!(await playPlaylistNow(id, qc)))
            toast.error("Esta lista está vacía");
        } catch (e) {
          toast.error(`No se pudo cargar la lista: ${String(e)}`);
        }
      }}
    />
  );
}

function AlbumPlay({ albumId, title }: { albumId: string; title: string }) {
  const { play } = useAlbumMenuController(albumId);
  return <RoundPlay label={`Reproducir ${title}`} onPlay={() => play(false)} />;
}

/** Tarjeta de carrusel al estilo Spotify (portada, botón de reproducir flotante, título y subtítulo). */
export function SpCard({ item }: { item: ShelfItem }) {
  const nowId = usePlaybackStore((s) => currentTrack(s)?.videoId);
  const playing = usePlaybackStore((s) => s.playing);
  const sub = subtitleOf(item);
  const art = (
    <Thumbnail
      thumbnails={item.thumbnails}
      alt=""
      round={item.round}
      className={"sp-card-img" + (item.round ? " is-round" : "")}
      targetSize={256}
      highRes
    />
  );
  const title = (
    <>
      {item.title}
      {item.explicit ? <ExplicitBadge /> : null}
    </>
  );
  const subEl = sub ? <span className="sp-card-sub">{sub}</span> : null;

  if (item.kind === "artist") {
    return (
      <article className="sp-card is-artist">
        <Link
          to="/artist/$id"
          params={{ id: item.id }}
          className="sp-card-art"
          activeProps={{ className: "" }}
        >
          {art}
        </Link>
        <Link
          to="/artist/$id"
          params={{ id: item.id }}
          className="sp-card-title"
          activeProps={{ className: "" }}
        >
          {title}
        </Link>
        {subEl}
      </article>
    );
  }
  if (item.kind === "album") {
    return (
      <article className="sp-card">
        <div className="sp-card-art">
          <Link
            to="/album/$id"
            params={{ id: item.id }}
            activeProps={{ className: "" }}
          >
            {art}
          </Link>
          <AlbumPlay albumId={item.id} title={item.title} />
        </div>
        <Link
          to="/album/$id"
          params={{ id: item.id }}
          className="sp-card-title"
          activeProps={{ className: "" }}
        >
          {title}
        </Link>
        {subEl}
      </article>
    );
  }
  if (item.kind === "playlist" && !item.playableVideoId) {
    return (
      <article className="sp-card">
        <div className="sp-card-art">
          <Link
            to="/playlist/$id"
            params={{ id: item.id }}
            activeProps={{ className: "" }}
          >
            {art}
          </Link>
          <PlaylistPlay id={item.id} title={item.title} />
        </div>
        <Link
          to="/playlist/$id"
          params={{ id: item.id }}
          className="sp-card-title"
          activeProps={{ className: "" }}
        >
          {title}
        </Link>
        {subEl}
      </article>
    );
  }
  // Canción / vídeo (o «playlist» que en realidad es un vídeo): se reproduce.
  const song: ShelfItem =
    item.kind === "playlist" && item.playableVideoId
      ? { ...item, kind: "song", id: item.playableVideoId }
      : item;
  const current = nowId === song.id;
  const play = () => usePlaybackStore.getState().playNow(song);
  return (
    <TrackContextMenu item={song}>
      <article
        className={"sp-card" + (current ? " is-current" : "")}
        onPointerEnter={() => warmOne(song)}
        onTouchStart={() => warmOne(song)}
      >
        <div className="sp-card-art">
          <button
            type="button"
            aria-label={`Reproducir ${song.title}`}
            onClick={play}
          >
            {art}
          </button>
          <RoundPlay
            label={`${current && playing ? "Pausar" : "Reproducir"} ${song.title}`}
            playing={current && playing}
            onPlay={() =>
              current ? usePlaybackStore.getState().toggle() : play()
            }
          />
        </div>
        <button type="button" className="sp-card-title" onClick={play}>
          {title}
        </button>
        {subEl}
      </article>
    </TrackContextMenu>
  );
}
