import { useEffect } from "react";
import { invoke, isTauri } from "@/lib/platform";
import { isGuestUid } from "@/lib/guest";

type UnlistenFn = () => void;
import { useAuth } from "@/hooks/useAuth";
import { db } from "@/firebase/config";
import { getCurrentUser } from "@/firebase/auth";
import { syncLibraryToFirestore } from "@/lib/library-sync";
import type { SyncProgress } from "@/lib/library-local";

type SyncProgressListener = (progress: SyncProgress) => void;

export function listenSyncProgress(
  listener: SyncProgressListener,
): Promise<UnlistenFn> {
  if (!isTauri()) return Promise.resolve(() => {});
  return import("@tauri-apps/api/event").then(({ listen }) =>
    listen<SyncProgress>("sync_progress", (event) => {
      listener(event.payload);
    }),
  );
}

export async function syncLibraryNow(): Promise<void> {
  const uid = getCurrentUser()?.uid;
  if (!uid || isGuestUid(uid))
    throw new Error("Inicia sesión para sincronizar la biblioteca.");
  await syncLibraryToFirestore(db, uid, true);
}

export function useLibrarySync(): void {
  const { user } = useAuth();

  useEffect(() => {
    if (!user || isGuestUid(user.uid)) return;

    let stopped = false;

    const syncIfDue = async () => {
      if (stopped) return;
      try {
        await syncLibraryToFirestore(db, user.uid);
      } catch (error) {
        await invoke("library_report_sync_progress", {
          total: 0,
          processed: 0,
          status: "error",
          message: String(error),
        }).catch(() => undefined);
        console.error("ARMORY library sync failed:", error);
      }
    };

    void syncIfDue();
    window.addEventListener("online", syncIfDue);

    return () => {
      stopped = true;
      window.removeEventListener("online", syncIfDue);
    };
  }, [user]);
}
