import { useEffect } from "react";
import { create } from "zustand";
import { toast } from "sonner";
import { getAccessSession } from "@/lib/access";
import { AUDIO_ORIGIN } from "@/lib/platform";
import { bestThumb } from "@/lib/use-art-color";
import { currentTrack, usePlaybackStore } from "@/lib/store/playback";
import type { ShelfItem } from "@/lib/innertube/types";

/**
 * «Escuchar juntos»: varias personas oyen lo mismo a la vez. Cada una reproduce
 * el audio en su dispositivo; el servidor solo reparte qué suena y en qué punto.
 * Cualquiera puede pausar, saltar o cambiar de canción.
 */

type PartyState = {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  playing: boolean;
  position: number;
  at: number;
  by: string;
  byName: string;
};
type PartyReply = {
  rev: number;
  state: PartyState | null;
  members: string[];
  now: number;
  me: string;
};

export const useParty = create<{
  code: string | null;
  members: string[];
  open: boolean;
  setOpen: (v: boolean) => void;
}>((set) => ({
  code: null,
  members: [],
  open: false,
  setOpen: (open) => set({ open }),
}));

const url = (suffix = "") =>
  `${AUDIO_ORIGIN}/me/${getAccessSession()}/party${suffix}`;

let lastRev = 0;
let myUid = "";
/** Hasta cuándo se ignoran los cambios locales (son efecto de aplicar lo de otro). */
let quietUntil = 0;

async function call(
  suffix: string,
  init?: RequestInit,
): Promise<PartyReply | { code: string }> {
  const r = await fetch(url(suffix), {
    ...init,
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
  });
  if (r.status === 404) throw new Error("Esa sesión no existe o ha caducado.");
  if (!r.ok) throw new Error(`El servidor respondió ${r.status}`);
  return (await r.json()) as PartyReply | { code: string };
}

function localState(): Omit<PartyState, "at" | "by" | "byName"> | null {
  const s = usePlaybackStore.getState();
  const t = currentTrack(s);
  if (!t) return null;
  return {
    videoId: t.videoId,
    title: t.title,
    artist: (t.artists ?? []).map((a) => a.name).join(", "),
    thumbnail: bestThumb(t.thumbnails) ?? "",
    playing: s.playing,
    position: s.position,
  };
}

async function publish(code: string): Promise<void> {
  const st = localState();
  if (!st) return;
  try {
    await call(`/${code}`, {
      method: "POST",
      body: JSON.stringify({ state: st }),
    });
  } catch {
    /* se reintentará en el próximo cambio */
  }
}

function apply(reply: PartyReply) {
  const st = reply.state;
  if (!st || st.by === reply.me) return;
  const s = usePlaybackStore.getState();
  const cur = currentTrack(s);
  const elapsed = st.playing ? Math.max(0, (reply.now - st.at) / 1000) : 0;
  const target = st.position + elapsed;
  quietUntil = Date.now() + 2500;
  if (cur?.videoId !== st.videoId) {
    const item: ShelfItem = {
      kind: "song",
      id: st.videoId,
      title: st.title,
      artists: st.artist ? [{ name: st.artist }] : [],
      thumbnails: st.thumbnail ? [{ url: st.thumbnail }] : [],
    };
    s.playShelfItems([item], 0);
    if (target > 1) s.seek(target);
    if (!st.playing)
      setTimeout(() => usePlaybackStore.getState().setPlaying(false), 300);
    return;
  }
  if (s.playing !== st.playing) s.setPlaying(st.playing);
  if (Math.abs(s.position - target) > 2.5) s.seek(target);
}

export async function createParty(): Promise<void> {
  try {
    const { code } = (await call("", { method: "POST" })) as { code: string };
    lastRev = 0;
    useParty.setState({ code, members: [] });
    await publish(code);
    toast.success(`Sesión creada: ${code}`);
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "No se pudo crear la sesión");
  }
}

export async function joinParty(raw: string): Promise<boolean> {
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{5}$/.test(code)) {
    toast.error("El código tiene 5 letras o números.");
    return false;
  }
  try {
    const reply = (await call(`/${code}`)) as PartyReply;
    lastRev = 0;
    myUid = reply.me;
    useParty.setState({ code, members: reply.members });
    apply(reply);
    lastRev = reply.rev;
    toast.success("Te has unido a la sesión");
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "No se pudo unir");
    return false;
  }
}

export const leaveParty = () => {
  useParty.setState({ code: null, members: [], open: false });
  lastRev = 0;
};

export const partyLink = (code: string) => `${location.origin}/?party=${code}`;

/** Mantiene viva la sesión: lee lo que hacen los demás y publica lo que haces tú. */
export function usePartySync() {
  const code = useParty((s) => s.code);

  // Enlace de invitación: /?party=ABCDE
  useEffect(() => {
    const p = new URLSearchParams(location.search).get("party");
    if (!p) return;
    const clean = new URL(location.href);
    clean.searchParams.delete("party");
    history.replaceState(null, "", clean.pathname + clean.search + clean.hash);
    const t = setTimeout(() => void joinParty(p), 1200);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!code) return;
    let stopped = false;
    const poll = async () => {
      try {
        const reply = (await call(`/${code}`)) as PartyReply;
        if (stopped) return;
        myUid = reply.me;
        useParty.setState({ members: reply.members });
        if (reply.rev !== lastRev) {
          lastRev = reply.rev;
          apply(reply);
        }
      } catch (e) {
        if (stopped) return;
        if (e instanceof Error && /no existe/.test(e.message)) {
          toast.message("La sesión ha terminado");
          leaveParty();
        }
      }
    };
    const timer = setInterval(() => void poll(), 1500);

    let pubTimer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (Date.now() < quietUntil) return;
      clearTimeout(pubTimer);
      pubTimer = setTimeout(() => void publish(code), 250);
    };
    let prevPos = usePlaybackStore.getState().position;
    let prevAt = Date.now();
    const unsub = usePlaybackStore.subscribe((s, prev) => {
      const idChanged =
        currentTrack(s)?.videoId !== currentTrack(prev)?.videoId;
      if (idChanged || s.playing !== prev.playing) schedule();
      // Un salto grande de posición en poco tiempo es que alguien ha movido la barra.
      if (s.position !== prev.position) {
        const now = Date.now();
        if (Math.abs(s.position - prevPos) > 3 && now - prevAt < 1500)
          schedule();
        prevPos = s.position;
        prevAt = now;
      }
    });
    return () => {
      stopped = true;
      clearInterval(timer);
      clearTimeout(pubTimer);
      unsub();
    };
  }, [code]);

  return myUid;
}
