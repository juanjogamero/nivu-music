import { useRouterState } from "@tanstack/react-router";
import { Compass, Home, LibraryBig, Search } from "lucide-react";
import { SpLink } from "@/components/spotify/sp-bits";

const TABS = [
  { to: "/", label: "Inicio", icon: Home, match: (p: string) => p === "/" },
  {
    to: "/search",
    label: "Buscar",
    icon: Search,
    match: (p: string) => p.startsWith("/search"),
  },
  {
    to: "/library",
    label: "Tu biblioteca",
    icon: LibraryBig,
    match: (p: string) => p.startsWith("/library"),
  },
  {
    to: "/explore",
    label: "Explorar",
    icon: Compass,
    match: (p: string) =>
      ["/explore", "/new-releases", "/charts", "/moods"].some((x) =>
        p.startsWith(x),
      ),
  },
] as const;

/** Pestañas inferiores del móvil, sobre un degradado como en la app de Spotify. */
export function SpBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="sp-tabs" aria-label="Navegación principal">
      {TABS.map(({ to, label, icon: I, match }) => {
        const on = match(pathname);
        return (
          <SpLink
            key={to}
            to={to}
            className={on ? "is-on" : ""}
            aria-current={on ? "page" : undefined}
          >
            <I
              strokeWidth={on ? 2.6 : 2}
              fill={on && to === "/" ? "currentColor" : "none"}
            />
            <span>{label}</span>
          </SpLink>
        );
      })}
    </nav>
  );
}
