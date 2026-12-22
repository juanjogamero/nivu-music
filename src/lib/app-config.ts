import { create } from "zustand";
import { AUDIO_ORIGIN, ACCESS_REQUIRED } from "@/lib/platform";

/** Ajustes públicos de la plataforma que cambia la administración: mantenimiento y anuncio. */
export type AppConfig = {
  maintenance: { on: boolean; message: string };
  announcement: { on: boolean; text: string; id: string };
};

export const useAppConfig = create<AppConfig>(() => ({
  maintenance: { on: false, message: "" },
  announcement: { on: false, text: "", id: "" },
}));

export async function refreshAppConfig(): Promise<void> {
  if (!ACCESS_REQUIRED) return;
  try {
    const r = await fetch(`${AUDIO_ORIGIN}/app/config`, { cache: "no-store" });
    if (!r.ok) return;
    const j = (await r.json()) as Partial<AppConfig>;
    useAppConfig.setState({
      maintenance: j.maintenance ?? { on: false, message: "" },
      announcement: j.announcement ?? { on: false, text: "", id: "" },
    });
  } catch {
    /* sin conexión: se queda lo último que se supo */
  }
}

export function startAppConfigPolling(): () => void {
  let timer: number | undefined;
  const loop = async () => {
    if (document.visibilityState === "visible") await refreshAppConfig();
    timer = window.setTimeout(() => void loop(), 60_000);
  };
  void loop();
  const vis = () =>
    document.visibilityState === "visible" && void refreshAppConfig();
  document.addEventListener("visibilitychange", vis);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", vis);
  };
}
