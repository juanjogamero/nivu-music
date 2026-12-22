import { useEffect } from "react";
import { create } from "zustand";
import { toast } from "sonner";
import { AUDIO_ORIGIN } from "@/lib/platform";
import { getAccessSession } from "@/lib/access";
import { type Account } from "@/lib/account";
import {
  exportSyncSnapshot,
  mergeSyncSnapshot,
  onLibraryChange,
  type SyncSnapshot,
} from "@/lib/web-backend";

/**
 * Copia de seguridad y sincronización de la cuenta.
 *
 * Se guarda en el servidor una «foto» de la biblioteca (Me gusta, listas,
 * álbumes, artistas) y de los ajustes. La biblioteca se fusiona sola: gana lo
 * modificado más tarde. Cada ajuste se trata por separado: si lo cambiaste
 * aquí desde la última sincronización, gana lo de este dispositivo; si no, se
 * adopta lo de la cuenta. El historial de escucha se une sin perder nada.
 */

/** Ajustes que viajan con la cuenta (lo propio del dispositivo, como la caché offline, no). */
export const SYNCED_KEYS = [
  "ytm-playback-settings",
  "ytm-settings",
  "ytm-layout",
  "ytm-home-sections",
  "ytm-pinned-playlists",
  "ytm-playlist-sort",
  "ytm-dislikes",
  "nivu-eq-by-track",
  "nivu-listen-mode",
  "nivu-discovery",
  "nivu-avatar",
  "nivu-listen-heat",
  "nivu-listen-log",
] as const;
const LOG_KEY = "nivu-listen-log";
const META_KEY = "nivu-sync-meta";

type Blob = {
  v: 1;
  at: number;
  library: SyncSnapshot;
  ls: Record<string, string>;
};
type Meta = {
  owner: string;
  rev: number;
  synced: Record<string, string>;
};

export type SyncStatus = {
  state: "idle" | "syncing" | "error";
  last: number | null;
  error: string;
};
export const useSyncStatus = create<SyncStatus>(() => ({
  state: "idle",
  last: null,
  error: "",
}));

function hash(s: string | null): string {
  if (s == null) return "";
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${s.length}:${(h >>> 0).toString(36)}`;
}

const lsGet = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: string | null) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    /* sin almacenamiento */
  }
};

function loadMeta(): Meta {
  try {
    const m = JSON.parse(lsGet(META_KEY) ?? "null") as Meta | null;
    if (m && typeof m.owner === "string") return m;
  } catch {
    /* sin datos */
  }
  return { owner: "", rev: 0, synced: {} };
}
const saveMeta = (m: Meta) => lsSet(META_KEY, JSON.stringify(m));

/** Une dos historiales de escucha sin perder reproducciones. */
export function mergeListenLogs(a: string | null, b: string | null): string {
  type Log = {
    plays: { id: string; ts: number }[];
    days: Record<string, number>;
  };
  const parse = (s: string | null): Log => {
    try {
      const j = JSON.parse(s ?? "null") as Log | null;
      if (j && Array.isArray(j.plays) && j.days) return j;
    } catch {
      /* corrupto */
    }
    return { plays: [], days: {} };
  };
  const x = parse(a);
  const y = parse(b);
  const seen = new Set<string>();
  const plays = [...x.plays, ...y.plays]
    .filter((p) => {
      const k = `${p.id}|${p.ts}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((p, q) => p.ts - q.ts)
    .slice(-4000);
  const days: Record<string, number> = { ...x.days };
  for (const [d, v] of Object.entries(y.days)) {
    days[d] = Math.max(days[d] ?? 0, v);
  }
  return JSON.stringify({ plays, days });
}

const base = () => `${AUDIO_ORIGIN}/me/${getAccessSession()}/sync`;

async function fetchRemote(): Promise<{ rev: number; blob: Blob | null }> {
  const r = await fetch(base(), { cache: "no-store" });
  if (r.status === 404) throw new Error("sesión caducada");
  if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
  return (await r.json()) as { rev: number; blob: Blob | null };
}

let running = false;
let again = false;
let pendingReload = false;

/** Una sincronización completa: trae, fusiona y sube. */
export async function syncNow(account: Account): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  if (!getAccessSession()) return;
  running = true;
  useSyncStatus.setState({ state: "syncing", error: "" });
  try {
    const meta = loadMeta();
    if (meta.owner && meta.owner !== account.uid) {
      // Los ajustes de este dispositivo eran de otra cuenta: no se mezclan.
      for (const k of SYNCED_KEYS) lsSet(k, null);
      meta.synced = {};
      meta.rev = 0;
      pendingReload = true;
    }
    meta.owner = account.uid;

    let adopted = false;
    let libraryChanged = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await fetchRemote();
      if (remote.blob) {
        if (await mergeSyncSnapshot(remote.blob.library ?? {}))
          libraryChanged = true;
        for (const k of SYNCED_KEYS) {
          const rv = remote.blob.ls?.[k];
          if (rv == null) continue;
          const lv = lsGet(k);
          if (k === LOG_KEY) {
            const merged = mergeListenLogs(lv, rv);
            if (merged !== lv) {
              lsSet(k, merged);
              adopted = true;
            }
          } else if (lv == null || hash(lv) === meta.synced[k]) {
            if (rv !== lv) {
              lsSet(k, rv);
              adopted = true;
            }
          }
        }
      }
      const ls: Record<string, string> = {};
      for (const k of SYNCED_KEYS) {
        const v = lsGet(k);
        if (v != null) ls[k] = v;
      }
      const library = await exportSyncSnapshot();
      const blob: Blob = { v: 1, at: Date.now(), library, ls };
      const same =
        remote.blob &&
        hash(JSON.stringify({ l: remote.blob.library, s: remote.blob.ls })) ===
          hash(JSON.stringify({ l: library, s: ls }));
      if (same) {
        meta.rev = remote.rev;
        break;
      }
      const put = await fetch(base(), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rev: remote.rev, blob }),
      });
      if (put.ok) {
        meta.rev = ((await put.json()) as { rev: number }).rev;
        break;
      }
      if (put.status !== 409)
        throw new Error(`El servidor respondió ${put.status}`);
      // 409: otro dispositivo subió algo entre medias; se vuelve a fusionar.
    }
    for (const k of SYNCED_KEYS) meta.synced[k] = hash(lsGet(k));
    saveMeta(meta);
    useSyncStatus.setState({ state: "idle", last: Date.now() });
    if (libraryChanged) window.dispatchEvent(new Event("nivu-library-reload"));
    if (adopted || pendingReload) {
      pendingReload = false;
      // Recién abierta la app se recarga sola; después se avisa para no cortar la música.
      if (performance.now() < 30_000) {
        location.reload();
      } else {
        toast.message("Ajustes actualizados desde otro dispositivo", {
          action: { label: "Recargar", onClick: () => location.reload() },
          duration: 15000,
        });
      }
    }
  } catch (e) {
    useSyncStatus.setState({
      state: "error",
      error: e instanceof Error ? e.message : "No se pudo sincronizar",
    });
  } finally {
    running = false;
    if (again) {
      again = false;
      setTimeout(() => void syncNow(account), 1500);
    }
  }
}

/** Mantiene la cuenta sincronizada mientras la app está abierta. */
export function useAccountSync(account: Account | null) {
  useEffect(() => {
    if (!account) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (ms = 4000) => {
      clearTimeout(timer);
      timer = setTimeout(() => void syncNow(account), ms);
    };
    schedule(800);
    const offLib = onLibraryChange(() => schedule());
    // Los ajustes no avisan al cambiar: se comprueba si algo difiere de la última sincronización.
    const poll = setInterval(() => {
      const meta = loadMeta();
      if (
        SYNCED_KEYS.some(
          (k) => hash(lsGet(k)) !== (meta.synced[k] ?? hash(null)),
        )
      )
        schedule(2000);
    }, 20_000);
    const pull = setInterval(() => {
      if (document.visibilityState === "visible") schedule(100);
    }, 180_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") schedule(500);
    };
    const onOnline = () => schedule(500);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      clearTimeout(timer);
      clearInterval(poll);
      clearInterval(pull);
      offLib();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [account]);
}
