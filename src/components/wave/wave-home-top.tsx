import { Link, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Heart, RefreshCw, SlidersHorizontal } from "lucide-react";
import { Thumbnail } from "@/components/shared/thumbnail";
import { WIcon } from "@/components/wave/wave-bits";
import { useAuth } from "@/hooks/useAuth";
import { useLibrary } from "@/hooks/useLibrary";
import { invoke } from "@/lib/platform";
import { usePlaybackStore } from "@/lib/store/playback";
import type { ShelfItem } from "@/lib/innertube/types";

const GENRES = ["Pop", "Reggaetón", "House", "Techno", "Breakbeat", "Afro House", "Flamenco"];

/** Fila de chips de WAVE: «Todo» + géneros que abren la búsqueda. */
export function WaveChips({
  onRefresh,
  onConfigure,
  refreshing,
}: {
  onRefresh: () => void;
  onConfigure: () => void;
  refreshing: boolean;
}) {
  const router = useRouter();
  return (
    <div className="chips">
      <button type="button" className="picked">
        Todo
      </button>
      {GENRES.map((g) => (
        <button
          key={g}
          type="button"
          onClick={() => void router.navigate({ to: "/search", search: { q: g } })}
        >
          {g}
        </button>
      ))}
      <WIcon title="Actualizar" onClick={onRefresh} disabled={refreshing}>
        <RefreshCw className={refreshing ? "animate-spin" : ""} />
      </WIcon>
      <WIcon title="Configurar secciones" onClick={onConfigure}>
        <SlidersHorizontal />
      </WIcon>
    </div>
  );
}

type Played = {
  id: string;
  title: string;
  artist: string;
  thumbnailUrl: string | null;
  lastPlayedAt: number | null;
};

/** Cuadrícula de accesos rápidos de WAVE: Me gusta, listas y lo último que has escuchado. */
export function WaveQuick() {
  const { user } = useAuth();
  const { songs, playlists } = useLibrary();
  const { data: recent = [] } = useQuery({
    queryKey: ["recent-plays", user?.uid, songs.length],
    queryFn: async () => {
      const { items } = await invoke<{ items: Played[] }>("library_list", {
        limit: 100000,
        cursor: null,
        likedOnly: false,
      });
      return items
        .filter((t) => t.lastPlayedAt)
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
        .slice(0, 8);
    },
    enabled: !!user,
  });

  const likedCount = songs.length;
  const lists = playlists.slice(0, 3);
  const slots = 8 - lists.length - (likedCount ? 1 : 0);
  const hits = recent.slice(0, Math.max(0, slots));
  if (!likedCount && !lists.length && !hits.length) return null;

  const play = (t: Played) => {
    const item: ShelfItem = {
      kind: "song",
      id: t.id,
      title: t.title,
      subtitle: t.artist,
      artists: t.artist ? [{ name: t.artist }] : [],
      thumbnails: t.thumbnailUrl ? [{ url: t.thumbnailUrl }] : [],
    };
    usePlaybackStore.getState().playNow(item);
  };

  return (
    <div className="quick">
      {likedCount > 0 && (
        <Link to="/library" activeProps={{ className: "" }}>
          <span>
            <Heart fill="white" />
          </span>
          Me gusta
        </Link>
      )}
      {lists.map((l) => {
        const cover = l.songs.find((s) => s.thumbnailUrl)?.thumbnailUrl;
        return (
          <Link to="/library" key={l.id} activeProps={{ className: "" }}>
            {cover ? <Thumbnail thumbnails={[{ url: cover }]} alt="" className="art" targetSize={128} /> : <span />}
            <b>{l.name}</b>
          </Link>
        );
      })}
      {hits.map((t) => (
        <button type="button" key={t.id} onClick={() => play(t)}>
          {t.thumbnailUrl ? (
            <Thumbnail thumbnails={[{ url: t.thumbnailUrl }]} alt="" className="art" targetSize={128} />
          ) : (
            <span />
          )}
          <b>{t.title}</b>
        </button>
      ))}
    </div>
  );
}
