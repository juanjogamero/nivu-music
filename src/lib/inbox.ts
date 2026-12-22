import { create } from "zustand";
import { AUDIO_ORIGIN, ACCESS_REQUIRED } from "@/lib/platform";
import { getAccessSession } from "@/lib/access";
import { getAccount } from "@/lib/account";

/**
 * Mensajes entre la administración y cada persona (viven en el servidor).
 * Se consultan cada minuto mientras la app está visible.
 */

export type InboxMessage = {
  id: string;
  t: number;
  from: "admin" | "user";
  body: string;
  all?: boolean;
};

type State = {
  messages: InboxMessage[];
  unread: number;
  loaded: boolean;
};

export const useInbox = create<State>(() => ({
  messages: [],
  unread: 0,
  loaded: false,
}));

const base = () => `${AUDIO_ORIGIN}/me/${getAccessSession()}/inbox`;
const enabled = () => ACCESS_REQUIRED && !!getAccount() && !!getAccessSession();

async function call(
  sub: string,
  method: "GET" | "POST",
  body?: unknown,
): Promise<void> {
  const res = await fetch(`${base()}${sub}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    const msg = (await res.text().catch(() => "")).trim();
    throw new Error(msg || `Error ${res.status}`);
  }
  const j = (await res.json()) as { messages: InboxMessage[]; unread: number };
  useInbox.setState({ messages: j.messages, unread: j.unread, loaded: true });
}

export async function refreshInbox(): Promise<void> {
  if (!enabled()) return;
  try {
    await call("", "GET");
  } catch {
    /* sin conexión: se reintenta en el siguiente ciclo */
  }
}

export const markInboxRead = async (): Promise<void> => {
  if (!enabled() || useInbox.getState().unread === 0) return;
  try {
    await call("/read", "POST");
  } catch {
    /* se marcará la próxima vez */
  }
};

export const sendToAdmin = (body: string): Promise<void> =>
  call("", "POST", { body });

export function startInboxPolling(): () => void {
  let timer: number | undefined;
  const loop = async () => {
    if (document.visibilityState === "visible") await refreshInbox();
    timer = window.setTimeout(() => void loop(), 60_000);
  };
  void loop();
  const vis = () =>
    document.visibilityState === "visible" && void refreshInbox();
  document.addEventListener("visibilitychange", vis);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", vis);
  };
}
