import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { onWifi } from "@/lib/network";
import { safeLocalStorage } from "./safe-storage";

/**
 * Calidad del audio. YouTube solo da Opus de ~50, ~70 y ~130-160 kbps sin
 * Premium, así que hay tres niveles reales (no hay «lossless»).
 */
export type Quality = "low" | "normal" | "high";

export const QUALITY_LABELS: Record<Quality, string> = {
  low: "Baja",
  normal: "Normal",
  high: "Alta",
};
export const QUALITY_HINT: Record<Quality, string> = {
  low: "≈ 50 kbps · ahorra datos",
  normal: "≈ 70 kbps",
  high: "≈ 130–160 kbps · lo mejor que da YouTube",
};

type State = {
  /** Con wifi o cable. */
  wifi: Quality;
  /** Con datos móviles (o con el «ahorro de datos» del navegador). */
  cellular: Quality;
  /** Canciones descargadas para escuchar sin conexión. */
  download: Quality;
  setWifi: (q: Quality) => void;
  setCellular: (q: Quality) => void;
  setDownload: (q: Quality) => void;
};

export const useAudioQuality = create<State>()(
  persist(
    (set) => ({
      wifi: "high",
      cellular: "normal",
      download: "high",
      setWifi: (wifi) => set({ wifi }),
      setCellular: (cellular) => set({ cellular }),
      setDownload: (download) => set({ download }),
    }),
    {
      name: "nivu-audio-quality",
      storage: createJSONStorage(() => safeLocalStorage),
    },
  ),
);

/** La calidad que toca ahora mismo según la red. */
export function streamQuality(): Quality {
  const s = useAudioQuality.getState();
  return onWifi() ? s.wifi : s.cellular;
}
