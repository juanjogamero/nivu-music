import { WLink } from "@/components/wave/wave-bits";
import { useRouterState } from "@tanstack/react-router";
import { Compass, Home, LibraryBig, Search, Settings } from "lucide-react";
import { openSettings } from "@/lib/store/settings-dialog";

const TABS = [
  { to: "/", label: "Inicio", icon: Home },
  { to: "/explore", label: "Explorar", icon: Compass },
  { to: "/search", label: "Buscar", icon: Search },
  { to: "/library", label: "Biblioteca", icon: LibraryBig },
] as const;

/** Navegación inferior de WAVE (móvil). */
export function WaveBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav className="bottom" aria-label="Navegación principal">
      {TABS.map(({ to, label, icon: I }) => (
        <WLink
          key={to}
          to={to}
          className={
            (to === "/" ? pathname === "/" : pathname.startsWith(to)) ? "selected" : ""
          }
        >
          <I />
          {label}
        </WLink>
      ))}
      <button type="button" onClick={() => openSettings()}>
        <Settings />
        Cuenta
      </button>
    </nav>
  );
}
