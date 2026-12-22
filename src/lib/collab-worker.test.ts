import { describe, expect, it } from "vitest";
import { handle } from "../../worker/collab.js";

const kv = () => {
  const m = new Map<string, string>();
  return {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  };
};
const call = (
  env: { LISTS: ReturnType<typeof kv> },
  method: string,
  path: string,
  body?: unknown,
  key?: string,
) =>
  handle(
    new Request(`https://x.test${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: key ? { "X-Key": key } : {},
    }),
    env,
  );
const song = (n: number) => ({
  id: `abcdef${n}ghij`,
  title: `T${n}`,
  artist: "A",
});

describe("listas colaborativas (worker)", () => {
  it("crea, añade sin repetir, y solo el dueño puede quitar", async () => {
    const env = { LISTS: kv() };
    const created = await (
      await call(env, "POST", "/lists", { name: "Fiesta", songs: [song(1)] })
    ).json();
    expect(created.id).toHaveLength(10);
    const url = `/lists/${created.id}`;

    let l = await (
      await call(env, "POST", `${url}/songs`, { songs: [song(1), song(2)] })
    ).json();
    expect(l.songs.map((s: { id: string }) => s.id)).toEqual([
      song(1).id,
      song(2).id,
    ]);

    const denied = await call(env, "DELETE", `${url}/songs/${song(1).id}`);
    expect(denied.status).toBe(403);
    l = await (
      await call(
        env,
        "DELETE",
        `${url}/songs/${song(1).id}`,
        undefined,
        created.key,
      )
    ).json();
    expect(l.songs).toHaveLength(1);

    expect((await call(env, "PATCH", url, { name: "Otra" })).status).toBe(403);
    l = await (
      await call(env, "PATCH", url, { name: "Otra" }, created.key)
    ).json();
    expect(l.name).toBe("Otra");

    expect(
      (await call(env, "DELETE", url, undefined, created.key)).status,
    ).toBe(200);
    expect((await call(env, "GET", url)).status).toBe(404);
  });
  it("rechaza ids raros y datos no válidos", async () => {
    const env = { LISTS: kv() };
    expect((await call(env, "GET", "/lists/../../x")).status).toBe(404);
    const c = await (
      await call(env, "POST", "/lists", {
        songs: [{ id: "<script>", title: "x" }, song(3)],
      })
    ).json();
    const l = await (await call(env, "GET", `/lists/${c.id}`)).json();
    expect(l.songs).toHaveLength(1);
    expect(l.name).toBe("Lista colaborativa");
  });
});
