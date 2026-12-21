export type SyncStatus =
  | "pending_create"
  | "pending_update"
  | "pending_delete"
  | "synced";

export interface LocalTrack {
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
  syncStatus: SyncStatus;
  needsSync: boolean;
  lastModified: number;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface UpsertLocalTrack {
  id: string;
  title: string;
  artist: string;
  album?: string | null;
  durationMs: number;
  thumbnailUrl?: string | null;
  isLiked: boolean;
  playlistId?: string | null;
  lastPlayedAt?: number | null;
  localCachePath?: string | null;
  updatedAt?: number;
}

export interface SyncProgress {
  total: number;
  processed: number;
  status: "idle" | "syncing" | "synced" | "offline" | "error";
  message?: string;
}

export interface LocalLibraryEntity {
  entityType: "album" | "artist" | "playlist";
  id: string;
  payload: Record<string, unknown>;
  updatedAt: number;
  needsSync: boolean;
  deletedAt: number | null;
}

export interface LocalPlaylistTrack {
  playlistId: string;
  trackId: string;
  payload: Record<string, unknown>;
  position: number;
  updatedAt: number;
  needsSync: boolean;
  deletedAt: number | null;
}
