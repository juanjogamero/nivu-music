import type { User } from "firebase/auth";

/**
 * Modo invitado: usa la biblioteca solo en este dispositivo, sin cuenta ni
 * Firebase. Sirve para probar la aplicación y para instalaciones sin servidor.
 */
export const GUEST_UID = "guest-local";
const STORAGE_KEY = "nivu-guest";
const EVENT = "nivu-guest-change";

export const GUEST_USER = {
  uid: GUEST_UID,
  displayName: "Invitado",
  email: null,
  isAnonymous: true,
} as unknown as User;

export const isGuestUid = (uid: string | undefined | null) => uid === GUEST_UID;

export function isGuestEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setGuestEnabled(on: boolean): void {
  try {
    if (on) window.localStorage.setItem(STORAGE_KEY, "1");
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* modo privado: el invitado dura solo esta sesión */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function onGuestChange(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}
