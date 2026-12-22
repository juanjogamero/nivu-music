import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { safeLocalStorage } from "./safe-storage";

/** 0 = lo que ya conoces, 1 = descubrir cosas nuevas. Afecta a «Para ti». */
type State = {
  level: number;
  setLevel: (v: number) => void;
};

export const useDiscoveryStore = create<State>()(
  persist(
    (set) => ({
      level: 0.5,
      setLevel: (v) => set({ level: Math.max(0, Math.min(1, v)) }),
    }),
    {
      name: "nivu-discovery",
      storage: createJSONStorage(() => safeLocalStorage),
    },
  ),
);
