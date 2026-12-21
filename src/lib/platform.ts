export const isTauri = (): boolean =>
  typeof window !== "undefined" && "__TAURI__" in window;

export const IS_WEB = !isTauri();

/** URL base del servidor de audio propio (server/), p. ej. https://host/TOKEN. */
export const STREAM_BASE_URL: string = (
  (import.meta.env.VITE_STREAM_BASE_URL as string | undefined) ?? ""
).replace(/\/$/, "");

/** Web con servidor de audio: reproduce solo audio, igual que ARMORY de escritorio. */
export const WEB_AUDIO = IS_WEB && STREAM_BASE_URL !== "";

/** URL del proxy de catálogo (Cloudflare Worker) usado solo en la versión web. */
export const CATALOG_PROXY_URL: string =
  (import.meta.env.VITE_CATALOG_PROXY_URL as string | undefined) ?? "";

export async function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (isTauri()) {
    const { invoke: tauriInvoke } = await import("@tauri-apps/api/core");
    return tauriInvoke<T>(command, args);
  }
  const { webInvoke } = await import("@/lib/web-backend");
  return webInvoke<T>(command, args ?? {});
}

/**
 * Small synchronous platform flags for layout-only decisions.
 *
 * WKWebView identifies itself as a Mac in both `navigator.platform` and its
 * user agent. Keeping this local avoids an async native round-trip during the
 * title bar's first paint. Backend behavior still uses Rust `cfg` gates.
 */
export const IS_MAC =
  typeof navigator !== "undefined" &&
  (/Mac/i.test(navigator.platform) || /Mac OS X/i.test(navigator.userAgent));

export const IS_LINUX =
  typeof navigator !== "undefined" &&
  /Linux/i.test(navigator.platform) &&
  !/Android/i.test(navigator.userAgent);

/**
 * Linux and macOS builds ship as public betas: they are compiled and
 * unit-tested in CI but have no dedicated QA before release. Drives the
 * "Beta" chips in the sidebar and About dialog so users on those
 * platforms know reports are welcome (⋯ menu → Report an issue).
 */
export const IS_BETA_PLATFORM = isTauri() && (IS_MAC || IS_LINUX);
