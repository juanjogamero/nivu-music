import { Link, useRouterState } from "@tanstack/react-router";
import {
  IconBookmarks,
  IconHome,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerSkipBackFilled,
  IconPlayerSkipForwardFilled,
  IconSearch,
} from "@tabler/icons-react";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import { pickThumbnail } from "@/components/shared/thumbnail";
import { cn } from "@/lib/utils";

const TABS = [
  { to: "/", label: "Inicio", icon: IconHome },
  { to: "/search", label: "Buscar", icon: IconSearch },
  { to: "/library", label: "Biblioteca", icon: IconBookmarks },
] as const;

/** Mini reproductor para pantallas pequeñas: portada, título, play y siguiente. */
export function MobilePlayerBar() {
  const track = usePlaybackStore(currentTrack);
  const playing = usePlaybackStore((s) => s.playing);
  const position = usePlaybackStore((s) => s.position);
  const duration = usePlaybackStore((s) => s.duration);
  const toggle = usePlaybackStore((s) => s.toggle);
  const next = usePlaybackStore((s) => s.next);
  const prev = usePlaybackStore((s) => s.prev);
  if (!track) return null;
  const cover = pickThumbnail(track.thumbnails, 128);
  const pct = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  const artist = track.artists?.length
    ? track.artists.map((a) => a.name).join(", ")
    : (track.subtitle ?? "");
  return (
    <div className="relative mx-2 mb-1 overflow-hidden rounded-xl border border-sidebar-border bg-surface shadow-sm">
      <div className="flex items-center gap-3 p-2">
        <div className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {cover ? (
            <img
              src={cover}
              alt=""
              className="size-11 shrink-0 rounded-md object-cover"
            />
          ) : (
            <div className="size-11 shrink-0 rounded-md bg-muted" />
          )}
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">
              {track.title}
            </span>
            <span className="block truncate text-xs text-muted-foreground">
              {artist}
            </span>
          </span>
        </div>
        <button
          type="button"
          onClick={prev}
          aria-label="Anterior"
          className="flex size-11 items-center justify-center rounded-full text-foreground/80"
        >
          <IconPlayerSkipBackFilled size={20} />
        </button>
        <button
          type="button"
          onClick={toggle}
          aria-label={playing ? "Pausar" : "Reproducir"}
          className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground"
        >
          {playing ? (
            <IconPlayerPauseFilled size={20} />
          ) : (
            <IconPlayerPlayFilled size={20} />
          )}
        </button>
        <button
          type="button"
          onClick={next}
          aria-label="Siguiente"
          className="flex size-11 items-center justify-center rounded-full text-foreground/80"
        >
          <IconPlayerSkipForwardFilled size={20} />
        </button>
      </div>
      <div className="h-0.5 w-full bg-border">
        <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Navegación inferior táctil (solo pantallas pequeñas). */
export function MobileTabBar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav
      aria-label="Navegación principal"
      className="mx-2 mb-2 flex shrink-0 items-stretch justify-around rounded-xl border border-sidebar-border bg-surface pb-[env(safe-area-inset-bottom)]"
    >
      {TABS.map(({ to, label, icon: Icon }) => {
        const active =
          to === "/" ? pathname === "/" : pathname.startsWith(to);
        return (
          <Link
            key={to}
            to={to}
            className={cn(
              "flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
              active ? "text-primary" : "text-muted-foreground",
            )}
          >
            <Icon size={22} stroke={active ? 2.25 : 1.75} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
