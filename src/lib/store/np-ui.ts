import { create } from "zustand";

export type NpTab = "art" | "lyrics" | "queue";
export type NpMode = "karaoke" | "car" | null;

/** Pestaña visible en «Reproduciendo» (portada, letra o cola) y diálogo del ecualizador. */
const VIZ_KEY = "nivu-visualizer";
const readViz = (): boolean => {
  try {
    return localStorage.getItem(VIZ_KEY) === "1";
  } catch {
    return false;
  }
};

export const useNpUi = create<{
  tab: NpTab;
  mode: NpMode;
  setMode: (m: NpMode) => void;
  setTab: (t: NpTab) => void;
  /** Visualizador de audio sobre la portada. */
  viz: boolean;
  setViz: (v: boolean) => void;
  eqOpen: boolean;
  setEqOpen: (v: boolean) => void;
}>((set) => ({
  tab: "art",
  mode: null,
  setMode: (mode) => set({ mode }),
  setTab: (tab) => set({ tab }),
  viz: readViz(),
  setViz: (viz) => {
    try {
      localStorage.setItem(VIZ_KEY, viz ? "1" : "0");
    } catch {
      /* modo privado */
    }
    set({ viz });
  },
  eqOpen: false,
  setEqOpen: (eqOpen) => set({ eqOpen }),
}));
