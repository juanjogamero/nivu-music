import { useSyncExternalStore } from "react";
import { AUDIO_ORIGIN } from "@/lib/platform";

/**
 * Acceso por contraseña al servidor de audio (solo web).
 *
 * El servidor cambia la contraseña por una sesión firmada con caducidad. La
 * sesión se guarda en este dispositivo y es la que forma la URL del audio, así
 * que el código publicado de la web no contiene ningún secreto.
 */

const KEY = "nivu-access";
const EVENT = "nivu-access-change";

type Stored = { session: string; expires: number };

/** Si el navegador no deja usar localStorage (modo privado), dura solo la pestaña. */
let memory: Stored | null = null;

function parse(raw: string | null): Stored | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Stored>;
    if (typeof v.session !== "string" || typeof v.expires !== "number")
      return null;
    if (v.expires * 1000 <= Date.now()) return null;
    return { session: v.session, expires: v.expires };
  } catch {
    return null;
  }
}

function read(): Stored | null {
  try {
    return parse(localStorage.getItem(KEY)) ?? memory;
  } catch {
    return memory;
  }
}

function write(value: Stored | null): void {
  memory = value;
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento: queda en memoria */
  }
  window.dispatchEvent(new Event(EVENT));
}

export const getAccessSession = (): string | null => read()?.session ?? null;

/** Error con un mensaje listo para enseñar al usuario. */
export class AccessError extends Error {}

export async function accessLogin(password: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${AUDIO_ORIGIN}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
  } catch {
    throw new AccessError(
      "No se pudo conectar con el servidor. Revisa tu conexión.",
    );
  }
  if (res.status === 401) throw new AccessError("Contraseña incorrecta.");
  if (res.status === 429)
    throw new AccessError("Demasiados intentos. Espera unos minutos.");
  if (!res.ok)
    throw new AccessError(`El servidor respondió con el error ${res.status}.`);
  const data = (await res.json().catch(() => null)) as Partial<Stored> | null;
  if (
    !data ||
    typeof data.session !== "string" ||
    typeof data.expires !== "number"
  ) {
    throw new AccessError("Respuesta inesperada del servidor.");
  }
  write({ session: data.session, expires: data.expires });
}

export const accessLogout = (): void => write(null);

/** Guarda una sesión emitida por el servidor (la de una cuenta). */
export const setAccessSession = (session: string, expires: number): void =>
  write({ session, expires });

/**
 * Pregunta al servidor si la sesión sigue valiendo y la borra si no (por
 * caducidad o porque se cambió el secreto). Sin conexión no hace nada.
 */
export async function verifyAccess(): Promise<void> {
  const session = getAccessSession();
  if (!session) return;
  try {
    const res = await fetch(`${AUDIO_ORIGIN}/${session}/check`);
    if (res.status === 404) accessLogout();
  } catch {
    /* sin conexión: se conserva la sesión */
  }
}

function subscribe(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

export const useAccessSession = (): string | null =>
  useSyncExternalStore(subscribe, getAccessSession, () => null);
