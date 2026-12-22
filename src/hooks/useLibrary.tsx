import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "@/hooks/useAuth";
import {
  type NewSavedAlbum,
  type NewSavedArtist,
  type NewSavedPlaylist,
  type NewSavedSong,
  type SavedPlaylist,
  type SavedPlaylistSong,
  type UserLibrary,
} from "@/firebase/library";
import { invoke } from "@/lib/platform";
import { db } from "@/firebase/config";
import { isGuestUid } from "@/lib/guest";
import {
  hydrateLibraryFromFirestore,
  readLocalLibrary,
  syncLibraryToFirestore,
} from "@/lib/library-sync";

const emptyLibrary: UserLibrary = {
  savedsong: [],
  savedalbum: [],
  savedartist: [],
  savedplaylist: [],
};

function useLibraryState() {
  const { user, loading: authLoading } = useAuth();
  const [library, setLibrary] = useState<UserLibrary>(emptyLibrary);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const libraryRef = useRef(library);
  // La sincronización de la cuenta avisa cuando trae cambios de otro dispositivo.
  const [reloadNonce, setReloadNonce] = useState(0);
  useEffect(() => {
    const on = () => setReloadNonce((n) => n + 1);
    window.addEventListener("nivu-library-reload", on);
    return () => window.removeEventListener("nivu-library-reload", on);
  }, []);

  useEffect(() => {
    if (!user) {
      libraryRef.current = emptyLibrary;
      setLibrary(emptyLibrary);
      setLoading(authLoading);
      setError(null);
      return;
    }
    let stopped = false;
    setLoading(true);
    setError(null);

    const loadLibrary = async () => {
      try {
        if (isGuestUid(user.uid)) {
          // Invitado: solo biblioteca local, sin Firestore.
          const localLibrary = await readLocalLibrary();
          if (stopped) return;
          libraryRef.current = localLibrary;
          setLibrary(localLibrary);
          return;
        }
        const nextLibrary = await hydrateLibraryFromFirestore(db, user.uid);
        if (stopped) return;
        libraryRef.current = nextLibrary;
        setLibrary(nextLibrary);
        void syncLibraryToFirestore(db, user.uid).catch((syncError) => {
          console.error("ARMORY library sync failed:", syncError);
        });
      } catch (loadError) {
        if (stopped) return;
        const error =
          loadError instanceof Error
            ? loadError
            : new Error(String(loadError));
        setError(error);
        console.error("Could not load ARMORY library from Firebase:", error);
        try {
          const localLibrary = await readLocalLibrary();
          if (stopped) return;
          libraryRef.current = localLibrary;
          setLibrary(localLibrary);
        } catch (localError) {
          console.error("Could not load local ARMORY library:", localError);
        }
      } finally {
        if (!stopped) setLoading(false);
      }
    };

    void loadLibrary();
    return () => {
      stopped = true;
    };
  }, [user, authLoading, reloadNonce]);

  const applyOptimistically = useCallback(
    async <T,>(
      optimistic: (current: UserLibrary) => UserLibrary,
      operation: () => Promise<T>,
    ): Promise<T> => {
      const previous = libraryRef.current;
      const next = optimistic(previous);
      libraryRef.current = next;
      setLibrary(next);
      try {
        return await operation();
      } catch (operationError) {
        libraryRef.current = previous;
        setLibrary(previous);
        throw operationError;
      }
    },
    [],
  );

  const toggleSong = useCallback(
    (song: NewSavedSong) => {
      const exists = libraryRef.current.savedsong.some(
        (item) => item.videoId === song.videoId,
      );
      return applyOptimistically(
        (current) => {
          const currentlyExists = current.savedsong.some(
            (item) => item.videoId === song.videoId,
          );
          return {
            ...current,
            savedsong: currentlyExists
              ? current.savedsong.filter(
                  (item) => item.videoId !== song.videoId,
                )
              : [...current.savedsong, { ...song, savedAt: Date.now() }],
          };
        },
        () => {
          if (!user) throw new Error("Inicia sesión para guardar canciones.");
          return invoke("library_toggle_liked", {
            track: {
              id: song.videoId,
              title: song.title,
              artist: song.artistName,
              album: song.albumName ?? null,
              durationMs: Math.round(song.duration * 1000),
              thumbnailUrl: song.thumbnailUrl,
              isLiked: !exists,
              playlistId: null,
              lastPlayedAt: null,
              localCachePath: null,
              updatedAt: Date.now(),
            },
          });
        },
      );
    },
    [applyOptimistically, user],
  );

  const toggleAlbum = useCallback(
    (album: NewSavedAlbum) => {
      const exists = libraryRef.current.savedalbum.some(
        (item) => item.id === album.id,
      );
      return applyOptimistically(
        (current) => {
          const currentlyExists = current.savedalbum.some(
            (item) => item.id === album.id,
          );
          return {
            ...current,
            savedalbum: currentlyExists
              ? current.savedalbum.filter((item) => item.id !== album.id)
              : [...current.savedalbum, { ...album, savedAt: Date.now() }],
          };
        },
        () => {
          if (!user) throw new Error("Inicia sesión para guardar álbumes.");
          if (exists) {
            return invoke("library_delete_entity", {
              entityType: "album",
              id: album.id,
            });
          }
          const savedAlbum = { ...album, savedAt: Date.now() };
          return invoke("library_upsert_entity", {
            entityType: "album",
            id: album.id,
            payload: savedAlbum,
            updatedAt: savedAlbum.savedAt,
            synced: false,
          });
        },
      );
    },
    [applyOptimistically, user],
  );

  const toggleArtist = useCallback(
    (artist: NewSavedArtist) => {
      const exists = libraryRef.current.savedartist.some(
        (item) => item.id === artist.id,
      );
      return applyOptimistically(
        (current) => {
          const currentlyExists = current.savedartist.some(
            (item) => item.id === artist.id,
          );
          return {
            ...current,
            savedartist: currentlyExists
              ? current.savedartist.filter((item) => item.id !== artist.id)
              : [...current.savedartist, { ...artist, savedAt: Date.now() }],
          };
        },
        () => {
          if (!user) throw new Error("Inicia sesión para guardar artistas.");
          if (exists) {
            return invoke("library_delete_entity", {
              entityType: "artist",
              id: artist.id,
            });
          }
          const savedArtist = { ...artist, savedAt: Date.now() };
          return invoke("library_upsert_entity", {
            entityType: "artist",
            id: artist.id,
            payload: savedArtist,
            updatedAt: savedArtist.savedAt,
            synced: false,
          });
        },
      );
    },
    [applyOptimistically, user],
  );

  const persistPlaylist = useCallback(
    (playlist: SavedPlaylist) => {
      if (!user) throw new Error("Inicia sesión para gestionar tus listas.");
      return invoke("library_upsert_playlist", {
        playlist: { ...playlist, songs: undefined },
        tracks: playlist.songs,
        updatedAt: Date.now(),
        synced: false,
      });
    },
    [user],
  );

  const createSavedPlaylist = useCallback(
    (playlist: NewSavedPlaylist) => {
      const savedPlaylist: SavedPlaylist = {
        ...playlist,
        songs: playlist.songs ?? [],
      };
      return applyOptimistically(
        (current) => ({
          ...current,
          savedplaylist: [...current.savedplaylist, savedPlaylist],
        }),
        () => persistPlaylist(savedPlaylist),
      );
    },
    [applyOptimistically, persistPlaylist],
  );
  const deleteSavedPlaylist = useCallback(
    (playlistId: string) => {
      if (!user)
        return Promise.reject(
          new Error("Inicia sesión para gestionar tus listas."),
        );
      return applyOptimistically(
        (current) => ({
          ...current,
          savedplaylist: current.savedplaylist.filter(
            (playlist) => playlist.id !== playlistId,
          ),
        }),
        () =>
          invoke("library_delete_entity", {
            entityType: "playlist",
            id: playlistId,
          }),
      );
    },
    [applyOptimistically, user],
  );
  const addPlaylistSongs = useCallback(
    (
      playlistId: string,
      songs: (Omit<SavedPlaylistSong, "position"> & { position?: number })[],
    ) => {
      const playlist = libraryRef.current.savedplaylist.find(
        (item) => item.id === playlistId,
      );
      if (!playlist) return Promise.reject(new Error(`No se encontró la lista «${playlistId}».`));
      let nextPosition = playlist.songs.reduce(
        (maximum, existing) => Math.max(maximum, existing.position + 1),
        0,
      );
      const additions = songs.map((song) => {
        const position = song.position ?? nextPosition;
        nextPosition = Math.max(nextPosition, position + 1);
        return { ...song, position };
      });
      const updatedPlaylist = {
        ...playlist,
        songs: [...playlist.songs, ...additions],
      };
      return applyOptimistically(
        (current) => ({
          ...current,
          savedplaylist: current.savedplaylist.map((item) =>
            item.id === playlistId ? updatedPlaylist : item,
          ),
        }),
        () => persistPlaylist(updatedPlaylist),
      );
    },
    [applyOptimistically, persistPlaylist],
  );
  const addPlaylistSong = useCallback(
    (
      playlistId: string,
      song: Omit<SavedPlaylistSong, "position"> & { position?: number },
    ) => addPlaylistSongs(playlistId, [song]),
    [addPlaylistSongs],
  );
  const removePlaylistSong = useCallback(
    (playlistId: string, songId: string) => {
      const playlist = libraryRef.current.savedplaylist.find(
        (item) => item.id === playlistId,
      );
      if (!playlist) return Promise.reject(new Error(`No se encontró la lista «${playlistId}».`));
      const updatedPlaylist = {
        ...playlist,
        songs: playlist.songs.filter((song) => song.id !== songId),
      };
      return applyOptimistically(
        (current) => ({
          ...current,
          savedplaylist: current.savedplaylist.map((item) =>
            item.id === playlistId ? updatedPlaylist : item,
          ),
        }),
        () => persistPlaylist(updatedPlaylist),
      );
    },
    [applyOptimistically, persistPlaylist],
  );

  return {
    songs: library.savedsong,
    albums: library.savedalbum,
    artists: library.savedartist,
    playlists: library.savedplaylist,
    loading: authLoading || loading,
    error,
    toggleSong,
    toggleAlbum,
    toggleArtist,
    createPlaylist: createSavedPlaylist,
    deletePlaylist: deleteSavedPlaylist,
    addSongToPlaylist: addPlaylistSong,
    addSongsToPlaylist: addPlaylistSongs,
    removeSongFromPlaylist: removePlaylistSong,
  };
}

type LibraryContextValue = ReturnType<typeof useLibraryState>;
const LibraryContext = createContext<LibraryContextValue | null>(null);

export function FirebaseLibraryProvider({ children }: { children: ReactNode }) {
  const library = useLibraryState();
  return (
    <LibraryContext.Provider value={library}>
      {children}
    </LibraryContext.Provider>
  );
}

export function useLibrary(): LibraryContextValue {
  const library = useContext(LibraryContext);
  if (!library) {
    throw new Error("useLibrary must be used inside FirebaseLibraryProvider.");
  }
  return library;
}
