import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORIGIN = "https://audio.ejemplo";

function fakeStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

async function load() {
  vi.resetModules();
  vi.stubEnv("VITE_AUDIO_ORIGIN", ORIGIN + "/");
  return import("./access");
}

const future = () => Math.floor(Date.now() / 1000) + 3600;
const jsonResponse = (status: number, body?: unknown) =>
  new Response(body === undefined ? "x" : JSON.stringify(body), { status });

beforeEach(() => {
  vi.stubGlobal("localStorage", fakeStorage());
  vi.stubGlobal("window", new EventTarget());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("acceso por contraseña", () => {
  it("guarda la sesión tras un login correcto y la envía al servidor sin secretos en la URL", async () => {
    const access = await load();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(200, { session: "s.1.abc", expires: future() }),
      );
    vi.stubGlobal("fetch", fetchMock);
    await access.accessLogin("mi-clave");
    expect(access.getAccessSession()).toBe("s.1.abc");
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${ORIGIN}/login`);
    expect(JSON.parse(init.body)).toEqual({ password: "mi-clave" });
  });

  it("traduce los errores del servidor a mensajes claros", async () => {
    const access = await load();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(401)));
    await expect(access.accessLogin("x")).rejects.toThrow(
      "Contraseña incorrecta.",
    );
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(429)));
    await expect(access.accessLogin("x")).rejects.toThrow(
      "Demasiados intentos",
    );
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("net")));
    await expect(access.accessLogin("x")).rejects.toThrow(
      "No se pudo conectar",
    );
    expect(access.getAccessSession()).toBeNull();
  });

  it("ignora una sesión caducada guardada", async () => {
    const access = await load();
    localStorage.setItem(
      "nivu-access",
      JSON.stringify({ session: "s.1.abc", expires: 10 }),
    );
    expect(access.getAccessSession()).toBeNull();
  });

  it("verifyAccess borra la sesión si el servidor la rechaza y la conserva sin conexión", async () => {
    const access = await load();
    const login = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(200, { session: "s.1.abc", expires: future() }),
      );
    vi.stubGlobal("fetch", login);
    await access.accessLogin("x");

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    await access.verifyAccess();
    expect(access.getAccessSession()).toBe("s.1.abc");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(200)));
    await access.verifyAccess();
    expect(access.getAccessSession()).toBe("s.1.abc");

    const rejected = vi.fn().mockResolvedValue(jsonResponse(404));
    vi.stubGlobal("fetch", rejected);
    await access.verifyAccess();
    expect(rejected.mock.calls[0][0]).toBe(`${ORIGIN}/s.1.abc/check`);
    expect(access.getAccessSession()).toBeNull();
  });

  it("la URL de audio se construye con la sesión y falla sin ella", async () => {
    const access = await load();
    const { getStreamBaseUrl } = await import("./stream");
    await expect(getStreamBaseUrl()).rejects.toThrow("Sin acceso");
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(200, { session: "s.9.zzz", expires: future() }),
        ),
    );
    await access.accessLogin("x");
    await expect(getStreamBaseUrl()).resolves.toBe(`${ORIGIN}/s.9.zzz`);
    access.accessLogout();
    await expect(getStreamBaseUrl()).rejects.toThrow("Sin acceso");
  });
});
