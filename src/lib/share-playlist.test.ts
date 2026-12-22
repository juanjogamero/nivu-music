import { describe, expect, it } from "vitest";
import { decodeShared, encodeShared } from "@/lib/share-playlist";

describe("compartir listas", () => {
  it("ida y vuelta con tildes y emojis", () => {
    const p = {
      name: "Verano ☀️ ñandú",
      songs: [{ id: "dQw4w9WgXcQ", title: "Canción ñ", artist: "Año" }],
    };
    expect(decodeShared(encodeShared(p))).toEqual(p);
  });
  it("rechaza datos corruptos o ids que no son de YouTube", () => {
    expect(decodeShared("%%%")).toBeNull();
    const bad = encodeShared({
      name: "x",
      songs: [{ id: "no-valido", title: "a", artist: "b" }],
    });
    expect(decodeShared(bad)).toBeNull();
  });
});
