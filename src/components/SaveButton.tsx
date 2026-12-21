import { useState, type MouseEvent } from "react";
import { HeartIcon, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useLibrary } from "@/hooks/useLibrary";
import type {
  NewSavedAlbum,
  NewSavedArtist,
  NewSavedSong,
  SavedAlbum,
  SavedArtist,
  SavedSong,
} from "@/firebase/library";
import { cn } from "@/lib/utils";

type Props =
  | { type: "song"; item: NewSavedSong | SavedSong; className?: string }
  | { type: "album"; item: NewSavedAlbum | SavedAlbum; className?: string }
  | { type: "artist"; item: NewSavedArtist | SavedArtist; className?: string };

export function SaveButton({ type, item, className }: Props) {
  const { user } = useAuth();
  const { songs, albums, artists, toggleSong, toggleAlbum, toggleArtist } =
    useLibrary();
  const [busy, setBusy] = useState(false);

  const isSaved =
    type === "song"
      ? songs.some((song) => song.videoId === item.videoId)
      : type === "album"
        ? albums.some((album) => album.id === item.id)
        : artists.some((artist) => artist.id === item.id);

  const save = async (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (!user || busy) return;
    setBusy(true);
    try {
      if (type === "song") await toggleSong(item);
      else if (type === "album") await toggleAlbum(item);
      else await toggleArtist(item);
    } catch (saveError) {
      toast.error(
        saveError instanceof Error ? saveError.message : String(saveError),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      aria-label={isSaved ? "Quitar de la biblioteca de NIVU Music" : "Guardar en NIVU Music"}
      aria-pressed={isSaved}
      className={cn("size-9", className)}
      disabled={!user || busy}
      onClick={save}
      size="icon"
      variant="ghost"
    >
      {busy ? (
        <Loader2Icon className="size-4 animate-spin" />
      ) : (
        <HeartIcon
          className={cn("size-4", isSaved && "fill-current text-brand")}
        />
      )}
    </Button>
  );
}
