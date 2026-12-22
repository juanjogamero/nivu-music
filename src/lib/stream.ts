import { getAccessSession } from "@/lib/access";
import { AUDIO_ORIGIN, invoke, isTauri, STREAM_BASE_URL } from "@/lib/platform";
import { getOfflineUrl } from "@/lib/offline-store";
import { streamQuality } from "@/lib/store/audio-quality";

/**
 * The Rust side runs a tiny axum server on a random localhost port that
 * streams yt-dlp output progressively. We query the port once and build
 * stream URLs from it.
 *
 * YouTube streams are anonymous and use a session-only cache, which Rust
 * wipes on startup.
 */

let baseUrlPromise: Promise<string> | null = null;

async function fetchBaseUrl(): Promise<string> {
  // Up to ~2s of retries — the server starts asynchronously from Tauri
  // setup() and may not be listening yet when the first track plays.
  for (let i = 0; i < 20; i++) {
    try {
      return await invoke<string>("get_stream_base_url");
    } catch (e) {
      if (i === 19) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error("unreachable");
}

export function getStreamBaseUrl(): Promise<string> {
  // Web: servidor de audio propio (server/) en lugar del servidor local de Tauri.
  if (!isTauri()) {
    if (AUDIO_ORIGIN) {
      const session = getAccessSession();
      return session
        ? Promise.resolve(`${AUDIO_ORIGIN}/${session}`)
        : Promise.reject(new Error("Sin acceso al servidor de audio"));
    }
    return STREAM_BASE_URL
      ? Promise.resolve(STREAM_BASE_URL)
      : Promise.reject(new Error("Falta VITE_AUDIO_ORIGIN"));
  }
  if (!baseUrlPromise) {
    baseUrlPromise = fetchBaseUrl().catch((e) => {
      baseUrlPromise = null; // retry next call
      throw e;
    });
  }
  return baseUrlPromise;
}

export async function streamUrlFor(videoId: string): Promise<string> {
  // Si la canción está descargada en este dispositivo, se reproduce desde ahí.
  const local = await getOfflineUrl(videoId);
  if (local) return local;
  const base = await getStreamBaseUrl();
  return `${base}/stream/${encodeURIComponent(videoId)}?ephemeral=1&q=${streamQuality()}`;
}

/** Estado del servidor de audio: `blocked` si YouTube está bloqueando canciones nuevas. */
export async function fetchStreamStatus(): Promise<{
  blocked: boolean;
  retryIn: number;
  /** Por dónde sale el servidor a YouTube: tu móvil, WARP o directo (viejos servidores: undefined). */
  exit?: "movil" | "warp" | "directo";
} | null> {
  try {
    const base = await getStreamBaseUrl();
    const r = await fetch(`${base}/status`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as {
      blocked?: boolean;
      retryIn?: number;
      exit?: "movil" | "warp" | "directo";
    };
    return {
      blocked: !!j.blocked,
      retryIn: Number(j.retryIn ?? 0),
      exit: j.exit,
    };
  } catch {
    return null;
  }
}
