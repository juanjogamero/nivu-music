import { describe, expect, it } from "vitest";
import { computeStats, dayKey, type ListenLog } from "@/lib/store/listen-log";

const at = (y: number, m: number, d: number, h = 12) =>
  new Date(y, m - 1, d, h).getTime();

describe("estadísticas de escucha", () => {
  const now = new Date(2026, 11, 22, 18); // 22 dic 2026
  const log: ListenLog = {
    plays: [
      { id: "a", title: "A", artist: "X", ts: at(2026, 12, 20, 22) },
      { id: "a", title: "A", artist: "X", ts: at(2026, 12, 21, 22) },
      { id: "b", title: "B", artist: "Y", ts: at(2026, 12, 22, 9) },
      { id: "c", title: "C", artist: "X", ts: at(2026, 3, 1, 15) },
    ],
    days: {
      "2026-12-19": 30,
      "2026-12-20": 600,
      "2026-12-21": 900,
      "2026-12-22": 120,
      "2026-03-01": 3600,
    },
  };
  it("filtra por rango y ordena tops", () => {
    const m = computeStats(log, "month", now);
    expect(m.playCount).toBe(3);
    expect(m.topSongs[0]).toMatchObject({ id: "a", count: 2 });
    expect(m.topArtists[0]).toEqual({ name: "X", count: 2 });
    expect(m.totalSecs).toBe(30 + 600 + 900 + 120);
    expect(m.favHour).toBe(22);
    const all = computeStats(log, "all", now);
    expect(all.playCount).toBe(4);
    expect(all.totalSecs).toBe(30 + 600 + 900 + 120 + 3600);
  });
  it("calcula la racha actual y la mejor (días con ≥ 1 min)", () => {
    const s = computeStats(log, "all", now);
    expect(s.streak).toBe(3); // 20, 21, 22 (el 19 solo tiene 30 s)
    expect(s.bestStreak).toBe(3);
  });
  it("la racha sigue viva si hoy aún no has escuchado nada", () => {
    const s = computeStats(
      { plays: [], days: { "2026-12-20": 100, "2026-12-21": 100 } },
      "all",
      now,
    );
    expect(s.streak).toBe(2);
  });
  it("el calendario cubre semanas completas y marca el futuro", () => {
    const s = computeStats(log, "all", now, 4);
    expect(s.calendar).toHaveLength(28);
    expect(s.calendar[s.calendar.length - 1].future).toBe(true); // domingo 27 > martes 22
    expect(
      s.calendar.find((c) => c.key === dayKey(at(2026, 12, 21)))?.secs,
    ).toBe(900);
  });
});
