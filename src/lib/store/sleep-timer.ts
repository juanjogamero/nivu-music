import { useEffect } from "react";
import { create } from "zustand";
import { usePlaybackStore } from "@/lib/store/playback";

/** Duración de la bajada de volumen antes de pausar. */
export const FADE_SECONDS = 30;

type SleepState = {
  /** Momento (ms) en que se pausa; null si no hay temporizador por tiempo. */
  endsAt: number | null;
  /** Pausar al terminar la canción actual (guarda su id). */
  endOfTrackFor: string | null;
  setMinutes: (m: number) => void;
  setEndOfTrack: () => void;
  cancel: () => void;
};

export const useSleepTimer = create<SleepState>((set) => ({
  endsAt: null,
  endOfTrackFor: null,
  setMinutes: (m) =>
    set({ endsAt: Date.now() + m * 60_000, endOfTrackFor: null }),
  setEndOfTrack: () => {
    const s = usePlaybackStore.getState();
    const id = s.index >= 0 ? (s.queue[s.index]?.videoId ?? null) : null;
    set({ endOfTrackFor: id, endsAt: null });
  },
  cancel: () => set({ endsAt: null, endOfTrackFor: null }),
}));

/**
 * Motor del temporizador (se monta una vez en el motor de audio): en los
 * últimos segundos baja el volumen poco a poco, pausa y restaura el volumen.
 */
export function useSleepTimerEngine() {
  useEffect(() => startSleepTimerEngine(), []);
}

/** Arranca el motor; devuelve la función que lo detiene. */
export function startSleepTimerEngine(): () => void {
  {
    let baseVolume: number | null = null;
    const restore = () => {
      if (baseVolume !== null) {
        usePlaybackStore.setState({ volume: baseVolume });
        baseVolume = null;
      }
    };
    const finish = () => {
      usePlaybackStore.getState().setPlaying(false);
      restore();
      useSleepTimer.getState().cancel();
    };
    const id = setInterval(() => {
      const t = useSleepTimer.getState();
      const pb = usePlaybackStore.getState();
      if (t.endOfTrackFor) {
        const cur = pb.index >= 0 ? pb.queue[pb.index]?.videoId : null;
        if (cur !== t.endOfTrackFor) finish();
        return;
      }
      if (t.endsAt === null) {
        restore(); // cancelado durante la bajada
        return;
      }
      const left = (t.endsAt - Date.now()) / 1000;
      if (left <= 0) {
        finish();
        return;
      }
      if (left <= FADE_SECONDS && pb.playing) {
        if (baseVolume === null) baseVolume = pb.volume;
        usePlaybackStore.setState({
          volume: baseVolume * (left / FADE_SECONDS),
        });
      }
    }, 500);
    return () => {
      clearInterval(id);
      restore();
    };
  }
}
