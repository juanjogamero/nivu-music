import type {
  NewSavedSong,
  SavedPlaylistSong,
  SavedSong,
} from "@/firebase/library";
import type { ShelfItem } from "@/lib/innertube/types";
import type { QueueTrack } from "@/lib/store/playback";

export type SavedTrack = ShelfItem | QueueTrack;

let savedIdsMemo: {
  songs: SavedSong[] | undefined;
  ids: Set<string>;
} = { songs: undefined, ids: new Set() };

export function getSavedSongIdsSet(
  songs: SavedSong[] | undefined,
): Set<string> {
  if (savedIdsMemo.songs === songs) return savedIdsMemo.ids;
  savedIdsMemo = {
    songs,
    ids: new Set((songs ?? []).map((song) => song.videoId)),
  };
  return savedIdsMemo.ids;
}

function trackId(track: SavedTrack): string {
  return "videoId" in track ? track.videoId : track.id;
}

function thumbnailUrl(track: SavedTrack): string | null {
  const thumbnails = track.thumbnails;
  return thumbnails[thumbnails.length - 1]?.url ?? null;
}

function artistName(track: SavedTrack): string {
  return (
    track.artists?.map((artist) => artist.name).join(", ") ||
    track.subtitle ||
    ""
  );
}

export function toNewSavedSong(
  videoId: string,
  track?: SavedTrack,
): NewSavedSong {
  return {
    videoId,
    title: track?.title || videoId,
    artistId: track?.artists?.[0]?.id ?? "",
    artistName: track ? artistName(track) : "",
    thumbnailUrl: track ? thumbnailUrl(track) : null,
    albumId: track?.albumId ?? null,
    albumName: track?.album ?? null,
    duration: track?.duration ?? 0,
  };
}

export function toSavedPlaylistSong(
  track: SavedTrack,
): Omit<SavedPlaylistSong, "position"> {
  return {
    id: trackId(track),
    title: track.title,
    artistName: artistName(track) || null,
    thumbnailUrl: thumbnailUrl(track),
    duration: track.duration ?? 0,
    albumId: track.albumId ?? null,
    albumName: track.album ?? null,
    explicit: "explicit" in track ? (track.explicit ?? false) : false,
    setVideoId: "setVideoId" in track ? (track.setVideoId ?? null) : null,
  };
}

export function savedSongToShelfItem(song: SavedSong): ShelfItem {
  return {
    kind: "song",
    id: song.videoId,
    title: song.title,
    subtitle: song.artistName,
    artists: song.artistName
      ? [{ id: song.artistId || undefined, name: song.artistName }]
      : [],
    album: song.albumName ?? undefined,
    albumId: song.albumId ?? undefined,
    duration: song.duration || undefined,
    thumbnails: song.thumbnailUrl ? [{ url: song.thumbnailUrl }] : [],
  };
}

export function savedPlaylistSongToShelfItem(
  song: SavedPlaylistSong,
): ShelfItem {
  return {
    kind: "song",
    id: song.id,
    title: song.title,
    subtitle: song.artistName ?? undefined,
    artists: song.artistName ? [{ name: song.artistName }] : [],
    album: song.albumName ?? undefined,
    albumId: song.albumId ?? undefined,
    duration: song.duration || undefined,
    explicit: song.explicit,
    setVideoId: song.setVideoId ?? undefined,
    thumbnails: song.thumbnailUrl ? [{ url: song.thumbnailUrl }] : [],
  };
}
