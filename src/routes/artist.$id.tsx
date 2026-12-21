import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircleIcon,
  CheckIcon,
  ChevronRightIcon,
  Loader2Icon,
  RadioIcon,
  Share2Icon,
  ShuffleIcon,
  UserPlusIcon,
} from "lucide-react";
import { toast } from "sonner";
import { fetchArtist } from "@/lib/innertube/artist";
import { fetchRadio, fetchWatchQueue } from "@/lib/innertube/radio";
import { EntityHeader } from "@/components/shared/entity-header";
import { ExpandableText } from "@/components/shared/expandable-text";
import { ShelfCarousel } from "@/components/shared/shelf-carousel";
import { TrackList } from "@/components/shared/track-list";
import { pickHighResThumbnail } from "@/components/shared/thumbnail";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { copyLink } from "@/lib/clipboard";
import { universalShareUrl } from "@/lib/deep-link";
import { Separator } from "@/components/ui/separator";
import { usePlaybackStore } from "@/lib/store/playback";
import { useLibrary } from "@/hooks/useLibrary";
import type {
  ArtistPage,
  Shelf,
  ShelfMore,
  WatchTarget,
} from "@/lib/innertube/types";

export const Route = createFileRoute("/artist/$id")({
  component: ArtistPageView,
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData({
      queryKey: ["artist", params.id],
      queryFn: () => fetchArtist(params.id),
    }),
});

function ArtistPageView() {
  const { id } = Route.useParams();
  const { data, isLoading, error } = useQuery({
    queryKey: ["artist", id],
    queryFn: () => fetchArtist(id),
  });

  if (error) {
    return (
      <div className="flex items-start gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
        <AlertCircleIcon className="size-5 shrink-0 text-destructive" />
        <div className="flex flex-col gap-1">
          <span className="font-medium">No se pudo cargar el artista</span>
          <span className="text-muted-foreground">
            {(error as Error).message}
          </span>
        </div>
      </div>
    );
  }

  if (isLoading || !data) return <ArtistSkeleton />;

  // Prefer the monthly-audience stat; fall back to the public subscriber count.
  const subtitle =
    data.monthlyAudience ??
    (data.subscribers ? `${data.subscribers} subscribers` : undefined);

  return (
    <div className="flex flex-col gap-8 px-6 pb-6 pt-3">
      <EntityHeader
        title={data.name}
        subtitle={subtitle}
        thumbnails={data.thumbnails}
        round
        actions={<ArtistActions artist={data} />}
      />

      {data.shelves.map((shelf) => {
        // Only pass an action when the shelf actually has a More target —
        // a truthy-but-empty element would hide the shelf's subtitle slot.
        const more = shelf.more ? (
          <ShelfMoreLink shelf={shelf} artist={data} />
        ) : undefined;
        const useTrackList =
          shelf.display === "list" ||
          shelf.title.trim().toLowerCase() === "from your library";
        return useTrackList ? (
          <ListShelf key={shelf.id} shelf={shelf} action={more} />
        ) : (
          <ShelfCarousel key={shelf.id} shelf={shelf} action={more} />
        );
      })}

      <AboutSection key={data.id} artist={data} />
    </div>
  );
}

/**
 * "About" panel at the bottom of the page — the full bio with a
 * Read-more toggle plus the audience stats, mirroring the official
 * web client's About card.
 */
function AboutSection({ artist }: { artist: ArtistPage }) {
  if (!artist.description?.trim()) return null;

  const stats: { value: string; label: string }[] = [];
  if (artist.monthlyAudience) {
    // "241M monthly audience" → value "241M", label "Monthly audience".
    const [value, ...rest] = artist.monthlyAudience.split(" ");
    const label = rest.join(" ");
    stats.push({
      value,
      label: label
        ? label.charAt(0).toUpperCase() + label.slice(1)
        : "Oyentes mensuales",
    });
  }
  if (artist.subscribers) {
    stats.push({ value: artist.subscribers, label: "Suscriptores" });
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="px-1 text-xl font-semibold tracking-tight">Acerca de</h2>
      <div className="flex flex-col gap-4 rounded-lg border border-border/60 bg-surface p-4">
        {artist.description ? (
          <ExpandableText
            text={artist.description}
            lines={5}
            className="leading-relaxed"
          />
        ) : null}
        {artist.description && stats.length > 0 ? <Separator /> : null}
        {stats.length > 0 ? (
          <div className="flex flex-wrap gap-x-10 gap-y-3">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col">
                <span className="text-lg font-bold leading-tight">
                  {s.value}
                </span>
                <span className="text-xs text-muted-foreground">{s.label}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Header action row: Shuffle (primary), Mix, Save artist, Share.
 */
function ArtistActions({ artist }: { artist: ArtistPage }) {
  const [pending, setPending] = useState<"shuffle" | "mix" | null>(null);

  const play = async (kind: "shuffle" | "mix", target?: WatchTarget) => {
    if (!target || pending) return;
    setPending(kind);
    try {
      const tracks = target.playlistId
        ? await fetchWatchQueue(target.playlistId, target.videoId)
        : target.videoId
          ? await fetchRadio(target.videoId)
          : [];
      if (tracks.length) {
        usePlaybackStore.getState().playShelfItems(tracks, 0);
      } else {
        toast.error("No se pudo iniciar la reproducción: no se encontraron canciones.");
      }
    } catch (e) {
      toast.error(`No se pudo iniciar la reproducción: ${(e as Error).message}`);
    } finally {
      setPending(null);
    }
  };

  return (
    <>
      {artist.shuffle ? (
        <Button
          onClick={() => play("shuffle", artist.shuffle)}
          disabled={pending !== null}
          className="bg-brand text-white hover:bg-brand/90"
        >
          {pending === "shuffle" ? (
            <Loader2Icon className="animate-spin" />
          ) : (
            <ShuffleIcon />
          )}
          Aleatorio
        </Button>
      ) : null}
      {artist.mix ? (
        <Button
          variant="outline"
          onClick={() => play("mix", artist.mix)}
          disabled={pending !== null}
        >
          {pending === "mix" ? (
            <Loader2Icon className="animate-spin" />
          ) : (
            <RadioIcon />
          )}
          Mezcla
        </Button>
      ) : null}
      <SaveArtistButton artist={artist} />
      {/* One link for everyone: the share page opens the artist in YTubic
          when it's installed and falls back to YouTube Music when it isn't. */}
      <Button
        variant="outline"
        size="icon"
        aria-label="Compartir"
        onClick={() =>
          void copyLink(
            universalShareUrl(
              "artist",
              artist.id,
              artist.name,
              pickHighResThumbnail(artist.thumbnails) ?? undefined,
            ),
          )
        }
      >
        <Share2Icon />
      </Button>
    </>
  );
}

function SaveArtistButton({ artist }: { artist: ArtistPage }) {
  const { artists, toggleArtist, loading } = useLibrary();
  const saved = artists.some((item) => item.id === artist.id);
  const [pending, setPending] = useState(false);

  const toggle = async () => {
    if (pending || loading) return;
    setPending(true);
    try {
      await toggleArtist({
        id: artist.id,
        name: artist.name,
        thumbnailUrl: pickHighResThumbnail(artist.thumbnails) ?? null,
        channelId: artist.channelId ?? null,
      });
    } catch (error) {
      toast.error(`No se pudo actualizar la biblioteca de NIVU Music: ${String(error)}`);
    } finally {
      setPending(false);
    }
  };

  return (
    <Button
      variant={saved ? "ghost" : "outline"}
      className={
        saved
          ? "bg-foreground/[0.12] text-foreground shadow-none hover:bg-foreground/[0.18]"
          : undefined
      }
      onClick={toggle}
      disabled={pending || loading}
    >
      {saved ? <CheckIcon /> : <UserPlusIcon />}
      {saved ? "Guardado" : "Guardar artista"}
    </Button>
  );
}

/**
 * "More" link for a shelf header. Routes by the endpoint's pageType:
 * playlists and albums go to their dedicated pages, everything else
 * (discography grids, "Playlists by <artist>") goes to the generic
 * /browse page carrying the opaque params token.
 */
function ShelfMoreLink({
  shelf,
  artist,
}: {
  shelf: Shelf;
  artist: ArtistPage;
}) {
  const more = shelf.more;
  if (!more) return null;

  const cls =
    "inline-flex shrink-0 items-center gap-0.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";
  const label = (
    <>
      More
      <ChevronRightIcon className="size-4" />
    </>
  );

  const target = moreTarget(more);
  if (!target) return null;

  if (target.kind === "playlist") {
    const isTopSongs = shelf.display === "list";
    return (
      <Link
        to="/playlist/$id"
        params={{ id: target.id }}
        search={
          isTopSongs
            ? {
                view: "top-songs",
                t: shelf.title,
                a: artist.name,
                aid: artist.id,
                img: pickHighResThumbnail(artist.thumbnails) ?? "",
              }
            : {
                from: "artist",
                t: shelf.title,
                a: artist.name,
                aid: artist.id,
                img: pickHighResThumbnail(artist.thumbnails) ?? "",
              }
        }
        className={cls}
      >
        {label}
      </Link>
    );
  }
  if (target.kind === "album") {
    return (
      <Link to="/album/$id" params={{ id: target.id }} className={cls}>
        {label}
      </Link>
    );
  }
  if (target.kind === "artist") {
    return (
      <Link to="/artist/$id" params={{ id: target.id }} className={cls}>
        {label}
      </Link>
    );
  }
  return (
    <Link
      to="/browse/$id"
      params={{ id: target.id }}
      search={{
        p: more.params ?? "",
        t: shelf.title,
        a: artist.name,
        aid: artist.id,
        img: pickHighResThumbnail(artist.thumbnails) ?? "",
        view: shelf.display === "list" ? "top-songs" : "",
      }}
      className={cls}
    >
      {label}
    </Link>
  );
}

function moreTarget(
  more: ShelfMore,
): { kind: "playlist" | "album" | "artist" | "browse"; id: string } | null {
  const pageType = more.pageType ?? "";
  if (pageType.includes("PLAYLIST")) {
    return { kind: "playlist", id: more.browseId };
  }
  if (pageType.includes("ALBUM")) {
    return { kind: "album", id: more.browseId };
  }
  // A bare artist link without params would just reload this page.
  if (pageType.includes("ARTIST") && !pageType.includes("DISCOGRAPHY")) {
    if (!more.params) return { kind: "artist", id: more.browseId };
    return { kind: "browse", id: more.browseId };
  }
  return { kind: "browse", id: more.browseId };
}

function ListShelf({
  shelf,
  action,
}: {
  shelf: Shelf;
  action?: React.ReactNode;
}) {
  const tracks = shelf.items.filter((i) => i.kind === "song");
  if (tracks.length === 0) return null;
  const normalizedTitle = shelf.title.trim().toLowerCase();
  const visibleTracks =
    normalizedTitle === "from your library" ? tracks.slice(0, 5) : tracks;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3 px-1">
        <h2 className="truncate text-xl font-semibold tracking-tight">
          {shelf.title}
        </h2>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {/* Top Songs carries play counts instead of duration. Other shelves
          rendered as lists (such as From your library) keep Duration. */}
      <TrackList
        tracks={visibleTracks}
        showPlays={normalizedTitle === "top songs"}
      />
    </section>
  );
}

function ArtistSkeleton() {
  return (
    <div className="flex flex-col gap-8 px-6 pb-6 pt-3">
      <div className="flex flex-col gap-4 md:flex-row md:items-end">
        <Skeleton className="size-40 rounded-full md:size-48" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}
