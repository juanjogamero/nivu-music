import { WLink } from "@/components/wave/wave-bits";
import { useRouterState } from "@tanstack/react-router";
import {
  Compass,
  Heart,
  Home,
  LibraryBig,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useLibrary } from "@/hooks/useLibrary";
import { isGuestUid } from "@/lib/guest";
import { WEB_AUDIO, IS_WEB } from "@/lib/platform";
import { openSettings } from "@/lib/store/settings-dialog";
import { WIcon } from "@/components/wave/wave-bits";

const NAV = [
  { to: "/", label: "Inicio", icon: Home },
  { to: "/explore", label: "Explorar", icon: Compass },
  { to: "/search", label: "Buscar", icon: Search },
  { to: "/new-releases", label: "Novedades", icon: Sparkles },
  { to: "/dj", label: "Mini DJ", icon: SlidersHorizontal },
] as const;

/** Barra lateral de WAVE: navegación + «Tu biblioteca» + perfil. */
export function WaveSidebar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user } = useAuth();
  const { songs, playlists } = useLibrary();
  const nav = IS_WEB && !WEB_AUDIO ? NAV.filter((n) => n.to !== "/dj") : NAV;
  const name = user?.displayName || user?.email || "Invitado";

  return (
    <aside className="side">
      <nav>
        {nav.map(({ to, label, icon: I }) => (
          <WLink
            key={to}
            to={to}
            className={
              (to === "/" ? pathname === "/" : pathname.startsWith(to))
                ? "selected"
                : ""
            }
          >
            <I />
            {label}
          </WLink>
        ))}
      </nav>
      <div className="shelf">
        <div className="line">
          <WLink to="/library">
            <LibraryBig />
            Tu biblioteca
          </WLink>
          <WLink to="/library" aria-label="Crear playlist">
            <WIcon title="Crear playlist" tabIndex={-1}>
              <Plus />
            </WIcon>
          </WLink>
        </div>
        <WLink to="/library" className="item">
          <span className="tile heart">
            <Heart fill="white" />
          </span>
          <span>
            Me gusta
            <small>
              {songs.length} {songs.length === 1 ? "canción" : "canciones"}
            </small>
          </span>
        </WLink>
        {playlists.map((l) => {
          const cover = l.songs.find((s) => s.thumbnailUrl)?.thumbnailUrl;
          return (
            <WLink to="/library" className="item" key={l.id}>
              {cover ? (
                <img className="art" alt="" src={cover} loading="lazy" referrerPolicy="no-referrer" />
              ) : (
                <span className="tile">
                  <LibraryBig />
                </span>
              )}
              <span>
                {l.name}
                <small>Playlist · {l.songs.length}</small>
              </span>
            </WLink>
          );
        })}
        {!playlists.length && (
          <WLink to="/library" className="create">
            <Plus /> Nueva playlist
          </WLink>
        )}
      </div>
      <button className="user" type="button" onClick={() => openSettings()}>
        <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
        <span>
          {name}
          <small>{isGuestUid(user?.uid) ? "Perfil local" : "Cuenta"}</small>
        </span>
        <Settings />
      </button>
    </aside>
  );
}
