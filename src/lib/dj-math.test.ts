import { describe, expect, it } from "vitest";
import {
  MASHUP_PRESETS,
  clamp,
  crossfaderGains,
  eqKnobToDb,
  filterKnobToBiquad,
  nudgePosition,
} from "./dj-math";

describe("dj-math", () => {
  it("clamps invalid and out-of-range numbers", () => {
    expect(clamp(1.5, 0, 1)).toBe(1);
    expect(clamp(-0.2, 0, 1)).toBe(0);
    expect(clamp(Number.NaN, 0, 1)).toBe(0);
  });

  it("computes equal-power crossfader gains", () => {
    const left = crossfaderGains(0);
    expect(left.gainA).toBeCloseTo(1, 5);
    expect(left.gainB).toBeCloseTo(0, 5);

    const center = crossfaderGains(0.5);
    expect(center.gainA).toBeCloseTo(Math.SQRT1_2, 5);
    expect(center.gainB).toBeCloseTo(Math.SQRT1_2, 5);
    expect(center.gainA ** 2 + center.gainB ** 2).toBeCloseTo(1, 5);

    const right = crossfaderGains(1);
    expect(right.gainA).toBeCloseTo(0, 5);
    expect(right.gainB).toBeCloseTo(1, 5);
  });

  it("maps EQ knob values to kill (-26dB), flat (0dB), and boost (+6dB)", () => {
    expect(eqKnobToDb(0)).toBe(-26);
    expect(eqKnobToDb(0.5)).toBe(0);
    expect(eqKnobToDb(1)).toBe(6);
  });

  it("maps bipolar filter knob to allpass, lowpass, and highpass", () => {
    expect(filterKnobToBiquad(0).type).toBe("allpass");
    expect(filterKnobToBiquad(0.02).type).toBe("allpass");

    const lp = filterKnobToBiquad(-1);
    expect(lp.type).toBe("lowpass");
    expect(lp.frequency).toBeCloseTo(140, 1);

    const hp = filterKnobToBiquad(1);
    expect(hp.type).toBe("highpass");
    expect(hp.frequency).toBeCloseTo(6500, 1);
  });

  it("clamps nudged playback positions within track bounds", () => {
    expect(nudgePosition(10, -15, 120)).toBe(0);
    expect(nudgePosition(115, 10, 120)).toBe(120);
    expect(nudgePosition(42, 0.25, 120)).toBeCloseTo(42.25, 5);
  });

  it("defines valid mashup presets", () => {
    expect(MASHUP_PRESETS.length).toBeGreaterThanOrEqual(3);
    for (const preset of MASHUP_PRESETS) {
      expect(preset.crossfader).toBeGreaterThanOrEqual(0);
      expect(preset.crossfader).toBeLessThanOrEqual(1);
    }
  });
});
