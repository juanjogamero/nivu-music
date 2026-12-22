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
  /** El servidor pide código de acceso para registrarse (solo si el administrador lo activa). */
  const [needsCode, setNeedsCode] = useState(false);
  /** El administrador puede cerrar el registro: entonces solo se puede entrar. */
  const [canRegister, setCanRegister] = useState(true);
  const googleBtn = useRef<HTMLDivElement>(null);
  const googleWrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void fetchAuthConfig().then((c) => {
      setGoogleId(c.google);
      setNeedsCode(!!c.code);
      setCanRegister(c.register !== false);
    });
  }, []);

  const done = (acc: Account) => {
    setActiveUid(accountUid(acc));
  };

  const fail = (e: unknown) =>
    setError(e instanceof AccessError ? e.message : "No se pudo entrar.");

  const google = async (credential: string, withCode?: string) => {
    setLoading(true);
    setError(null);
    try {
      done(await loginWithGoogle(credential, withCode));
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
    let stopFit = () => {};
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
        width: 400,
      });
      // Estira el botón oficial (invisible) para que cubra todo el botón propio.
      const fit = () => {
        const w = googleWrap.current;
        if (!w) return;
        w.style.setProperty("--gx", String(w.clientWidth / 400));
        w.style.setProperty("--gy", String(w.clientHeight / 40));
      };
      fit();
      window.addEventListener("resize", fit);
      stopFit = () => window.removeEventListener("resize", fit);
    });
    return () => {
      cancelled = true;
      stopFit();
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
      done(acc);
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
            {register && needsCode && (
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
            <div className="nivu-google" ref={googleWrap}>
              <span aria-hidden className="nivu-google-face">
                <svg viewBox="0 0 48 48" width="20" height="20">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"
                  />
                </svg>
                Continuar con Google
              </span>
              <div className="nivu-google-hit" ref={googleBtn} />
            </div>
          </>
        )}
        {(canRegister || register) && (
          <button
            type="button"
            className="nivu-guest-button"
            onClick={() => {
              setPendingGoogle(null);
              setError(null);
              setMode(register ? "login" : "register");
            }}
          >
            {register
              ? "Ya tengo cuenta: entrar"
              : "No tengo cuenta: crear una"}
          </button>
        )}
        {!canRegister && !register && (
          <p className="text-center text-xs text-t7">
            El registro está cerrado. Pide acceso a quien administra NIVU Music.
          </p>
        )}
      </form>
    </LoginShell>
  );
}
