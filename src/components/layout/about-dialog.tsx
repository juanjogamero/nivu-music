import { useEffect, useState } from "react";
import { isTauri } from "@/lib/platform";
import { IconCheck, IconX } from "@tabler/icons-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  frostedDialogOverlay,
  frostedDialogPanel,
} from "@/components/ui/dialog";
import { IS_BETA_PLATFORM, IS_MAC } from "@/lib/platform";
import { openWhatsNew } from "@/lib/store/whats-new";
import { GithubIcon } from "@/components/shared/brand-icons";
import { cn } from "@/lib/utils";

const SOURCE_URL = "https://github.com/armory31/armory-web-player";
const REPO_URL = import.meta.env.VITE_PUBLIC_REPO_URL || SOURCE_URL;

// Rendered column-first into a 4-row grid, so this order reads down the
// left column and then down the right one.
const CREDITS: { name: string; role: string; url: string }[] = [
  { name: "Tauri", role: "entorno de escritorio", url: "https://tauri.app" },
  { name: "TanStack", role: "rutas y consultas", url: "https://tanstack.com" },
  { name: "shadcn/ui", role: "componentes", url: "https://ui.shadcn.com" },
  {
    name: "yt-dlp",
    role: "reproducción de audio",
    url: "https://github.com/yt-dlp/yt-dlp",
  },
  { name: "LRCLIB", role: "letras sincronizadas", url: "https://lrclib.net" },
  {
    name: "YouTube Music",
    role: "catálogo musical",
    url: "https://music.youtube.com",
  },
  { name: "Genius", role: "letras", url: "https://genius.com" },
  { name: "Musixmatch", role: "letras", url: "https://www.musixmatch.com" },
];

// Footer icon button — 38px, 10px radius, on the design's `--w060` fill.
const FOOTER_BTN =
  "grid size-9 place-items-center rounded-[10px] border border-w120 bg-w060 " +
  "text-t3 transition-colors duration-[140ms] hover:bg-w120 hover:text-t1 " +
  "cursor-pointer [&_svg]:size-4";

export function AboutDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [version, setVersion] = useState<string>("");

  useEffect(() => {
    if (!open || !isTauri()) return;
    void import("@tauri-apps/api/app").then(({ getVersion }) =>
      getVersion()
        .then(setVersion)
        .catch(() => setVersion("")),
    );
  }, [open]);

  const link = (url: string) => () => {
    if (!isTauri()) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    void import("@tauri-apps/plugin-opener").then(({ openUrl }) =>
      openUrl(url),
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          "max-w-[560px] gap-0 overflow-hidden rounded-2xl p-0 shadow-[0_30px_70px_-20px_var(--k850)] sm:max-w-[560px]",
          frostedDialogPanel,
        )}
        overlayClassName={frostedDialogOverlay}
      >
        {/* Catch-light along the top edge, per the design. Inset by 1px
            on each side so it stops at the border rather than over it. */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-px top-0 h-px bg-[linear-gradient(90deg,transparent,var(--w160),transparent)]"
        />
        <DialogClose className="absolute right-4 top-4 z-[2] grid size-7 cursor-pointer place-items-center rounded-lg border border-w070 bg-w030 text-t6 transition-colors duration-[140ms] hover:bg-w080 hover:text-t2">
          <IconX className="size-3" />
          <span className="sr-only">Cerrar</span>
        </DialogClose>

        <div className="flex flex-col gap-4 px-7 pb-0 pt-7">
          {/* Right padding clears the close button. */}
          <div className="flex items-center gap-4 pr-[34px]">
            <img
              src="/nivu-logo.svg"
              alt=""
              // The design draws a 16px squircle here, but our icon is a
              // circular disc — a box-shadow follows the element's radius,
              // so at 16px the accent glow leaked out as square corners.
              className="size-14 shrink-0 rounded-full shadow-[0_6px_18px_-6px_rgba(var(--acc1rgb),0.35)]"
            />
            <div className="flex min-w-0 flex-col gap-[9px]">
              <DialogTitle className="text-[23px] font-bold leading-none tracking-[-0.02em] text-t1">
                NIVU Music
              </DialogTitle>
              <div className="flex items-center gap-2">
                <span className="text-[13px] text-t5">
                  {version ? `Versión ${version}` : " "}
                  {version && IS_BETA_PLATFORM
                    ? ` · beta para ${IS_MAC ? "macOS" : "Linux"}`
                    : ""}
                </span>
                <span aria-hidden className="h-3 w-px bg-w140" />
                <button
                  type="button"
                  // What's New replaces this dialog rather than stacking
                  // on top of it — two panels over two overlays reads as
                  // a bug, and there's nothing to come back to here.
                  onClick={() => {
                    onOpenChange(false);
                    void openWhatsNew();
                  }}
                  className="cursor-pointer text-[13px] font-semibold text-acc1 underline-offset-2 hover:underline"
                >
                  Novedades
                </button>
              </div>
            </div>
          </div>

          <DialogDescription className="text-[13.5px] leading-[1.55] text-t4 text-pretty">
            Reproductor de escritorio rápido para YouTube Music. No oficial: no
            está afiliado, respaldado ni patrocinado por Google o YouTube.
            «YouTube» y «YouTube Music» son marcas comerciales de Google LLC.
          </DialogDescription>

          {IS_BETA_PLATFORM && (
            <p className="text-[13.5px] leading-[1.55] text-t4 text-pretty">
              La versión para {IS_MAC ? "macOS" : "Linux"} está en fase beta. Si
              algo falla, consulta las incidencias en{" "}
              <button
                type="button"
                onClick={link(`${REPO_URL}/issues`)}
                className="cursor-pointer underline underline-offset-2 hover:text-t2"
              >
                GitHub
              </button>
              .
            </p>
          )}

          <div className="mt-1 flex flex-col gap-3 rounded-xl border border-w075 bg-w028 px-5 py-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-t5">
                Con tecnología de
              </span>
              <span className="text-xs text-t6">
                Software libre ·{" "}
                <button
                  type="button"
                  onClick={link(`${SOURCE_URL}/blob/main/LICENSE`)}
                  className="cursor-pointer text-t4 underline underline-offset-2 hover:text-t2"
                >
                  GPL-3.0
                </button>
              </span>
            </div>
            {/* Column-first so the list reads down each column rather
                than across the pair. */}
            <ul className="grid grid-flow-col grid-cols-2 grid-rows-4 gap-x-6 gap-y-[9px]">
              {CREDITS.map((c) => (
                <li
                  key={c.name}
                  className="flex items-baseline gap-[7px] text-[12.5px] text-t6"
                >
                  <button
                    type="button"
                    onClick={link(c.url)}
                    className="cursor-pointer font-semibold text-t2 underline-offset-2 hover:underline"
                  >
                    {c.name}
                  </button>
                  {c.role}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* No rule above it: the credits panel already reads as a block,
            and the footer sits on the same 28px inset as every other
            edge of the card. */}
        <div className="flex items-center gap-2 p-7">
          <div className="flex min-w-0 flex-1 items-center gap-[9px]">
            <IconCheck
              className="size-3.5 shrink-0 text-[#7FCE9B]"
              stroke={2.4}
            />
            <span className="text-[12.5px] text-t5">
              {version ? `Versión instalada ${version}` : "Versión instalada"}
            </span>
          </div>
          <button
            type="button"
            onClick={link(REPO_URL)}
            aria-label="GitHub"
            title="GitHub"
            className={FOOTER_BTN}
          >
            <GithubIcon />
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
