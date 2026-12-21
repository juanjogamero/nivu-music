import { useEffect } from "react";
import { invoke } from "@/lib/platform";
import { toast } from "sonner";
import { getCurrentUser } from "@/firebase/auth";
import { formatBytes } from "@/lib/format";
import { readLocalLibrary } from "@/lib/library-sync";
import { queryClient } from "@/lib/query-client";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import {
  useSettingsStore,
  type CacheAutoCleanPeriod,
} from "@/lib/store/settings";

/** How long after the last completed sweep the next one comes due.
 *  Exported so the Storage settings row can show the same next-run time
 *  the sweep itself computes — one source of truth for the cadence. */
export const PERIOD_MS: Record<Exclude<CacheAutoCleanPeriod, "off">, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

/** How often the hook re-checks whether a sweep is due. Cheap no-op
 *  (two localStorage reads) between due dates. */
const TICK_MS = 30 * 60 * 1000;

async function sweep(): Promise<void> {
  const { cacheAutoClean, lastCacheCleanAt } = useSettingsStore.getState();
  if (cacheAutoClean === "off") return;
  if (Date.now() - lastCacheCleanAt < PERIOD_MS[cacheAutoClean]) return;

  const user = getCurrentUser();
  if (!user) return;

  let library;
  try {
    library = await readLocalLibrary();
  } catch (error) {
    console.warn("[cache-autoclean] local library read failed:", error);
    return;
  }

  const libraryIds = new Set([
    ...library.savedsong.map((song) => song.videoId),
    ...library.savedplaylist.flatMap((playlist) =>
      playlist.songs.map((song) => song.id),
    ),
  ]);
  // An empty protected set may be a transient Firestore state. Never
  // interpret it as permission to delete the entire cache.
  if (libraryIds.size === 0) return;

  const cache = await invoke<{ videoId: string }[]>("list_cache").catch(
    (error) => {
      console.warn("[cache-autoclean] cache list failed:", error);
      return null;
    },
  );
  if (!cache || cache.length === 0) return;

  // Leave the now-playing track alone even if it isn't saved in NIVU Music —
  // its cache file may still be mid-download, and yanking it just
  // forces a pointless re-stream on the next seek.
  const playingId = currentTrack(usePlaybackStore.getState())?.videoId;
  const targets = cache
    .filter((e) => !libraryIds.has(e.videoId) && e.videoId !== playingId)
    .map((e) => e.videoId);

  if (targets.length === 0) {
    // Nothing to delete still counts as a completed sweep — without
    // the stamp we'd re-walk the whole library on every tick until
    // the next period boundary.
    useSettingsStore.getState().markCacheCleaned();
    return;
  }

  const freed = await invoke<number>("delete_cache_entries", {
    videoIds: targets,
  });
  useSettingsStore.getState().markCacheCleaned();
  // Refresh any open Settings cache list.
  void queryClient.invalidateQueries({ queryKey: ["cache-list"] });
  toast.info(
    `Limpieza de caché: ${targets.length} ${targets.length === 1 ? "canción eliminada" : "canciones eliminadas"} · ${formatBytes(freed)} liberados`,
  );
}

/**
 * Background sweep that deletes cached tracks missing from the user's
 * ARMORY saved songs and playlists, on the cadence picked in
 * Settings. Mounted once in AppShell (main window only — the floating
 * player has its own React root and must not double-run this).
 *
 * The first check is delayed ~20 s so launch isn't competing with
 * startup network activity;
 * after that a 30-min interval catches long-running sessions.
 */
export function useCacheAutoClean(): void {
  const period = useSettingsStore((s) => s.cacheAutoClean);
  useEffect(() => {
    if (period === "off") return;
    const run = () => {
      void sweep().catch((e) => {
        console.warn("[cache-autoclean] sweep failed:", e);
      });
    };
    const first = window.setTimeout(run, 20_000);
    const every = window.setInterval(run, TICK_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [period]);
}
