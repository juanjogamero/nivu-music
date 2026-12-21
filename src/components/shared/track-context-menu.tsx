import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { MoreHorizontalIcon } from "lucide-react";
import {
  IconDiscFilled,
  IconHeartFilled,
  IconLoader2,
  IconPlayerPlayFilled,
  IconPlayerTrackNextFilled,
  IconPlaylist,
  IconPlus,
  IconThumbDownFilled,
  IconVinyl,
} from "@tabler/icons-react";
import {
  IconHeartOffFilled,
  IconPlaylistAddFilled,
  IconRadioFilled,
  IconShare3Filled,
} from "@/components/shared/filled-icons";
import { toast } from "sonner";
import { copyLink } from "@/lib/clipboard";
import { universalShareUrl } from "@/lib/deep-link";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLibrary } from "@/hooks/useLibrary";
import { fetchRadio } from "@/lib/innertube/radio";
import { toggleDisliked, toggleLiked } from "@/lib/like-actions";
import {
  getSavedSongIdsSet,
  toNewSavedSong,
  toSavedPlaylistSong,
  type SavedTrack,
} from "@/lib/saved-song";
import { useSettingsStore } from "@/lib/store/settings";
import { usePlaybackStore } from "@/lib/store/playback";
import { useDjStore } from "@/lib/store/dj";
import type { ShelfItem } from "@/lib/innertube/types";

type TrackContext = { tracks: ShelfItem[]; index: number };

type Primitives = {
  Item: ComponentType<any>;
  Separator: ComponentType<any>;
  Sub: ComponentType<any>;
  SubTrigger: ComponentType<any>;
  SubContent: ComponentType<any>;
};

export const ctxPrimitives: Primitives = {
  Item: ContextMenuItem,
  Separator: ContextMenuSeparator,
  Sub: ContextMenuSub,
  SubTrigger: ContextMenuSubTrigger,
  SubContent: ContextMenuSubContent,
};

export const dropPrimitives: Primitives = {
  Item: DropdownMenuItem,
  Separator: DropdownMenuSeparator,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
};

/**
 * Shared state + handlers used by both the right-click context menu
 * and the ⋯ "more" dropdown. Both menus expose the same actions, so
 * they share the same controller — only the surrounding primitives
 * differ.
 */
export function useTrackMenuController(item: ShelfItem) {
  const { songs, playlists, loading, error, toggleSong, addSongToPlaylist } =
    useLibrary();
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const isLiked = getSavedSongIdsSet(songs).has(item.id);

  const runLike = async () => {
    try {
      await toggleLiked({
        toggleSong,
        videoId: item.id,
        wasLiked: false,
        track: item,
      });
    } catch (e) {
      toast.error(`No se pudo marcar «Me gusta»: ${String(e)}`);
    }
  };
  const runRemoveRating = async () => {
    try {
      await toggleLiked({
        toggleSong,
        videoId: item.id,
        wasLiked: true,
        track: item,
      });
    } catch (e) {
      toast.error(`No se pudo quitar: ${String(e)}`);
    }
  };
  const runDislike = async () => {
    try {
      await toggleDisliked({
        videoId: item.id,
        wasDisliked: false,
        wasLiked: isLiked,
        track: item,
        removeLiked: () => toggleSong(toNewSavedSong(item.id, item)),
      });
    } catch (e) {
      toast.error(`Se produjo un error: ${String(e)}`);
    }
  };
  const runAddToPlaylist = async (playlistId: string, playlistName: string) => {
    try {
      await addSongToPlaylist(playlistId, toSavedPlaylistSong(item));
      toast.success(`Añadido a ${playlistName}`);
    } catch (e) {
      toast.error(`No se pudo añadir: ${String(e)}`);
    }
  };

  return {
    isLiked,
    playlists,
    playlistsLoading: loading,
    playlistsError: error,
    runLike,
    runRemoveRating,
    runDislike,
    runAddToPlaylist,
    newPlaylistOpen,
    setNewPlaylistOpen,
  };
}

export function TrackMenuItems({
  item,
  context,
  controller,
  primitives,
}: {
  item: ShelfItem;
  context?: TrackContext;
  controller: ReturnType<typeof useTrackMenuController>;
  primitives: Primitives;
}) {
  const store = usePlaybackStore.getState;
  const { Item, Separator, Sub, SubTrigger, SubContent } = primitives;
  // With thumbs on every row the rating items would only repeat them.
  const thumbs = useSettingsStore((s) => s.ratingButtons === "both");
  const {
    isLiked,
    playlists,
    playlistsLoading,
    playlistsError,
    runLike,
    runRemoveRating,
    runDislike,
    runAddToPlaylist,
    setNewPlaylistOpen,
  } = controller;

  const albumBrowseId = undefined;

  return (
    <>
      <Item
        onSelect={() => {
          if (context) store().playShelfItems(context.tracks, context.index);
          else store().playNow(item);
        }}
      >
        <IconPlayerPlayFilled />
        Reproducir
      </Item>
      <Item onSelect={() => store().enqueueNext(item)}>
        <IconPlayerTrackNextFilled />
        Reproducir a continuación
      </Item>
      <Item onSelect={() => store().enqueueEnd(item)}>
        <IconPlaylistAddFilled />
        Añadir a la cola
      </Item>
      <Sub>
        <SubTrigger>
          <IconVinyl />
          Cargar en Mini DJ
        </SubTrigger>
        <SubContent className="w-44">
          <Item
            onSelect={() => {
              useDjStore.getState().loadTrack("A", item);
              toast.success(`Cargado en Deck A: ${item.title}`);
            }}
          >
            <IconDiscFilled />
            Deck A
          </Item>
          <Item
            onSelect={() => {
              useDjStore.getState().loadTrack("B", item);
              toast.success(`Cargado en Deck B: ${item.title}`);
            }}
          >
            <IconDiscFilled />
            Deck B
          </Item>
        </SubContent>
      </Sub>
      <Item
        onSelect={async () => {
          try {
            const radio = await fetchRadio(item.id);
            const rest = radio.filter((t) => t.id !== item.id);
            store().playShelfItems([item, ...rest], 0);
          } catch {
            store().playNow(item);
          }
        }}
      >
        <IconRadioFilled />
        Iniciar radio
      </Item>

      <Separator />

      {thumbs ? null : (
        <>
          {isLiked ? (
            <Item variant="destructive" onSelect={runRemoveRating}>
              <IconHeartOffFilled />
              Quitar de «Me gusta»
            </Item>
          ) : (
            <Item onSelect={runLike}>
              <IconHeartFilled />
              Añadir a «Me gusta»
            </Item>
          )}
          <Item onSelect={runDislike}>
            <IconThumbDownFilled />
            No me interesa
          </Item>
        </>
      )}

      <Sub>
        <SubTrigger>
          <IconPlaylist />
          Añadir a una lista
        </SubTrigger>
        <SubContent className="max-h-80 w-64 overflow-y-auto">
          {playlistsLoading ? (
            <div className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
              <IconLoader2 className="size-3 animate-spin" />
              Cargando…
            </div>
          ) : playlistsError ? (
            <div className="px-2 py-1.5 text-sm text-muted-foreground">
              No se pudieron cargar las listas de NIVU Music.
            </div>
          ) : playlists.length === 0 ? (
            <div className="px-2 py-1.5 text-sm text-muted-foreground">
              Todavía no hay listas.
            </div>
          ) : (
            playlists.map((playlist) => (
              <Item
                key={playlist.id}
                onSelect={() => runAddToPlaylist(playlist.id, playlist.name)}
              >
                <span className="truncate">{playlist.name}</span>
              </Item>
            ))
          )}
          <Separator />
          <Item onSelect={() => setNewPlaylistOpen(true)}>
            <IconPlus />
            New playlist…
          </Item>
        </SubContent>
      </Sub>

      {albumBrowseId && <Separator />}

      {albumBrowseId && (
        <Item
          onSelect={() => {
            // Album navigation isn't wired yet — `albumBrowseId` is
            // currently always undefined so this branch never runs.
            // Left as a placeholder for when album browse IDs start
            // flowing through.
            void albumBrowseId;
          }}
        >
          <IconDiscFilled />
          Go to album
        </Item>
      )}

      <Separator />

      {/* One link for everyone: the share page opens the track in YTubic
          when it's installed and falls back to YouTube Music when it isn't. */}
      <Item onSelect={() => void copyLink(universalShareUrl("watch", item.id))}>
        <IconShare3Filled />
        Share
      </Item>
    </>
  );
}

type Props = {
  item: ShelfItem;
  children: ReactNode;
  /** When in a track list, we want to start from this index with context. */
  context?: TrackContext;
};

/**
 * Right-click menu for any song/video row or card. Navigation-kind
 * items (artist/album/playlist cards) use a different menu shape and
 * should not wrap their children in this component.
 */
export function TrackContextMenu({ item, children, context }: Props) {
  const controller = useTrackMenuController(item);

  if (item.kind !== "song" && item.kind !== "video") {
    return <>{children}</>;
  }

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent className="w-56">
          <TrackMenuItems
            item={item}
            context={context}
            controller={controller}
            primitives={ctxPrimitives}
          />
        </ContextMenuContent>
      </ContextMenu>

      <NewPlaylistDialog
        open={controller.newPlaylistOpen}
        onOpenChange={controller.setNewPlaylistOpen}
        defaultTitle={item.title}
        tracks={[item]}
      />
    </>
  );
}

/**
 * Triple-dot button rendered in the Actions column of a track row.
 * Opens the same menu as right-clicking the row.
 */
export function TrackMoreMenu({
  item,
  context,
  className,
}: {
  item: ShelfItem;
  context?: TrackContext;
  className?: string;
}) {
  const controller = useTrackMenuController(item);

  if (item.kind !== "song" && item.kind !== "video") return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={className ?? "size-7"}
            aria-label="Más acciones"
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontalIcon className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="w-56"
          onClick={(e) => e.stopPropagation()}
        >
          <TrackMenuItems
            item={item}
            context={context}
            controller={controller}
            primitives={dropPrimitives}
          />
        </DropdownMenuContent>
      </DropdownMenu>

      <NewPlaylistDialog
        open={controller.newPlaylistOpen}
        onOpenChange={controller.setNewPlaylistOpen}
        defaultTitle={item.title}
        tracks={[item]}
      />
    </>
  );
}

export function NewPlaylistDialog({
  open,
  onOpenChange,
  defaultTitle,
  tracks,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultTitle: string;
  tracks: SavedTrack[];
}) {
  const { createPlaylist } = useLibrary();
  const [title, setTitle] = useState(defaultTitle);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) setTitle(defaultTitle);
  }, [open, defaultTitle]);

  const submit = async () => {
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      const id = crypto.randomUUID();
      const first = tracks[0];
      const thumbnails = first?.thumbnails ?? [];
      await createPlaylist({
        id,
        name: t,
        browseId: null,
        isEditable: true,
        thumbnailUrl: thumbnails[thumbnails.length - 1]?.url ?? null,
        createdAt: new Date().toISOString(),
        songs: tracks.map((track, position) => ({
          ...toSavedPlaylistSong(track),
          position,
        })),
      });
      toast.success(`Se creó «${t}»`);
      onOpenChange(false);
    } catch (e) {
      toast.error(`No se pudo crear: ${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nueva lista de reproducción</DialogTitle>
          <DialogDescription>
            {tracks.length === 1
              ? "La canción se añadirá como primer elemento."
              : `Las ${tracks.length} canciones se añadirán en orden.`}{" "}
            Esta lista se guardará en tu biblioteca de NIVU Music.
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
          }}
          placeholder="Nombre de la lista"
          disabled={busy}
        />
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            Cancelar
          </Button>
          <Button onClick={submit} disabled={busy || !title.trim()}>
            {busy && <IconLoader2 className="animate-spin" />}
            Crear
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
