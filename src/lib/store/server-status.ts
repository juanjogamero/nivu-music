import { create } from "zustand";
import { fetchStreamStatus } from "@/lib/stream";

export type ServerState = {
  /** ok = responde; blocked = YouTube bloquea; down = no responde; unknown = aún sin datos */
  state: "unknown" | "ok" | "blocked" | "down";
  retryIn: number;
  exit?: "movil" | "warp" | "directo";
  checkedAt: number;
  fails: number;
};

export const useServerStatus = create<ServerState>(() => ({
  state: "unknown",
  retryIn: 0,
  checkedAt: 0,
  fails: 0,
}));

export async function refreshServerStatus(): Promise<void> {
  const st = await fetchStreamStatus();
  const prev = useServerStatus.getState();
  if (!st) {
    const fails = prev.fails + 1;
    useServerStatus.setState({
      fails,
      checkedAt: Date.now(),
      // un fallo suelto puede ser un parpadeo de red
      state: fails >= 2 ? "down" : prev.state,
    });
    return;
  }
  useServerStatus.setState({
    state: st.blocked ? "blocked" : "ok",
    retryIn: st.retryIn,
    exit: st.exit,
    checkedAt: Date.now(),
    fails: 0,
  });
}

/** Consulta el servidor cada 30 s (cada 10 s si está bloqueado) mientras la pestaña está visible. */
export function startServerStatusPolling(): () => void {
  let timer: number | undefined;
  const loop = async () => {
    if (document.visibilityState === "visible") await refreshServerStatus();
    const wait =
      useServerStatus.getState().state === "blocked" ? 10_000 : 30_000;
    timer = window.setTimeout(() => void loop(), wait);
  };
  void loop();
  const vis = () =>
    document.visibilityState === "visible" && void refreshServerStatus();
  document.addEventListener("visibilitychange", vis);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", vis);
  };
}
