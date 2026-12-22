import { describe, expect, it } from "vitest";
import { mergeListenLogs } from "@/lib/account-sync";

const log = (
  plays: { id: string; ts: number }[],
  days: Record<string, number>,
) => JSON.stringify({ plays, days });

describe("mergeListenLogs", () => {
  it("une reproducciones de dos dispositivos sin duplicar", () => {
    const a = log(
      [
        { id: "a", ts: 1 },
        { id: "b", ts: 2 },
      ],
      { "2026-12-01": 60 },
    );
    const b = log(
      [
        { id: "b", ts: 2 },
        { id: "c", ts: 3 },
      ],
      { "2026-12-01": 100, "2026-12-02": 5 },
    );
    const m = JSON.parse(mergeListenLogs(a, b));
    expect(m.plays.map((p: { id: string }) => p.id)).toEqual(["a", "b", "c"]);
    expect(m.days).toEqual({ "2026-12-01": 100, "2026-12-02": 5 });
  });
  it("tolera datos vacíos o corruptos", () => {
    const m = JSON.parse(mergeListenLogs(null, "no es json"));
    expect(m).toEqual({ plays: [], days: {} });
  });
});
