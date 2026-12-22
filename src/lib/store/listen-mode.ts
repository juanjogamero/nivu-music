import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "./safe-storage";
import {
  usePlaybackSettings,
  type EqPreset,
} from "@/lib/store/playback-settings";
import { useDiscoveryStore } from "@/lib/store/discovery";
import { useSleepTimer } from "@/lib/store/sleep-timer";
import { usePlaybackStore } from "@/lib/store/playback";

export type ListenModeId = "gym" | "study" | "sleep";

export type ListenModeDef = {
  id: ListenModeId;
  label: string;
  hint: string;
  crossfade: number;
  normalize: boolean;
  eq: EqPreset;
  /** 0 = lo que ya conoces, 1 = descubrir. */
  discover: number;
  /** Volumen máximo del reproductor (0..1); null = no se toca. */
  volumeCap: number | null;
  sleepMinutes: number | null;
};

export const LISTEN_MODES: ListenModeDef[] = [
  {
    id: "gym",
    label: "Gimnasio",
    hint: "Graves marcados, sin pausas entre canciones",
    crossfade: 2,
    normalize: true,
    eq: "bass",
    discover: 0.35,
    volumeCap: null,
    sleepMinutes: null,
  },
  {
    id: "study",
    label: "Estudio",
    hint: "Sonido suave, voces claras y música conocida",
    crossfade: 5,
    normalize: true,
    eq: "vocal",
    discover: 0.1,
    volumeCap: 0.5,
    sleepMinutes: null,
  },
  {
    id: "sleep",
    label: "Dormir",
    hint: "Agudos suaves, fundido largo y se apaga a los 30 min",
    crossfade: 8,
    normalize: true,
    eq: "late",
    discover: 0.1,
    volumeCap: 0.35,
    sleepMinutes: 30,
  },
];

type Snapshot = {
  crossfadeSec: number;
  normalizeVolume: boolean;
  eqEnabled: boolean;
  eqPreset: EqPreset;
  discover: number;
  volume: number;
};

type State = {
  mode: ListenModeId | null;
  /** Ajustes de antes de activar el primer modo, para volver con «Normal». */
  snapshot: Snapshot | null;
  apply: (id: ListenModeId | null) => void;
};

export const useListenMode = create<State>()(
  persist(
    (set, get) => ({
      mode: null,
      snapshot: null,
      apply: (id) => {
        const ps = usePlaybackSettings.getState();
        const snap =
          get().snapshot ??
          ({
            crossfadeSec: ps.crossfadeSec,
            normalizeVolume: ps.normalizeVolume,
            eqEnabled: ps.eqEnabled,
            eqPreset: ps.eqPreset,
            discover: useDiscoveryStore.getState().level,
            volume: usePlaybackStore.getState().volume,
          } satisfies Snapshot);
        if (id === null) {
          const s = get().snapshot;
          if (s) {
            ps.setCrossfadeSec(s.crossfadeSec);
            ps.setNormalizeVolume(s.normalizeVolume);
            ps.setEqEnabled(s.eqEnabled);
            ps.setEqPreset(s.eqPreset);
            useDiscoveryStore.getState().setLevel(s.discover);
            usePlaybackStore.getState().setVolume(s.volume);
          }
          useSleepTimer.getState().cancel();
          set({ mode: null, snapshot: null });
          return;
        }
        const m = LISTEN_MODES.find((x) => x.id === id);
        if (!m) return;
        ps.setCrossfadeSec(m.crossfade);
        ps.setNormalizeVolume(m.normalize);
        ps.setEqEnabled(true);
        ps.setEqPreset(m.eq);
        useDiscoveryStore.getState().setLevel(m.discover);
        const vol = usePlaybackStore.getState().volume;
        if (m.volumeCap !== null && vol > m.volumeCap) {
          usePlaybackStore.getState().setVolume(m.volumeCap);
        }
        if (m.sleepMinutes !== null) {
          useSleepTimer.getState().setMinutes(m.sleepMinutes);
        } else {
          useSleepTimer.getState().cancel();
        }
        set({ mode: id, snapshot: snap });
      },
    }),
    {
      name: "nivu-listen-mode",
      storage: createJSONStorage(() => safeLocalStorage),
    },
  ),
);
