import { useState, type MouseEvent } from "react";
import { HeartIcon, ThumbsDownIcon, ThumbsUpIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLibrary } from "@/hooks/useLibrary";
import { toggleDisliked, toggleLiked } from "@/lib/like-actions";
import {
  getSavedSongIdsSet,
  toNewSavedSong,
  type SavedTrack,
} from "@/lib/saved-song";
import { useDislikesStore } from "@/lib/store/dislikes";
import { useSettingsStore } from "@/lib/store/settings";
import { cn } from "@/lib/utils";

type Props = {
  videoId: string;
  track?: SavedTrack;
  className?: string;
  /** Compact mode uses size-8 ghost buttons (for track rows). Default
   *  is size-9 (for the player bar). */
  compact?: boolean;
  /** When true, only shows if the track is liked OR on hover of the
   *  row. Caller controls hover visibility via CSS; we just render
   *  the buttons and let `group-hover:*` classes do the work. */
  hideUnlessLiked?: boolean;
};

export function LikeDislikeButtons({
  videoId,
  track,
  className,
  compact,
  hideUnlessLiked,
}: Props) {
  const { songs, toggleSong } = useLibrary();
  const [busy, setBusy] = useState<"like" | "dislike" | null>(null);
  // Appearance -> Rating buttons: a heart, or thumbs up + thumbs down.
  const both = useSettingsStore((s) => s.ratingButtons === "both");
  const isDisliked = useDislikesStore((s) => !!s.ids[videoId]);

  const isLiked = getSavedSongIdsSet(songs).has(videoId);

  const btnSize = compact ? "size-7" : "size-9";
  const iconSize = compact ? "size-3.5" : "size-4";

  const onLike = async (e: MouseEvent) => {
    e.stopPropagation();
    if (busy) return;
    setBusy("like");
    try {
      await toggleLiked({
        toggleSong,
        videoId,
        wasLiked: isLiked,
        track,
      });
    } catch (err) {
      toast.error(String(err));
    } finally {
      setBusy(null);
    }
  };

  const onDislike = async (e: MouseEvent) => {
    e.stopPropagation();
    if (busy) return;
    setBusy("dislike");
    try {
      await toggleDisliked({
        videoId,
        wasDisliked: isDisliked,
        wasLiked: isLiked,
        track,
        removeLiked: () => toggleSong(toNewSavedSong(videoId, track)),
      });
    } catch (err) {
      toast.error(String(err));
    } finally {
      setBusy(null);
    }
  };

  const rated = isLiked || (both && isDisliked);
  const hoverVisibility =
    hideUnlessLiked && !rated
      ? "opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
      : "";

  const LikeIcon = both ? ThumbsUpIcon : HeartIcon;

  return (
    <div className={cn("flex items-center", hoverVisibility, className)}>
      <Button
        variant="ghost"
        size="icon"
        className={btnSize}
        onClick={onLike}
        disabled={busy !== null}
        aria-label={isLiked ? "Quitar de «Me gusta»" : "Añadir a «Me gusta»"}
        aria-pressed={isLiked}
      >
        <LikeIcon
          className={cn(iconSize, isLiked && "fill-current text-brand")}
        />
      </Button>
      {both ? (
        <Button
          variant="ghost"
          size="icon"
          className={btnSize}
          onClick={onDislike}
          disabled={busy !== null}
          aria-label={isDisliked ? "Quitar «No me gusta»" : "No me gusta"}
          aria-pressed={isDisliked}
        >
          <ThumbsDownIcon
            className={cn(iconSize, isDisliked && "fill-current text-t3")}
          />
        </Button>
      ) : null}
    </div>
  );
}
