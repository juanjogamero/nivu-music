import { create } from "zustand";
import { usePlaybackStore } from "@/lib/store/playback";

/**
 * «Zonas más escuchadas»: mapa de calor propio de cada canción, calculado en
 * este dispositivo con lo que sueltas y repites. Nada sale de aquí.
 */
export const BINS = 40;
const KEY = "nivu-listen-heat";
const MAX_SONGS = 300;

type Heat = Record<string, number[]>;

function load(): Heat {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Heat;
  } catch {
    return {};
  }
}

export const useListenHeat = create<{ heat: Heat }>(() => ({ heat: {} }));

/** Suma `seconds` de escucha en la franja de `position` de una canción. */
export function addListen(
  heat: Heat,
  id: string,
  position: number,
  duration: number,
  seconds: number,
): void {
  if (!(duration > 0)) return;
  const bins = (heat[id] ??= new Array<number>(BINS).fill(0));
  const i = Math.min(
    BINS - 1,
    Math.max(0, Math.floor((position / duration) * BINS)),
  );
  bins[i] += seconds;
}

/** Normaliza a 0..1; null si aún no hay información suficiente o es una línea plana. */
export function heatShape(bins: number[] | undefined): number[] | null {
  if (!bins) return null;
  const max = Math.max(...bins);
  const total = bins.reduce((a, b) => a + b, 0);
  if (max <= 0) return null;
  // Se necesita haber recorrido la mayor parte de la canción...
  if (bins.filter((b) => b > 0).length < BINS * 0.6) return null;
  // ...y que haya zonas claramente más repetidas que el resto.
  if (max < (total / BINS) * 1.25) return null;
  return bins.map((b) => b / max);
}

/** Arranca la grabación; devuelve la función que la detiene. */
export function startHeatRecorder(): () => void {
  let heat = load();
  let dirty = false;
  let prev: { id: string; pos: number } | null = null;
  const unsub = usePlaybackStore.subscribe((s) => {
    const t = s.index >= 0 ? s.queue[s.index] : undefined;
    if (!t || !s.playing || s.status !== "ready" || !(s.duration > 0)) {
      prev = null;
      return;
    }
    if (prev && prev.id === t.videoId) {
      const d = s.position - prev.pos;
      if (d > 0 && d <= 2) {
        addListen(heat, t.videoId, s.position, s.duration, d);
        dirty = true;
      }
    }
    prev = { id: t.videoId, pos: s.position };
  });
  const save = () => {
    if (!dirty) return;
    dirty = false;
    const ids = Object.keys(heat);
    if (ids.length > MAX_SONGS) {
      // Se descartan las canciones con menos escucha acumulada.
      const sum = (id: string) => heat[id].reduce((a, b) => a + b, 0);
      ids.sort((a, b) => sum(b) - sum(a));
      heat = Object.fromEntries(
        ids.slice(0, MAX_SONGS).map((id) => [id, heat[id]]),
      );
    }
    try {
      localStorage.setItem(KEY, JSON.stringify(heat));
    } catch {
      /* almacenamiento lleno o bloqueado: se sigue sin guardar */
    }
    useListenHeat.setState({ heat: { ...heat } });
  };
  useListenHeat.setState({ heat: { ...heat } });
  const timer = setInterval(save, 10_000);
  const onHide = () => save();
  window.addEventListener("pagehide", onHide);
  return () => {
    unsub();
    clearInterval(timer);
    window.removeEventListener("pagehide", onHide);
    save();
  };
}
