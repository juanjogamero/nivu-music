import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  HeartIcon,
  ListMusicIcon,
  Loader2Icon,
  Music2Icon,
  SearchIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatTime } from "@/components/layout/player-bar";
import { useLibrary } from "@/hooks/useLibrary";
import { fetchSearch } from "@/lib/innertube/search";
import type { ShelfItem } from "@/lib/innertube/types";
import {
  savedPlaylistSongToShelfItem,
  savedSongToShelfItem,
} from "@/lib/saved-song";
import { useDjStore, type DeckId } from "@/lib/store/dj";
import { usePlaybackStore, type QueueTrack } from "@/lib/store/playback";
import { cn } from "@/lib/utils";

type PickerTab = "search" | "library" | "queue";

function useDebounced<T>(value: T, ms = 320): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

type DjTrackPickerProps = {
  targetDeck: DeckId;
  onTargetDeckChange: (deck: DeckId) => void;
};

export function DjTrackPicker({
  targetDeck,
  onTargetDeckChange,
}: DjTrackPickerProps) {
  const [tab, setTab] = useState<PickerTab>("search");
  const [queryText, setQueryText] = useState("");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>("liked");

  const debouncedQuery = useDebounced(queryText.trim(), 320);

  const { songs, playlists, loading: libraryLoading } = useLibrary();
  const queue = usePlaybackStore((s) => s.queue);
  const loadTrack = useDjStore((s) => s.loadTrack);
  const deckAId = useDjStore((s) => s.decks.A.track?.videoId);
  const deckBId = useDjStore((s) => s.decks.B.track?.videoId);

  const {
    data: searchData,
    isLoading: searchLoading,
    error: searchError,
  } = useQuery({
    queryKey: ["dj-search", debouncedQuery],
    queryFn: () => fetchSearch(debouncedQuery, "songs"),
    enabled: tab === "search" && debouncedQuery.length > 0,
    staleTime: 30_000,
  });

  const searchTracks = useMemo(() => {
    if (!searchData) return [];
    const items: ShelfItem[] = [];
    if (
      searchData.topResult &&
      (searchData.topResult.kind === "song" ||
        searchData.topResult.kind === "video")
    ) {
      items.push(searchData.topResult);
    }
    for (const shelf of searchData.shelves) {
      for (const item of shelf.items) {
        if (item.kind === "song" || item.kind === "video") {
          items.push(item);
        }
      }
    }
    const seen = new Set<string>();
    return items.filter((it) => {
      if (seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
    });
  }, [searchData]);

  const libraryTracks = useMemo(() => {
    if (selectedPlaylistId === "liked") {
      return songs.map(savedSongToShelfItem);
    }
    const playlist = playlists.find((p) => p.id === selectedPlaylistId);
    return playlist ? playlist.songs.map(savedPlaylistSongToShelfItem) : [];
  }, [selectedPlaylistId, songs, playlists]);

  const handleLoad = (deck: DeckId, track: ShelfItem | QueueTrack) => {
    loadTrack(deck, track);
    toast.success(`Cargado en Deck ${deck}: ${track.title}`);
  };

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-w110 bg-glass1 p-4 backdrop-blur-xl">
      {/* Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant={tab === "search" ? "default" : "ghost"}
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={() => setTab("search")}
          >
            <SearchIcon className="size-3.5" />
            Buscar en YouTube Music
          </Button>
          <Button
            variant={tab === "library" ? "default" : "ghost"}
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={() => setTab("library")}
          >
            <HeartIcon className="size-3.5" />
            Biblioteca ({songs.length})
          </Button>
          <Button
            variant={tab === "queue" ? "default" : "ghost"}
            size="sm"
            className="h-8 gap-1.5 text-xs"
            onClick={() => setTab("queue")}
          >
            <ListMusicIcon className="size-3.5" />
            Cola actual ({queue.length})
          </Button>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Clic rápido carga en:</span>
          <button
            type="button"
            onClick={() => onTargetDeckChange("A")}
            className={cn(
              "cursor-pointer rounded-md px-2 py-1 font-bold transition-colors",
              targetDeck === "A"
                ? "bg-primary text-primary-foreground"
                : "bg-white/8 text-muted-foreground hover:text-foreground",
            )}
          >
            Deck A
          </button>
          <button
            type="button"
            onClick={() => onTargetDeckChange("B")}
            className={cn(
              "cursor-pointer rounded-md px-2 py-1 font-bold transition-colors",
              targetDeck === "B"
                ? "bg-[#d4823c] text-black"
                : "bg-white/8 text-muted-foreground hover:text-foreground",
            )}
          >
            Deck B
          </button>
        </div>
      </div>

      {/* Tab content */}
      {tab === "search" && (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Busca cualquier canción, acapella o instrumental para mezclar…"
              className="pl-9"
            />
          </div>

          {!debouncedQuery ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Escribe el nombre de una canción o artista (por ejemplo, «Daft
              Punk» o «acapella») para cargarla en el Deck A o Deck B.
            </p>
          ) : searchLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" />
              Buscando canciones…
            </div>
          ) : searchError ? (
            <p className="py-6 text-center text-xs text-destructive">
              Error al buscar: {(searchError as Error).message}
            </p>
          ) : searchTracks.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No se encontraron canciones para «{debouncedQuery}».
            </p>
          ) : (
            <TrackPickerList
              tracks={searchTracks}
              deckAId={deckAId}
              deckBId={deckBId}
              targetDeck={targetDeck}
              onLoad={handleLoad}
            />
          )}
        </div>
      )}

      {tab === "library" && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant={selectedPlaylistId === "liked" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 text-xs"
              onClick={() => setSelectedPlaylistId("liked")}
            >
              Me gusta ({songs.length})
            </Button>
            {playlists.map((pl) => (
              <Button
                key={pl.id}
                variant={selectedPlaylistId === pl.id ? "secondary" : "ghost"}
                size="sm"
                className="h-7 text-xs"
                onClick={() => setSelectedPlaylistId(pl.id)}
              >
                {pl.name} ({pl.songs.length})
              </Button>
            ))}
          </div>

          {libraryLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" />
              Cargando biblioteca…
            </div>
          ) : libraryTracks.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No hay canciones guardadas aquí todavía.
            </p>
          ) : (
            <TrackPickerList
              tracks={libraryTracks}
              deckAId={deckAId}
              deckBId={deckBId}
              targetDeck={targetDeck}
              onLoad={handleLoad}
            />
          )}
        </div>
      )}

      {tab === "queue" && (
        <div>
          {queue.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              La cola de reproducción está vacía.
            </p>
          ) : (
            <TrackPickerList
              tracks={queue}
              deckAId={deckAId}
              deckBId={deckBId}
              targetDeck={targetDeck}
              onLoad={handleLoad}
            />
          )}
        </div>
      )}
    </section>
  );
}

function TrackPickerList({
  tracks,
  deckAId,
  deckBId,
  targetDeck,
  onLoad,
}: {
  tracks: (ShelfItem | QueueTrack)[];
  deckAId?: string;
  deckBId?: string;
  targetDeck: DeckId;
  onLoad: (deck: DeckId, track: ShelfItem | QueueTrack) => void;
}) {
  return (
    <div className="flex max-h-80 flex-col gap-1 overflow-y-auto pr-1">
      {tracks.map((track, index) => {
        const id = "videoId" in track ? track.videoId : track.id;
        const thumb = track.thumbnails[track.thumbnails.length - 1]?.url;
        const artist =
          track.artists?.map((a) => a.name).join(", ") ||
          track.subtitle ||
          "Desconocido";
        const onA = deckAId === id;
        const onB = deckBId === id;

        return (
          <div
            key={`${id}:${index}`}
            onClick={() => onLoad(targetDeck, track)}
            className="group flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5 transition-colors hover:bg-white/8"
          >
            <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted/40">
              {thumb ? (
                <img
                  src={thumb}
                  alt={track.title}
                  className="size-full object-cover"
                />
              ) : (
                <Music2Icon className="size-4 text-muted-foreground" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">
                {track.title}
              </p>
              <p className="truncate text-xs text-muted-foreground">{artist}</p>
            </div>

            {track.duration ? (
              <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline">
                {formatTime(track.duration)}
              </span>
            ) : null}

            <div
              className="flex shrink-0 items-center gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Button
                variant={onA ? "default" : "outline"}
                size="sm"
                className="h-7 px-2 text-[11px] font-bold"
                onClick={() => onLoad("A", track)}
              >
                {onA ? "En A" : "→ A"}
              </Button>
              <Button
                variant={onB ? "default" : "outline"}
                size="sm"
                className={cn(
                  "h-7 px-2 text-[11px] font-bold",
                  onB && "bg-[#d4823c] text-black hover:bg-[#e0924d]",
                )}
                onClick={() => onLoad("B", track)}
              >
                {onB ? "En B" : "→ B"}
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
