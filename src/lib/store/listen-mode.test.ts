import { beforeEach, describe, expect, it } from "vitest";
import { useListenMode } from "@/lib/store/listen-mode";
import { usePlaybackSettings } from "@/lib/store/playback-settings";
import { useSleepTimer } from "@/lib/store/sleep-timer";
import { usePlaybackStore } from "@/lib/store/playback";

describe("modos de escucha", () => {
  beforeEach(() => {
    useListenMode.setState({ mode: null, snapshot: null });
    usePlaybackSettings.setState({
      crossfadeSec: 0,
      normalizeVolume: false,
      eqEnabled: false,
      eqPreset: "flat",
    });
    usePlaybackStore.setState({ volume: 0.9 });
    useSleepTimer.getState().cancel();
  });
  it("Dormir aplica ajustes, baja el volumen y arma el temporizador; Normal lo restaura", () => {
    useListenMode.getState().apply("sleep");
    expect(usePlaybackSettings.getState().eqPreset).toBe("late");
    expect(usePlaybackSettings.getState().crossfadeSec).toBe(8);
    expect(usePlaybackStore.getState().volume).toBe(0.35);
    expect(useSleepTimer.getState().endsAt).not.toBeNull();
    useListenMode.getState().apply(null);
    expect(usePlaybackSettings.getState().eqEnabled).toBe(false);
    expect(usePlaybackSettings.getState().crossfadeSec).toBe(0);
    expect(usePlaybackStore.getState().volume).toBe(0.9);
    expect(useSleepTimer.getState().endsAt).toBeNull();
  });
  it("cambiar entre modos conserva los ajustes originales", () => {
    useListenMode.getState().apply("gym");
    useListenMode.getState().apply("study");
    useListenMode.getState().apply(null);
    expect(usePlaybackSettings.getState().normalizeVolume).toBe(false);
    expect(usePlaybackStore.getState().volume).toBe(0.9);
  });
});
