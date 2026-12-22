import { useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  Heart,
  ListMusic,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { SpSlider } from "@/components/spotify/sp-player";
import { useDiscoveryStore } from "@/lib/store/discovery";
import { Thumbnail } from "@/components/shared/thumbnail";
import { SpIcon, SpLink, SpTile } from "@/components/spotify/sp-bits";
import { SpAccount } from "@/components/spotify/sp-header";
import { useAuth } from "@/hooks/useAuth";
import { useLibrary } from "@/hooks/useLibrary";
import { invoke } from "@/lib/platform";
import {
  savedPlaylistSongToShelfItem,
  savedSongToShelfItem,
} from "@/lib/saved-song";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import type { ShelfItem } from "@/lib/innertube/types";

const GENRES = [
  "Pop",
  "Reggaetón",
  "House",
  "Techno",
  "Breakbeat",
  "Afro House",
  "Flamenco",
];

/** Fila superior de Inicio: (avatar en móvil) + chips «Todo» y géneros + acciones. */
export function SpHomeChips({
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
    <div className="sp-home-chips">
      <span className="sp-only-mobile">
        <SpAccount align="left" />
      </span>
      <div className="sp-chips" role="group" aria-label="Filtros de Inicio">
        <button type="button" className="sp-chip is-on" aria-pressed="true">
          Todo
        </button>
        {GENRES.map((g) => (
          <button
            key={g}
            type="button"
            className="sp-chip"
            onClick={() =>
              void router.navigate({ to: "/search", search: { q: g } })
            }
          >
            {g}
          </button>
        ))}
      </div>
      <div className="sp-home-actions">
        <SpIcon
          title="Actualizar Inicio"
          className="is-sm"
          onClick={onRefresh}
          disabled={refreshing}
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} />
        </SpIcon>
        <SpDiscover />
        <SpIcon
          title="Configurar secciones"
          className="is-sm"
          onClick={onConfigure}
        >
          <SlidersHorizontal />
        </SpIcon>
      </div>
    </div>
  );
}

/** Deslizador «Conocido ↔ Descubrir» que ajusta «Para ti». */
function SpDiscover() {
  const [open, setOpen] = useState(false);
  const level = useDiscoveryStore((s) => s.level);
  const setLevel = useDiscoveryStore((s) => s.setLevel);
  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <SpIcon
        title="Ajustar recomendaciones"
        className="is-sm"
        on={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Sparkles />
      </SpIcon>
      {open && (
        <>
          <button
            type="button"
            className="sp-scrim"
            aria-label="Cerrar"
            onClick={() => setOpen(false)}
          />
          <div
            className="sp-menu"
            role="dialog"
            aria-label="Recomendaciones"
            style={{ padding: 16, minWidth: 280 }}
          >
            <b style={{ display: "block", fontSize: 15 }}>
              Tus recomendaciones
            </b>
            <small
              style={{
                color: "var(--sp-sub)",
                display: "block",
                margin: "2px 0 14px",
              }}
            >
              Elige entre lo que ya conoces y música nueva. Se aplica a «Para
              ti».
            </small>
            <SpSlider
              label="Conocido a descubrir"
              value={level}
              max={1}
              step={0.1}
              onChange={setLevel}
            />
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 12,
                color: "var(--sp-sub)",
                marginTop: 6,
              }}
            >
              <span>Conocido</span>
              <span>Descubrir</span>
            </div>
            <small
              style={{
                color: "var(--sp-sub)",
                display: "block",
                marginTop: 12,
              }}
            >
              Con «No me gusta» en el menú de una canción, esa canción no vuelve
              a recomendarse.
            </small>
          </div>
        </>
      )}
    </span>
  );
}

type Played = {
  id: string;
  title: string;
  artist: string;
  thumbnailUrl: string | null;
  lastPlayedAt: number | null;
};

const toItem = (t: Played): ShelfItem => ({
  kind: "song",
  id: t.id,
  title: t.title,
  subtitle: t.artist,
  artists: t.artist ? [{ name: t.artist }] : [],
  thumbnails: t.thumbnailUrl ? [{ url: t.thumbnailUrl }] : [],
});

/** Cuadrícula de accesos rápidos (8 huecos): Me gusta, tus playlists y lo último que has escuchado. */
export function SpQuickGrid() {
  const { user } = useAuth();
  const { songs, playlists } = useLibrary();
  const nowId = usePlaybackStore((s) => currentTrack(s)?.videoId);
  const playing = usePlaybackStore((s) => s.playing);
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

  const playSong = (t: Played) => {
    const s = usePlaybackStore.getState();
    if (nowId === t.id) s.toggle();
    else s.playNow(toItem(t));
  };
  const playMany = (items: ShelfItem[]) => {
    if (items.length) usePlaybackStore.getState().playShelfItems(items, 0);
  };
  const likedItems = (): ShelfItem[] => songs.map(savedSongToShelfItem);

  return (
    <div className="sp-quick">
      {likedCount > 0 && (
        <div className="sp-quick-item">
          <SpLink
            to="/library"
            search={{ view: "liked" }}
            className="sp-quick-link"
          >
            <SpTile kind="liked">
              <Heart fill="currentColor" />
            </SpTile>
            <b>Canciones que te gustan</b>
          </SpLink>
          <button
            type="button"
            className="sp-fab is-sm"
            aria-label="Reproducir Me gusta"
            onClick={() => playMany(likedItems())}
          >
            <Play fill="currentColor" />
          </button>
        </div>
      )}
      {lists.map((l) => {
        const cover =
          l.thumbnailUrl ?? l.songs.find((s) => s.thumbnailUrl)?.thumbnailUrl;
        const items = l.songs.map(savedPlaylistSongToShelfItem);
        return (
          <div className="sp-quick-item" key={l.id}>
            <SpLink
              to="/library"
              search={{ pl: l.id }}
              className="sp-quick-link"
            >
              {cover ? (
                <Thumbnail
                  thumbnails={[{ url: cover }]}
                  alt=""
                  className="sp-quick-art"
                  targetSize={128}
                />
              ) : (
                <SpTile>
                  <ListMusic />
                </SpTile>
              )}
              <b>{l.name}</b>
            </SpLink>
            {items.length > 0 && (
              <button
                type="button"
                className="sp-fab is-sm"
                aria-label={`Reproducir ${l.name}`}
                onClick={() => playMany(items)}
              >
                <Play fill="currentColor" />
              </button>
            )}
          </div>
        );
      })}
      {hits.map((t) => {
        const current = nowId === t.id;
        return (
          <div
            className={"sp-quick-item" + (current ? " is-current" : "")}
            key={t.id}
          >
            <button
              type="button"
              className="sp-quick-link"
              onClick={() => playSong(t)}
            >
              {t.thumbnailUrl ? (
                <Thumbnail
                  thumbnails={[{ url: t.thumbnailUrl }]}
                  alt=""
                  className="sp-quick-art"
                  targetSize={128}
                />
              ) : (
                <SpTile>
                  <ListMusic />
                </SpTile>
              )}
              <b>{t.title}</b>
            </button>
            <button
              type="button"
              className="sp-fab is-sm"
              aria-label={`${current && playing ? "Pausar" : "Reproducir"} ${t.title}`}
              onClick={() => playSong(t)}
            >
              {current && playing ? (
                <Pause fill="currentColor" />
              ) : (
                <Play fill="currentColor" />
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
}

const ago = (t: number): string => {
  const m = Math.max(1, Math.round((Date.now() - t) / 60000));
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
};

/** «Escuchado hace poco»: lo último que has puesto, con cuándo y para retomarlo con un toque. */
export function SpRecent() {
  const { user } = useAuth();
  const nowId = usePlaybackStore((s) => currentTrack(s)?.videoId);
  const { data: recent = [] } = useQuery({
    queryKey: ["recent-plays-widget", user?.uid],
    queryFn: async () => {
      const { items } = await invoke<{ items: Played[] }>("library_list", {
        limit: 100000,
        cursor: null,
        likedOnly: false,
      });
      return items
        .filter((t) => t.lastPlayedAt)
        .sort((a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0))
        .slice(0, 14);
    },
    enabled: !!user,
    staleTime: 30_000,
  });
  if (recent.length < 3) return null;
  return (
    <section className="sp-recent" aria-label="Escuchado hace poco">
      <h2>Escuchado hace poco</h2>
      <div className="sp-recent-row">
        {recent.map((t) => (
          <button
            key={t.id}
            type="button"
            className="sp-recent-card"
            onClick={() => {
              const s = usePlaybackStore.getState();
              if (nowId === t.id) s.toggle();
              else s.playNow(toItem(t));
            }}
          >
            {t.thumbnailUrl ? (
              <img src={t.thumbnailUrl} alt="" loading="lazy" />
            ) : (
              <img alt="" />
            )}
            <b>{t.title}</b>
            <span>{t.artist}</span>
            <small>{ago(t.lastPlayedAt ?? Date.now())}</small>
          </button>
        ))}
      </div>
    </section>
  );
}
