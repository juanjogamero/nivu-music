import { WLink } from "@/components/wave/wave-bits";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Search, Settings } from "lucide-react";
import { toast } from "sonner";
import { WBrand, WIcon } from "@/components/wave/wave-bits";
import { useAuth } from "@/hooks/useAuth";
import { isGuestUid } from "@/lib/guest";
import { openSettings } from "@/lib/store/settings-dialog";

/** Cabecera de WAVE: marca, historial, buscador y cuenta. */
export function WaveHeader() {
  const router = useRouter();
  const { user, logout } = useAuth();
  const [value, setValue] = useState("");
  const [account, setAccount] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const name = user?.displayName || user?.email || "Invitado";
  const initial = name.slice(0, 1).toUpperCase();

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

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = value.trim();
    if (!q) return;
    void router.navigate({ to: "/search", search: { q } });
    ref.current?.blur();
  };

  const signOut = async () => {
    setAccount(false);
    try {
      await logout();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <header className="top">
      <WLink to="/">
        <WBrand />
      </WLink>
      <div className="topMiddle">
        <div className="desktopHistory">
          <WIcon title="Atrás" onClick={() => router.history.back()}>
            <ChevronLeft />
          </WIcon>
          <WIcon title="Adelante" onClick={() => router.history.forward()}>
            <ChevronRight />
          </WIcon>
        </div>
        <form className="searchbox" role="search" onSubmit={submit}>
          <Search />
          <input
            ref={ref}
            type="search"
            enterKeyHint="search"
            placeholder="¿Qué quieres escuchar?"
            aria-label="Buscar música"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <kbd>Ctrl K</kbd>
        </form>
      </div>
      <div className="topSide">
        <button
          type="button"
          aria-label={`${initial}, mi cuenta`}
          className="avatar"
          onClick={() => setAccount(!account)}
        >
          {initial}
        </button>
      </div>
      {account && (
        <>
          <button
            type="button"
            aria-label="Cerrar menú"
            className="scrim"
            onClick={() => setAccount(false)}
          />
          <div className="drop">
            <b>{name}</b>
            <button
              type="button"
              onClick={() => {
                setAccount(false);
                openSettings();
              }}
            >
              <Settings />
              Ajustes
            </button>
            <button type="button" onClick={() => void signOut()}>
              {isGuestUid(user?.uid) ? "Cambiar de perfil" : "Cerrar sesión"}
            </button>
          </div>
        </>
      )}
    </header>
  );
}
