import { describe, expect, it } from "vitest";
import {
  getSavedSongIdsSet,
  savedPlaylistSongToShelfItem,
  toNewSavedSong,
  toSavedPlaylistSong,
} from "@/lib/saved-song";
import type { ShelfItem } from "@/lib/innertube/types";
import type { SavedSong, SavedPlaylistSong } from "@/firebase/library";

const track: ShelfItem = {
  id: "track-1",
  kind: "song",
  title: "Track One",
  subtitle: "Artist One",
  artists: [{ id: "artist-1", name: "Artist One" }],
  album: "Album One",
  albumId: "album-1",
  duration: 123,
  thumbnails: [{ url: "https://example.test/cover.jpg" }],
};

describe("saved song conversions", () => {
  it("maps track metadata into the Firestore saved-song shape", () => {
    expect(toNewSavedSong(track.id, track)).toEqual({
      videoId: "track-1",
      title: "Track One",
      artistId: "artist-1",
      artistName: "Artist One",
      thumbnailUrl: "https://example.test/cover.jpg",
      albumId: "album-1",
      albumName: "Album One",
      duration: 123,
    });
  });

  it("keeps an ID-only track saveable when metadata is missing", () => {
    expect(toNewSavedSong("track-2")).toMatchObject({
      videoId: "track-2",
      title: "track-2",
      artistName: "",
      thumbnailUrl: null,
    });
  });

  it("round-trips saved playlist rows into playable shelf items", () => {
    const playlistSong: SavedPlaylistSong = {
      ...toSavedPlaylistSong(track),
      position: 0,
    };
    expect(savedPlaylistSongToShelfItem(playlistSong)).toMatchObject({
      kind: "song",
      id: "track-1",
      title: "Track One",
      albumId: "album-1",
    });
  });

  it("builds liked membership from Firebase saved songs", () => {
    const songs: SavedSong[] = [
      { ...toNewSavedSong(track.id, track), savedAt: 1 },
    ];
    expect(getSavedSongIdsSet(songs).has(track.id)).toBe(true);
    expect(getSavedSongIdsSet(songs).has("another-track")).toBe(false);
  });
});
