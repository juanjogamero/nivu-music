import { create } from "zustand";
import type { ShelfItem } from "@/lib/innertube/types";
import type { QueueTrack } from "@/lib/store/playback";
import {
  MASHUP_PRESETS,
  clamp,
  type DeckEqValues,
  type MashupPresetId,
} from "@/lib/dj-math";

export type DeckId = "A" | "B";

export type DeckLoop = {
  active: boolean;
  start: number;
  end: number;
};

export type DeckState = {
  track: QueueTrack | null;
  status: "idle" | "loading" | "ready" | "error";
  error?: string;
  playing: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  eq: DeckEqValues;
  filter: number;
  rate: number;
  preservesPitch: boolean;
  cuePoint: number;
  loop: DeckLoop;
  /** Live RMS level [0..1] updated by the engine animation loop when active. */
  level: number;
};

export type DjState = {
  decks: Record<DeckId, DeckState>;
  crossfader: number;
  masterVolume: number;
  autoFading: boolean;

  loadTrack: (deck: DeckId, track: QueueTrack | ShelfItem) => void;
  unloadDeck: (deck: DeckId) => void;
  setDeckStatus: (
    deck: DeckId,
    status: DeckState["status"],
    error?: string,
  ) => void;
  setDeckPlaying: (deck: DeckId, playing: boolean) => void;
  toggleDeck: (deck: DeckId) => void;
  setDeckPosition: (deck: DeckId, position: number) => void;
  setDeckDuration: (deck: DeckId, duration: number) => void;
  setDeckVolume: (deck: DeckId, volume: number) => void;
  toggleDeckMute: (deck: DeckId) => void;
  setDeckEq: (deck: DeckId, band: keyof DeckEqValues, value: number) => void;
  resetDeckEq: (deck: DeckId) => void;
  setDeckFilter: (deck: DeckId, value: number) => void;
  setDeckRate: (deck: DeckId, rate: number) => void;
  setDeckPreservesPitch: (deck: DeckId, preservesPitch: boolean) => void;
  setDeckCuePoint: (deck: DeckId, seconds: number) => void;
  setDeckLoop: (deck: DeckId, loop: Partial<DeckLoop>) => void;
  setDeckLevel: (deck: DeckId, level: number) => void;

  setCrossfader: (value: number) => void;
  setMasterVolume: (value: number) => void;
  setAutoFading: (active: boolean) => void;
  applyPreset: (presetId: MashupPresetId) => void;
};

function toQueueTrack(item: QueueTrack | ShelfItem): QueueTrack | null {
  if ("videoId" in item) return item;
  if (item.kind !== "song" && item.kind !== "video") return null;
  return {
    videoId: item.id,
    title: item.title,
    subtitle: item.subtitle,
    artists: item.artists,
    album: item.album,
    albumId: item.albumId,
    thumbnails: item.thumbnails,
    duration: item.duration,
  };
}

function createInitialDeck(): DeckState {
  return {
    track: null,
    status: "idle",
    error: undefined,
    playing: false,
    position: 0,
    duration: 0,
    volume: 0.85,
    muted: false,
    eq: { low: 0.5, mid: 0.5, high: 0.5 },
    filter: 0,
    rate: 1,
    preservesPitch: true,
    cuePoint: 0,
    loop: { active: false, start: 0, end: 0 },
    level: 0,
  };
}

function updateDeck(
  state: DjState,
  deck: DeckId,
  updater: (current: DeckState) => DeckState,
): Pick<DjState, "decks"> {
  return {
    decks: {
      ...state.decks,
      [deck]: updater(state.decks[deck]),
    },
  };
}

export const useDjStore = create<DjState>((set, get) => ({
  decks: {
    A: createInitialDeck(),
    B: createInitialDeck(),
  },
  crossfader: 0.5,
  masterVolume: 0.9,
  autoFading: false,

  loadTrack: (deck, input) => {
    const track = toQueueTrack(input);
    if (!track) return;
    set((s) =>
      updateDeck(s, deck, (d) => ({
        ...d,
        track,
        status: "loading",
        error: undefined,
        playing: false,
        position: 0,
        duration: track.duration ?? 0,
        cuePoint: 0,
        loop: { active: false, start: 0, end: 0 },
        level: 0,
      })),
    );
  },

  unloadDeck: (deck) =>
    set((s) => updateDeck(s, deck, () => createInitialDeck())),

  setDeckStatus: (deck, status, error) =>
    set((s) => updateDeck(s, deck, (d) => ({ ...d, status, error }))),

  setDeckPlaying: (deck, playing) =>
    set((s) =>
      updateDeck(s, deck, (d) =>
        d.track ? { ...d, playing } : { ...d, playing: false },
      ),
    ),

  toggleDeck: (deck) => {
    const current = get().decks[deck];
    if (!current.track) return;
    get().setDeckPlaying(deck, !current.playing);
  },

  setDeckPosition: (deck, position) =>
    set((s) => updateDeck(s, deck, (d) => ({ ...d, position }))),

  setDeckDuration: (deck, duration) =>
    set((s) => updateDeck(s, deck, (d) => ({ ...d, duration }))),

  setDeckVolume: (deck, volume) =>
    set((s) =>
      updateDeck(s, deck, (d) => ({
        ...d,
        volume: clamp(volume, 0, 1),
        muted: false,
      })),
    ),

  toggleDeckMute: (deck) =>
    set((s) => updateDeck(s, deck, (d) => ({ ...d, muted: !d.muted }))),

  setDeckEq: (deck, band, value) =>
    set((s) =>
      updateDeck(s, deck, (d) => ({
        ...d,
        eq: { ...d.eq, [band]: clamp(value, 0, 1) },
      })),
    ),

  resetDeckEq: (deck) =>
    set((s) =>
      updateDeck(s, deck, (d) => ({
        ...d,
        eq: { low: 0.5, mid: 0.5, high: 0.5 },
        filter: 0,
      })),
    ),

  setDeckFilter: (deck, value) =>
    set((s) =>
      updateDeck(s, deck, (d) => ({ ...d, filter: clamp(value, -1, 1) })),
    ),

  setDeckRate: (deck, rate) =>
    set((s) =>
      updateDeck(s, deck, (d) => ({ ...d, rate: clamp(rate, 0.75, 1.25) })),
    ),

  setDeckPreservesPitch: (deck, preservesPitch) =>
    set((s) => updateDeck(s, deck, (d) => ({ ...d, preservesPitch }))),

  setDeckCuePoint: (deck, seconds) =>
    set((s) =>
      updateDeck(s, deck, (d) => ({
        ...d,
        cuePoint: Math.max(0, seconds),
      })),
    ),

  setDeckLoop: (deck, loop) =>
    set((s) =>
      updateDeck(s, deck, (d) => ({
        ...d,
        loop: { ...d.loop, ...loop },
      })),
    ),

  setDeckLevel: (deck, level) =>
    set((s) => updateDeck(s, deck, (d) => ({ ...d, level }))),

  setCrossfader: (value) => set({ crossfader: clamp(value, 0, 1) }),

  setMasterVolume: (value) => set({ masterVolume: clamp(value, 0, 1) }),

  setAutoFading: (autoFading) => set({ autoFading }),

  applyPreset: (presetId) => {
    const preset = MASHUP_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    set((s) => ({
      crossfader: preset.crossfader,
      decks: {
        A: { ...s.decks.A, eq: { ...preset.eqA }, filter: preset.filterA },
        B: { ...s.decks.B, eq: { ...preset.eqB }, filter: preset.filterB },
      },
    }));
  },
}));
