import { beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, type Firestore } from "firebase/firestore";
import {
  hydrateLibraryFromFirestore,
  syncLibraryToFirestore,
} from "@/lib/library-sync";
import type { LocalTrack } from "@/lib/library-local";

const mocks = vi.hoisted(() => {
  const set = vi.fn();
  const update = vi.fn();
  const remove = vi.fn();
  const commit = vi.fn(async () => undefined);
  const invoke = vi.fn();
  const getDocs = vi.fn();
  const serverTimestamp = vi.fn(() => ({ serverTimestamp: true }));
  const writeBatch = vi.fn(() => ({ set, update, delete: remove, commit }));
  const collection = vi.fn((_db: unknown, ...parts: string[]) => ({
    path: parts.join("/"),
  }));
  const doc = vi.fn((ref: { path: string }, id: string) => ({
    path: `${ref.path}/${id}`,
  }));
  return {
    set,
    update,
    remove,
    commit,
    invoke,
    getDocs,
    writeBatch,
    collection,
    doc,
    serverTimestamp,
  };
});

vi.mock("@tauri-apps/api/core", () => ({
  invoke: mocks.invoke,
}));
vi.mock("@/lib/platform", () => ({
  invoke: mocks.invoke,
  isTauri: () => true,
}));

vi.mock("firebase/firestore", () => ({
  collection: mocks.collection,
  doc: mocks.doc,
  getDoc: vi.fn(),
  getDocs: mocks.getDocs,
  getFirestore: vi.fn(() => ({})),
  onSnapshot: vi.fn(),
  runTransaction: vi.fn(),
  serverTimestamp: mocks.serverTimestamp,
  Timestamp: class Timestamp {
    constructor(private readonly milliseconds: number) {}
    static fromMillis(milliseconds: number) {
      return new this(milliseconds);
    }
    toMillis() {
      return this.milliseconds;
    }
  },
  writeBatch: mocks.writeBatch,
}));

function localTrack(
  id: string,
  syncStatus: LocalTrack["syncStatus"],
  overrides: Partial<LocalTrack> = {},
): LocalTrack {
  return {
    id,
    title: `Title ${id}`,
    artist: "Artist",
    album: null,
    durationMs: 180000,
    thumbnailUrl: null,
    isLiked: syncStatus !== "pending_delete",
    playlistId: null,
    lastPlayedAt: null,
    localCachePath: null,
    syncStatus,
    needsSync: syncStatus !== "synced",
    lastModified: 100,
    deletedAt: syncStatus === "pending_delete" ? 101 : null,
    createdAt: 50,
    updatedAt: 100,
    ...overrides,
  };
}

describe("delta library sync", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { onLine: true },
    });
    vi.spyOn(crypto, "randomUUID").mockReturnValue(
      "00000000-0000-4000-8000-000000000001",
    );
    mocks.invoke.mockImplementation(async (command: string) => {
      switch (command) {
        case "library_get_last_sync":
          return 0;
        case "library_acquire_sync_lock":
          return true;
        case "library_pending_tracks":
        case "library_pending_entities":
        case "library_pending_playlist_tracks":
          return [];
        case "library_list":
          return { items: [] };
        case "library_list_entities":
        case "library_list_playlist_tracks":
          return [];
        default:
          return undefined;
      }
    });
    mocks.getDocs.mockResolvedValue({ docs: [] });
  });

  it("does not create a Firestore batch when there are no pending records", async () => {
    await syncLibraryToFirestore({} as Firestore, "user-1", true);

    expect(mocks.writeBatch).not.toHaveBeenCalled();
    expect(mocks.set).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(mocks.collection).not.toHaveBeenCalled();
  });

  it("uploads only the five pending songs using their song IDs", async () => {
    const pending = Array.from({ length: 5 }, (_, index) =>
      localTrack(`song-${index}`, "pending_create"),
    );
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "library_get_last_sync") return 0;
      if (command === "library_acquire_sync_lock") return true;
      if (command === "library_pending_tracks") return pending;
      if (
        command === "library_pending_entities" ||
        command === "library_pending_playlist_tracks"
      ) {
        return [];
      }
      return undefined;
    });

    await syncLibraryToFirestore({} as Firestore, "user-1", true);

    expect(mocks.writeBatch).toHaveBeenCalledTimes(1);
    expect(mocks.set).toHaveBeenCalledTimes(5);
    expect(mocks.set.mock.calls.map(([reference]) => reference.path)).toEqual(
      pending.map((track) => `users/user-1/library/${track.id}`),
    );
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
    const marked = mocks.invoke.mock.calls.find(
      ([command]) => command === "library_mark_synced",
    );
    expect(marked?.[1]).toEqual({
      tracks: pending.map((track) => ({
        id: track.id,
        lastModified: track.lastModified,
        syncStatus: "pending_create",
      })),
    });
  });

  it("merge-sets creates and updates and physically deletes removed likes", async () => {
    const pending = [
      localTrack("new-song", "pending_create"),
      localTrack("changed-song", "pending_update"),
      localTrack("removed-song", "pending_delete"),
    ];
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === "library_get_last_sync") return 0;
      if (command === "library_acquire_sync_lock") return true;
      if (command === "library_pending_tracks") return pending;
      if (
        command === "library_pending_entities" ||
        command === "library_pending_playlist_tracks"
      ) {
        return [];
      }
      return undefined;
    });

    await syncLibraryToFirestore({} as Firestore, "user-1", true);

    expect(mocks.set).toHaveBeenCalledTimes(2);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.set.mock.calls.map(([reference]) => reference.path)).toEqual([
      "users/user-1/library/new-song",
      "users/user-1/library/changed-song",
    ]);
    expect(mocks.set.mock.calls[0][1].updatedAt).toEqual({
      serverTimestamp: true,
    });
    expect(mocks.set.mock.calls[0][2]).toEqual({ merge: true });
    expect(mocks.set.mock.calls[1][2]).toEqual({ merge: true });
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.remove.mock.calls[0][0].path).toBe(
      "users/user-1/library/removed-song",
    );
  });

  it("hydrates only the modern collection and converts server timestamps", async () => {
    mocks.getDocs.mockResolvedValue({
      docs: [
        {
          id: "song-1",
          data: () => ({
            type: "track",
            trackId: "song-1",
            title: "Title",
            artist: "Artist",
            isLiked: true,
            updatedAt: Timestamp.fromMillis(1234),
          }),
        },
      ],
    });

    await hydrateLibraryFromFirestore({} as Firestore, "user-1");

    expect(mocks.collection).toHaveBeenCalledWith(
      expect.anything(),
      "users",
      "user-1",
      "library",
    );
    expect(mocks.collection).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledWith(
      "library_upsert_track_synced",
      expect.objectContaining({
        track: expect.objectContaining({
          id: "song-1",
          updatedAt: 1234,
        }),
      }),
    );
  });
});
