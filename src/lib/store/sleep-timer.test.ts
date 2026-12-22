import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSleepTimer, startSleepTimerEngine } from "@/lib/store/sleep-timer";
import { usePlaybackStore } from "@/lib/store/playback";

describe("temporizador para dormir", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useSleepTimer.getState().cancel();
    usePlaybackStore.setState({
      playing: true,
      volume: 0.8,
      queue: [],
      index: -1,
    });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("baja el volumen al final, pausa y restaura el volumen", () => {
    startSleepTimerEngine();
    useSleepTimer.getState().setMinutes(1);
    vi.advanceTimersByTime(40_000); // quedan ~20 s: bajada en curso
    expect(usePlaybackStore.getState().volume).toBeLessThan(0.8);
    expect(usePlaybackStore.getState().playing).toBe(true);
    vi.advanceTimersByTime(25_000);
    expect(usePlaybackStore.getState().playing).toBe(false);
    expect(usePlaybackStore.getState().volume).toBeCloseTo(0.8);
    expect(useSleepTimer.getState().endsAt).toBeNull();
  });

  it("cancelar durante la bajada devuelve el volumen", () => {
    startSleepTimerEngine();
    useSleepTimer.getState().setMinutes(1);
    vi.advanceTimersByTime(45_000);
    useSleepTimer.getState().cancel();
    vi.advanceTimersByTime(1_000);
    expect(usePlaybackStore.getState().volume).toBeCloseTo(0.8);
    expect(usePlaybackStore.getState().playing).toBe(true);
  });
});
