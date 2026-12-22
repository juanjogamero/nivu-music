import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "./safe-storage";
import { EQ_PRESETS, usePlaybackSettings } from "@/lib/store/playback-settings";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";

type Saved = number[];

/** Ajustes del ecualizador recordados por canción. */
export const useEqByTrack = create<{
  byId: Record<string, Saved>;
  save: (id: string, gains: number[]) => void;
  forget: (id: string) => void;
}>()(
  persist(
    (set) => ({
      byId: {},
      save: (id, gains) => set((s) => ({ byId: { ...s.byId, [id]: gains } })),
      forget: (id) =>
        set((s) => {
          const { [id]: _drop, ...rest } = s.byId;
          return { byId: rest };
        }),
    }),
    {
      name: "nivu-eq-by-track",
      storage: createJSONStorage(() => safeLocalStorage),
    },
  ),
);

let lastGlobal: { enabled: boolean; preset: string; gains: number[] } | null =
  null;

/**
 * Al cambiar de canción aplica el ecualizador que guardaste para ella; al pasar
 * a otra sin ajuste propio vuelve al ecualizador general.
 */
export function startEqPerTrack(): () => void {
  let lastId: string | undefined;
  const apply = () => {
    const t = currentTrack(usePlaybackStore.getState());
    const id = t?.videoId;
    if (id === lastId) return;
    lastId = id;
    const saved = id ? useEqByTrack.getState().byId[id] : undefined;
    const ps = usePlaybackSettings.getState();
    if (saved) {
      lastGlobal ??= {
        enabled: ps.eqEnabled,
        preset: ps.eqPreset,
        gains: [...ps.eqCustomGains],
      };
      usePlaybackSettings.setState({
        eqEnabled: true,
        eqPreset: "custom",
        eqCustomGains: [...saved],
      });
    } else if (lastGlobal) {
      usePlaybackSettings.setState({
        eqEnabled: lastGlobal.enabled,
        eqPreset: lastGlobal.preset as never,
        eqCustomGains: lastGlobal.gains,
      });
      lastGlobal = null;
    }
  };
  apply();
  return usePlaybackStore.subscribe(apply);
}

export const flatGains = () => [...EQ_PRESETS.flat];
