import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearOffline,
  getOfflineUrl,
  putOffline,
  removeOffline,
  useOffline,
} from "@/lib/offline-store";

class FakeCache {
  m = new Map<string, Response>();
  async put(k: string, r: Response) {
    this.m.set(k, r);
  }
  async match(k: string) {
    return this.m.get(k)?.clone();
  }
  async delete(k: string) {
    return this.m.delete(k);
  }
}
const store = new Map<string, FakeCache>();
vi.stubGlobal("caches", {
  open: async (n: string) =>
    store.get(n) ?? store.set(n, new FakeCache()).get(n)!,
  delete: async (n: string) => store.delete(n),
});

const meta = (id: string) => ({
  id,
  title: "T",
  artist: "A",
  size: 100_000,
  ts: 1,
});

describe("descargas sin conexión", () => {
  beforeEach(async () => {
    await clearOffline();
  });
  it("no devuelve nada si la canción no está descargada", async () => {
    expect(await getOfflineUrl("x")).toBeNull();
  });
  it("devuelve una URL local de lo guardado y la olvida al borrar", async () => {
    await putOffline("x", new Blob(["audio"], { type: "audio/mp4" }));
    useOffline.getState().setItem(meta("x"));
    const url = await getOfflineUrl("x");
    expect(url).toMatch(/^blob:/);
    expect(await getOfflineUrl("x")).toBe(url);
    await removeOffline("x");
    expect(await getOfflineUrl("x")).toBeNull();
    expect(useOffline.getState().items.x).toBeUndefined();
  });
  it("si el navegador borró el archivo, se descarta el registro", async () => {
    useOffline.getState().setItem(meta("y"));
    expect(await getOfflineUrl("y")).toBeNull();
    expect(useOffline.getState().items.y).toBeUndefined();
  });
});
