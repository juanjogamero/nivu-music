import { AUDIO_ORIGIN } from "@/lib/platform";

/**
 * Panel de administración: habla con /admin/* del servidor. La sesión de
 * administración (8 horas) vive solo en esta pestaña (sessionStorage).
 */

export type AdminUser = {
  id: string;
  name: string;
  email: string;
  google: boolean;
  password: boolean;
  created: number;
  last: number;
  blocked: boolean;
  bytes: number;
};

export type AdminData = {
  users: AdminUser[];
  stats: {
    total: number;
    google: number;
    password: number;
    blocked: number;
    online: number;
    active7d: number;
  };
  registration: boolean;
  requireCode: boolean;
  max: number;
};

export type AdminDetail = Omit<AdminUser, "bytes"> & {
  library:
    | { synced: false }
    | {
        synced: true;
        at: number;
        tracks: number;
        playlists: number;
        albums: number;
        artists: number;
        plays: number;
        hours: number;
      };
};

export type AdminEvent = {
  t: number;
  type: string;
  id: string;
  name: string;
  email: string;
  info: string;
};

export type AdminServer = {
  uptime?: number;
  node?: string;
  cache?: { files: number; bytes: number; max: number };
  accounts: number;
  max: number;
  blobs: number;
  blobBytes: number;
  parties: number;
  google: boolean;
};

export class AdminError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

const KEY = "nivu-admin";

export function getAdminSession(): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { session?: string; expires?: number };
    if (!v.session || !v.expires || v.expires * 1000 <= Date.now()) return null;
    return v.session;
  } catch {
    return null;
  }
}

export const adminLogout = (): void => {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
};

async function call<T>(
  path: string,
  init: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (init.auth !== false) {
    const s = getAdminSession();
    if (!s) throw new AdminError("La sesión ha caducado.", 401);
    headers.Authorization = `Bearer ${s}`;
  }
  let res: Response;
  try {
    res = await fetch(`${AUDIO_ORIGIN}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new AdminError("No se pudo conectar con el servidor.");
  }
  if (!res.ok) {
    if (res.status === 401 && init.auth !== false) adminLogout();
    const msg = (await res.text().catch(() => "")).trim();
    if (res.status === 404 && path === "/admin/login")
      throw new AdminError(
        "El servidor no tiene el panel activado. Actualiza el servidor.",
        404,
      );
    if (res.status === 429)
      throw new AdminError("Demasiados intentos. Espera unos minutos.", 429);
    throw new AdminError(
      msg
        ? msg.charAt(0).toUpperCase() + msg.slice(1) + "."
        : `Error ${res.status} del servidor.`,
      res.status,
    );
  }
  return (await res.json()) as T;
}

export async function adminLogin(password: string): Promise<void> {
  const r = await call<{ session: string; expires: number }>("/admin/login", {
    method: "POST",
    body: { password },
    auth: false,
  });
  try {
    sessionStorage.setItem(KEY, JSON.stringify(r));
  } catch {
    throw new AdminError("El navegador no deja guardar la sesión.");
  }
}

export const adminUsers = () => call<AdminData>("/admin/users");

export const adminBlock = (id: string, blocked: boolean) =>
  call<{ blocked: boolean }>(`/admin/users/${id}/block`, {
    method: "POST",
    body: { blocked },
  });

export const adminDelete = (id: string) =>
  call<{ deleted: string }>(`/admin/users/${id}`, { method: "DELETE" });

export const adminRegistration = (registration: boolean) =>
  call<{ registration: boolean }>("/admin/settings", {
    method: "POST",
    body: { registration },
  });

export const adminDetail = (id: string) =>
  call<AdminDetail>(`/admin/users/${id}`);

export const adminRename = (id: string, name: string) =>
  call<{ name: string }>(`/admin/users/${id}/rename`, {
    method: "POST",
    body: { name },
  });

export const adminSetPassword = (id: string, password: string) =>
  call<{ id: string }>(`/admin/users/${id}/password`, {
    method: "POST",
    body: { password },
  });

export const adminCloseSessions = (id: string) =>
  call<{ id: string }>(`/admin/users/${id}/sessions`, { method: "POST" });

export const adminActivity = () =>
  call<{ events: AdminEvent[] }>("/admin/activity");

export const adminServer = () => call<AdminServer>("/admin/server");
