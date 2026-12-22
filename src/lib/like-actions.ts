import { toast } from "sonner";
import type { NewSavedSong } from "@/firebase/library";
import { syncLastfmLove } from "@/lib/lastfm";
import type { SavedTrack } from "@/lib/saved-song";
import { toNewSavedSong } from "@/lib/saved-song";
import { useDislikesStore } from "@/lib/store/dislikes";

type ToggleSavedSong = (song: NewSavedSong) => Promise<unknown>;

export async function toggleLiked({
  toggleSong,
  videoId,
  wasLiked,
  track,
}: {
  toggleSong: ToggleSavedSong;
  videoId: string;
  wasLiked: boolean;
  track?: SavedTrack;
}): Promise<void> {
  await toggleSong(toNewSavedSong(videoId, track));
  if (!wasLiked) useDislikesStore.getState().remove(videoId);
  syncLastfmLove(track, !wasLiked);
  toast.success(wasLiked ? "Se quitó de «Me gusta»" : "Se añadió a «Me gusta»");
}

export async function toggleDisliked({
  videoId,
  wasDisliked,
  wasLiked,
  track,
  removeLiked,
}: {
  videoId: string;
  wasDisliked: boolean;
  wasLiked: boolean;
  track?: SavedTrack;
  removeLiked?: () => Promise<unknown>;
}): Promise<void> {
  const dislikes = useDislikesStore.getState();
  if (wasDisliked) {
    dislikes.remove(videoId);
    toast.success("Se quitó «No me gusta»");
    return;
  }
  if (wasLiked) {
    if (!removeLiked) {
      throw new Error(
        "Falta la operación para quitar la canción de favoritos.",
      );
    }
    await removeLiked();
    syncLastfmLove(track, false);
  }
  dislikes.add(videoId);
  toast.success("Marcado como «No me gusta»");
}
