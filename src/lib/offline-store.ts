import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "@/lib/store/safe-storage";

/** Canciones guardadas en el dispositivo para escucharlas sin conexión (Cache API). */
export const OFFLINE_CACHE = "nivu-audio-v1";

export type OfflineMeta = {
  id: string;
  title: string;
  artist: string;
  size: number;
  ts: number;
};

type State = {
  items: Record<string, OfflineMeta>;
  /** Progreso 0..1 de las descargas en curso (-1 = tamaño desconocido). */
  active: Record<string, number>;
  setItem: (m: OfflineMeta) => void;
  dropItem: (id: string) => void;
  clearItems: () => void;
  setActive: (id: string, p: number | null) => void;
};

export const useOffline = create<State>()(
  persist(
    (set) => ({
      items: {},
      active: {},
      setItem: (m) => set((s) => ({ items: { ...s.items, [m.id]: m } })),
      dropItem: (id) =>
        set((s) => {
          const { [id]: _removed, ...rest } = s.items;
          void _removed;
          return { items: rest };
        }),
      clearItems: () => set({ items: {} }),
      setActive: (id, p) =>
        set((s) => {
          const { [id]: _r, ...rest } = s.active;
          void _r;
          return { active: p === null ? rest : { ...rest, [id]: p } };
        }),
    }),
    {
      name: "nivu-offline",
      storage: createJSONStorage(() => safeLocalStorage),
      partialize: (s) => ({ items: s.items }),
    },
  ),
);

export const offlineSupported = (): boolean =>
  typeof caches !== "undefined" && typeof URL !== "undefined";

const urls = new Map<string, string>();
const cacheKey = (id: string) => `/offline/${encodeURIComponent(id)}`;

/** URL local (blob) de una canción descargada, o null si no está guardada. */
export async function getOfflineUrl(id: string): Promise<string | null> {
  if (!offlineSupported() || !useOffline.getState().items[id]) return null;
  const hit = urls.get(id);
  if (hit) return hit;
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    const res = await cache.match(cacheKey(id));
    if (!res) {
      // El navegador borró el archivo: se olvida para volver a usar la red.
      useOffline.getState().dropItem(id);
      return null;
    }
    const url = URL.createObjectURL(await res.blob());
    urls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

export async function putOffline(id: string, blob: Blob): Promise<void> {
  const cache = await caches.open(OFFLINE_CACHE);
  await cache.put(
    cacheKey(id),
    new Response(blob, {
      headers: { "Content-Type": blob.type || "audio/mp4" },
    }),
  );
  const old = urls.get(id);
  if (old) {
    URL.revokeObjectURL(old);
    urls.delete(id);
  }
}

export async function removeOffline(id: string): Promise<void> {
  try {
    const cache = await caches.open(OFFLINE_CACHE);
    await cache.delete(cacheKey(id));
  } finally {
    const u = urls.get(id);
    if (u) URL.revokeObjectURL(u);
    urls.delete(id);
    useOffline.getState().dropItem(id);
  }
}

export async function clearOffline(): Promise<void> {
  if (offlineSupported()) await caches.delete(OFFLINE_CACHE);
  for (const u of urls.values()) URL.revokeObjectURL(u);
  urls.clear();
  useOffline.getState().clearItems();
}
