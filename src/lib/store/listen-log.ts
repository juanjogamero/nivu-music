import { create } from "zustand";
import { usePlaybackStore } from "@/lib/store/playback";

/**
 * Historial de escucha propio, solo en este dispositivo: qué canciones (≥30 s
 * escuchados), cuántos segundos por día y a qué hora. Alimenta «Tu resumen».
 */
export type Play = { id: string; title: string; artist: string; ts: number };
export type ListenLog = {
  plays: Play[];
  /** Segundos escuchados por día local («2026-12-22»). */
  days: Record<string, number>;
};

const KEY = "nivu-listen-log";
const MAX_PLAYS = 4000;
/** Segundos mínimos para que una reproducción cuente como escuchada. */
export const COUNT_AFTER = 30;

export const dayKey = (t: number | Date): string => {
  const d = typeof t === "number" ? new Date(t) : t;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

function load(): ListenLog {
  try {
    const j = JSON.parse(
      localStorage.getItem(KEY) ?? "null",
    ) as ListenLog | null;
    if (j && Array.isArray(j.plays) && j.days) return j;
  } catch {
    /* sin datos o corruptos: se empieza de cero */
  }
  return { plays: [], days: {} };
}

export const useListenLog = create<{ log: ListenLog }>(() => ({
  log: load(),
}));

export type Range = "month" | "year" | "all";

export type Stats = {
  totalSecs: number;
  playCount: number;
  uniqueSongs: number;
  uniqueArtists: number;
  topSongs: { id: string; title: string; artist: string; count: number }[];
  topArtists: { name: string; count: number }[];
  /** Reproducciones por hora del día (0..23). */
  byHour: number[];
  favHour: number | null;
  streak: number;
  bestStreak: number;
  /** Segundos por día de las últimas `weeks` semanas, alineadas por semanas (lunes primero). */
  calendar: { key: string; secs: number; future: boolean }[];
};

const startOf = (range: Range, now: Date): number => {
  if (range === "month")
    return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  if (range === "year") return new Date(now.getFullYear(), 0, 1).getTime();
  return 0;
};

export function computeStats(
  log: ListenLog,
  range: Range,
  now = new Date(),
  weeks = 17,
): Stats {
  const from = startOf(range, now);
  const fromKey = dayKey(from || 0);
  const plays = log.plays.filter((p) => p.ts >= from);
  const songs = new Map<
    string,
    { id: string; title: string; artist: string; count: number }
  >();
  const artists = new Map<string, number>();
  const byHour = new Array<number>(24).fill(0);
  for (const p of plays) {
    const s = songs.get(p.id) ?? {
      id: p.id,
      title: p.title,
      artist: p.artist,
      count: 0,
    };
    s.count++;
    songs.set(p.id, s);
    if (p.artist) artists.set(p.artist, (artists.get(p.artist) ?? 0) + 1);
    byHour[new Date(p.ts).getHours()]++;
  }
  const rank = <T extends { count: number }>(xs: T[]) =>
    xs.sort((a, b) => b.count - a.count);
  let totalSecs = 0;
  for (const [k, v] of Object.entries(log.days))
    if (range === "all" || k >= fromKey) totalSecs += v;
  const maxHour = Math.max(...byHour);

  // Rachas: días consecutivos con al menos 1 minuto de escucha.
  const active = new Set(
    Object.entries(log.days)
      .filter(([, v]) => v >= 60)
      .map(([k]) => k),
  );
  const keys = [...active].sort();
  let best = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const k of keys) {
    const d = new Date(`${k}T12:00:00`);
    run =
      prev && Math.round((d.getTime() - prev.getTime()) / 86_400_000) === 1
        ? run + 1
        : 1;
    best = Math.max(best, run);
    prev = d;
  }
  let streak = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (!active.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1); // hoy aún puede no haber escuchas
  while (active.has(dayKey(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  // Calendario: termina en la semana actual (lunes..domingo).
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const mondayOffset = (today.getDay() + 6) % 7;
  const start = new Date(today);
  start.setDate(today.getDate() - mondayOffset - (weeks - 1) * 7);
  const calendar: Stats["calendar"] = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = dayKey(d);
    calendar.push({
      key,
      secs: log.days[key] ?? 0,
      future: d.getTime() > today.getTime(),
    });
  }

  return {
    totalSecs,
    playCount: plays.length,
    uniqueSongs: songs.size,
    uniqueArtists: artists.size,
    topSongs: rank([...songs.values()]).slice(0, 5),
    topArtists: rank(
      [...artists].map(([name, count]) => ({ name, count })),
    ).slice(0, 5),
    byHour,
    favHour: maxHour > 0 ? byHour.indexOf(maxHour) : null,
    streak,
    bestStreak: best,
    calendar,
  };
}

/** Arranca la grabación; devuelve la función que la detiene. */
export function startListenLogger(): () => void {
  const log = load();
  let dirty = false;
  let prev: { key: string; pos: number } | null = null;
  let acc = 0;
  let counted = false;
  const unsub = usePlaybackStore.subscribe((s) => {
    const t = s.index >= 0 ? s.queue[s.index] : undefined;
    if (!t || !s.playing || s.status !== "ready") {
      prev = null;
      return;
    }
    const key = `${t.videoId}:${s.index}`;
    if (!prev || prev.key !== key) {
      acc = 0;
      counted = false;
    } else {
      const d = s.position - prev.pos;
      if (d > 0 && d <= 2) {
        acc += d;
        const k = dayKey(Date.now());
        log.days[k] = (log.days[k] ?? 0) + d;
        dirty = true;
        if (!counted && acc >= COUNT_AFTER) {
          counted = true;
          log.plays.push({
            id: t.videoId,
            title: t.title,
            artist: t.artists?.[0]?.name ?? t.subtitle ?? "",
            ts: Date.now(),
          });
          if (log.plays.length > MAX_PLAYS)
            log.plays.splice(0, log.plays.length - MAX_PLAYS);
        }
      }
    }
    prev = { key, pos: s.position };
  });
  const save = () => {
    if (!dirty) return;
    dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify(log));
    } catch {
      /* almacenamiento lleno o bloqueado */
    }
    useListenLog.setState({
      log: { plays: [...log.plays], days: { ...log.days } },
    });
  };
  useListenLog.setState({
    log: { plays: [...log.plays], days: { ...log.days } },
  });
  const timer = setInterval(save, 10_000);
  window.addEventListener("pagehide", save);
  return () => {
    unsub();
    clearInterval(timer);
    window.removeEventListener("pagehide", save);
    save();
  };
}
