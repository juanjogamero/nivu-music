import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type DocumentData,
  type Firestore,
} from "firebase/firestore";
import { invoke } from "@/lib/platform";
import {
  type SavedAlbum,
  type SavedArtist,
  type SavedPlaylist,
  type SavedPlaylistSong,
  type UserLibrary,
} from "@/firebase/library";
import type {
  LocalTrack,
  SyncStatus,
  UpsertLocalTrack,
} from "@/lib/library-local";

export const FIRESTORE_BATCH_LIMIT = 500;
export const DAILY_SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const SYNC_LOCK_LEASE_MS = 30 * 60 * 1000;

type LocalEntity = {
  entityType: "album" | "artist" | "playlist";
  id: string;
  payload: Record<string, unknown>;
  updatedAt: number;
  syncStatus: SyncStatus;
  needsSync: boolean;
  deletedAt: number | null;
};

type LocalPlaylistTrack = {
  playlistId: string;
  trackId: string;
  payload: SavedPlaylistSong;
  position: number;
  updatedAt: number;
  syncStatus: SyncStatus;
  needsSync: boolean;
  deletedAt: number | null;
};

type SyncTrackKey = {
  id: string;
  lastModified: number;
  syncStatus: SyncStatus;
};
type SyncEntityKey = {
  entityType: string;
  id: string;
  updatedAt: number;
  syncStatus: SyncStatus;
};
type SyncPlaylistTrackKey = {
  playlistId: string;
  trackId: string;
  updatedAt: number;
  syncStatus: SyncStatus;
};

type SyncRecord = {
  documentId: string;
  data: DocumentData;
  syncStatus: SyncStatus;
  trackKey?: SyncTrackKey;
  entityKey?: SyncEntityKey;
  playlistTrackKey?: SyncPlaylistTrackKey;
};

const emptyLibrary: UserLibrary = {
  savedsong: [],
  savedalbum: [],
  savedartist: [],
  savedplaylist: [],
};

export type SyncResult = {
  uploaded: number;
  conflicts: number;
};

function trackDocumentId(id: string): string {
  return id;
}

function entityDocumentId(type: string, id: string): string {
  return `${type}-${encodeURIComponent(id)}`;
}

function playlistTrackDocumentId(playlistId: string, trackId: string): string {
  return `playlist-track-${encodeURIComponent(JSON.stringify([playlistId, trackId]))}`;
}

function decodeEntityDocumentId(type: string, value: string): string {
  const prefix = `${type}-`;
  if (!value.startsWith(prefix)) {
    throw new Error(`Invalid Firestore ${type} id: ${value}`);
  }
  return decodeURIComponent(value.slice(prefix.length));
}

function asLocalTrack(track: LocalTrack): UpsertLocalTrack {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationMs: track.durationMs,
    thumbnailUrl: track.thumbnailUrl,
    isLiked: track.isLiked,
    playlistId: track.playlistId,
    lastPlayedAt: track.lastPlayedAt,
    localCachePath: track.localCachePath,
    updatedAt: track.updatedAt,
  };
}

function getUpdatedAt(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function getDeletedAt(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function entityId(
  type: "album" | "artist" | "playlist",
  data: Record<string, unknown>,
  docId: string,
): string {
  if (typeof data.entityId === "string") return data.entityId;
  return decodeEntityDocumentId(type, docId);
}

async function reportProgress(
  total: number,
  processed: number,
  status: "idle" | "syncing" | "synced" | "offline" | "error",
  message?: string,
): Promise<void> {
  await invoke("library_report_sync_progress", {
    total,
    processed,
    status,
    message: message ?? null,
  }).catch((error) => {
    console.error("Could not report library sync progress:", error);
  });
}

export async function readLocalLibrary(): Promise<UserLibrary> {
  const [tracks, entities, playlistTracks] = await Promise.all([
    invoke<{ items: LocalTrack[] }>("library_list", {
      limit: 100000,
      cursor: null,
      likedOnly: false,
    }),
    invoke<LocalEntity[]>("library_list_entities", { entityType: null }),
    invoke<LocalPlaylistTrack[]>("library_list_playlist_tracks", {
      playlistId: null,
    }),
  ]);
  const playlistSongs = new Map<string, SavedPlaylistSong[]>();
  for (const item of playlistTracks) {
    const songs = playlistSongs.get(item.playlistId) ?? [];
    songs.push({ ...item.payload, position: item.position });
    playlistSongs.set(item.playlistId, songs);
  }

  const albums: SavedAlbum[] = [];
  const artists: SavedArtist[] = [];
  const playlists: SavedPlaylist[] = [];
  for (const entity of entities) {
    if (entity.entityType === "album")
      albums.push(entity.payload as SavedAlbum);
    if (entity.entityType === "artist")
      artists.push(entity.payload as SavedArtist);
    if (entity.entityType === "playlist") {
      playlists.push({
        ...(entity.payload as Omit<SavedPlaylist, "songs">),
        songs: playlistSongs.get(entity.id) ?? [],
      });
    }
  }

  const savedSongs = tracks.items
    .filter((track) => track.isLiked)
    .map((track) => ({
      videoId: track.id,
      title: track.title,
      artistId: "",
      artistName: track.artist,
      thumbnailUrl: track.thumbnailUrl,
      albumId: null,
      albumName: track.album,
      duration: Math.round(track.durationMs / 1000),
      savedAt: track.updatedAt,
    }));

  return {
    ...emptyLibrary,
    savedsong: savedSongs,
    savedalbum: albums,
    savedartist: artists,
    savedplaylist: playlists,
  };
}

async function importModernLibrary(
  docs: Array<{ id: string; data: Record<string, unknown> }>,
): Promise<void> {
  const playlists = new Map<
    string,
    {
      payload: Omit<SavedPlaylist, "songs">;
      updatedAt: number;
      deletedAt: number | null;
      tracks: SavedPlaylistSong[];
    }
  >();
  const playlistTombstones: Array<{
    playlistId: string;
    trackId: string;
    deletedAt: number;
  }> = [];
  const trackTombstones: Array<{ id: string; updatedAt: number }> = [];

  for (const { id, data } of docs) {
    const type = typeof data.type === "string" ? data.type : "track";
    const updatedAt = getUpdatedAt(data.updatedAt);
    const deletedAt = getDeletedAt(data.deletedAt);

    if (type === "track") {
      const trackId = typeof data.trackId === "string" ? data.trackId : id;
      if (deletedAt) {
        trackTombstones.push({ id: trackId, updatedAt: deletedAt });
        continue;
      }
      if (typeof data.title !== "string" || typeof data.isLiked !== "boolean") {
        throw new Error(`Invalid Firestore library record: ${id}`);
      }
      const track: UpsertLocalTrack = {
        id: trackId,
        title: data.title,
        artist: typeof data.artist === "string" ? data.artist : "",
        album: typeof data.album === "string" ? data.album : null,
        durationMs: typeof data.durationMs === "number" ? data.durationMs : 0,
        thumbnailUrl:
          typeof data.thumbnailUrl === "string" ? data.thumbnailUrl : null,
        isLiked: data.isLiked,
        playlistId:
          typeof data.playlistId === "string" ? data.playlistId : null,
        lastPlayedAt:
          typeof data.lastPlayedAt === "number" ? data.lastPlayedAt : null,
        updatedAt,
      };
      await invoke("library_upsert_track_synced", { track });
      continue;
    }

    if (type === "album" || type === "artist") {
      const idValue = entityId(type, data, id);
      if (deletedAt) {
        await invoke("library_queue_entity_delete", {
          entityType: type,
          id: idValue,
          deletedAt,
        });
        continue;
      }
      const payload =
        typeof data.payload === "object" && data.payload !== null
          ? data.payload
          : Object.fromEntries(
              Object.entries(data).filter(
                ([key]) =>
                  !["type", "entityId", "updatedAt", "deletedAt"].includes(key),
              ),
            );
      await invoke("library_upsert_entity", {
        entityType: type,
        id: idValue,
        payload,
        updatedAt,
        synced: true,
      });
      continue;
    }

    if (type === "playlist") {
      const idValue = entityId("playlist", data, id);
      if (deletedAt) {
        await invoke("library_queue_entity_delete", {
          entityType: "playlist",
          id: idValue,
          deletedAt,
        });
        continue;
      }
      const payload =
        typeof data.payload === "object" && data.payload !== null
          ? (data.payload as Omit<SavedPlaylist, "songs">)
          : (Object.fromEntries(
              Object.entries(data).filter(
                ([key]) =>
                  !["type", "entityId", "updatedAt", "deletedAt"].includes(key),
              ),
            ) as Omit<SavedPlaylist, "songs">);
      playlists.set(idValue, {
        payload,
        updatedAt,
        deletedAt,
        tracks: [],
      });
      continue;
    }

    if (type === "playlistTrack") {
      const playlistId =
        typeof data.playlistId === "string" ? data.playlistId : "";
      const trackId = typeof data.trackId === "string" ? data.trackId : "";
      if (!playlistId || !trackId) {
        throw new Error(`Invalid Firestore playlist track record: ${id}`);
      }
      if (deletedAt) {
        playlistTombstones.push({ playlistId, trackId, deletedAt });
        continue;
      }
      const playlist = playlists.get(playlistId);
      const track = data.payload as SavedPlaylistSong | undefined;
      if (!track || typeof track.id !== "string") {
        throw new Error(`Invalid Firestore playlist track payload: ${id}`);
      }
      if (playlist) {
        playlist.tracks.push({
          ...track,
          position:
            typeof data.position === "number" ? data.position : track.position,
        });
      }
    }
  }

  for (const tombstone of trackTombstones) {
    await invoke("library_queue_track_delete", tombstone);
  }
  for (const [id, playlist] of playlists) {
    const songs = docs
      .filter(
        ({ data }) =>
          data.type === "playlistTrack" &&
          data.playlistId === id &&
          !getDeletedAt(data.deletedAt),
      )
      .map(({ data }) => ({
        ...(data.payload as SavedPlaylistSong),
        position:
          typeof data.position === "number"
            ? data.position
            : (data.payload as SavedPlaylistSong).position,
        updatedAt: getUpdatedAt(data.updatedAt),
      }));
    await invoke("library_upsert_playlist", {
      playlist: { ...playlist.payload, songs: undefined },
      tracks: songs,
      updatedAt: playlist.updatedAt,
      synced: true,
    });
  }
  for (const tombstone of playlistTombstones) {
    await invoke("library_queue_playlist_track_delete", tombstone);
  }
}

export async function hydrateLibraryFromFirestore(
  db: Firestore,
  uid: string,
): Promise<UserLibrary> {
  if (!uid)
    throw new Error("Se requiere una sesión para cargar la biblioteca.");
  const snapshot = await getDocs(collection(db, "users", uid, "library"));
  const modernDocs = snapshot.docs.map((document) => ({
    id: document.id,
    data: document.data(),
  }));
  await importModernLibrary(modernDocs);

  const localLibrary = await readLocalLibrary();
  return localLibrary;
}

async function commitWithRetry(commit: () => Promise<void>): Promise<void> {
  const retryableCodes = new Set([
    "aborted",
    "deadline-exceeded",
    "resource-exhausted",
    "unavailable",
  ]);
  for (let attempt = 0; ; attempt += 1) {
    try {
      await commit();
      return;
    } catch (error) {
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof error.code === "string"
          ? error.code
          : "";
      if (!retryableCodes.has(code) || attempt >= 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }
}

async function buildPendingRecords(): Promise<SyncRecord[]> {
  const [tracks, entities, playlistTracks] = await Promise.all([
    invoke<LocalTrack[]>("library_pending_tracks", { limit: 100000 }),
    invoke<LocalEntity[]>("library_pending_entities", { limit: 100000 }),
    invoke<LocalPlaylistTrack[]>("library_pending_playlist_tracks", {
      limit: 100000,
    }),
  ]);
  const records: SyncRecord[] = [];

  for (const track of tracks) {
    records.push({
      documentId: trackDocumentId(track.id),
      syncStatus: track.syncStatus,
      trackKey: {
        id: track.id,
        lastModified: track.lastModified,
        syncStatus: track.syncStatus,
      },
      data: {
        ...asLocalTrack(track),
        type: "track",
        trackId: track.id,
        updatedAt: track.lastModified || track.updatedAt,
        deletedAt: track.deletedAt,
      },
    });
  }
  for (const entity of entities) {
    records.push({
      documentId: entityDocumentId(entity.entityType, entity.id),
      syncStatus: entity.syncStatus,
      entityKey: {
        entityType: entity.entityType,
        id: entity.id,
        updatedAt: entity.updatedAt,
        syncStatus: entity.syncStatus,
      },
      data: {
        type: entity.entityType,
        entityId: entity.id,
        payload: entity.payload,
        updatedAt: entity.updatedAt,
        deletedAt: entity.deletedAt,
      },
    });
  }
  for (const track of playlistTracks) {
    records.push({
      documentId: playlistTrackDocumentId(track.playlistId, track.trackId),
      syncStatus: track.syncStatus,
      playlistTrackKey: {
        playlistId: track.playlistId,
        trackId: track.trackId,
        updatedAt: track.updatedAt,
        syncStatus: track.syncStatus,
      },
      data: {
        type: "playlistTrack",
        playlistId: track.playlistId,
        trackId: track.trackId,
        payload: track.payload,
        position: track.position,
        updatedAt: track.updatedAt,
        deletedAt: track.deletedAt,
      },
    });
  }
  return records;
}

export async function syncLibraryToFirestore(
  db: Firestore,
  uid: string,
  force = false,
): Promise<SyncResult> {
  if (!uid) throw new Error("Se requiere una sesión para sincronizar.");
  if (!navigator.onLine) {
    await reportProgress(0, 0, "offline");
    return { uploaded: 0, conflicts: 0 };
  }

  const now = Date.now();
  const lastSyncDate = await invoke<number>("library_get_last_sync", {
    userId: uid,
  });
  if (!force && now - lastSyncDate < DAILY_SYNC_INTERVAL_MS) {
    await reportProgress(0, 0, "idle");
    return { uploaded: 0, conflicts: 0 };
  }

  const token = crypto.randomUUID();
  const acquired = await invoke<boolean>("library_acquire_sync_lock", {
    userId: uid,
    token,
    now,
    leaseMs: SYNC_LOCK_LEASE_MS,
  });
  if (!acquired) {
    await reportProgress(0, 0, "idle");
    return { uploaded: 0, conflicts: 0 };
  }

  try {
    const checkedAt = Date.now();
    const latestSyncDate = await invoke<number>("library_get_last_sync", {
      userId: uid,
    });
    if (!force && checkedAt - latestSyncDate < DAILY_SYNC_INTERVAL_MS) {
      await reportProgress(0, 0, "idle");
      return { uploaded: 0, conflicts: 0 };
    }

    const records = await buildPendingRecords();
    await reportProgress(records.length, 0, "syncing");
    if (records.length === 0) {
      await invoke("library_set_last_sync", {
        userId: uid,
        lastSyncDate: checkedAt,
      });
      await reportProgress(0, 0, "synced");
      return { uploaded: 0, conflicts: 0 };
    }

    const libraryCollection = collection(db, "users", uid, "library");
    let uploaded = 0;
    for (
      let offset = 0;
      offset < records.length;
      offset += FIRESTORE_BATCH_LIMIT
    ) {
      const chunk = records.slice(offset, offset + FIRESTORE_BATCH_LIMIT);
      await commitWithRetry(async () => {
        const batch = writeBatch(db);
        for (const record of chunk) {
          const reference = doc(libraryCollection, record.documentId);
          if (
            record.syncStatus === "pending_create" ||
            record.syncStatus === "pending_update"
          ) {
            batch.set(
              reference,
              { ...record.data, updatedAt: serverTimestamp() },
              { merge: true },
            );
          } else if (record.syncStatus === "pending_delete") {
            batch.delete(reference);
          } else {
            throw new Error(
              `Unexpected library sync status: ${record.syncStatus}`,
            );
          }
        }
        await batch.commit();
      });

      const trackKeys = chunk.flatMap((record) =>
        record.trackKey ? [record.trackKey] : [],
      );
      const entityKeys = chunk.flatMap((record) =>
        record.entityKey ? [record.entityKey] : [],
      );
      const playlistTrackKeys = chunk.flatMap((record) =>
        record.playlistTrackKey ? [record.playlistTrackKey] : [],
      );
      await Promise.all([
        trackKeys.length > 0
          ? invoke("library_mark_synced", { tracks: trackKeys })
          : Promise.resolve(),
        entityKeys.length > 0
          ? invoke("library_mark_entities_synced", { entities: entityKeys })
          : Promise.resolve(),
        playlistTrackKeys.length > 0
          ? invoke("library_mark_playlist_tracks_synced", {
              tracks: playlistTrackKeys,
            })
          : Promise.resolve(),
      ]);
      uploaded += chunk.length;
      await reportProgress(records.length, uploaded, "syncing");
    }

    await invoke("library_set_last_sync", {
      userId: uid,
      lastSyncDate: Date.now(),
    });
    await reportProgress(records.length, records.length, "synced");
    return { uploaded, conflicts: 0 };
  } catch (error) {
    await reportProgress(0, 0, "error", String(error));
    throw error;
  } finally {
    await invoke("library_release_sync_lock", {
      userId: uid,
      token,
    });
  }
}
