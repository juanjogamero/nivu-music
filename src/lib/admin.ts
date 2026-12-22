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
  unreadMessages: number;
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

export type AdminCheck = {
  id: string;
  name: string;
  status: "ok" | "warn" | "error";
  detail: string;
  fix?: string;
  actions?: ("probe-youtube" | "reset-blocks" | "clear-cache")[];
};

export type AdminHealth = {
  checks: AdminCheck[];
  yt: {
    ok: number;
    fail: number;
    lastOk: number;
    lastFail: number;
    lastError: string;
    active: number;
    waiting: number;
    prefetchQueue: number;
  };
  checkedAt: number;
};

export const adminHealth = (force = false) =>
  call<AdminHealth>(`/admin/health${force ? "?force=1" : ""}`);

export const adminOp = <T = Record<string, unknown>>(
  op: "probe-youtube" | "clear-cache" | "reset-blocks" | "warm-library",
) => call<T>(`/admin/ops/${op}`, { method: "POST" });

export type AdminLog = {
  n: number;
  t: number;
  level: "info" | "warn" | "error";
  text: string;
};

export const adminLogs = (level: string, q: string) =>
  call<{ lines: AdminLog[] }>(
    `/admin/logs?level=${encodeURIComponent(level)}&q=${encodeURIComponent(q)}&limit=400`,
  );

export type AdminConfig = {
  registration: boolean;
  requireCode: boolean;
  maxAccounts: number;
  envMax: number;
  maintenance: { on: boolean; message: string };
  announcement: { on: boolean; text: string; id: string };
};

export const adminConfig = () => call<AdminConfig>("/admin/config");

export const adminSaveConfig = (
  patch: Partial<{
    registration: boolean;
    maxAccounts: number;
    maintenance: { on: boolean; message: string };
    announcement: { on: boolean; text: string };
  }>,
) =>
  call<Partial<AdminConfig>>("/admin/config", { method: "POST", body: patch });

export type AdminConv = {
  id: string;
  name: string;
  email: string;
  last: { t: number; from: "admin" | "user"; body: string };
  unread: number;
  total: number;
};

export type AdminThread = {
  user: { id: string; name: string; email: string; blocked: boolean };
  messages: {
    id: string;
    t: number;
    from: "admin" | "user";
    body: string;
    all: boolean;
    rd: boolean;
  }[];
};

export const adminConversations = () =>
  call<{ conversations: AdminConv[]; unread: number }>("/admin/messages");

export const adminThread = (id: string) =>
  call<AdminThread>(`/admin/messages/${id}`);

export const adminSend = (id: string, body: string) =>
  call<{ id: string }>(`/admin/messages/${id}`, {
    method: "POST",
    body: { body },
  });

export const adminBroadcast = (body: string) =>
  call<{ sent: number }>("/admin/messages/all", {
    method: "POST",
    body: { body },
  });

export const adminClearThread = (id: string) =>
  call<{ deleted: string }>(`/admin/messages/${id}`, { method: "DELETE" });

export type AdminSample = {
  t: number;
  cpu: number;
  load: number;
  mem: number;
  rss: number;
  lag: number;
  req: number;
  err: number;
  p95: number;
  active: number;
  waiting: number;
  queue: number;
};

export const adminMetrics = () =>
  call<{ every: number; cores: number; samples: AdminSample[]; now: number }>(
    "/admin/metrics",
  );
