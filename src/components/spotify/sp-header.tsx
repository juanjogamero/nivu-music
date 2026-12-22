import { useEffect, useRef, useState } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import {
  ChevronLeft,
  ChevronRight,
  Compass,
  Activity,
  ArrowDownToLine,
  UsersRound,
  BarChart3,
  History,
  Home,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { SpBrand, SpIcon, SpLink } from "@/components/spotify/sp-bits";
import { useAuth } from "@/hooks/useAuth";
import { isGuestUid } from "@/lib/guest";
import { ACCESS_REQUIRED, IS_WEB, WEB_AUDIO } from "@/lib/platform";
import { useAccount } from "@/lib/account";
import { useInbox } from "@/lib/inbox";
import { openSettings } from "@/lib/store/settings-dialog";
import { useSearchSuggestions } from "@/lib/use-search-suggestions";
import { useSearchHistory } from "@/lib/store/search-history";
import {
  AVATAR_COLORS,
  AVATAR_EMOJIS,
  useAvatarStore,
  useAvatarStyle,
} from "@/lib/store/avatar";

const TAB_TITLES: Record<string, string> = {
  "/search": "Buscar",
  "/library": "Tu biblioteca",
  "/explore": "Explorar",
  "/new-releases": "Novedades",
  "/dj": "Mini DJ",
  "/stats": "Tu resumen",
  "/downloads": "Descargas",
  "/status": "Estado del servidor",
  "/messages": "Mensajes",
  "/collab": "Listas colaborativas",
  "/charts": "Listas",
  "/moods": "Géneros y estados de ánimo",
};

/** Avatar con el menú de cuenta (Ajustes, cambiar de perfil / cerrar sesión). */
function Account({ align = "right" }: { align?: "left" | "right" }) {
  const { user, logout } = useAuth();
  const account = useAccount();
  const unread = useInbox((s) => s.unread);
  const hasInbox = ACCESS_REQUIRED && !!account;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const name = user?.displayName || user?.email || "Invitado";
  const guest = isGuestUid(user?.uid);
  const avatar = useAvatarStyle(user?.uid);
  const setAvatar = useAvatarStore((s) => s.set);
  const initial = avatar.emoji || name.slice(0, 1).toUpperCase();
  const avatarCss = { background: avatar.color } as React.CSSProperties;
  const signOut = async () => {
    setOpen(false);
    try {
      await logout();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="sp-account">
      <button
        type="button"
        className="sp-avatar"
        aria-label={`${name}: menú de cuenta`}
        aria-expanded={open}
        style={avatarCss}
        onClick={() => setOpen(!open)}
      >
        {initial}
        {hasInbox && unread > 0 && <i className="sp-unread-dot" />}
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-label="Cerrar menú"
            className="sp-scrim"
            onClick={() => setOpen(false)}
          />
          <div
            className={"sp-menu" + (align === "left" ? " is-left" : "")}
            role="menu"
          >
            <div className="sp-menu-head">
              <span className="sp-avatar is-big" style={avatarCss}>
                {initial}
              </span>
              <span>
                <b>{name}</b>
                <small>{guest ? "Perfil de este dispositivo" : "Cuenta"}</small>
              </span>
            </div>
            {user?.uid && (
              <div
                className="sp-avatar-picker"
                aria-label="Personalizar avatar"
              >
                <div>
                  {AVATAR_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Color ${c}`}
                      aria-pressed={avatar.color === c}
                      className={avatar.color === c ? "is-on" : ""}
                      style={{ background: c }}
                      onClick={() => setAvatar(user.uid, { color: c })}
                    />
                  ))}
                </div>
                <div>
                  {AVATAR_EMOJIS.map((e) => (
                    <button
                      key={e || "inicial"}
                      type="button"
                      aria-label={e ? `Emoji ${e}` : "Usar inicial"}
                      aria-pressed={avatar.emoji === e}
                      className={avatar.emoji === e ? "is-on" : ""}
                      onClick={() => setAvatar(user.uid, { emoji: e })}
                    >
                      {e || "Aa"}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void router.navigate({ to: "/stats" });
              }}
            >
              <BarChart3 /> Tu resumen
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void router.navigate({ to: "/downloads" });
              }}
            >
              <ArrowDownToLine /> Descargas
            </button>
            {hasInbox && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  void router.navigate({ to: "/messages" });
                }}
              >
                <MessageSquare /> Mensajes
                {unread > 0 && <b className="sp-unread-n">{unread}</b>}
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void router.navigate({ to: "/status" });
              }}
            >
              <Activity /> Estado del servidor
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void router.navigate({
                  to: "/collab",
                  search: { id: undefined },
                });
              }}
            >
              <UsersRound /> Listas colaborativas
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                openSettings();
              }}
            >
              <Settings /> Ajustes
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => void signOut()}
            >
              {guest ? <Users /> : <LogOut />}
              {guest ? "Cambiar de perfil" : "Cerrar sesión"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Cabecera de escritorio: marca, inicio + buscador centrados y accesos a la derecha. */
export function SpHeader() {
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const urlQuery = useRouterState({
    select: (s) =>
      s.location.pathname === "/search"
        ? String((s.location.search as { q?: string }).q ?? "")
        : "",
  });
  const [value, setValue] = useState(urlQuery);
  const ref = useRef<HTMLInputElement>(null);
  const dj = !(IS_WEB && !WEB_AUDIO);

  useEffect(() => setValue(urlQuery), [urlQuery]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
        ref.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const pushHistory = useSearchHistory((st) => st.push);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(-1);
  const suggestions = useSearchSuggestions(value);
  const typedRef = useRef(false);

  // Resultados en vivo: mientras escribes, la página de búsqueda se va actualizando.
  useEffect(() => {
    if (!typedRef.current) return;
    const q = value.trim();
    if (q.length < 2 || q === urlQuery) return;
    const id = setTimeout(() => {
      void router.navigate({
        to: "/search",
        search: { q },
        replace: pathname === "/search",
      });
    }, 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  useEffect(() => setActive(-1), [suggestions.length, focused]);

  const run = (text: string) => {
    const q = text.trim();
    if (!q) return;
    pushHistory(q);
    typedRef.current = false;
    setValue(q);
    setFocused(false);
    void router.navigate({ to: "/search", search: { q } });
    ref.current?.blur();
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(active >= 0 && suggestions[active] ? suggestions[active].text : value);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setFocused(false);
      ref.current?.blur();
    } else if (e.key === "ArrowDown" && suggestions.length) {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp" && suggestions.length) {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, -1));
    }
  };

  return (
    <header className="sp-top">
      <div className="sp-top-left">
        <SpLink to="/" aria-label="Inicio de NIVU Music">
          <SpBrand />
        </SpLink>
        <div className="sp-history">
          <SpIcon
            title="Atrás"
            className="is-sm"
            onClick={() => router.history.back()}
          >
            <ChevronLeft />
          </SpIcon>
          <SpIcon
            title="Adelante"
            className="is-sm"
            onClick={() => router.history.forward()}
          >
            <ChevronRight />
          </SpIcon>
        </div>
      </div>
      <div className="sp-top-center">
        <SpLink
          to="/"
          className={"sp-home" + (pathname === "/" ? " is-on" : "")}
          aria-label="Inicio"
          title="Inicio"
        >
          <Home fill={pathname === "/" ? "currentColor" : "none"} />
        </SpLink>
        <form className="sp-search" role="search" onSubmit={submit}>
          <Search aria-hidden="true" />
          <input
            ref={ref}
            type="search"
            enterKeyHint="search"
            placeholder="¿Qué quieres escuchar?"
            aria-label="Buscar música"
            value={value}
            autoComplete="off"
            onChange={(e) => {
              typedRef.current = true;
              setValue(e.target.value);
            }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={onKeyDown}
          />
          {focused && suggestions.length > 0 && (
            <ul
              className="sp-suggest"
              role="listbox"
              aria-label="Sugerencias de búsqueda"
              onMouseDown={(e) => e.preventDefault()}
            >
              {suggestions.map((sg, i) => (
                <li
                  key={sg.kind + sg.text}
                  role="option"
                  aria-selected={i === active}
                >
                  <button
                    type="button"
                    className={i === active ? "is-active" : ""}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => run(sg.text)}
                  >
                    {sg.kind === "history" ? <History /> : <Search />}
                    <span>{sg.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <kbd>Ctrl K</kbd>
          <span className="sp-search-sep" aria-hidden="true" />
          <SpLink
            to="/explore"
            className={
              "sp-browse" + (pathname.startsWith("/explore") ? " is-on" : "")
            }
            aria-label="Explorar"
            title="Explorar"
          >
            <Compass />
          </SpLink>
        </form>
      </div>
      <div className="sp-top-right">
        <SpLink
          to="/new-releases"
          className={
            "sp-pill" + (pathname.startsWith("/new-releases") ? " is-on" : "")
          }
        >
          <Sparkles /> Novedades
        </SpLink>
        {dj && (
          <SpLink
            to="/dj"
            className={"sp-pill" + (pathname.startsWith("/dj") ? " is-on" : "")}
          >
            <SlidersHorizontal /> Mini DJ
          </SpLink>
        )}
        <Account />
      </div>
    </header>
  );
}

/** Barra superior móvil: avatar + título de la pestaña, o «atrás» en páginas interiores. */
export function SpMobileTop() {
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const libDetail = useRouterState({
    select: (s) => {
      const q = s.location.search as { view?: string; pl?: string };
      return s.location.pathname === "/library" && !!(q.view || q.pl);
    },
  });
  const tab = (pathname === "/" || pathname in TAB_TITLES) && !libDetail;
  if (pathname === "/") return null; // Inicio pinta su propia fila (avatar + chips)
  return (
    <div className={"sp-mtop" + (tab ? "" : " is-inner")}>
      {tab ? (
        <>
          <Account align="left" />
          <h1>{TAB_TITLES[pathname]}</h1>
          {pathname === "/library" && (
            <SpLink
              to="/library"
              search={{ create: "1" }}
              className="sp-ic sp-mtop-add"
              aria-label="Crear playlist"
              title="Crear playlist"
            >
              <Plus />
            </SpLink>
          )}
        </>
      ) : (
        <SpIcon
          title="Atrás"
          className="sp-back"
          onClick={() => router.history.back()}
        >
          <ChevronLeft />
        </SpIcon>
      )}
    </div>
  );
}

export { Account as SpAccount };
