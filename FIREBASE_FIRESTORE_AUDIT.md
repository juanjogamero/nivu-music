# Informe de implementación Firebase/Firestore — ARMORY Tauri

Actualizado tras el refactor delta-sync. Describe el código del workspace; no demuestra que las reglas estén desplegadas ni sustituye una prueba con una cuenta Firebase real.

## 1. CONFIGURACIÓN E INICIALIZACIÓN

`src/firebase/config.ts` inicializa Firebase Web SDK dentro del frontend Tauri/WebView mediante `getApps()` / `initializeApp()`, y exporta `auth` y `db`. La configuración está en el código, no se carga desde variables de entorno. La API key de Firebase Web es visible en el bundle y no es una credencial Admin; debe tener restricciones de API/dominio.

Servicios usados: Firebase Authentication y Cloud Firestore. `databaseURL` y `storageBucket` son valores del objeto de configuración, pero no se encontraron llamadas cliente a Realtime Database ni Storage. No se suben archivos de audio.

Autenticación: email/password, registro, `updateProfile`, envío de email de verificación, `onAuthStateChanged`, `auth.currentUser` y cierre de sesión. No se configura `setPersistence()` explícitamente ni se impide el uso cuando `emailVerified` es falso. Código completo en §8.

## 2. ESTRUCTURA DE LA BASE DE DATOS (Firestore)

La aplicación lee y escribe su biblioteca exclusivamente en `users/{uid}/library`. Las canciones usan el `songId` (YouTube Video ID) como ID del documento. Los documentos se crean de forma implícita al escribirse.

```text
/users/{uid}/library (colección única de biblioteca)
  /{songId}                         track
  /album-{encodeURIComponent(id)}   álbum
  /artist-{encodeURIComponent(id)}  artista
  /playlist-{encodeURIComponent(id)} playlist
  /playlist-track-{encoded pair}    asociación playlist/canción

/sessions/{sessionId} (solo aparece en firestore.rules; no se encontró uso cliente)
  /members/{memberUid}
  /state/{document=**}
```

**Track activo**: `id`, `trackId`, `title`, `artist`, `album`, `durationMs`, `thumbnailUrl`, `isLiked`, `playlistId`, `lastPlayedAt`, `localCachePath`, `type: "track"`, `updatedAt`, `deletedAt`. `updatedAt` se escribe con Firestore `serverTimestamp()`; al leerlo se convierte de `Timestamp` a milisegundos para SQLite. `deletedAt` puede existir en documentos antiguos que se migran a borrado físico.

```json
{
  "id": "YOUTUBE_VIDEO_ID",
  "trackId": "YOUTUBE_VIDEO_ID",
  "title": "Título",
  "artist": "Artista",
  "album": null,
  "durationMs": 213000,
  "thumbnailUrl": null,
  "isLiked": true,
  "playlistId": null,
  "lastPlayedAt": null,
  "localCachePath": null,
  "type": "track",
  "updatedAt": "Firestore server timestamp"
}
```

Álbum, artista y playlist se guardan como `{type, entityId, payload, updatedAt}`; cada canción de playlist como `{type:"playlistTrack", playlistId, trackId, payload, position, updatedAt}`. Ya no se escriben tombstones: `pending_delete` elimina físicamente el documento. No se encontró `firestore.indexes.json` ni índices compuestos. `firebase.json` solo declara Hosting y no asocia reglas/índices para deploy.

## 3. REGLAS DE SEGURIDAD DE FIRESTORE

El código completo vigente está en §8. La regla de `/users/{uid}/library/{itemId}` limita acceso al propietario del UID autenticado. Se retiró la regla de documentos legacy `/users/{uid}_partN`.

Las reglas para `/sessions` se conservan, pero no se encontró código cliente que use esa ruta. En particular, miembros autenticados pueden crear/editar su propio documento miembro sin una comprobación explícita de invitación; requiere revisión. La existencia de `firestore.rules` no significa que esté desplegado; `firebase.json` no configura la sección Firestore.

## 4. BASE DE DATOS LOCAL (SQLite/IndexedDB)

La biblioteca usa SQLite (`rusqlite`) en `{app_data_dir}/library/armory.sqlite3`; `idb-keyval` se reserva para cachés/query state. Tablas relevantes: `library_items`, `library_entities`, `library_playlist_items`, `playback_history`, `sync_queue`, `library_sync_metadata`, `library_sync_locks` y tablas SQLite heredadas de playlists/historial.

`library_items` incluye `id`, metadatos de canción, `is_liked`, `sync_status`, `remote_exists`, `deleted_at`, `purged_at`, marcas de tiempo y `needs_sync`. Tras confirmar un delete remoto, el registro queda purgado (`purged_at`), no se elimina físicamente de SQLite, para conservar referencias de historial/playlists; el like queda desactivado, `remote_exists=0`, `deleted_at=NULL`, `needs_sync=0`, `sync_status='synced'`.

La migración elimina `legacy_exists` del esquema final. Si encuentra filas locales importadas por el sistema anterior, las convierte a `pending_create` para trasladar esos likes locales al esquema moderno. SQL y migración completos en §8.

## 5. FUNCIONES CRUD (Crear, Leer, Actualizar, Borrar)

### A. Añadir "me gusta" (local)

`useLibrary.toggleSong` cambia la UI optimistamente y llama al comando Rust `library_toggle_liked`; no hace una llamada Firebase en el click. SQLite establece `pending_create` o `pending_update`.

### B. Quitar "me gusta" (local)

El mismo comando registra `pending_delete` cuando el documento existe remoto. Si nunca se subió, se cancela localmente sin generar una escritura remota. Al confirmar el batch delete, el registro SQLite se marca `purged_at` y se conserva la fila para referencias locales.

### C. Leer biblioteca desde Firestore

Al iniciar sesión se ejecuta `getDocs(collection(db, "users", uid, "library"))`. Cada registro se importa a SQLite. Un registro local cuyo `sync_status !== 'synced'` no se sobrescribe; para registros sincronizados, el valor remoto prevalece y el `Timestamp` del servidor se convierte a milisegundos.

### D. Sincronización (Delta Sync)

El motor consulta solo pendientes. `pending_create` y `pending_update` se escriben con `batch.set(reference, data, { merge: true })`; `updatedAt` se sobrescribe con `serverTimestamp()`. `pending_delete` usa `batch.delete(reference)`. Hasta 500 operaciones por batch; los chunks se confirman secuencialmente. Después del commit, Rust confirma estado local y marca las bajas como purgadas. La sync es automática tras hidratar login si venció el intervalo diario, o manual desde Integraciones.

## 6. FLUJO COMPLETO PASO A PASO

1. Click en like/unlike; la UI se actualiza de forma optimista.
2. Tauri/Rust registra la modificación local en SQLite y el estado delta.
3. Al iniciar sesión, se hidrata únicamente `users/{uid}/library`.
4. El motor comprueba sesión, conectividad, intervalo diario y lock local.
5. Lee solo filas pendientes y genera referencias con `songId` como document ID.
6. Crea/actualiza con `set(..., {merge:true})` y `serverTimestamp()`; borra con `delete()`.
7. Solo después de commit, Rust marca altas/cambios como synced y bajas como purgadas localmente.
8. Emite progreso y libera el lock.

## 7. MANEJO DE ERRORES Y CONFLICTOS

Reintentos en memoria para `aborted`, `deadline-exceeded`, `resource-exhausted` y `unavailable`, hasta cuatro intentos totales con backoff. Si falla el commit, no se confirma el estado local del lote. Offline conserva pendientes. No se persisten errores/reintentos en `sync_queue`.

La hidratación conserva siempre filas SQLite pendientes; para filas `synced`, los datos remotos y su timestamp de servidor prevalecen. No hay merge de campos ni versión distribuida.

**Limitación inherente a la eliminación física:** Firestore no conserva una señal de borrado que una réplica offline pueda descargar. Un dispositivo desconectado puede seguir mostrando su estado local antiguo; si luego lo edita y sincroniza, podría recrear el documento mediante `set(merge)`. Prevenirlo de forma estricta requiere tombstones/versiones de borrado o reconciliación por usuario antes de habilitar escrituras; el tombstone fue retirado según la instrucción recibida.

## 8. CÓDIGO COMPLETO DE LOS ARCHIVOS CLAVE

Las fuentes siguientes se copian desde el checkout vigente. El esquema incluye la migración transitoria que elimina la columna antigua de SQLite.

### 8.1 `src/firebase/config.ts` (archivo íntegro)

```ts
import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBjdgO4SE1J9PJhapR1c1GjJ5QdbymHgIs",
  authDomain: "armory-19193.firebaseapp.com",
  databaseURL:
    "https://armory-19193-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "armory-19193",
  storageBucket: "armory-19193.firebasestorage.app",
  messagingSenderId: "389161873726",
  appId: "1:389161873726:web:4822d58dee704cb7e23c6f",
};

export const app =
  getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

```

### 8.1.1 `src/firebase/auth.ts` (archivo íntegro)

```ts
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import { auth } from "./config";

export function login(email: string, password: string): Promise<User> {
  return signInWithEmailAndPassword(auth, email.trim(), password).then(
    ({ user }) => user,
  );
}

export async function register(
  name: string,
  email: string,
  password: string,
): Promise<User> {
  const { user } = await createUserWithEmailAndPassword(
    auth,
    email.trim(),
    password,
  );
  await updateProfile(user, { displayName: name.trim() });
  await sendEmailVerification(user);
  return user;
}

export function logout(): Promise<void> {
  return signOut(auth);
}

export function onAuthChange(
  callback: (user: User | null) => void,
): () => void {
  return onAuthStateChanged(auth, callback);
}

export function getCurrentUser(): User | null {
  return auth.currentUser;
}

```

### 8.2 `src/firebase/library.ts` (solo tipos; sin funciones Firebase legacy)

```ts
export type SavedSong = {
  videoId: string;
  title: string;
  artistId: string;
  artistName: string;
  thumbnailUrl: string | null;
  albumId: string | null;
  albumName: string | null;
  duration: number;
  savedAt: number;
};

export type NewSavedSong = Omit<SavedSong, "savedAt"> & {
  savedAt?: number;
};

export type SavedAlbum = {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  thumbnailUrl: string | null;
  songCount: number;
  duration: number;
  savedAt: number;
};

export type NewSavedAlbum = Omit<SavedAlbum, "savedAt"> & {
  savedAt?: number;
};

export type SavedArtist = {
  id: string;
  name: string;
  thumbnailUrl: string | null;
  channelId: string | null;
  savedAt: number;
};

export type NewSavedArtist = Omit<SavedArtist, "savedAt"> & {
  savedAt?: number;
};

export type SavedPlaylistSong = {
  id: string;
  title: string;
  artistName: string | null;
  thumbnailUrl: string | null;
  duration: number;
  albumId: string | null;
  albumName: string | null;
  explicit: boolean;
  setVideoId: string | null;
  position: number;
};

export type SavedPlaylist = {
  id: string;
  name: string;
  browseId: string | null;
  isEditable: boolean;
  thumbnailUrl: string | null;
  createdAt: string | null;
  songs: SavedPlaylistSong[];
};

export type NewSavedPlaylist = Omit<SavedPlaylist, "songs"> & {
  songs?: SavedPlaylistSong[];
};

export type UserLibrary = {
  savedsong: SavedSong[];
  savedalbum: SavedAlbum[];
  savedartist: SavedArtist[];
  savedplaylist: SavedPlaylist[];
};

```

### 8.3 `src/lib/library-sync.ts` (archivo íntegro)

```ts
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
import { invoke } from "@tauri-apps/api/core";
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

function entityId(type: "album" | "artist" | "playlist", data: Record<string, unknown>, docId: string): string {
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
    if (entity.entityType === "album") albums.push(entity.payload as SavedAlbum);
    if (entity.entityType === "artist") artists.push(entity.payload as SavedArtist);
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
  const playlists = new Map<string, {
    payload: Omit<SavedPlaylist, "songs">;
    updatedAt: number;
    deletedAt: number | null;
    tracks: SavedPlaylistSong[];
  }>();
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
        playlistId: typeof data.playlistId === "string" ? data.playlistId : null,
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
                ([key]) => !["type", "entityId", "updatedAt", "deletedAt"].includes(key),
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
          ? data.payload as Omit<SavedPlaylist, "songs">
          : Object.fromEntries(
              Object.entries(data).filter(
                ([key]) => !["type", "entityId", "updatedAt", "deletedAt"].includes(key),
              ),
            ) as Omit<SavedPlaylist, "songs">;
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
  if (!uid) throw new Error("Se requiere una sesión para cargar la biblioteca.");
  const snapshot = await getDocs(collection(db, "users", uid, "library"));
  const modernDocs = snapshot.docs.map((document) => ({
    id: document.id,
    data: document.data(),
  }));
  await importModernLibrary(modernDocs);

  const localLibrary = await readLocalLibrary();
  return localLibrary;
}

async function commitWithRetry(
  commit: () => Promise<void>,
): Promise<void> {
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
    for (let offset = 0; offset < records.length; offset += FIRESTORE_BATCH_LIMIT) {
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

```

### 8.4 `firestore.rules` (archivo íntegro)

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function signedIn() {
      return request.auth != null;
    }

    function isOwner(userId) {
      return signedIn() && request.auth.uid == userId;
    }

    function isSessionMember(sessionId) {
      return signedIn()
        && exists(/databases/$(database)/documents/sessions/$(sessionId)/members/$(request.auth.uid));
    }

    function isSessionOwner(sessionId) {
      return signedIn()
        && get(/databases/$(database)/documents/sessions/$(sessionId)).data.ownerUid
          == request.auth.uid;
    }

    match /users/{userId}/library/{itemId} {
      allow read, write: if isOwner(userId);
    }

    match /sessions/{sessionId} {
      allow create: if signedIn()
        && request.resource.data.ownerUid == request.auth.uid;
      allow read: if isSessionOwner(sessionId) || isSessionMember(sessionId);
      allow update, delete: if isSessionOwner(sessionId);

      match /members/{memberUid} {
        allow read: if isSessionOwner(sessionId) || isSessionMember(sessionId);
        allow create, update: if isSessionOwner(sessionId)
          || (signedIn() && memberUid == request.auth.uid);
        allow delete: if isSessionOwner(sessionId)
          || (signedIn() && memberUid == request.auth.uid);
      }

      match /state/{document=**} {
        allow read: if isSessionOwner(sessionId) || isSessionMember(sessionId);
        allow write: if isSessionOwner(sessionId) || isSessionMember(sessionId);
      }
    }
  }
}

```

### 8.5 `src/hooks/useLibrary.tsx` — `toggleSong` íntegra

```tsx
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
              durationMs: song.duration,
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
```

### 8.6 `src-tauri/src/library.rs` — `library_toggle_liked` íntegra

```rust
#[tauri::command]
pub fn library_toggle_liked(
    state: State<'_, LibraryState>,
    track: UpsertTrack,
) -> Result<LibraryTrack, String> {
    validate_track(&track).map_err(String::from)?;
    let now = now_millis();
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;

    let next_liked = track.is_liked;

    conn.execute(
        r#"
        INSERT INTO library_items (
            id,title,artist,album,duration_ms,thumbnail_url,is_liked,
            playlist_id,last_played_at,local_cache_path,sync_status,remote_exists,
            deleted_at,purged_at,created_at,updated_at,needs_sync,last_modified
        ) VALUES (
            ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,
            CASE WHEN ?7=1 THEN 'pending_create' ELSE 'synced' END,
            0,CASE WHEN ?7=1 THEN NULL ELSE ?12 END,NULL,?11,?12,
            CASE WHEN ?7=1 THEN 1 ELSE 0 END,?12
        )
        ON CONFLICT(id) DO UPDATE SET
            title=excluded.title,
            artist=excluded.artist,
            album=excluded.album,
            duration_ms=excluded.duration_ms,
            thumbnail_url=excluded.thumbnail_url,
            is_liked=?7,
            playlist_id=excluded.playlist_id,
            local_cache_path=CASE
                WHEN excluded.local_cache_path IS NOT NULL
                THEN excluded.local_cache_path
                ELSE library_items.local_cache_path
            END,
            sync_status=CASE
                WHEN ?7=1 AND library_items.remote_exists=0
                    AND library_items.sync_status='pending_create' THEN 'pending_create'
                WHEN ?7=1 AND library_items.remote_exists=1 THEN 'pending_update'
                WHEN ?7=1 THEN 'pending_create'
                WHEN library_items.remote_exists=1 THEN 'pending_delete'
                ELSE 'synced'
            END,
            remote_exists=library_items.remote_exists,
            deleted_at=CASE WHEN ?7=1 THEN NULL ELSE ?12 END,
            purged_at=CASE WHEN ?7=1 THEN NULL ELSE library_items.purged_at END,
            updated_at=?12,
            needs_sync=CASE
                WHEN ?7=1 OR library_items.remote_exists=1 THEN 1
                ELSE 0
            END,
            last_modified=?12
        "#,
        params![
            track.id,
            track.title,
            track.artist,
            track.album,
            track.duration_ms,
            track.thumbnail_url,
            next_liked as i64,
            track.playlist_id,
            track.last_played_at,
            track.local_cache_path,
            now,
            now
        ],
    )
    .map_err(|error| error.to_string())?;

    enqueue(&conn, "track", &track.id, "upsert", now)?;
    library_track(&conn, &track.id).map_err(|error| error.to_string())
}
```

### 8.7 `src-tauri/src/library.rs` — confirmación/purgado local de sync

```rust
#[tauri::command]
pub fn library_mark_synced(
    state: State<'_, LibraryState>,
    tracks: Vec<TrackSyncKey>,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|_| "library database is busy")?;
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    for track in tracks {
        mark_track_sync_result(&tx, &track)?;
    }
    tx.commit().map_err(|error| error.to_string())?;
    Ok(())
}

fn mark_track_sync_result(conn: &Connection, track: &TrackSyncKey) -> Result<(), String> {
    match track.sync_status.as_str() {
        "pending_create" | "pending_update" | "pending_delete" => {}
        status => return Err(format!("invalid pending sync status: {status}")),
    }
    let changed = if track.sync_status == "pending_delete" {
        conn.execute(
            "UPDATE library_items
             SET sync_status='synced',needs_sync=0,remote_exists=0,
                 is_liked=0,deleted_at=NULL,purged_at=?3
             WHERE id=?1 AND last_modified=?2 AND sync_status=?4",
            params![track.id, track.last_modified, now_millis(), track.sync_status],
        )
    } else {
        conn.execute(
            "UPDATE library_items
             SET sync_status='synced',needs_sync=0,remote_exists=1,purged_at=NULL
             WHERE id=?1 AND last_modified=?2 AND sync_status=?3",
            params![track.id, track.last_modified, track.sync_status],
        )
    }
    .map_err(|error| error.to_string())?;
    if changed > 0 {
        conn.execute(
            "DELETE FROM sync_queue
             WHERE entity_type='track' AND entity_id=?1",
            params![track.id],
        )
        .map_err(|error| error.to_string())?;
    } else if track.sync_status == "pending_delete" {
        conn.execute(
            "UPDATE library_items
             SET remote_exists=0,
                 sync_status=CASE WHEN is_liked=1
                    THEN 'pending_create' ELSE 'synced' END,
                 needs_sync=CASE WHEN is_liked=1 THEN 1 ELSE 0 END,
                 deleted_at=NULL,
                 purged_at=CASE WHEN is_liked=1 THEN NULL ELSE ?3 END
             WHERE id=?1 AND last_modified!=?2",
            params![track.id, track.last_modified, now_millis()],
        )
        .map_err(|error| error.to_string())?;
    } else {
        conn.execute(
            "UPDATE library_items
             SET remote_exists=1,
                 sync_status=CASE WHEN deleted_at IS NOT NULL
                    THEN 'pending_delete' ELSE 'pending_update' END,
                 needs_sync=1
             WHERE id=?1 AND last_modified!=?2",
            params![track.id, track.last_modified],
        )
        .map_err(|error| error.to_string())?;
    }
    Ok(())
}
```

### 8.8 `src-tauri/src/library.rs` — esquema y migración SQLite

```rust
fn migrate(conn: &Connection) -> Result<(), LibraryError> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS library_items (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artist TEXT NOT NULL DEFAULT '',
            album TEXT,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            thumbnail_url TEXT,
            is_liked INTEGER NOT NULL DEFAULT 0 CHECK(is_liked IN (0,1)),
            playlist_id TEXT,
            last_played_at INTEGER,
            local_cache_path TEXT,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            purged_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            needs_sync INTEGER NOT NULL DEFAULT 1,
            last_modified INTEGER NOT NULL
        );
        "#,
    )?;
    let mut pragma = conn.prepare("PRAGMA table_info(library_items)")?;
    let existing_columns: std::collections::HashSet<String> = pragma
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<Result<_, _>>()?;
    drop(pragma);
    for (column, definition) in [
        ("needs_sync", "INTEGER NOT NULL DEFAULT 1"),
        ("last_modified", "INTEGER"),
        ("purged_at", "INTEGER"),
    ] {
        if !existing_columns.contains(column) {
            let sql = format!("ALTER TABLE library_items ADD COLUMN {column} {definition}");
            conn.execute_batch(&sql)?;
        }
    }
    conn.execute_batch(
        "UPDATE library_items
         SET needs_sync=1
         WHERE needs_sync IS NULL;
         UPDATE library_items
         SET last_modified=COALESCE(last_modified, updated_at)
         WHERE last_modified IS NULL;",
    )?;
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS library_items (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artist TEXT NOT NULL DEFAULT '',
            album TEXT,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            thumbnail_url TEXT,
            is_liked INTEGER NOT NULL DEFAULT 0 CHECK(is_liked IN (0,1)),
            playlist_id TEXT,
            last_played_at INTEGER,
            local_cache_path TEXT,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            purged_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            needs_sync INTEGER NOT NULL DEFAULT 1,
            last_modified INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_library_items_updated ON library_items(updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_library_items_sync ON library_items(sync_status, updated_at);
        CREATE INDEX IF NOT EXISTS idx_library_items_liked ON library_items(is_liked, updated_at DESC);

        CREATE TABLE IF NOT EXISTS playlists (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            browse_id TEXT,
            is_editable INTEGER NOT NULL DEFAULT 1 CHECK(is_editable IN (0,1)),
            thumbnail_url TEXT,
            sync_status TEXT NOT NULL DEFAULT 'pending'
                CHECK(sync_status IN ('pending','synced','conflict')),
            deleted_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS playlist_tracks (
            playlist_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            position INTEGER NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending'
                CHECK(sync_status IN ('pending','synced','conflict')),
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (playlist_id, track_id),
            FOREIGN KEY (playlist_id) REFERENCES playlists(id) ON DELETE CASCADE,
            FOREIGN KEY (track_id) REFERENCES library_items(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_playlist_tracks_position
            ON playlist_tracks(playlist_id, position);

        CREATE TABLE IF NOT EXISTS playback_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            track_id TEXT NOT NULL,
            played_at INTEGER NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending'
                CHECK(sync_status IN ('pending','synced','conflict')),
            FOREIGN KEY (track_id) REFERENCES library_items(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_playback_history_played
            ON playback_history(played_at DESC);

        CREATE TABLE IF NOT EXISTS sync_queue (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            operation TEXT NOT NULL CHECK(operation IN ('upsert','delete')),
            payload TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            attempts INTEGER NOT NULL DEFAULT 0,
            next_retry_at INTEGER NOT NULL DEFAULT 0,
            last_error TEXT,
            UNIQUE(entity_type, entity_id)
        );
        CREATE INDEX IF NOT EXISTS idx_sync_queue_ready
            ON sync_queue(next_retry_at, updated_at);

        CREATE TABLE IF NOT EXISTS library_sync_metadata (
            user_id TEXT PRIMARY KEY,
            last_sync_date INTEGER NOT NULL DEFAULT 0,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS library_sync_locks (
            user_id TEXT PRIMARY KEY,
            token TEXT NOT NULL,
            expires_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS library_entities (
            entity_type TEXT NOT NULL CHECK(entity_type IN ('album','artist','playlist')),
            id TEXT NOT NULL,
            payload TEXT NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            needs_sync INTEGER NOT NULL DEFAULT 1,
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            last_modified INTEGER NOT NULL,
            PRIMARY KEY(entity_type, id)
        );
        CREATE INDEX IF NOT EXISTS idx_library_entities_pending
            ON library_entities(needs_sync, updated_at);

        CREATE TABLE IF NOT EXISTS library_playlist_items (
            playlist_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            payload TEXT NOT NULL,
            position INTEGER NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            needs_sync INTEGER NOT NULL DEFAULT 1,
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            updated_at INTEGER NOT NULL,
            last_modified INTEGER NOT NULL,
            PRIMARY KEY(playlist_id, track_id)
        );
        CREATE INDEX IF NOT EXISTS idx_playlist_items_pending
            ON library_playlist_items(needs_sync, updated_at);
        "#,
    )?;
    migrate_sync_statuses(conn)?;
    Ok(())
}

fn migrate_sync_statuses(conn: &Connection) -> Result<(), LibraryError> {
    let has_delta_status = |table: &str| -> Result<bool, LibraryError> {
        let sql: Option<String> = conn
            .query_row(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name=?1",
                params![table],
                |row| row.get(0),
            )
            .optional()?;
        Ok(sql
            .map(|definition| {
                definition.contains("pending_create")
                    && definition.contains("pending_update")
                    && definition.contains("pending_delete")
            })
            .unwrap_or(false))
    };

    let library_definition: Option<String> = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='library_items'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    let has_legacy_column = {
        let mut stmt = conn.prepare("PRAGMA table_info(library_items)")?;
        let columns = stmt
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<Result<std::collections::HashSet<_>, _>>()?;
        columns.contains("legacy_exists")
    };
    let current_track_schema = library_definition
        .as_deref()
        .map(|sql| sql.contains("purged_at") && !sql.contains("legacy_exists"))
        .unwrap_or(false);

    if current_track_schema
        && has_delta_status("library_items")?
        && has_delta_status("library_entities")?
        && has_delta_status("library_playlist_items")?
    {
        return Ok(());
    }

    if !has_legacy_column {
        conn.execute_batch(
            "ALTER TABLE library_items
             ADD COLUMN legacy_exists INTEGER NOT NULL DEFAULT 0 CHECK(legacy_exists IN (0,1));",
        )?;
    }

    conn.execute_batch(
        r#"
        PRAGMA foreign_keys=OFF;
        BEGIN IMMEDIATE;

        CREATE TABLE library_items_new (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            artist TEXT NOT NULL DEFAULT '',
            album TEXT,
            duration_ms INTEGER NOT NULL DEFAULT 0,
            thumbnail_url TEXT,
            is_liked INTEGER NOT NULL DEFAULT 0 CHECK(is_liked IN (0,1)),
            playlist_id TEXT,
            last_played_at INTEGER,
            local_cache_path TEXT,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            purged_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            needs_sync INTEGER NOT NULL DEFAULT 1,
            last_modified INTEGER NOT NULL
        );
        INSERT INTO library_items_new(
            id,title,artist,album,duration_ms,thumbnail_url,is_liked,playlist_id,
            last_played_at,local_cache_path,sync_status,remote_exists,deleted_at,purged_at,
            created_at,updated_at,needs_sync,last_modified
        )
        SELECT id,title,artist,album,duration_ms,thumbnail_url,is_liked,playlist_id,
            last_played_at,local_cache_path,
            CASE
                WHEN deleted_at IS NOT NULL AND needs_sync=1 THEN 'pending_delete'
                WHEN legacy_exists=1 AND is_liked=1 THEN 'pending_create'
                WHEN needs_sync=0 THEN 'synced'
                WHEN COALESCE(last_modified,updated_at)<=created_at THEN 'pending_create'
                ELSE 'pending_update'
            END,
            CASE
                WHEN legacy_exists=1 AND is_liked=1 THEN 0
                WHEN deleted_at IS NOT NULL OR needs_sync=0 THEN 1
                WHEN COALESCE(last_modified,updated_at)<=created_at THEN 0
                ELSE 1
            END,
            deleted_at,
            CASE WHEN legacy_exists=1 AND is_liked=1 THEN NULL ELSE purged_at END,
            created_at,updated_at,
            CASE WHEN legacy_exists=1 AND is_liked=1 THEN 1 ELSE needs_sync END,
            COALESCE(last_modified,updated_at)
        FROM library_items;
        DROP TABLE library_items;
        ALTER TABLE library_items_new RENAME TO library_items;

        CREATE TABLE library_entities_new (
            entity_type TEXT NOT NULL CHECK(entity_type IN ('album','artist','playlist')),
            id TEXT NOT NULL,
            payload TEXT NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            needs_sync INTEGER NOT NULL DEFAULT 1,
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            last_modified INTEGER NOT NULL,
            PRIMARY KEY(entity_type,id)
        );
        INSERT INTO library_entities_new(
            entity_type,id,payload,sync_status,needs_sync,remote_exists,deleted_at,
            created_at,updated_at,last_modified
        )
        SELECT entity_type,id,payload,
            CASE
                WHEN deleted_at IS NOT NULL AND needs_sync=1 THEN 'pending_delete'
                WHEN needs_sync=0 THEN 'synced'
                WHEN COALESCE(last_modified,updated_at)<=created_at THEN 'pending_create'
                ELSE 'pending_update'
            END,
            needs_sync,
            CASE
                WHEN deleted_at IS NOT NULL OR needs_sync=0 THEN 1
                WHEN COALESCE(last_modified,updated_at)<=created_at THEN 0
                ELSE 1
            END,
            deleted_at,created_at,updated_at,COALESCE(last_modified,updated_at)
        FROM library_entities;
        DROP TABLE library_entities;
        ALTER TABLE library_entities_new RENAME TO library_entities;

        CREATE TABLE library_playlist_items_new (
            playlist_id TEXT NOT NULL,
            track_id TEXT NOT NULL,
            payload TEXT NOT NULL,
            position INTEGER NOT NULL,
            sync_status TEXT NOT NULL DEFAULT 'pending_create'
                CHECK(sync_status IN ('pending_create','pending_update','pending_delete','synced')),
            needs_sync INTEGER NOT NULL DEFAULT 1,
            remote_exists INTEGER NOT NULL DEFAULT 0 CHECK(remote_exists IN (0,1)),
            deleted_at INTEGER,
            updated_at INTEGER NOT NULL,
            last_modified INTEGER NOT NULL,
            PRIMARY KEY(playlist_id,track_id)
        );
        INSERT INTO library_playlist_items_new(
            playlist_id,track_id,payload,position,sync_status,needs_sync,remote_exists,
            deleted_at,updated_at,last_modified
        )
        SELECT playlist_id,track_id,payload,position,
            CASE
                WHEN deleted_at IS NOT NULL AND needs_sync=1 THEN 'pending_delete'
                WHEN needs_sync=0 THEN 'synced'
                WHEN COALESCE(last_modified,updated_at)<=updated_at THEN 'pending_create'
                ELSE 'pending_update'
            END,
            needs_sync,
            CASE
                WHEN deleted_at IS NOT NULL OR needs_sync=0 THEN 1
                WHEN COALESCE(last_modified,updated_at)<=updated_at THEN 0
                ELSE 1
            END,
            deleted_at,updated_at,COALESCE(last_modified,updated_at)
        FROM library_playlist_items;
        DROP TABLE library_playlist_items;
        ALTER TABLE library_playlist_items_new RENAME TO library_playlist_items;

        CREATE INDEX idx_library_items_updated ON library_items(updated_at DESC);
        CREATE INDEX idx_library_items_sync ON library_items(sync_status, updated_at);
        CREATE INDEX idx_library_items_liked ON library_items(is_liked, updated_at DESC);
        CREATE INDEX idx_library_entities_pending ON library_entities(sync_status, updated_at);
        CREATE INDEX idx_playlist_items_pending ON library_playlist_items(sync_status, updated_at);

        COMMIT;
        PRAGMA foreign_keys=ON;
        "#,
    )?;
    Ok(())
}
```

## 9. DEPENDENCIAS Y VERSIONES

- Firebase Web SDK: `firebase` en `package.json` como `^13.4.0`; versión resuelta observada: `13.4.0`.
- `pnpm@10.33.1`.
- SQLite local: `rusqlite = 0.32` con `bundled`.
- No hay Firebase Admin SDK ni llamadas Firestore desde Rust.

## 10. PROBLEMAS CONOCIDOS O PENDIENTES

1. No se ha verificado el despliegue de reglas; `firebase.json` no declara `firestore.rules`.
2. La eliminación física no comunica borrados a clientes offline; existe riesgo de estado obsoleto y recreación si el cliente offline vuelve a modificar el item.
3. La colección moderna se descarga completa, sin paginación.
4. El historial de reproducción no se sincroniza a Firestore.
5. El campo `conflicts` permanece en cero; no hay estrategia distribuida de merge/versionado más allá de preservar pendientes locales y priorizar el servidor en filas synced.
6. `sync_queue` no es el origen de la lectura de pendientes ni persiste los retries actuales.
7. No se ha validado con Firestore remoto, reglas desplegadas ni múltiples dispositivos.
8. Verificación local: `cargo check` correcto; 2 pruebas Rust de migración/purgado correctas; 227 pruebas frontend correctas; `pnpm build` correcto. Vite mantiene una advertencia de chunk grande.