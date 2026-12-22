import { describe, expect, it } from "vitest";
import { BINS, addListen, heatShape } from "@/lib/store/listen-heat";

describe("zonas más escuchadas", () => {
  it("no muestra nada con una sola escucha plana", () => {
    const heat: Record<string, number[]> = {};
    for (let p = 0; p < 200; p += 1) addListen(heat, "a", p, 200, 1);
    expect(heatShape(heat.a)).toBeNull();
  });

  it("destaca el estribillo repetido", () => {
    const heat: Record<string, number[]> = {};
    for (let p = 0; p < 200; p += 1) addListen(heat, "a", p, 200, 1);
    for (let r = 0; r < 3; r++)
      for (let p = 100; p < 130; p += 1) addListen(heat, "a", p, 200, 1);
    const shape = heatShape(heat.a)!;
    expect(shape).not.toBeNull();
    expect(Math.max(...shape)).toBe(1);
    expect(shape[Math.floor((110 / 200) * BINS)]).toBe(1);
    expect(shape[2]).toBeLessThan(0.4);
  });
});
