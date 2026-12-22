import { create } from "zustand";

export type NpTab = "art" | "lyrics" | "queue";
export type NpMode = "karaoke" | "car" | null;

/** Pestaña visible en «Reproduciendo» (portada, letra o cola) y diálogo del ecualizador. */
export const useNpUi = create<{
  tab: NpTab;
  mode: NpMode;
  setMode: (m: NpMode) => void;
  setTab: (t: NpTab) => void;
  eqOpen: boolean;
  setEqOpen: (v: boolean) => void;
}>((set) => ({
  tab: "art",
  mode: null,
  setMode: (mode) => set({ mode }),
  setTab: (tab) => set({ tab }),
  eqOpen: false,
  setEqOpen: (eqOpen) => set({ eqOpen }),
}));
