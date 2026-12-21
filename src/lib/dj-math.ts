export type MashupPresetId =
  | "balanced"
  | "vocalB_beatA"
  | "vocalA_beatB"
  | "dropReadyA";

export type DeckEqValues = {
  low: number;
  mid: number;
  high: number;
};

export type MashupPreset = {
  id: MashupPresetId;
  label: string;
  description: string;
  crossfader: number;
  eqA: DeckEqValues;
  eqB: DeckEqValues;
  filterA: number;
  filterB: number;
};

export const MASHUP_PRESETS: readonly MashupPreset[] = [
  {
    id: "balanced",
    label: "Mezcla 50/50",
    description: "EQ plano y crossfader centrado para mezclar libremente.",
    crossfader: 0.5,
    eqA: { low: 0.5, mid: 0.5, high: 0.5 },
    eqB: { low: 0.5, mid: 0.5, high: 0.5 },
    filterA: 0,
    filterB: 0,
  },
  {
    id: "vocalB_beatA",
    label: "Voz B + Base A",
    description: "Graves del Deck A como base y voz/melodía del Deck B encima.",
    crossfader: 0.5,
    eqA: { low: 0.62, mid: 0.4, high: 0.44 },
    eqB: { low: 0.04, mid: 0.68, high: 0.64 },
    filterA: 0,
    filterB: 0.14,
  },
  {
    id: "vocalA_beatB",
    label: "Voz A + Base B",
    description: "Graves del Deck B como base y voz/melodía del Deck A encima.",
    crossfader: 0.5,
    eqA: { low: 0.04, mid: 0.68, high: 0.64 },
    eqB: { low: 0.62, mid: 0.4, high: 0.44 },
    filterA: 0.14,
    filterB: 0,
  },
  {
    id: "dropReadyA",
    label: "Subida B → Drop",
    description: "Filtra graves de B para preparar la entrada sobre el Deck A.",
    crossfader: 0.42,
    eqA: { low: 0.56, mid: 0.5, high: 0.5 },
    eqB: { low: 0.1, mid: 0.58, high: 0.62 },
    filterA: 0,
    filterB: 0.36,
  },
];

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Equal-power crossfader law across [0, 1].
 * 0 -> full Deck A, 0.5 -> equal power blend, 1 -> full Deck B.
 */
export function crossfaderGains(crossfader: number): {
  gainA: number;
  gainB: number;
} {
  const t = clamp(crossfader, 0, 1);
  return {
    gainA: Math.cos((t * Math.PI) / 2),
    gainB: Math.sin((t * Math.PI) / 2),
  };
}

/**
 * Maps a normalized EQ knob [0, 1] (0.5 = flat) to dB gain [-26, +6].
 * Bottoming out a band acts as an effective DJ kill switch (-26 dB).
 */
export function eqKnobToDb(value: number): number {
  const v = clamp(value, 0, 1);
  if (v <= 0.5) {
    return ((v / 0.5) - 1) * 26;
  }
  return ((v - 0.5) / 0.5) * 6;
}

/**
 * Maps a bipolar DJ filter knob [-1, 1] into a BiquadFilter configuration.
 * Around 0 (|v| < 0.04) the filter is bypassed via allpass.
 */
export function filterKnobToBiquad(value: number): {
  type: "lowpass" | "highpass" | "allpass";
  frequency: number;
  q: number;
} {
  const v = clamp(value, -1, 1);
  if (Math.abs(v) < 0.04) {
    return { type: "allpass", frequency: 1000, q: 0.7 };
  }
  if (v < 0) {
    const norm = (Math.abs(v) - 0.04) / 0.96;
    const frequency = 18000 * Math.pow(140 / 18000, norm);
    return { type: "lowpass", frequency, q: 1.4 };
  }
  const norm = (v - 0.04) / 0.96;
  const frequency = 40 * Math.pow(6500 / 40, norm);
  return { type: "highpass", frequency, q: 1.4 };
}

/** Computes a safe clamped position after nudging forward/backward. */
export function nudgePosition(
  currentTime: number,
  deltaSec: number,
  duration: number,
): number {
  const base = Number.isFinite(currentTime) ? currentTime : 0;
  const max = Number.isFinite(duration) && duration > 0 ? duration : Infinity;
  return clamp(base + deltaSec, 0, max);
}
