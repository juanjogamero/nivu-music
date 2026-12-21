import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { AlertCircleIcon } from "lucide-react";
import {
  IconCheck,
  IconLoader2,
  IconSearch,
  IconSortAZ,
  IconX,
} from "@tabler/icons-react";
import { IconShare3Filled } from "@/components/shared/filled-icons";
import {
  fetchPlaylistContinuation,
  fetchPlaylistFirstPage,
  type PlaylistFirstPage,
  type PlaylistNextPage,
} from "@/lib/innertube/playlist";
import { fetchShuffleQueue } from "@/lib/innertube/radio";
import type { ShelfItem } from "@/lib/innertube/types";
import { EntityHeader } from "@/components/shared/entity-header";
import { ExpandableText } from "@/components/shared/expandable-text";
import { TrackList } from "@/components/shared/track-list";
import { JumpToCurrentButton } from "@/components/shared/jump-to-current-button";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePlaybackStore } from "@/lib/store/playback";
import { copyLink } from "@/lib/clipboard";
import { universalShareUrl } from "@/lib/deep-link";
import {
  usePlaylistSortStore,
  type PlaylistSortMode,
} from "@/lib/store/playlist-sort";

export const Route = createFileRoute("/playlist/$id")({
  beforeLoad: ({ params }) => {
    if (params.id === "LM" || params.id === "VLLM") {
      throw redirect({ to: "/library" });
    }
  },
  component: PlaylistPageView,
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    view?: string;
    t?: string;
    a?: string;
    aid?: string;
    img?: string;
    from?: string;
  } => ({
    view: typeof search.view === "string" ? search.view : undefined,
    t: typeof search.t === "string" ? search.t : undefined,
    a: typeof search.a === "string" ? search.a : undefined,
    aid: typeof search.aid === "string" ? search.aid : undefined,
    img: typeof search.img === "string" ? search.img : undefined,
    from: typeof search.from === "string" ? search.from : undefined,
  }),
});

type AnyPage = PlaylistFirstPage | PlaylistNextPage;

function PlaylistPageView() {
  const { id } = Route.useParams();
  const { view, t, a, aid, img, from } = Route.useSearch();
  const isArtistTopSongs = view === "top-songs";
  const openedFromArtist = from === "artist";

  const query = useInfiniteQuery<AnyPage, Error>({
    queryKey: ["playlist-pages", id],
    initialPageParam: undefined,
    queryFn: async ({ pageParam }) => {
      if (!pageParam) return fetchPlaylistFirstPage(id);
      return fetchPlaylistContinuation(pageParam as string);
    },
    getNextPageParam: (lastPage) => lastPage.continuationToken,
  });

  const sortMode = usePlaylistSortStore(
    (s) => s.modes[id] ?? ("default" as PlaylistSortMode),
  );
  const setSortMode = usePlaylistSortStore((s) => s.setMode);

  const [searchQuery, setSearchQuery] = useState("");
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const pages = query.data?.pages;
  const header = pages?.[0] as PlaylistFirstPage | undefined;

  const tracks = useMemo(() => pages?.flatMap((p) => p.tracks) ?? [], [pages]);
  const sortedTracks = useMemo(
    () =>
      isArtistTopSongs
        ? sortTracksByPlayCount(tracks)
        : sortTracks(tracks, sortMode),
    [isArtistTopSongs, tracks, sortMode],
  );
  const visibleTracks = useMemo(() => {
    if (!normalizedQuery) return sortedTracks;
    return sortedTracks.filter((t) => {
      const haystack = [
        t.title,
        t.album,
        t.subtitle,
        ...(t.artists?.map((a) => a.name) ?? []),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [sortedTracks, normalizedQuery]);

  // Load more whenever the sentinel enters the viewport. `rootMargin`
  // fires ~a screen early so the next page is usually in hand by the
  // time the user actually reaches the end of the current batch.
  // Pulled out so the effects' closures and their dependency lists name
  // the same values (the query result object itself is new every render).
  const {
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    error: queryError,
  } = query;
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    if (!hasNextPage) return;
    // Stop auto-loading once a continuation has errored, otherwise the
    // still-visible sentinel re-fires fetchNextPage in an unbounded loop.
    if (queryError) return;
    const obs = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && !isFetchingNextPage) {
            fetchNextPage();
          }
        }
      },
      { rootMargin: "600px 0px" },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, queryError]);

  // When the user picks any non-default sort, eagerly drain all
  // continuations so the sort applies to the whole playlist, not just
  // the prefix that's been scrolled into view. The effect re-runs after
  // each page lands and stops once `hasNextPage` becomes false.
  // Spaced by ~250 ms to keep YouTube from rate-limiting on very large
  // playlists (10k+ tracks ≈ 100+ continuation requests). Without the
  // pause the effect re-fires immediately on every page success and
  // hammers the InnerTube edge synchronously.
  useEffect(() => {
    if (sortMode === "default" && !normalizedQuery) return;
    if (!hasNextPage) return;
    if (isFetchingNextPage) return;
    // Don't keep draining after an error — it would retry every 250 ms.
    if (queryError) return;
    const t = setTimeout(() => fetchNextPage(), 250);
    return () => clearTimeout(t);
  }, [
    sortMode,
    normalizedQuery,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
    queryError,
  ]);

  // Only take over the whole view on error when nothing is loaded yet.
  // A failed *continuation* fetch sets query.error while data still holds
  // the loaded pages — early-returning here would wipe the header and all
  // loaded tracks on one transient network blip (esp. during the eager
  // sort/search drain that fires 100+ continuations).
  if (query.error && !header) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <AlertCircleIcon className="size-5 shrink-0 text-destructive" />
        <div className="flex flex-col gap-1">
          <span className="font-medium">No se pudo cargar la lista</span>
          <span className="text-muted-foreground">{query.error.message}</span>
        </div>
      </div>
    );
  }

  if (!header) return <PlaylistSkeleton />;

  const shufflePlaylist = async () => {
    const store = usePlaybackStore.getState();
    // Prefer YTM's server-side shuffle: one /next call returns a fresh
    // permutation over the ENTIRE playlist (not just the pages scrolled
    // into view so far), and the rest of the permutation streams in via
    // queueContinuation as playback nears the tail.
    if (header.shuffle) {
      try {
        const page = await fetchShuffleQueue(
          header.shuffle.playlistId,
          header.shuffle.params,
        );
        if (page.tracks.length > 0) {
          store.playShelfItems(page.tracks, 0);
          store.setShuffle(true);
          store.setQueueContinuation(page.continuationToken);
          return;
        }
      } catch {
        // Fall through to the client-side shuffle over loaded tracks.
      }
    }
    if (tracks.length > 0) {
      const start = Math.floor(Math.random() * tracks.length);
      store.playShelfItems(tracks, start);
      store.setShuffle(true);
    }
  };

  const metadataParts = [
    header.owner,
    header.trackCount
      ? `${header.trackCount} ${header.trackCount === 1 ? "canción" : "canciones"}`
      : undefined,
  ].filter(Boolean) as string[];
  const headerMetadata = isArtistTopSongs
    ? undefined
    : metadataParts.join(" • ");

  return (
    <div className="flex flex-col gap-8 px-6 pb-6 pt-3">
      <EntityHeader
        title={
          isArtistTopSongs
            ? t || "Canciones destacadas"
            : openedFromArtist
              ? t || header.title
              : header.title
        }
        subtitle={
          isArtistTopSongs || openedFromArtist ? (
            aid && a ? (
              <Link
                to="/artist/$id"
                params={{ id: aid }}
                className="hover:text-foreground hover:underline"
              >
                {a}
              </Link>
            ) : (
              a
            )
          ) : undefined
        }
        metadata={openedFromArtist ? undefined : headerMetadata}
        thumbnails={
          (isArtistTopSongs || openedFromArtist) && img
            ? [{ url: img, width: 512, height: 512 }]
            : header.thumbnails
        }
        round={isArtistTopSongs || openedFromArtist}
        keepSubtitleInCompact={isArtistTopSongs || openedFromArtist}
        onPlay={
          openedFromArtist
            ? undefined
            : () => {
                if (tracks.length > 0) {
                  usePlaybackStore.getState().playShelfItems(tracks, 0);
                  usePlaybackStore.getState().setShuffle(false);
                }
              }
        }
        onShuffle={openedFromArtist ? undefined : () => void shufflePlaylist()}
        actions={
          isArtistTopSongs || openedFromArtist ? null : (
            <>
              {/* One link for everyone: the share page opens the playlist in
                  YTubic when it's installed and falls back to YouTube Music
                  when it isn't. The YTM fallback wants the bare list id, so
                  the internal VL prefix stays out of the link. */}
              <Button
                variant="outline"
                size="icon"
                aria-label="Compartir"
                onClick={() =>
                  void copyLink(
                    universalShareUrl(
                      "playlist",
                      id.startsWith("VL") ? id.slice(2) : id,
                      header.title,
                      header.thumbnails[header.thumbnails.length - 1]?.url,
                    ),
                  )
                }
              >
                <IconShare3Filled />
              </Button>
            </>
          )
        }
        // Search and sort ride in the header's toolbar slot rather than
        // in the page body, so they stay pinned under the compact header
        // once the hero scrolls away. Top-songs has no sort mode.
        toolbar={
          isArtistTopSongs ? (
            <div className="flex items-center">
              <SearchInput value={searchQuery} onChange={setSearchQuery} />
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <SearchInput value={searchQuery} onChange={setSearchQuery} />
              <SortMenu mode={sortMode} onChange={(m) => setSortMode(id, m)} />
            </div>
          )
        }
      />
      {!isArtistTopSongs && header.description ? (
        <ExpandableText key={header.description} text={header.description} />
      ) : null}

      {/* Rendered bare, not inside a wrapper: an always-present wrapper
          would be an empty flex child and still claim the column's
          `gap-8` between the header toolbar and the track list. */}
      {(sortMode !== "default" || normalizedQuery) && query.hasNextPage ? (
        <span className="flex items-center gap-2 text-[12px] text-t6">
          <IconLoader2 className="size-3 animate-spin" />
          {normalizedQuery
            ? "Cargando la lista completa para buscar…"
            : "Cargando la lista completa para ordenar…"}
        </span>
      ) : null}

      <JumpToCurrentButton tracks={visibleTracks} />

      {normalizedQuery && visibleTracks.length === 0 && !query.hasNextPage ? (
        <div className="py-6 text-center text-sm text-muted-foreground">
          Ninguna canción coincide con «{searchQuery.trim()}».
        </div>
      ) : (
        <TrackList tracks={visibleTracks} showPlays={isArtistTopSongs} />
      )}

      {query.hasNextPage && (
        <div
          ref={sentinelRef}
          className="flex items-center justify-center py-6 text-sm text-muted-foreground"
        >
          {query.isFetchingNextPage ? (
            <>
              <IconLoader2 className="mr-2 size-4 animate-spin" />
              Cargando más…
            </>
          ) : (
            <span className="sr-only">Desplázate para cargar más</span>
          )}
        </div>
      )}
    </div>
  );
}

function sortTracksByPlayCount(tracks: ShelfItem[]): ShelfItem[] {
  if (tracks.length < 2) return tracks;
  return tracks
    .map((track, index) => ({ track, index }))
    .sort((a, b) => {
      const difference =
        playCountValue(b.track.playCount) - playCountValue(a.track.playCount);
      return difference || a.index - b.index;
    })
    .map(({ track }) => track);
}

/** Convert YT's preformatted values such as "108M plays" to a number. */
function playCountValue(text?: string): number {
  if (!text) return -1;
  const match = text
    .trim()
    .toUpperCase()
    .match(/([\d.,]+)\s*([KMB])?/);
  if (!match) return -1;

  const suffix = match[2];
  const numericText = suffix
    ? match[1].replace(",", ".")
    : match[1].replace(/[^\d]/g, "");
  const value = Number(numericText);
  if (!Number.isFinite(value)) return -1;

  const multiplier =
    suffix === "B"
      ? 1_000_000_000
      : suffix === "M"
        ? 1_000_000
        : suffix === "K"
          ? 1_000
          : 1;
  return value * multiplier;
}

function sortTracks(tracks: ShelfItem[], mode: PlaylistSortMode): ShelfItem[] {
  if (mode === "default" || tracks.length < 2) return tracks;
  const copy = tracks.slice();
  switch (mode) {
    case "date-added-asc":
      // YT serves Liked / user playlists newest-first. We don't have
      // a parseable timestamp on each row (the visible string is
      // localized — "Apr 23", "Yesterday", etc.), but a simple reverse
      // gives correct oldest-first order.
      copy.reverse();
      break;
    case "title-asc":
      copy.sort((a, b) => a.title.localeCompare(b.title));
      break;
    case "title-desc":
      copy.sort((a, b) => b.title.localeCompare(a.title));
      break;
    case "artist-asc": {
      const key = (t: ShelfItem) => t.artists?.[0]?.name ?? t.subtitle ?? "";
      copy.sort((a, b) => key(a).localeCompare(key(b)));
      break;
    }
    case "duration-asc":
      copy.sort((a, b) => (a.duration ?? 0) - (b.duration ?? 0));
      break;
    case "duration-desc":
      copy.sort((a, b) => (b.duration ?? 0) - (a.duration ?? 0));
      break;
  }
  return copy;
}

const SORT_LABELS: Record<PlaylistSortMode, string> = {
  default: "Fecha de añadido (más reciente)",
  "date-added-asc": "Fecha de añadido (más antigua)",
  "title-asc": "Título (A–Z)",
  "title-desc": "Título (Z–A)",
  "artist-asc": "Artista (A–Z)",
  "duration-asc": "Duración (más corta)",
  "duration-desc": "Duración (más larga)",
};

function SearchInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="relative flex-1">
      <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-t6" />
      {/* The shared Input carries the translucent fill and hairline that
          the sort button and the Search tab's field already use — only
          the compact height and the icon padding are local. */}
      <Input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Buscar en la lista"
        className="h-8 pl-8 pr-7 text-[13.5px]"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Borrar búsqueda"
          className="absolute right-1.5 top-1/2 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-t6 transition-colors duration-[140ms] hover:bg-w090 hover:text-t1"
        >
          <IconX className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}

function SortMenu({
  mode,
  onChange,
}: {
  mode: PlaylistSortMode;
  onChange: (m: PlaylistSortMode) => void;
}) {
  const options: PlaylistSortMode[] = [
    "default",
    "date-added-asc",
    "title-asc",
    "title-desc",
    "artist-asc",
    "duration-asc",
    "duration-desc",
  ];
  const labelFor = (m: PlaylistSortMode) =>
    m === "default" ? "Orden predeterminado" : SORT_LABELS[m];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <IconSortAZ />
          {labelFor(mode)}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel>Ordenar por</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {options.map((m) => (
          <DropdownMenuItem
            key={m}
            onSelect={() => onChange(m)}
            className="justify-between"
          >
            <span>{labelFor(m)}</span>
            {mode === m ? <IconCheck className="size-4" stroke={2.4} /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function PlaylistSkeleton() {
  return (
    <div className="flex flex-col gap-8 px-6 pb-6 pt-3">
      <div className="flex flex-col gap-4 md:flex-row md:items-end">
        <Skeleton className="aspect-square w-40 md:w-56" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-24" />
        </div>
      </div>
      {Array.from({ length: 10 }).map((_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}
