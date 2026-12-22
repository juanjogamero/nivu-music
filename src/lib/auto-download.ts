import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "@/lib/store/safe-storage";
import { downloadMany } from "@/lib/offline";
import { useOffline, offlineSupported } from "@/lib/offline-store";
import { streamIdFor } from "@/lib/offline";
import type { SavedSong } from "@/firebase/library";

export const AUTO_DL_MAX = 100;

export const useAutoDownload = create<{
  enabled: boolean;
  wifiOnly: boolean;
  setEnabled: (v: boolean) => void;
  setWifiOnly: (v: boolean) => void;
}>()(
  persist(
    (set) => ({
      enabled: false,
      wifiOnly: true,
      setEnabled: (enabled) => set({ enabled }),
      setWifiOnly: (wifiOnly) => set({ wifiOnly }),
    }),
    {
      name: "nivu-auto-download",
      storage: createJSONStorage(() => safeLocalStorage),
    },
  ),
);

type NetInfo = { type?: string; saveData?: boolean };

/** ¿Hay wifi (o cable)? Si el navegador no lo dice (iPhone), se asume que sí. */
export function onWifi(): boolean {
  const c = (navigator as unknown as { connection?: NetInfo }).connection;
  if (!c) return true;
  if (c.saveData) return false;
  if (!c.type || c.type === "unknown" || c.type === "other") return true;
  return c.type === "wifi" || c.type === "ethernet";
}

let running = false;
let lastTry = 0;

/** Baja las canciones «Me gusta» que aún no están guardadas (las más recientes primero). */
export async function syncLikedDownloads(songs: SavedSong[]): Promise<void> {
  const { enabled, wifiOnly } = useAutoDownload.getState();
  if (!enabled || running || !offlineSupported()) return;
  if (wifiOnly && !onWifi()) return;
  const have = useOffline.getState().items;
  const todo = songs
    .slice(0, AUTO_DL_MAX)
    .filter((s) => !have[streamIdFor(s.videoId)])
    .map((s) => ({ id: s.videoId, title: s.title, artist: s.artistName }));
  if (todo.length === 0) return;
  if (Date.now() - lastTry < 120_000) return;
  lastTry = Date.now();
  running = true;
  try {
    await downloadMany(todo.slice(0, 10), { silent: true }); // de 10 en 10 para no saturar el servidor
  } finally {
    running = false;
  }
}
