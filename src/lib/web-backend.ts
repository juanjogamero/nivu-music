/**
 * Backend para la versión web / PWA (iPhone, Android y navegadores de
 * escritorio). Sustituye a los comandos Rust de Tauri que usa el resto de la
 * aplicación: la biblioteca local (favoritos, listas, álbumes y artistas
 * guardados) se guarda en IndexedDB y reproduce la misma máquina de estados de
 * sincronización que `src-tauri/src/library.rs`, de modo que la sincronización
 * con Firebase funciona sin cambios.
 *
 * Las funciones exclusivas del escritorio (Discord, Last.fm, caché en disco,
 * controles nativos) responden con valores vacíos.
 */
import { createStore, get, set } from "idb-keyval";
import { getActiveUid, onActiveUidChange } from "@/lib/active-user";
import { LEGACY_GUEST_UID, PROFILES, profileUid } from "@/lib/guest";

type Status = "pending_create" | "pending_update" | "pending_delete" | "synced";

interface TrackRow {
  id: string;
  title: string;
  artist: string;
  album: string | null;
  durationMs: number;
  thumbnailUrl: string | null;
  isLiked: boolean;
  playlistId: string | null;
  lastPlayedAt: number | null;
  localCachePath: string | null;
  syncStatus: Status;
  needsSync: boolean;
  lastModified: number;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
  remoteExists: boolean;
}

interface EntityRow {
  entityType: string;
  id: string;
  payload: Record<string, unknown>;
  syncStatus: Status;
  needsSync: boolean;
  remoteExists: boolean;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
  lastModified: number;
}

interface ItemRow {
  playlistId: string;
  trackId: string;
  payload: Record<string, unknown>;
  position: number;
  syncStatus: Status;
  needsSync: boolean;
  remoteExists: boolean;
  deletedAt: number | null;
  updatedAt: number;
  lastModified: number;
}

interface Db {
  tracks: Record<string, TrackRow>;
  entities: Record<string, EntityRow>;
  items: Record<string, ItemRow>;
  lastSync: Record<string, number>;
  locks: Record<string, { token: string; expiresAt: number }>;
}

type Args = Record<string, any>;

const store = createStore("nivu-music-web", "library");
const LEGACY_KEY = "db-v1";
const emptyDb = (): Db => ({
  tracks: {},
  entities: {},
  items: {},
  lastSync: {},
  locks: {},
});

// Cada usuario (cuenta o perfil) tiene su propia base: "db-v1:<uid>".
// La base única de versiones anteriores pasa al primer perfil.
const dbKeyFor = (uid: string) => `${LEGACY_KEY}:${uid || "sin-usuario"}`;
const isLegacyOwner = (uid: string) =>
  uid === LEGACY_GUEST_UID ||
  (PROFILES[0] !== undefined && uid === profileUid(PROFILES[0]));

let dbPromise: Promise<Db> | null = null;
let dbKey = dbKeyFor(getActiveUid());
let currentDb: Db | null = null;
// A qué usuario pertenece cada base cargada (un guardado tardío no debe cruzarse).
const owners = new WeakMap<Db, string>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

onActiveUidChange((uid) => {
  // Guarda lo pendiente del usuario anterior y empieza con el nuevo.
  if (saveTimer && currentDb) {
    clearTimeout(saveTimer);
    saveTimer = null;
    void set(dbKey, currentDb, store).catch(() => {});
  }
  dbKey = dbKeyFor(uid);
  dbPromise = null;
  currentDb = null;
});

function loadDb(): Promise<Db> {
  if (!dbPromise) {
    const key = dbKey;
    const uid = getActiveUid();
    dbPromise = get<Db>(key, store)
      .then(async (value) => {
        if (value === undefined && isLegacyOwner(uid)) {
          value = await get<Db>(LEGACY_KEY, store);
        }
        const db = { ...emptyDb(), ...(value ?? {}) };
        owners.set(db, key);
        if (key === dbKey) currentDb = db;
        return db;
      })
      .catch(() => {
        const db = emptyDb();
        owners.set(db, key);
        return db;
      });
  }
  return dbPromise;
}

const changeListeners = new Set<() => void>();
/** Avisa cuando la biblioteca cambia (para la copia de seguridad en la cuenta). */
export function onLibraryChange(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

function scheduleSave(db: Db) {
  for (const fn of changeListeners) fn();
  if (saveTimer) clearTimeout(saveTimer);
  const key = owners.get(db) ?? dbKey;
  if (key === dbKey) currentDb = db;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void set(key, db, store).catch(() => {});
  }, 150);
}

const now = () => Date.now();
const itemKey = (playlistId: string, trackId: string) =>
  `${playlistId}\u0000${trackId}`;
const entityKey = (type: string, id: string) => `${type}\u0000${id}`;

const publicTrack = ({ remoteExists: _r, ...rest }: TrackRow) => rest;
const publicEntity = (e: EntityRow) => ({
  entityType: e.entityType,
  id: e.id,
  payload: e.payload,
  updatedAt: e.updatedAt,
  syncStatus: e.syncStatus,
  needsSync: e.needsSync,
  deletedAt: e.deletedAt,
});
const publicItem = (i: ItemRow) => ({
  playlistId: i.playlistId,
  trackId: i.trackId,
  payload: i.payload,
  position: i.position,
  updatedAt: i.updatedAt,
  syncStatus: i.syncStatus,
  needsSync: i.needsSync,
  deletedAt: i.deletedAt,
});

function validateEntity(type: string, id: string) {
  if (!["album", "artist", "playlist"].includes(type)) {
    throw new Error(`unsupported library entity type: ${type}`);
  }
  if (!id) throw new Error("library entity id is required");
}

function newTrackRow(t: Args, ts: number): TrackRow {
  return {
    id: t.id,
    title: t.title ?? "",
    artist: t.artist ?? "",
    album: t.album ?? null,
    durationMs: t.durationMs ?? 0,
    thumbnailUrl: t.thumbnailUrl ?? null,
    isLiked: !!t.isLiked,
    playlistId: t.playlistId ?? null,
    lastPlayedAt: t.lastPlayedAt ?? null,
    localCachePath: t.localCachePath ?? null,
    syncStatus: "synced",
    needsSync: false,
    lastModified: ts,
    deletedAt: null,
    createdAt: ts,
    updatedAt: ts,
    remoteExists: false,
  };
}

function applyTrackFields(row: TrackRow, t: Args) {
  row.title = t.title ?? row.title;
  row.artist = t.artist ?? row.artist;
  row.album = t.album ?? null;
  row.durationMs = t.durationMs ?? row.durationMs;
  row.thumbnailUrl = t.thumbnailUrl ?? null;
  row.playlistId = t.playlistId ?? null;
  if (t.localCachePath) row.localCachePath = t.localCachePath;
}

const handlers: Record<string, (db: Db, a: Args) => unknown> = {
  library_upsert_track(db, { track }) {
    const ts = now();
    const row = db.tracks[track.id] ?? newTrackRow(track, ts);
    applyTrackFields(row, track);
    row.isLiked = !!track.isLiked;
    row.updatedAt = row.lastModified = track.updatedAt ?? ts;
    if (row.isLiked) {
      row.deletedAt = null;
      row.syncStatus = row.remoteExists ? "pending_update" : "pending_create";
      row.needsSync = true;
    }
    db.tracks[row.id] = row;
    return publicTrack(row);
  },

  library_upsert_track_synced(db, { track }) {
    const ts = now();
    const row = db.tracks[track.id] ?? newTrackRow(track, ts);
    applyTrackFields(row, track);
    row.isLiked = !!track.isLiked;
    row.updatedAt = row.lastModified = track.updatedAt ?? ts;
    row.syncStatus = "synced";
    row.needsSync = false;
    row.remoteExists = true;
    row.deletedAt = null;
    db.tracks[row.id] = row;
    return publicTrack(row);
  },

  library_toggle_liked(db, { track }) {
    const ts = now();
    const row = db.tracks[track.id] ?? newTrackRow(track, ts);
    const liked = !!track.isLiked;
    applyTrackFields(row, track);
    row.isLiked = liked;
    if (liked) {
      row.syncStatus = row.remoteExists ? "pending_update" : "pending_create";
      row.needsSync = true;
      row.deletedAt = null;
    } else if (row.remoteExists) {
      row.syncStatus = "pending_delete";
      row.needsSync = true;
      row.deletedAt = ts;
    } else {
      row.syncStatus = "synced";
      row.needsSync = false;
      row.deletedAt = ts;
    }
    row.updatedAt = row.lastModified = ts;
    db.tracks[row.id] = row;
    return publicTrack(row);
  },

  library_queue_track_delete(db, { id, updatedAt }) {
    if (!id || !(updatedAt > 0)) {
      throw new Error("valid track id and deletion timestamp are required");
    }
    const row = db.tracks[id];
    if (!row) {
      db.tracks[id] = {
        ...newTrackRow({ id }, updatedAt),
        syncStatus: "pending_delete",
        needsSync: true,
        remoteExists: true,
        deletedAt: updatedAt,
      };
    } else if (row.syncStatus === "synced") {
      Object.assign(row, {
        deletedAt: updatedAt,
        syncStatus: "pending_delete",
        updatedAt,
        lastModified: updatedAt,
        needsSync: true,
        remoteExists: true,
        isLiked: false,
      });
    }
    return null;
  },

  library_record_playback(db, { track }) {
    const ts = now();
    const row = db.tracks[track.id] ?? newTrackRow(track, ts);
    applyTrackFields(row, track);
    row.lastPlayedAt = ts;
    // El historial no marca la pista como pendiente de sincronizar.
    db.tracks[row.id] = row;
    return null;
  },

  library_list(db, { limit, cursor, likedOnly }) {
    let items = Object.values(db.tracks).filter(
      (t) => t.deletedAt === null && (!likedOnly || t.isLiked),
    );
    if (cursor != null) items = items.filter((t) => t.updatedAt < cursor);
    items.sort((a, b) => b.updatedAt - a.updatedAt);
    items = items.slice(0, limit);
    return {
      items: items.map(publicTrack),
      nextCursor: items.length ? items[items.length - 1].updatedAt : null,
    };
  },

  library_pending_tracks(db, { limit }) {
    return Object.values(db.tracks)
      .filter(
        (t) => t.syncStatus !== "synced" && (t.isLiked || t.deletedAt !== null),
      )
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .slice(0, limit)
      .map(publicTrack);
  },

  library_mark_synced(db, { tracks }) {
    for (const key of tracks as Args[]) {
      const row = db.tracks[key.id];
      if (!row) continue;
      const matches =
        row.lastModified === key.lastModified &&
        row.syncStatus === key.syncStatus;
      if (key.syncStatus === "pending_delete") {
        if (matches) {
          Object.assign(row, {
            syncStatus: "synced",
            needsSync: false,
            remoteExists: false,
            isLiked: false,
            deletedAt: null,
          });
        } else {
          row.remoteExists = false;
          row.syncStatus = row.isLiked ? "pending_create" : "synced";
          row.needsSync = row.isLiked;
          row.deletedAt = null;
        }
      } else if (matches) {
        Object.assign(row, {
          syncStatus: "synced",
          needsSync: false,
          remoteExists: true,
        });
      } else {
        row.remoteExists = true;
        row.syncStatus =
          row.deletedAt !== null ? "pending_delete" : "pending_update";
        row.needsSync = true;
      }
    }
    return null;
  },

  library_mark_conflict() {
    return null;
  },

  library_delete_track(db, { id }) {
    delete db.tracks[id];
    return null;
  },

  library_report_sync_progress() {
    return null;
  },

  library_upsert_entity(db, { entityType, id, payload, updatedAt, synced }) {
    validateEntity(entityType, id);
    const ts = now();
    const key = entityKey(entityType, id);
    const prev = db.entities[key];
    if (synced) {
      db.entities[key] = {
        entityType,
        id,
        payload,
        syncStatus: "synced",
        needsSync: false,
        remoteExists: true,
        deletedAt: null,
        createdAt: prev?.createdAt ?? ts,
        updatedAt: updatedAt ?? ts,
        lastModified: updatedAt ?? ts,
      };
      return null;
    }
    db.entities[key] = {
      entityType,
      id,
      payload,
      syncStatus: prev?.remoteExists ? "pending_update" : "pending_create",
      needsSync: true,
      remoteExists: prev?.remoteExists ?? false,
      deletedAt: null,
      createdAt: prev?.createdAt ?? ts,
      updatedAt: updatedAt ?? ts,
      lastModified: updatedAt ?? ts,
    };
    return null;
  },

  library_upsert_playlist(db, args) {
    // Los llamadores pasan los argumentos «planos» ({ playlist: meta, tracks,
    // updatedAt, synced }); se admite también la forma anidada antigua.
    const nested = (args.playlist as Args | undefined)?.playlist as
      Args | undefined;
    const playlist: Args = nested
      ? (args.playlist as Args)
      : {
          playlist: args.playlist,
          tracks: args.tracks ?? [],
          updatedAt: args.updatedAt,
          synced: args.synced,
        };
    const meta = { ...(playlist.playlist as Args) };
    const id = meta.id as string | undefined;
    if (!id) throw new Error("playlist id is required");
    validateEntity("playlist", id);
    delete meta.songs;
    const ts = now();
    const updated = playlist.updatedAt ?? ts;
    const synced = !!playlist.synced;
    const key = entityKey("playlist", id);
    const prev = db.entities[key];
    if (!synced || !prev || prev.syncStatus === "synced") {
      db.entities[key] = {
        entityType: "playlist",
        id,
        payload: meta,
        syncStatus: synced
          ? "synced"
          : prev?.remoteExists
            ? "pending_update"
            : "pending_create",
        needsSync: !synced,
        remoteExists: synced ? true : (prev?.remoteExists ?? false),
        deletedAt: null,
        createdAt: prev?.createdAt ?? ts,
        updatedAt: updated,
        lastModified: updated,
      };
    }
    const keep = new Set<string>();
    ((playlist.tracks ?? []) as Args[]).forEach((track, index) => {
      const trackId = track?.id as string | undefined;
      if (!trackId || trackId.length > 64) {
        throw new Error(`invalid playlist track id: ${trackId}`);
      }
      keep.add(trackId);
      const k = itemKey(id, trackId);
      const old = db.items[k];
      if (synced && old && old.syncStatus !== "synced") return;
      db.items[k] = {
        playlistId: id,
        trackId,
        payload: track,
        position: typeof track.position === "number" ? track.position : index,
        syncStatus: synced
          ? "synced"
          : old?.remoteExists
            ? "pending_update"
            : "pending_create",
        needsSync: !synced,
        remoteExists: synced ? true : (old?.remoteExists ?? false),
        deletedAt: null,
        updatedAt: updated,
        lastModified: updated,
      };
    });
    if (!synced) {
      for (const item of Object.values(db.items)) {
        if (
          item.playlistId === id &&
          item.deletedAt === null &&
          !keep.has(item.trackId)
        ) {
          item.deletedAt = item.updatedAt = item.lastModified = ts;
          item.needsSync = item.remoteExists;
          item.syncStatus = item.remoteExists ? "pending_delete" : "synced";
        }
      }
    }
    return null;
  },

  library_list_entities(db, { entityType }) {
    if (entityType) validateEntity(entityType, "x");
    return Object.values(db.entities)
      .filter(
        (e) =>
          e.deletedAt === null && (!entityType || e.entityType === entityType),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(publicEntity);
  },

  library_list_playlist_tracks(db, { playlistId }) {
    return Object.values(db.items)
      .filter(
        (i) =>
          i.deletedAt === null && (!playlistId || i.playlistId === playlistId),
      )
      .sort(
        (a, b) =>
          a.playlistId.localeCompare(b.playlistId) || a.position - b.position,
      )
      .map(publicItem);
  },

  library_pending_entities(db, { limit }) {
    return Object.values(db.entities)
      .filter((e) => e.syncStatus !== "synced")
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .slice(0, limit)
      .map(publicEntity);
  },

  library_pending_playlist_tracks(db, { limit }) {
    return Object.values(db.items)
      .filter((i) => i.syncStatus !== "synced")
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .slice(0, limit)
      .map(publicItem);
  },

  library_mark_entities_synced(db, { entities }) {
    for (const key of entities as Args[]) {
      validateEntity(key.entityType, key.id);
      const row = db.entities[entityKey(key.entityType, key.id)];
      if (!row) continue;
      const matches =
        row.lastModified === key.updatedAt && row.syncStatus === key.syncStatus;
      if (matches) {
        row.syncStatus = "synced";
        row.needsSync = false;
        row.remoteExists = key.syncStatus !== "pending_delete";
      } else if (key.syncStatus === "pending_delete") {
        row.remoteExists = false;
      } else {
        row.remoteExists = true;
        row.syncStatus =
          row.deletedAt !== null ? "pending_delete" : "pending_update";
        row.needsSync = true;
      }
    }
    return null;
  },

  library_mark_playlist_tracks_synced(db, { tracks }) {
    for (const key of tracks as Args[]) {
      const row = db.items[itemKey(key.playlistId, key.trackId)];
      if (!row) continue;
      const matches =
        row.lastModified === key.updatedAt && row.syncStatus === key.syncStatus;
      if (matches) {
        row.syncStatus = "synced";
        row.needsSync = false;
        row.remoteExists = key.syncStatus !== "pending_delete";
      } else if (key.syncStatus === "pending_delete") {
        row.remoteExists = false;
      } else {
        row.remoteExists = true;
        row.syncStatus =
          row.deletedAt !== null ? "pending_delete" : "pending_update";
        row.needsSync = true;
      }
    }
    return null;
  },

  library_delete_entity(db, { entityType, id }) {
    validateEntity(entityType, id);
    const row = db.entities[entityKey(entityType, id)];
    if (!row) throw new Error(`library entity not found: ${entityType}/${id}`);
    const ts = now();
    row.deletedAt = row.updatedAt = row.lastModified = ts;
    row.needsSync = row.remoteExists;
    row.syncStatus = row.remoteExists ? "pending_delete" : "synced";
    if (entityType === "playlist") softDeleteItems(db, id, ts);
    return null;
  },

  library_queue_entity_delete(db, { entityType, id, deletedAt }) {
    validateEntity(entityType, id);
    if (!(deletedAt > 0))
      throw new Error("a valid deletion timestamp is required");
    const key = entityKey(entityType, id);
    const row = db.entities[key];
    if (!row) {
      db.entities[key] = {
        entityType,
        id,
        payload: {},
        syncStatus: "pending_delete",
        needsSync: true,
        remoteExists: true,
        deletedAt,
        createdAt: deletedAt,
        updatedAt: deletedAt,
        lastModified: deletedAt,
      };
    } else if (row.syncStatus === "synced") {
      Object.assign(row, {
        syncStatus: "pending_delete",
        needsSync: true,
        remoteExists: true,
        deletedAt,
        updatedAt: deletedAt,
        lastModified: deletedAt,
      });
    }
    if (entityType === "playlist") softDeleteItems(db, id, deletedAt);
    return null;
  },

  library_queue_playlist_track_delete(db, { playlistId, trackId, deletedAt }) {
    if (!playlistId || !trackId || !(deletedAt > 0)) {
      throw new Error(
        "valid playlist id, track id, and deletion timestamp are required",
      );
    }
    const k = itemKey(playlistId, trackId);
    const row = db.items[k];
    if (!row) {
      db.items[k] = {
        playlistId,
        trackId,
        payload: {},
        position: 0,
        syncStatus: "pending_delete",
        needsSync: true,
        remoteExists: true,
        deletedAt,
        updatedAt: deletedAt,
        lastModified: deletedAt,
      };
    } else if (row.syncStatus === "synced") {
      Object.assign(row, {
        syncStatus: "pending_delete",
        needsSync: true,
        remoteExists: true,
        deletedAt,
        updatedAt: deletedAt,
        lastModified: deletedAt,
      });
    }
    return null;
  },

  library_get_last_sync(db, { userId }) {
    if (!userId) throw new Error("user id is required");
    return db.lastSync[userId] ?? 0;
  },

  library_set_last_sync(db, { userId, lastSyncDate }) {
    if (!userId || !(lastSyncDate > 0)) {
      throw new Error("valid user id and sync date are required");
    }
    db.lastSync[userId] = lastSyncDate;
    return null;
  },

  library_acquire_sync_lock(db, { userId, token, now: at, leaseMs }) {
    if (!userId || !token || !(leaseMs > 0)) {
      throw new Error("valid user id, token, and lease are required");
    }
    const lock = db.locks[userId];
    if (lock && lock.expiresAt > at) return false;
    db.locks[userId] = { token, expiresAt: at + leaseMs };
    return true;
  },

  library_release_sync_lock(db, { userId, token }) {
    if (db.locks[userId]?.token === token) delete db.locks[userId];
    return null;
  },
};

function softDeleteItems(db: Db, playlistId: string, ts: number) {
  for (const item of Object.values(db.items)) {
    if (item.playlistId === playlistId && item.deletedAt === null) {
      item.deletedAt = item.updatedAt = item.lastModified = ts;
      item.needsSync = item.remoteExists;
      item.syncStatus = item.remoteExists ? "pending_delete" : "synced";
    }
  }
}

/** Valores por defecto para comandos que solo existen en el escritorio. */
const desktopOnly: Record<string, unknown> = {
  lastfm_is_configured: false,
  autostart_is_enabled: false,
  list_cache: [],
  cover_cache_stats: { count: 0, bytes: 0 },
  get_cache_dir: "",
};

export async function webInvoke<T>(
  command: string,
  args: Args = {},
): Promise<T> {
  const handler = handlers[command];
  if (handler) {
    const db = await loadDb();
    const result = handler(db, args);
    scheduleSave(db);
    return structuredClone(result) as T;
  }
  return (desktopOnly[command] ?? null) as T;
}

/* ------------------------------------------------------------------ */
/* Copia de seguridad / sincronización de la cuenta                    */

export type SyncSnapshot = {
  tracks: Record<string, unknown>;
  entities: Record<string, unknown>;
  items: Record<string, unknown>;
};

/** La biblioteca del usuario activo, sin datos propios de este dispositivo. */
export async function exportSyncSnapshot(): Promise<SyncSnapshot> {
  const db = await loadDb();
  const tracks: Record<string, unknown> = {};
  for (const [k, t] of Object.entries(db.tracks)) {
    tracks[k] = { ...t, localCachePath: null };
  }
  return structuredClone({
    tracks,
    entities: db.entities,
    items: db.items,
  }) as SyncSnapshot;
}

type Lm = { lastModified: number };

function mergeRecords<T extends Lm>(
  local: Record<string, T>,
  remote: Record<string, unknown> | undefined,
  normalize: (row: T) => T,
): boolean {
  let changed = false;
  for (const [k, r] of Object.entries(remote ?? {})) {
    const row = r as T;
    if (!row || typeof row.lastModified !== "number") continue;
    const cur = local[k];
    if (!cur || row.lastModified > cur.lastModified) {
      local[k] = normalize(structuredClone(row));
      changed = true;
    }
  }
  return changed;
}

const asSynced = <T extends object>(row: T): T => ({
  ...row,
  syncStatus: "synced",
  needsSync: false,
  remoteExists: false,
});

/** Fusiona una biblioteca recibida: gana lo modificado más tarde. Devuelve si cambió algo. */
export async function mergeSyncSnapshot(
  snap: Partial<SyncSnapshot>,
  into?: Db,
): Promise<boolean> {
  const db = into ?? (await loadDb());
  const a = mergeRecords(db.tracks, snap.tracks, asSynced);
  const b = mergeRecords(db.entities, snap.entities, asSynced);
  const c = mergeRecords(db.items, snap.items, asSynced);
  if ((a || b || c) && !into) scheduleSave(db);
  return a || b || c;
}

/** Trae a la biblioteca activa lo que hubiera guardado en un perfil local de este dispositivo. */
export async function importLocalProfile(fromUid: string): Promise<number> {
  const raw = await get<Db>(dbKeyFor(fromUid), store).catch(() => undefined);
  const legacy = isLegacyOwner(fromUid)
    ? await get<Db>(LEGACY_KEY, store).catch(() => undefined)
    : undefined;
  const src = raw ?? legacy;
  if (!src) return 0;
  const db = await loadDb();
  await mergeSyncSnapshot(
    { tracks: src.tracks, entities: src.entities, items: src.items },
    db,
  );
  scheduleSave(db);
  return Object.keys(src.tracks ?? {}).length;
}

/** Cuántas canciones tiene guardadas un perfil local (para ofrecer importarlas). */
export async function localProfileSize(fromUid: string): Promise<number> {
  const raw = await get<Db>(dbKeyFor(fromUid), store).catch(() => undefined);
  const legacy = isLegacyOwner(fromUid)
    ? await get<Db>(LEGACY_KEY, store).catch(() => undefined)
    : undefined;
  const src = raw ?? legacy;
  return src ? Object.keys(src.tracks ?? {}).length : 0;
}
