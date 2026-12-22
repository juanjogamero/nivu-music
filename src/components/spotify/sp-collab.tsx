import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Loader2, UsersRound } from "lucide-react";
import { toast } from "sonner";
import {
  COLLAB_URL,
  collabLink,
  createList,
  useCollab,
  type CollabSong,
} from "@/lib/collab";

/** Convierte una playlist propia en lista colaborativa (o abre la ya publicada). */
export function CollabListButton({
  playlistId,
  name,
  songs,
}: {
  playlistId: string;
  name: string;
  songs: CollabSong[];
}) {
  const navigate = useNavigate();
  const existing = useCollab((s) => s.byPlaylist[playlistId]);
  const [busy, setBusy] = useState(false);
  if (!COLLAB_URL) return null;

  const go = async () => {
    if (existing) {
      void navigate({ to: "/collab", search: { id: existing } });
      return;
    }
    setBusy(true);
    try {
      const { id, key } = await createList(name, songs);
      const st = useCollab.getState();
      st.remember(id, { name, key });
      st.link(playlistId, id);
      try {
        await navigator.clipboard.writeText(collabLink(id));
        toast.success(
          "Lista colaborativa creada. Enlace copiado: quien lo abra podrá añadir canciones",
        );
      } catch {
        toast.success("Lista colaborativa creada");
      }
      void navigate({ to: "/collab", search: { id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      className={"sp-hero-btn sp-dl-btn" + (existing ? " is-on" : "")}
      aria-label={
        existing
          ? "Abrir lista colaborativa"
          : "Convertir en lista colaborativa"
      }
      title={
        existing
          ? "Abrir lista colaborativa"
          : "Convertir en lista colaborativa: otros podrán añadir canciones con un enlace"
      }
      disabled={busy || songs.length === 0}
      onClick={() => void go()}
    >
      {busy ? <Loader2 className="sp-rotate" /> : <UsersRound />}
    </button>
  );
}
