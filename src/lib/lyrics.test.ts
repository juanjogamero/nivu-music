import { describe, expect, it } from "vitest";
import { activeLine, cleanTitle, parseLrc, toLyrics } from "@/lib/lyrics";

describe("letras", () => {
  const lrc =
    "[ar:X]\n[00:05.00] Hola\n[00:10.50]Mundo\n[00:01.2][00:20.00]Estribillo\n";
  it("parsea y ordena el LRC, ignorando etiquetas de metadatos", () => {
    const lines = parseLrc(lrc);
    expect(lines.map((l) => l.text)).toEqual([
      "Estribillo",
      "Hola",
      "Mundo",
      "Estribillo",
    ]);
    expect(lines[1].time).toBe(5);
    expect(lines[2].time).toBe(10.5);
  });
  it("encuentra la línea activa", () => {
    const lines = parseLrc(lrc);
    expect(activeLine(lines, 0)).toBe(-1);
    expect(activeLine(lines, 6)).toBe(1);
    expect(activeLine(lines, 12)).toBe(2);
    expect(activeLine(lines, 99)).toBe(3);
  });
  it("usa la letra sin sincronizar si no hay LRC y descarta instrumentales", () => {
    expect(toLyrics({ plainLyrics: "a\nb" })?.synced).toBe(false);
    expect(toLyrics({ instrumental: true, plainLyrics: "x" })).toBeNull();
    expect(toLyrics({ syncedLyrics: "[00:01.00]hola" })?.synced).toBe(true);
  });
  it("limpia el título", () => {
    expect(cleanTitle("Canción (Official Video) [HD]")).toBe("Canción");
    expect(cleanTitle("Mi canción (en vivo)")).toBe("Mi canción (en vivo)");
  });
});
