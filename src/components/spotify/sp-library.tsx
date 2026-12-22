import { useMemo, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import {
  Heart,
  LibraryBig,
  ListMusic,
  Plus,
  Search,
  Volume2,
} from "lucide-react";
import { SpLink, SpTile } from "@/components/spotify/sp-bits";
import { useLibrary } from "@/hooks/useLibrary";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";

type Filter = "all" | "playlists" | "albums" | "artists";
const FILTERS: { id: Exclude<Filter, "all">; label: string }[] = [
  { id: "playlists", label: "Playlists" },
  { id: "albums", label: "Álbumes" },
  { id: "artists", label: "Artistas" },
];

type Row = {
  key: string;
  kind: "liked" | "playlist" | "album" | "artist";
  title: string;
  sub: string;
  cover: string | null;
  link:
    | { lib: { view?: "liked"; pl?: string } }
    | { album: string }
    | { artist: string };
  active: boolean;
  sort: number;
};

function RowLink({
  target,
  ...rest
}: {
  target: Row["link"];
  className: string;
  title: string;
  children: React.ReactNode;
}) {
  if ("album" in target)
    return <SpLink to="/album/$id" params={{ id: target.album }} {...rest} />;
  if ("artist" in target)
    return <SpLink to="/artist/$id" params={{ id: target.artist }} {...rest} />;
  return <SpLink to="/library" search={target.lib} {...rest} />;
}

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * «Tu biblioteca»: Me gusta, playlists, álbumes y artistas guardados, con
 * filtros y búsqueda. Se usa en la barra lateral y como página en móvil.
 */
export function SpLibrary({ variant = "side" }: { variant?: "side" | "page" }) {
  const { songs, playlists, albums, artists } = useLibrary();
  const loc = useRouterState({
    select: (s) => ({
      path: s.location.pathname,
      search: s.location.search as Record<string, unknown>,
    }),
  });
  const playingTitle = usePlaybackStore((s) =>
    s.playing ? currentTrack(s)?.videoId : undefined,
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const onLibrary = loc.path === "/library";
    out.push({
      key: "liked",
      kind: "liked",
      title: "Canciones que te gustan",
      sub: `Playlist • ${plural(songs.length, "canción", "canciones")}`,
      cover: null,
      link: { lib: { view: "liked" } },
      active: onLibrary && loc.search.view === "liked",
      sort: Number.MAX_SAFE_INTEGER,
    });
    for (const p of playlists) {
      out.push({
        key: "p:" + p.id,
        kind: "playlist",
        title: p.name,
        sub: `Playlist • ${plural(p.songs.length, "canción", "canciones")}`,
        cover:
          p.thumbnailUrl ??
          p.songs.find((s) => s.thumbnailUrl)?.thumbnailUrl ??
          null,
        link: { lib: { pl: p.id } },
        active: onLibrary && loc.search.pl === p.id,
        sort: p.createdAt ? Date.parse(p.createdAt) || 0 : 0,
      });
    }
    for (const a of albums) {
      out.push({
        key: "a:" + a.id,
        kind: "album",
        title: a.title,
        sub: `Álbum • ${a.artistName}`,
        cover: a.thumbnailUrl,
        link: { album: a.id },
        active: loc.path === `/album/${a.id}`,
        sort: a.savedAt,
      });
    }
    for (const a of artists) {
      out.push({
        key: "r:" + a.id,
        kind: "artist",
        title: a.name,
        sub: "Artista",
        cover: a.thumbnailUrl,
        link: { artist: a.id },
        active: loc.path === `/artist/${a.id}`,
        sort: a.savedAt,
      });
    }
    return out.sort((x, y) => y.sort - x.sort);
  }, [
    songs.length,
    playlists,
    albums,
    artists,
    loc.path,
    loc.search.view,
    loc.search.pl,
  ]);

  const q = query.trim().toLowerCase();
  const shown = rows.filter((r) => {
    if (filter === "playlists" && r.kind !== "playlist" && r.kind !== "liked")
      return false;
    if (filter === "albums" && r.kind !== "album") return false;
    if (filter === "artists" && r.kind !== "artist") return false;
    return (
      !q || r.title.toLowerCase().includes(q) || r.sub.toLowerCase().includes(q)
    );
  });
  const available = FILTERS.filter((f) =>
    f.id === "playlists"
      ? true
      : f.id === "albums"
        ? albums.length > 0
        : artists.length > 0,
  );

  return (
    <section
      className={"sp-lib" + (variant === "page" ? " is-page" : "")}
      aria-label="Tu biblioteca"
    >
      {variant === "side" && (
        <div className="sp-lib-head">
          <SpLink to="/library" className="sp-lib-title" title="Tu biblioteca">
            <LibraryBig />
            <span>Tu biblioteca</span>
          </SpLink>
          <SpLink
            to="/library"
            search={{ create: "1" }}
            className="sp-create"
            title="Crear playlist"
          >
            <Plus />
            <span>Crear</span>
          </SpLink>
        </div>
      )}
      <div className="sp-lib-tools">
        <div
          className="sp-chips is-small"
          role="group"
          aria-label="Filtrar biblioteca"
        >
          {filter !== "all" && (
            <button
              type="button"
              className="sp-chip is-x"
              aria-label="Quitar filtro"
              onClick={() => setFilter("all")}
            >
              ×
            </button>
          )}
          {available
            .filter((f) => filter === "all" || f.id === filter)
            .map((f) => (
              <button
                key={f.id}
                type="button"
                className={"sp-chip" + (filter === f.id ? " is-on" : "")}
                aria-pressed={filter === f.id}
                onClick={() => setFilter(filter === f.id ? "all" : f.id)}
              >
                {f.label}
              </button>
            ))}
        </div>
        <div className={"sp-lib-find" + (searching ? " is-open" : "")}>
          <button
            type="button"
            aria-label="Buscar en tu biblioteca"
            onClick={() => setSearching(true)}
          >
            <Search />
          </button>
          {searching && (
            <input
              autoFocus
              type="search"
              placeholder="Buscar en Tu biblioteca"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onBlur={() => !query && setSearching(false)}
            />
          )}
        </div>
      </div>
      <ul className="sp-lib-list">
        {shown.map((r) => (
          <li key={r.key}>
            <RowLink
              target={r.link}
              className={"sp-lib-row" + (r.active ? " is-active" : "")}
              title={r.title}
            >
              {r.kind === "liked" ? (
                <SpTile kind="liked">
                  <Heart fill="currentColor" />
                </SpTile>
              ) : r.cover ? (
                <img
                  className={
                    "sp-lib-art" + (r.kind === "artist" ? " is-round" : "")
                  }
                  src={r.cover}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <SpTile>
                  <ListMusic />
                </SpTile>
              )}
              <span className="sp-lib-text">
                <b className={r.active ? "is-accent" : ""}>{r.title}</b>
                <small>{r.sub}</small>
              </span>
              {r.active && playingTitle ? (
                <Volume2 className="sp-lib-playing" aria-label="Sonando" />
              ) : null}
            </RowLink>
          </li>
        ))}
        {!shown.length && (
          <li className="sp-lib-empty">
            {q ? "No hay resultados" : "Aún no hay nada aquí"}
          </li>
        )}
      </ul>
      {variant === "side" && playlists.length === 0 && (
        <div className="sp-lib-promo">
          <b>Crea tu primera playlist</b>
          <span>Es muy fácil, te ayudaremos.</span>
          <SpLink
            to="/library"
            search={{ create: "1" }}
            className="sp-btn is-white is-sm"
          >
            Crear playlist
          </SpLink>
        </div>
      )}
    </section>
  );
}
