import { useEffect, useRef } from "react";
import { invoke, isTauri } from "@/lib/platform";
import { toast } from "sonner";

type YtdlpState = {
  phase: "downloading" | "ready" | "error";
  message?: string | null;
};

const TOAST_ID = "ytdlp-setup";

/**
 * Mount once in AppShell. Kicks off `ensure_ytdlp` on the Rust side
 * (first-run download of the managed yt-dlp binary) and mirrors its
 * `ytdlp-state` events into toasts.
 *
 * The listener is registered BEFORE the invoke so the very first
 * "downloading" event can't be missed. On the common path (binary
 * already present) the only event is "ready" with no prior
 * "downloading" — we stay silent to avoid a pointless toast on every
 * launch.
 */
export function useYtdlpSetup(): void {
  // True only after a "downloading" event — gates the success toast.
  const sawDownloadRef = useRef(false);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    let dispose: (() => void) | undefined;
    const runYtdlpCommand = (command: "ensure_ytdlp") => {
      void invoke(command).catch((err) => {
        console.error(`[ytdlp] ${command} failed:`, err);
      });
    };

    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<YtdlpState>("ytdlp-state", (e) => {
        const { phase, message } = e.payload;
        if (phase === "downloading") {
          sawDownloadRef.current = true;
          toast.loading("Preparando el motor de audio (descargando yt-dlp)…", {
            id: TOAST_ID,
            duration: Infinity,
          });
        } else if (phase === "ready") {
          if (sawDownloadRef.current) {
            sawDownloadRef.current = false;
            toast.success("Motor de audio listo", {
              id: TOAST_ID,
              duration: 4000,
            });
          }
        } else if (phase === "error") {
          sawDownloadRef.current = false;
          toast.error(
            "No se pudo descargar yt-dlp. La reproducción no funcionará.",
            {
              id: TOAST_ID,
              duration: Infinity,
              description: message ?? undefined,
              action: {
                label: "Reintentar",
                onClick: () => {
                  runYtdlpCommand("ensure_ytdlp");
                },
              },
            },
          );
        }
      }).then((un) => {
        if (cancelled) {
          un();
          return;
        }
        dispose = un;
        // Listener is live — safe to start the Rust side now.
        runYtdlpCommand("ensure_ytdlp");
      }),
    );

    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);
}
