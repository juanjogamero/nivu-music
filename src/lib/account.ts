import { useEffect, useState, useSyncExternalStore } from "react";
import {
  accessLogout,
  getAccessSession,
  setAccessSession,
  AccessError,
} from "@/lib/access";
import { AUDIO_ORIGIN } from "@/lib/platform";

/**
 * Cuentas de NIVU Music (correo y contraseña, o Google). Viven en el servidor
 * de audio; aquí solo se guarda quién ha entrado en este dispositivo. La
 * sesión que firma el servidor es la misma que da acceso al audio.
 */

export type Account = { uid: string; name: string; email: string };

/**
 * Uid con el que el resto de la app guarda la biblioteca de esta cuenta. Lleva el
 * prefijo «guest-» a propósito: la biblioteca se guarda en el dispositivo y se
 * sincroniza con nuestro servidor, nunca con Firebase.
 */
export const accountUid = (a: Account): string => `guest-acct-${a.uid}`;

const KEY = "nivu-account";
const EVENT = "nivu-account-change";

let memory: Account | null = null;

function read(): Account | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Account | null;
    if (v && typeof v.uid === "string" && typeof v.email === "string") return v;
  } catch {
    /* sin datos */
  }
  return memory;
}

function write(a: Account | null): void {
  memory = a;
  try {
    if (a) localStorage.setItem(KEY, JSON.stringify(a));
    else localStorage.removeItem(KEY);
  } catch {
    /* modo privado: queda en memoria */
  }
  window.dispatchEvent(new Event(EVENT));
}

/** La cuenta con la que se ha entrado, si su sesión sigue en pie. */
export const getAccount = (): Account | null =>
  getAccessSession() ? read() : null;

let cached: { s: string | null; a: Account | null } | null = null;
function snapshot(): Account | null {
  const s = getAccessSession();
  const raw = localStorage.getItem(KEY);
  const key = `${s ?? ""}|${raw ?? ""}`;
  if (cached && cached.s === key) return cached.a;
  const a = getAccount();
  cached = { s: key, a };
  return a;
}

export function useAccount(): Account | null {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener(EVENT, cb);
      window.addEventListener("nivu-access-change", cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener(EVENT, cb);
        window.removeEventListener("nivu-access-change", cb);
        window.removeEventListener("storage", cb);
      };
    },
    snapshot,
    () => null,
  );
}

type AuthResponse = { session: string; expires: number; user: Account };

async function call(path: string, body: unknown): Promise<AuthResponse> {
  let res: Response;
  try {
    res = await fetch(`${AUDIO_ORIGIN}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AccessError(
      "No se pudo conectar con el servidor. Revisa tu conexión.",
    );
  }
  if (!res.ok) {
    const msg = (await res.text().catch(() => "")).trim();
    if (res.status === 429)
      throw new AccessError("Demasiados intentos. Espera unos minutos.");
    if (res.status === 404 && path === "/auth/google")
      throw new AccessError("Entrar con Google no está activado.");
    throw new AccessError(
      msg
        ? msg.charAt(0).toUpperCase() + msg.slice(1) + "."
        : `El servidor respondió con el error ${res.status}.`,
    );
  }
  const data = (await res.json().catch(() => null)) as AuthResponse | null;
  if (!data || typeof data.session !== "string" || !data.user) {
    throw new AccessError("Respuesta inesperada del servidor.");
  }
  return data;
}

function accept(data: AuthResponse): Account {
  write(data.user);
  setAccessSession(data.session, data.expires);
  return data.user;
}

export const registerAccount = (v: {
  name: string;
  email: string;
  password: string;
  code: string;
}) => call("/auth/register", v).then(accept);

export const loginAccount = (v: { email: string; password: string }) =>
  call("/auth/login", v).then(accept);

/** `code` solo hace falta la primera vez, para crear la cuenta. */
export const loginWithGoogle = (credential: string, code?: string) =>
  call("/auth/google", { credential, code }).then(accept);

export function logoutAccount(): void {
  write(null);
  accessLogout();
}

export async function fetchAuthConfig(): Promise<{
  google: string;
  register: boolean;
  code?: boolean;
}> {
  try {
    const r = await fetch(`${AUDIO_ORIGIN}/auth/config`);
    if (r.ok)
      return (await r.json()) as {
        google: string;
        register: boolean;
        code?: boolean;
      };
  } catch {
    /* sin conexión */
  }
  return { google: "", register: true };
}

/**
 * ¿El servidor es antiguo (sin cuentas)? Mientras el VPS no esté actualizado, la
 * web sigue pidiendo la contraseña única de antes en lugar de dejar a todos fuera.
 * `null` = aún no se sabe.
 */
export function useLegacyServer(enabled: boolean): boolean | null {
  const [legacy, setLegacy] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    void fetch(`${AUDIO_ORIGIN}/auth/config`)
      .then((r) => {
        if (!stopped) setLegacy(r.status === 404);
      })
      .catch(() => {
        if (!stopped) setLegacy(false);
      });
    return () => {
      stopped = true;
    };
  }, [enabled]);
  return legacy;
}
