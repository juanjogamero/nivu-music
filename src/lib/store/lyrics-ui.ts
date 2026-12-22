import { create } from "zustand";

/** Si la vista de letras (pantalla completa) está abierta. */
export const useLyricsUi = create<{ open: boolean; setOpen: (v: boolean) => void }>(
  (set) => ({ open: false, setOpen: (open) => set({ open }) }),
);
