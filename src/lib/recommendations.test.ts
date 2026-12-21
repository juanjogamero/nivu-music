import { describe, expect, it } from "vitest";
import { mergeRadios, pickSeeds } from "@/lib/recommendations";
import type { ShelfItem } from "@/lib/innertube/types";

const NOW = Date.UTC(2026, 11, 20);
const day = 86_400_000;
const t = (id: string, artist: string, daysAgo: number | null, liked = false) => ({
  id,
  title: id,
  artist,
  isLiked: liked,
  lastPlayedAt: daysAgo === null ? null : NOW - daysAgo * day,
});
const song = (id: string): ShelfItem =>
  ({ kind: "song", id, title: id, thumbnails: [] }) as ShelfItem;

describe("pickSeeds", () => {
  it("prioriza lo reciente y los favoritos, con artistas distintos", () => {
    const seeds = pickSeeds(
      [
        t("a1", "A", 1),
        t("a2", "A", 0.5),
        t("b1", "B", 30, true),
        t("c1", "C", 200),
        t("n", "N", null),
      ],
      NOW,
    );
    expect(seeds.map((s) => s.id)).toEqual(["b1", "a2", "c1"]);
  });
  it("sin historial ni favoritos no hay semillas", () => {
    expect(pickSeeds([t("n", "N", null)], NOW)).toEqual([]);
  });
  it("máximo 5 semillas", () => {
    const many = Array.from({ length: 12 }, (_, i) => t(`x${i}`, `Art${i}`, i));
    expect(pickSeeds(many, NOW)).toHaveLength(5);
  });
});

describe("mergeRadios", () => {
  it("ordena por repeticiones y excluye lo ya conocido", () => {
    const out = mergeRadios(
      [[song("k"), song("x"), song("y")], [song("y"), song("z")], [song("y"), song("x")]],
      new Set(["k"]),
    );
    expect(out.map((i) => i.id)).toEqual(["y", "x", "z"]);
  });
  it("ignora álbumes y artistas", () => {
    const album = { kind: "album", id: "al", title: "al", thumbnails: [] } as ShelfItem;
    expect(mergeRadios([[album, song("s")]], new Set()).map((i) => i.id)).toEqual(["s"]);
  });
});
