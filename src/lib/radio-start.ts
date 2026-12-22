import { toast } from "sonner";
import { fetchRadio } from "@/lib/innertube/radio";
import type { ShelfItem } from "@/lib/innertube/types";
import { usePlaybackStore } from "@/lib/store/playback";

/** «Iniciar radio»: reproduce la canción y rellena la cola con parecidas (y sigue sola). */
export async function startRadio(seed: ShelfItem): Promise<void> {
  const st = usePlaybackStore.getState();
  st.setAutoRadio(true);
  st.playShelfItems([seed], 0);
  try {
    const tracks = await fetchRadio(seed.id);
    const cur = usePlaybackStore.getState();
    if (cur.queue[cur.index]?.videoId !== seed.id) return; // ya cambió de canción
    const rest = tracks.filter((t) => t.id !== seed.id);
    if (rest.length) cur.appendToQueue(rest);
    toast.success(`Radio de «${seed.title}»`);
  } catch {
    toast.error(
      "No se pudo cargar la radio; se completará sola al acabar la cola",
    );
  }
}
