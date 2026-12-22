import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "@/lib/store/safe-storage";

/** Cliente de las listas colaborativas (Worker `nivu-collab`, ver worker/collab.js). */
export const COLLAB_URL: string = (
  (import.meta.env.VITE_COLLAB_URL as string | undefined) ?? ""
).replace(/\/$/, "");

export type CollabSong = { id: string; title: string; artist: string };
export type CollabList = {
  name: string;
  songs: CollabSong[];
  rev: number;
  updatedAt: number;
};

async function req<T>(
  path: string,
  init: { method?: string; body?: unknown; key?: string } = {},
): Promise<T> {
  if (!COLLAB_URL)
    throw new Error("Las listas colaborativas no están configuradas");
  let r: Response;
  try {
    r = await fetch(`${COLLAB_URL}${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
        ...(init.key ? { "X-Key": init.key } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new Error(
      "El servicio de listas colaborativas no responde ahora mismo",
    );
  }
  const data = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok) throw new Error(data.error ?? `Error ${r.status}`);
  return data as T;
}

export const createList = (name: string, songs: CollabSong[]) =>
  req<{ id: string; key: string }>("/lists", {
    method: "POST",
    body: { name, songs },
  });
export const getList = (id: string) => req<CollabList>(`/lists/${id}`);
export const addSongs = (id: string, songs: CollabSong[]) =>
  req<CollabList>(`/lists/${id}/songs`, { method: "POST", body: { songs } });
export const removeSong = (id: string, song: string, key: string) =>
  req<CollabList>(`/lists/${id}/songs/${encodeURIComponent(song)}`, {
    method: "DELETE",
    key,
  });
export const renameList = (id: string, name: string, key: string) =>
  req<CollabList>(`/lists/${id}`, { method: "PATCH", body: { name }, key });
export const deleteList = (id: string, key: string) =>
  req<{ ok: true }>(`/lists/${id}`, { method: "DELETE", key });

export const collabLink = (id: string): string =>
  `${window.location.origin}/collab?id=${id}`;

type Known = { name: string; key?: string; ts: number };
type State = {
  /** Listas que has creado (con clave) o abierto por enlace. */
  lists: Record<string, Known>;
  /** Playlist propia -> lista colaborativa publicada desde ella. */
  byPlaylist: Record<string, string>;
  remember: (id: string, k: Partial<Known> & { name: string }) => void;
  forget: (id: string) => void;
  link: (playlistId: string, id: string) => void;
};

export const useCollab = create<State>()(
  persist(
    (set) => ({
      lists: {},
      byPlaylist: {},
      remember: (id, k) =>
        set((s) => ({
          lists: { ...s.lists, [id]: { ...s.lists[id], ...k, ts: Date.now() } },
        })),
      forget: (id) =>
        set((s) => {
          const { [id]: _g, ...rest } = s.lists;
          void _g;
          return {
            lists: rest,
            byPlaylist: Object.fromEntries(
              Object.entries(s.byPlaylist).filter(([, v]) => v !== id),
            ),
          };
        }),
      link: (playlistId, id) =>
        set((s) => ({ byPlaylist: { ...s.byPlaylist, [playlistId]: id } })),
    }),
    { name: "nivu-collab", storage: createJSONStorage(() => safeLocalStorage) },
  ),
);
