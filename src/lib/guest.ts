import type { User } from "firebase/auth";

/**
 * Perfiles locales: sin cuentas en la nube cada persona elige su perfil
 * (p. ej. Juanjo o Raúl) y tiene su propia biblioteca, historial y
 * recomendaciones en este dispositivo. Los nombres se configuran con
 * VITE_PROFILES="Juanjo,Raúl".
 */
export const PROFILES: string[] = (
  import.meta.env.VITE_PROFILES || "Juanjo,Raúl"
)
  .split(",")
  .map((n: string) => n.trim())
  .filter(Boolean)
  .slice(0, 6);

/** Uid del invitado de versiones anteriores: su biblioteca pasa al primer perfil. */
export const LEGACY_GUEST_UID = "guest-local";

const STORAGE_KEY = "nivu-guest";
const PROFILE_KEY = "nivu-profile";
const EVENT = "nivu-guest-change";

const slug = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "perfil";

export const profileUid = (name: string) => `guest-${slug(name)}`;

export const isGuestUid = (uid: string | undefined | null) =>
  !!uid && uid.startsWith("guest-");

export function getProfile(): string | null {
  try {
    const name = window.localStorage.getItem(PROFILE_KEY);
    if (name && PROFILES.includes(name)) return name;
    // Instalaciones anteriores (invitado único): pasan al primer perfil.
    if (window.localStorage.getItem(STORAGE_KEY) === "1")
      return PROFILES[0] ?? null;
  } catch {
    /* sin almacenamiento */
  }
  return null;
}

export function currentGuestUser(): User {
  const name = getProfile() ?? PROFILES[0] ?? "Invitado";
  return {
    uid: profileUid(name),
    displayName: name,
    email: null,
    isAnonymous: true,
  } as unknown as User;
}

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

/** Elige perfil y entra con él. */
export function selectProfile(name: string): void {
  try {
    window.localStorage.setItem(PROFILE_KEY, name);
  } catch {
    /* modo privado */
  }
  setGuestEnabled(true);
}

export function onGuestChange(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}
