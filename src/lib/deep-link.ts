import { isTauri } from "@/lib/platform";

/**
 * `nivu://` links are registered by the installer (and at
 * runtime in dev / on Linux), so opening one launches or focuses the app:
 *
 *   nivu://watch?v=<videoId>
 *   nivu://artist/<channelId>
 *   nivu://album/<browseId>
 *   nivu://playlist/<playlistId>
 */
export type DeepLinkTarget =
  | { kind: "watch"; id: string }
  | { kind: "artist" | "album" | "playlist"; id: string };

const ID_RE = /^[A-Za-z0-9_-]{6,}$/;

export function ytubicShareUrl(
  kind: DeepLinkTarget["kind"],
  id: string,
): string {
  return kind === "watch" ? `nivu://watch?v=${id}` : `nivu://${kind}/${id}`;
}

/**
 * Public share links open YouTube Music until NIVU has a deployed share page.
 * Legacy armory:// and ytubic:// links are still accepted by the parser, but
 * this installer only registers nivu://.
 */
export const SHARE_BASE = "https://music.youtube.com/";

export function universalShareUrl(
  kind: DeepLinkTarget["kind"],
  id: string,
  title?: string,
  cover?: string,
): string {
  // Until NIVU has its own share-page domain, use a real public link.
  // The old project's landing page would misleadingly open ARMORY.
  void title;
  void cover;
  const paths = {
    watch: "watch?v=",
    artist: "channel/",
    album: "browse/",
    playlist: "playlist?list=",
  };
  return `${SHARE_BASE}${paths[kind]}${encodeURIComponent(id)}`;
}

export function parseDeepLink(raw: string): DeepLinkTarget | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (
    url.protocol !== "nivu:" &&
    url.protocol !== "armory:" &&
    url.protocol !== "ytubic:"
  )
    return null;
  const host = url.hostname.toLowerCase();
  if (host === "watch") {
    const v = url.searchParams.get("v") ?? "";
    return ID_RE.test(v) ? { kind: "watch", id: v } : null;
  }
  if (host === "artist" || host === "album" || host === "playlist") {
    const id = decodeURIComponent(
      url.pathname.replace(/^\/+/, "").split("/")[0] ?? "",
    );
    return ID_RE.test(id) ? { kind: host, id } : null;
  }
  return null;
}

/**
 * Subscribe to deep links: the one the app was launched with (cold start)
 * and those forwarded by the single-instance plugin while running.
 */
export function listenDeepLinks(
  handle: (target: DeepLinkTarget) => void,
): () => void {
  let disposed = false;
  let unlisten: (() => void) | undefined;
  const seen = new Set<string>();
  const dispatch = (urls: string[] | null | undefined) => {
    for (const raw of urls ?? []) {
      const target = parseDeepLink(raw);
      if (target) handle(target);
    }
  };
  void (async () => {
    if (!isTauri()) return;
    try {
      const { getCurrent, onOpenUrl } =
        await import("@tauri-apps/plugin-deep-link");
      const start = await getCurrent();
      if (!disposed && start) {
        start.forEach((u) => seen.add(u));
        dispatch(start);
      }
      const un = await onOpenUrl((urls) => {
        // Cold-start URLs can be replayed by the plugin on first listen.
        const fresh = urls.filter((u) => !seen.has(u));
        seen.clear();
        dispatch(fresh);
      });
      if (disposed) un();
      else unlisten = un;
    } catch (e) {
      console.error("[deep-link]", e);
    }
  })();
  return () => {
    disposed = true;
    unlisten?.();
  };
}
