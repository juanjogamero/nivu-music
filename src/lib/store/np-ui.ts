import { create } from "zustand";

export type NpTab = "art" | "lyrics" | "queue";

/** Pestaña visible en «Reproduciendo» (portada, letra o cola) y diálogo del ecualizador. */
export const useNpUi = create<{
  tab: NpTab;
  setTab: (t: NpTab) => void;
  eqOpen: boolean;
  setEqOpen: (v: boolean) => void;
}>((set) => ({
  tab: "art",
  setTab: (tab) => set({ tab }),
  eqOpen: false,
  setEqOpen: (eqOpen) => set({ eqOpen }),
}));
