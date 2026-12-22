import { useEffect, useRef, useState, type FormEvent } from "react";
import { Loader2Icon } from "lucide-react";
import { LoginShell } from "@/components/login-shell";
import { Button } from "@/components/ui/button";
import { AccessError } from "@/lib/access";
import {
  accountUid,
  fetchAuthConfig,
  loginAccount,
  loginWithGoogle,
  registerAccount,
  type Account,
} from "@/lib/account";
import { setActiveUid } from "@/lib/active-user";
import { PROFILES, profileUid } from "@/lib/guest";
import { importLocalProfile, localProfileSize } from "@/lib/web-backend";

type GoogleId = {
  accounts: {
    id: {
      initialize: (o: {
        client_id: string;
        callback: (r: { credential: string }) => void;
      }) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    };
  };
};

function loadGoogle(): Promise<GoogleId | null> {
  const w = window as unknown as { google?: GoogleId };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve(w.google ?? null);
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  });
}

const input =
  "h-10 rounded-lg border border-w160 bg-w050 px-3 text-t1 outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Entrar o crear cuenta (correo y contraseña, o Google). */
export function AuthScreen() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleId, setGoogleId] = useState("");
  /** Credencial de Google a la espera del código de acceso (cuenta nueva). */
  const [pendingGoogle, setPendingGoogle] = useState<string | null>(null);
  const [importFrom, setImportFrom] = useState("");
  const [profiles, setProfiles] = useState<{ name: string; songs: number }[]>(
    [],
  );
  const googleBtn = useRef<HTMLDivElement>(null);
  const importRef = useRef(importFrom);
  importRef.current = importFrom;

  useEffect(() => {
    void fetchAuthConfig().then((c) => setGoogleId(c.google));
    void Promise.all(
      PROFILES.map(async (p) => ({
        name: p,
        songs: await localProfileSize(profileUid(p)),
      })),
    ).then((list) => {
      const withData = list.filter((p) => p.songs > 0);
      setProfiles(withData);
      if (withData.length === 1) setImportFrom(withData[0].name);
    });
  }, []);

  const done = async (acc: Account) => {
    // Si había un perfil local en este dispositivo, sus canciones pasan a la cuenta.
    setActiveUid(accountUid(acc));
    const from = importRef.current;
    if (from) await importLocalProfile(profileUid(from)).catch(() => 0);
  };

  const fail = (e: unknown) =>
    setError(e instanceof AccessError ? e.message : "No se pudo entrar.");

  const google = async (credential: string, withCode?: string) => {
    setLoading(true);
    setError(null);
    try {
      await done(await loginWithGoogle(credential, withCode));
    } catch (e) {
      if (e instanceof AccessError && /código de acceso/i.test(e.message)) {
        setPendingGoogle(credential);
        setMode("register");
        setError(
          withCode
            ? "Código de acceso incorrecto."
            : "Es tu primera vez: escribe el código de acceso para crear tu cuenta.",
        );
      } else fail(e);
    } finally {
      setLoading(false);
    }
  };
  const googleRef = useRef(google);
  googleRef.current = google;

  useEffect(() => {
    if (!googleId || pendingGoogle) return;
    let cancelled = false;
    void loadGoogle().then((g) => {
      if (cancelled || !g || !googleBtn.current) return;
      g.accounts.id.initialize({
        client_id: googleId,
        callback: (r) => void googleRef.current(r.credential),
      });
      g.accounts.id.renderButton(googleBtn.current, {
        theme: "filled_black",
        size: "large",
        shape: "pill",
        text: "continue_with",
        locale: "es",
        width: 320,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [googleId, pendingGoogle, mode]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingGoogle) return void google(pendingGoogle, code);
    setLoading(true);
    setError(null);
    try {
      const acc =
        mode === "login"
          ? await loginAccount({ email, password })
          : await registerAccount({ name, email, password, code });
      await done(acc);
    } catch (e) {
      fail(e);
      setPassword("");
    } finally {
      setLoading(false);
    }
  };

  const register = mode === "register";
  return (
    <LoginShell>
      <span className="nivu-eyebrow">
        {register ? "CREAR CUENTA" : "BIENVENIDO"}
      </span>
      <h2>{register ? "Crea tu cuenta" : "Entra a tu música"}</h2>
      <p>
        {register
          ? "Tu biblioteca y tus ajustes se guardan en tu cuenta y los tendrás en cualquier dispositivo."
          : "Inicia sesión y recupera tu biblioteca en este dispositivo."}
      </p>

      <form className="flex w-full max-w-sm flex-col gap-3" onSubmit={submit}>
        {pendingGoogle ? (
          <label className="flex flex-col gap-1 text-sm">
            Código de acceso
            <input
              autoFocus
              className={input}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              type="password"
              autoComplete="off"
            />
          </label>
        ) : (
          <>
            {register && (
              <label className="flex flex-col gap-1 text-sm">
                Tu nombre
                <input
                  autoComplete="name"
                  className={input}
                  maxLength={40}
                  onChange={(e) => setName(e.target.value)}
                  required
                  value={name}
                />
              </label>
            )}
            <label className="flex flex-col gap-1 text-sm">
              Correo
              <input
                autoComplete="email"
                className={input}
                inputMode="email"
                onChange={(e) => setEmail(e.target.value)}
                required
                type="email"
                value={email}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Contraseña
              <input
                autoComplete={register ? "new-password" : "current-password"}
                className={input}
                minLength={register ? 8 : undefined}
                onChange={(e) => setPassword(e.target.value)}
                required
                type="password"
                value={password}
              />
              {register && (
                <small className="text-t7">Mínimo 8 caracteres.</small>
              )}
            </label>
            {register && (
              <label className="flex flex-col gap-1 text-sm">
                Código de acceso
                <input
                  autoComplete="off"
                  className={input}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  type="password"
                  value={code}
                />
                <small className="text-t7">
                  Te lo da quien administra este servidor.
                </small>
              </label>
            )}
          </>
        )}

        {profiles.length > 0 && (
          <label className="flex flex-col gap-1 text-sm">
            Traer lo que ya tenías en este dispositivo
            <select
              className={input}
              value={importFrom}
              onChange={(e) => setImportFrom(e.target.value)}
            >
              <option value="">No traer nada</option>
              {profiles.map((p) => (
                <option key={p.name} value={p.name}>
                  Perfil {p.name} ({p.songs} canciones)
                </option>
              ))}
            </select>
          </label>
        )}

        {error && (
          <p className="nivu-access-error" role="alert">
            {error}
          </p>
        )}
        <Button disabled={loading} type="submit">
          {loading ? (
            <Loader2Icon className="size-4 animate-spin" />
          ) : pendingGoogle ? (
            "Continuar"
          ) : register ? (
            "Crear cuenta"
          ) : (
            "Entrar"
          )}
        </Button>
        {googleId && !pendingGoogle && (
          <>
            <div className="flex items-center gap-3 text-xs text-t7">
              <span className="h-px flex-1 bg-w160" /> o{" "}
              <span className="h-px flex-1 bg-w160" />
            </div>
            <div className="flex justify-center" ref={googleBtn} />
          </>
        )}
        <button
          type="button"
          className="nivu-guest-button"
          onClick={() => {
            setPendingGoogle(null);
            setError(null);
            setMode(register ? "login" : "register");
          }}
        >
          {register ? "Ya tengo cuenta: entrar" : "No tengo cuenta: crear una"}
        </button>
      </form>
    </LoginShell>
  );
}
