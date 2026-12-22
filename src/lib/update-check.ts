import { create } from "zustand";

declare const __BUILD_ID__: string;

export const useUpdateAvailable = create<{ available: boolean }>(() => ({
  available: false,
}));

/** Compara la versión cargada con la publicada (version.json) cada 5 min y al volver a la pestaña. */
export function startUpdateCheck(): () => void {
  if (!import.meta.env.PROD) return () => undefined;
  const check = async () => {
    try {
      const r = await fetch(`/version.json?t=${Date.now()}`, {
        cache: "no-store",
      });
      if (!r.ok) return;
      const j = (await r.json()) as { id?: string };
      if (j.id && j.id !== __BUILD_ID__)
        useUpdateAvailable.setState({ available: true });
    } catch {
      /* sin conexión */
    }
  };
  void check();
  const timer = window.setInterval(() => void check(), 300_000);
  const vis = () => document.visibilityState === "visible" && void check();
  document.addEventListener("visibilitychange", vis);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", vis);
  };
}

/** Borra las copias guardadas y recarga para coger la versión nueva. */
export async function applyUpdate(): Promise<void> {
  try {
    const regs = await navigator.serviceWorker?.getRegistrations();
    await Promise.all((regs ?? []).map((r) => r.update()));
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => !k.startsWith("nivu-audio"))
        .map((k) => caches.delete(k)),
    );
  } catch {
    /* seguimos con la recarga */
  }
  location.reload();
}
