import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  HeartIcon,
  ListMusicIcon,
  Loader2Icon,
  Music2Icon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  Share2Icon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { SHARE_MAX_SONGS, shareUrl } from "@/lib/share-playlist";
import { DownloadListButton } from "@/components/spotify/sp-download";
import { CollabListButton } from "@/components/spotify/sp-collab";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isGuestUid } from "@/lib/guest";
import { useAuth } from "@/hooks/useAuth";
import { useLibrary } from "@/hooks/useLibrary";
import type { SavedPlaylist } from "@/firebase/library";
import type { ShelfItem } from "@/lib/innertube/types";
import { usePlaybackStore } from "@/lib/store/playback";
import { IS_WEB } from "@/lib/platform";
import { EntityHeader } from "@/components/shared/entity-header";
import { SpLibrary } from "@/components/spotify/sp-library";

/** Portada de «Me gusta» (corazón sobre degradado), como imagen para la cabecera. */
const LIKED_COVER = [
  {
    url:
      "data:image/svg+xml," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f1fa8"/><stop offset="1" stop-color="#9f8bf2"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/><path d="M150 214s-62-37-62-82c0-22 17-38 37-38 12 0 20 6 25 14 5-8 13-14 25-14 20 0 37 16 37 38 0 45-62 82-62 82z" fill="#fff"/></svg>',
      ),
    width: 300,
    height: 300,
  },
];
import {
  savedPlaylistSongToShelfItem,
  savedSongToShelfItem,
  toSavedPlaylistSong,
} from "@/lib/saved-song";

function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return "—";
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

export function ArmoryLibrary() {
  return <LibraryContent />;
}

function LibraryContent() {
  const { user, logout } = useAuth();
  const {
    songs,
    albums,
    artists,
    playlists,
    loading,
    error,
    toggleSong,
    createPlaylist,
    deletePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
  } = useLibrary();
  // La vista (Me gusta / una playlist) vive en la URL: así la barra lateral,
  // los accesos rápidos y el botón «atrás» del navegador funcionan igual.
  const search = useSearch({ strict: false }) as {
    view?: string;
    pl?: string;
    create?: string;
  };
  const navigate = useNavigate();
  const selectedPlaylistId = search.pl ?? null;
  const likedSongsOpen = search.view === "liked";
  const setSelectedPlaylistId = (id: string | null) =>
    void navigate({ to: "/library", search: id ? { pl: id } : {} });
  const setLikedSongsOpen = (open: boolean) =>
    void navigate({ to: "/library", search: open ? { view: "liked" } : {} });
  const [createOpen, setCreateOpen] = useState(false);
  useEffect(() => {
    if (search.create !== "1") return;
    setCreateOpen(true);
    void navigate({ to: "/library", search: {}, replace: true });
  }, [search.create, navigate]);
  const [playlistName, setPlaylistName] = useState("");
  const [creating, setCreating] = useState(false);

  const likedTracks = useMemo(() => songs.map(savedSongToShelfItem), [songs]);
  const selectedPlaylist = playlists.find(
    (playlist) => playlist.id === selectedPlaylistId,
  );
  const playlistTracks = useMemo(
    () => selectedPlaylist?.songs.map(savedPlaylistSongToShelfItem) ?? [],
    [selectedPlaylist],
  );

  const playTracks = (tracks: ShelfItem[], index = 0) => {
    if (tracks.length === 0) {
      toast.info("Esta lista todavía no tiene canciones.");
      return;
    }
    const playback = usePlaybackStore.getState();
    playback.setShuffle(false);
    playback.playShelfItems(tracks, index);
  };

  const signOut = async () => {
    try {
      await logout();
    } catch (signOutError) {
      toast.error(
        signOutError instanceof Error
          ? signOutError.message
          : String(signOutError),
      );
    }
  };

  const removeLikedSong = async (track: ShelfItem) => {
    const savedSong = songs.find((song) => song.videoId === track.id);
    if (!savedSong) return;
    try {
      await toggleSong(savedSong);
    } catch (removeError) {
      toast.error(
        removeError instanceof Error
          ? removeError.message
          : String(removeError),
      );
    }
  };

  const removePlaylistSong = async (playlistId: string, track: ShelfItem) => {
    const playlistSong = selectedPlaylist?.songs.find(
      (song) => song.id === track.id,
    );
    if (!playlistSong) return;
    try {
      await removeSongFromPlaylist(playlistId, playlistSong.id);
    } catch (removeError) {
      toast.error(
        removeError instanceof Error
          ? removeError.message
          : String(removeError),
      );
    }
  };

  const addTrackToPlaylist = async (playlistId: string, track: ShelfItem) => {
    try {
      await addSongToPlaylist(playlistId, toSavedPlaylistSong(track));
      toast.success("Añadida a la lista");
    } catch (addError) {
      toast.error(
        addError instanceof Error ? addError.message : String(addError),
      );
    }
  };

  const submitPlaylist = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = playlistName.trim();
    if (!name || creating) return;
    setCreating(true);
    const id = crypto.randomUUID();
    try {
      await createPlaylist({
        id,
        name,
        browseId: null,
        isEditable: true,
        thumbnailUrl: null,
        createdAt: new Date().toISOString(),
        songs: [],
      });
      setPlaylistName("");
      setCreateOpen(false);
      setSelectedPlaylistId(id);
      toast.success("Lista de reproducción creada");
    } catch (createError) {
      toast.error(
        createError instanceof Error
          ? createError.message
          : String(createError),
      );
    } finally {
      setCreating(false);
    }
  };

  const removePlaylist = async (playlist: SavedPlaylist) => {
    if (!window.confirm(`¿Eliminar «${playlist.name}»?`)) return;
    try {
      await deletePlaylist(playlist.id);
      setSelectedPlaylistId(null);
      toast.success("Lista de reproducción eliminada");
    } catch (deleteError) {
      toast.error(
        deleteError instanceof Error
          ? deleteError.message
          : String(deleteError),
      );
    }
  };

  if (!user) return null;

  const inDetail = !!selectedPlaylist || likedSongsOpen;
  return (
    <div
      className={
        IS_WEB
          ? "sp-libpage flex flex-col gap-5"
          : "flex flex-col gap-7 px-6 pb-8 pt-4"
      }
    >
      {IS_WEB ? (
        !inDetail && (
          <header className="sp-libpage-head">
            <h1>Tu biblioteca</h1>
            <Button
              onClick={() => setCreateOpen(true)}
              className="sp-btn is-white is-sm"
            >
              <PlusIcon />
              Crear playlist
            </Button>
          </header>
        )
      ) : (
        <header className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight">Biblioteca</h1>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {isGuestUid(user.uid) && user.displayName
                ? `Perfil de ${user.displayName} · `
                : ""}
              Tus canciones, listas, álbumes y artistas guardados en NIVU Music.
            </p>
          </div>
          <Button onClick={() => void signOut()} variant="outline" size="sm">
            {isGuestUid(user.uid) ? "Cambiar de perfil" : "Cerrar sesión"}
          </Button>
        </header>
      )}

      {loading ? (
        <LibraryLoading />
      ) : error ? (
        <div
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
          role="alert"
        >
          No se pudo cargar tu biblioteca: {error.message}
        </div>
      ) : selectedPlaylist ? (
        <PlaylistDetail
          playlist={selectedPlaylist}
          tracks={playlistTracks}
          onBack={() => setSelectedPlaylistId(null)}
          onPlay={playTracks}
          onRemove={(track) =>
            void removePlaylistSong(selectedPlaylist.id, track)
          }
          onDelete={() => void removePlaylist(selectedPlaylist)}
        />
      ) : likedSongsOpen ? (
        <LikedSongsDetail
          tracks={likedTracks}
          playlists={playlists}
          onBack={() => setLikedSongsOpen(false)}
          onPlay={playTracks}
          onRemove={(track) => void removeLikedSong(track)}
          onAddToPlaylist={(playlistId, track) =>
            void addTrackToPlaylist(playlistId, track)
          }
        />
      ) : IS_WEB ? (
        <SpLibrary variant="page" />
      ) : (
        <>
          <button
            type="button"
            onClick={() => setLikedSongsOpen(true)}
            className="relative isolate flex w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[linear-gradient(115deg,#3d2bc0,#7f67ea_62%,#1c1e1e)] p-6 text-left shadow-[0_16px_44px_-28px_rgba(198,107,91,0.55)] transition-transform hover:scale-[1.005]"
            aria-label={`Abrir canciones favoritas, ${songs.length} canciones`}
          >
            <div
              aria-hidden
              className="pointer-events-none absolute -right-8 -top-16 -z-10 size-64 rounded-full bg-white/10 blur-3xl"
            />
            <div className="flex items-center gap-5">
              <div className="grid size-20 shrink-0 place-items-center rounded-xl bg-white/15 shadow-inner">
                <HeartIcon className="size-10 fill-white text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/70">
                  NIVU Music · tu colección
                </p>
                <h2 className="mt-1 truncate text-3xl font-bold text-white">
                  Me gusta
                </h2>
                <p className="mt-1 text-sm text-white/75">
                  {songs.length} {songs.length === 1 ? "canción" : "canciones"}
                </p>
              </div>
            </div>
          </button>

          <section className="flex flex-col gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Álbumes</h2>
              <p className="text-sm text-muted-foreground">
                Álbumes guardados en tu biblioteca de NIVU Music.
              </p>
            </div>
            {albums.length ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-3">
                {albums.map((album) => (
                  <div
                    key={album.id}
                    className="flex min-w-0 flex-col gap-2 rounded-xl border border-w090 bg-w025 p-3"
                  >
                    <div className="relative aspect-square overflow-hidden rounded-lg bg-[linear-gradient(135deg,rgba(83,73,125,0.6),rgba(35,72,83,0.72))]">
                      {album.thumbnailUrl ? (
                        <img
                          src={album.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          className="size-full object-cover"
                        />
                      ) : (
                        <div className="grid size-full place-items-center">
                          <Music2Icon className="size-8 text-white/70" />
                        </div>
                      )}
                    </div>
                    <span className="truncate text-sm font-semibold">
                      {album.title}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {album.artistName} · {album.songCount} canciones
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyMessage>
                Los álbumes que guardes aparecerán aquí.
              </EmptyMessage>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">Artistas</h2>
              <p className="text-sm text-muted-foreground">
                Artistas guardados en tu biblioteca de NIVU Music.
              </p>
            </div>
            {artists.length ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-3">
                {artists.map((artist) => (
                  <div
                    key={artist.id}
                    className="flex min-w-0 items-center gap-3 rounded-xl border border-w090 bg-w025 p-3"
                  >
                    <div className="size-12 shrink-0 overflow-hidden rounded-full bg-[linear-gradient(135deg,rgba(83,73,125,0.6),rgba(35,72,83,0.72))]">
                      {artist.thumbnailUrl ? (
                        <img
                          src={artist.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          className="size-full object-cover"
                        />
                      ) : (
                        <div className="grid size-full place-items-center">
                          <Music2Icon className="size-5 text-white/70" />
                        </div>
                      )}
                    </div>
                    <span className="truncate text-sm font-semibold">
                      {artist.name}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyMessage>
                Los artistas que guardes aparecerán aquí.
              </EmptyMessage>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="text-xl font-semibold tracking-tight">
                  Playlists
                </h2>
                <p className="text-sm text-muted-foreground">
                  Tus listas de NIVU Music.
                </p>
              </div>
              <Button
                onClick={() => setCreateOpen(true)}
                size="sm"
                variant="outline"
              >
                <PlusIcon />
                Nueva lista
              </Button>
            </div>
            {playlists.length ? (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-3">
                {playlists.map((playlist) => (
                  <button
                    key={playlist.id}
                    type="button"
                    onClick={() => setSelectedPlaylistId(playlist.id)}
                    className="group flex min-w-0 flex-col gap-2 rounded-xl border border-w090 bg-w025 p-3 text-left transition-colors hover:border-w180 hover:bg-w060"
                  >
                    <PlaylistArtwork playlist={playlist} />
                    <span className="w-full truncate text-sm font-semibold">
                      {playlist.name}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {playlist.songs.length}{" "}
                      {playlist.songs.length === 1 ? "canción" : "canciones"}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <EmptyMessage>
                Crea una lista para reunir las canciones que quieras escuchar.
              </EmptyMessage>
            )}
          </section>
        </>
      )}

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) setPlaylistName("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva lista de reproducción</DialogTitle>
            <DialogDescription>
              Ponle un nombre. Después podrás añadir canciones desde la lista
              «Me gusta».
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={submitPlaylist}>
            <Input
              autoFocus
              maxLength={80}
              onChange={(event) => setPlaylistName(event.target.value)}
              placeholder="Nombre de la lista"
              required
              value={playlistName}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={!playlistName.trim() || creating}>
                {creating ? <Loader2Icon className="animate-spin" /> : null}
                Crear lista
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PlaylistDetail({
  playlist,
  tracks,
  onBack,
  onPlay,
  onRemove,
  onDelete,
}: {
  playlist: SavedPlaylist;
  tracks: ShelfItem[];
  onBack: () => void;
  onPlay: (tracks: ShelfItem[], index?: number) => void;
  onRemove: (track: ShelfItem) => void;
  onDelete: () => void;
}) {
  const play = useCallback(() => onPlay(tracks), [onPlay, tracks]);
  const cover =
    playlist.thumbnailUrl ??
    playlist.songs.find((s) => s.thumbnailUrl)?.thumbnailUrl;
  const share = async () => {
    const url = shareUrl({
      name: playlist.name,
      songs: playlist.songs.map((s) => ({
        id: s.id,
        title: s.title,
        artist: s.artistName ?? "",
      })),
    });
    try {
      await navigator.clipboard.writeText(url);
      toast.success(
        playlist.songs.length > SHARE_MAX_SONGS
          ? `Enlace copiado (incluye las primeras ${SHARE_MAX_SONGS} canciones)`
          : "Enlace copiado: quien lo abra podrá guardar la lista",
      );
    } catch {
      window.prompt("Copia este enlace:", url);
    }
  };
  const deleteAction = useMemo(
    () => (
      <>
        <CollabListButton
          playlistId={playlist.id}
          name={playlist.name}
          songs={playlist.songs.map((s) => ({
            id: s.id,
            title: s.title,
            artist: s.artistName ?? "",
          }))}
        />
        <DownloadListButton
          label={playlist.name}
          tracks={playlist.songs.map((s) => ({
            id: s.id,
            title: s.title,
            artist: s.artistName ?? "",
          }))}
        />
        <Button
          onClick={() => void share()}
          variant="ghost"
          size="icon"
          className="sp-hero-btn"
          aria-label={`Compartir ${playlist.name}`}
          disabled={playlist.songs.length === 0}
        >
          <Share2Icon />
        </Button>
        <Button
          onClick={onDelete}
          variant="ghost"
          size="icon"
          className="sp-hero-btn"
          aria-label={`Eliminar ${playlist.name}`}
        >
          <Trash2Icon />
        </Button>
      </>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onDelete, playlist],
  );
  if (IS_WEB) {
    return (
      <section className="flex flex-col gap-6">
        <EntityHeader
          title={playlist.name}
          subtitle="Playlist de NIVU Music"
          metadata={`${tracks.length} ${tracks.length === 1 ? "canción" : "canciones"}`}
          thumbnails={cover ? [{ url: cover }] : LIKED_COVER}
          onPlay={tracks.length ? play : undefined}
          actions={deleteAction}
        />
        {tracks.length ? (
          <LibraryTrackList tracks={tracks} onRemove={onRemove} />
        ) : (
          <EmptyMessage>
            Esta lista está vacía. Añade canciones desde «Me gusta».
          </EmptyMessage>
        )}
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-6">
      <Button onClick={onBack} variant="ghost" size="sm" className="w-fit px-2">
        <ArrowLeftIcon />
        Volver a la biblioteca
      </Button>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex min-w-0 items-center gap-4">
          <PlaylistArtwork
            playlist={playlist}
            className="size-24 rounded-2xl"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Lista de NIVU Music
            </p>
            <h2 className="mt-1 truncate text-3xl font-bold tracking-tight">
              {playlist.name}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {tracks.length} {tracks.length === 1 ? "canción" : "canciones"}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => onPlay(tracks)} disabled={tracks.length === 0}>
            <PlayIcon className="fill-current" />
            Reproducir
          </Button>
          <Button
            onClick={onDelete}
            variant="outline"
            size="icon"
            aria-label={`Eliminar ${playlist.name}`}
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>
      {tracks.length ? (
        <LibraryTrackList tracks={tracks} onRemove={onRemove} />
      ) : (
        <EmptyMessage>
          Esta lista está vacía. Añade canciones desde «Me gusta».
        </EmptyMessage>
      )}
    </section>
  );
}

function LikedSongsDetail({
  tracks,
  playlists,
  onBack,
  onPlay,
  onRemove,
  onAddToPlaylist,
}: {
  tracks: ShelfItem[];
  playlists: SavedPlaylist[];
  onBack: () => void;
  onPlay: (tracks: ShelfItem[], index?: number) => void;
  onRemove: (track: ShelfItem) => void;
  onAddToPlaylist: (playlistId: string, track: ShelfItem) => void;
}) {
  const play = useCallback(() => onPlay(tracks), [onPlay, tracks]);
  if (IS_WEB) {
    return (
      <section className="flex flex-col gap-6">
        <EntityHeader
          title="Canciones que te gustan"
          subtitle="Playlist"
          metadata={`${tracks.length} ${tracks.length === 1 ? "canción" : "canciones"}`}
          thumbnails={LIKED_COVER}
          onPlay={tracks.length ? play : undefined}
        />
        {tracks.length ? (
          <LibraryTrackList
            tracks={tracks}
            playlists={playlists}
            onRemove={onRemove}
            onAddToPlaylist={onAddToPlaylist}
          />
        ) : (
          <EmptyMessage>
            Las canciones que marques con «Me gusta» aparecerán aquí.
          </EmptyMessage>
        )}
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-6">
      <Button onClick={onBack} variant="ghost" size="sm" className="w-fit px-2">
        <ArrowLeftIcon />
        Volver a la biblioteca
      </Button>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex min-w-0 items-center gap-4">
          <div className="grid size-24 shrink-0 place-items-center rounded-2xl bg-[linear-gradient(135deg,#4a2fd1,#a58cf5)]">
            <HeartIcon className="size-11 fill-white text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              NIVU Music · biblioteca
            </p>
            <h2 className="mt-1 truncate text-3xl font-bold tracking-tight">
              Me gusta
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {tracks.length} {tracks.length === 1 ? "canción" : "canciones"}
            </p>
          </div>
        </div>
        <Button onClick={() => onPlay(tracks)} disabled={tracks.length === 0}>
          <PlayIcon className="fill-current" />
          Reproducir
        </Button>
      </div>
      {tracks.length ? (
        <LibraryTrackList
          tracks={tracks}
          playlists={playlists}
          onRemove={onRemove}
          onAddToPlaylist={onAddToPlaylist}
        />
      ) : (
        <EmptyMessage>
          Las canciones que marques con «Me gusta» aparecerán aquí.
        </EmptyMessage>
      )}
    </section>
  );
}

function PlaylistArtwork({
  playlist,
  className = "aspect-square w-full rounded-lg",
}: {
  playlist: SavedPlaylist;
  className?: string;
}) {
  return (
    <div
      className={`relative grid shrink-0 place-items-center overflow-hidden bg-[linear-gradient(135deg,rgba(83,73,125,0.6),rgba(35,72,83,0.72))] ${className}`}
    >
      {playlist.thumbnailUrl ? (
        <img
          src={playlist.thumbnailUrl}
          alt=""
          className="absolute inset-0 size-full object-cover transition-transform duration-300 group-hover:scale-105"
          loading="lazy"
          referrerPolicy="no-referrer"
        />
      ) : (
        <ListMusicIcon className="size-9 text-white/85" />
      )}
    </div>
  );
}

function LibraryTrackList({
  tracks,
  playlists = [],
  onRemove,
  onAddToPlaylist,
}: {
  tracks: ShelfItem[];
  playlists?: SavedPlaylist[];
  onRemove?: (track: ShelfItem) => void;
  onAddToPlaylist?: (playlistId: string, track: ShelfItem) => void;
}) {
  const activeVideoId = usePlaybackStore((state) =>
    state.index >= 0 ? state.queue[state.index]?.videoId : undefined,
  );
  const playing = usePlaybackStore((state) => state.playing);

  return (
    <div
      className={
        IS_WEB
          ? "sp-libtracks px-2"
          : "overflow-hidden rounded-xl border border-w075 bg-w020"
      }
    >
      {tracks.map((track, index) => {
        const active = activeVideoId === track.id;
        return (
          <div
            key={`${track.id}-${index}`}
            className={`group flex min-h-[68px] items-center gap-3 border-b border-w060 px-3 py-2 last:border-b-0 ${
              active ? "bg-w070" : "hover:bg-w050"
            }`}
          >
            <button
              type="button"
              onClick={() => {
                if (active) {
                  usePlaybackStore.getState().toggle();
                  return;
                }
                const playback = usePlaybackStore.getState();
                playback.setShuffle(false);
                playback.playShelfItems(tracks, index);
              }}
              aria-label={`${active && playing ? "Pausar" : "Reproducir"} ${track.title}`}
              className="flex min-w-0 flex-1 items-center gap-3 text-left"
            >
              <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-w080">
                {track.thumbnails[0]?.url ? (
                  <img
                    src={track.thumbnails[0].url}
                    alt=""
                    className="size-full object-cover"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <Music2Icon className="size-5 text-muted-foreground" />
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">
                  {track.title}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {track.subtitle ||
                    track.artists?.map((artist) => artist.name).join(", ") ||
                    "Artista desconocido"}
                  {track.album ? ` · ${track.album}` : ""}
                </span>
              </span>
              {active ? (
                playing ? (
                  <PauseIcon className="size-4 shrink-0 text-brand" />
                ) : (
                  <PlayIcon className="size-4 shrink-0 text-brand" />
                )
              ) : (
                <span className="text-xs tabular-nums text-muted-foreground">
                  {formatDuration(track.duration)}
                </span>
              )}
            </button>
            {onAddToPlaylist && playlists.length > 0 ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Añadir ${track.title} a una lista`}
                    onClick={(event) => event.stopPropagation()}
                  >
                    <PlusIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>Añadir a una lista</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  {playlists.map((playlist) => (
                    <DropdownMenuItem
                      key={playlist.id}
                      onSelect={() => onAddToPlaylist(playlist.id, track)}
                    >
                      {playlist.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            {onRemove ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Quitar ${track.title}`}
                onClick={() => onRemove(track)}
              >
                {onAddToPlaylist ? (
                  <HeartIcon className="size-4 fill-current text-brand" />
                ) : (
                  <XIcon />
                )}
              </Button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function EmptyMessage({ children }: { children: string }) {
  return (
    <div className="rounded-xl border border-dashed border-w100 bg-w020 px-5 py-8 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

function LibraryLoading() {
  return (
    <div className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
      <Loader2Icon className="size-4 animate-spin" />
      Cargando tu biblioteca…
    </div>
  );
}
