export type SavedSong = {
  videoId: string;
  title: string;
  artistId: string;
  artistName: string;
  thumbnailUrl: string | null;
  albumId: string | null;
  albumName: string | null;
  duration: number;
  savedAt: number;
};

export type NewSavedSong = Omit<SavedSong, "savedAt"> & {
  savedAt?: number;
};

export type SavedAlbum = {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  thumbnailUrl: string | null;
  songCount: number;
  duration: number;
  savedAt: number;
};

export type NewSavedAlbum = Omit<SavedAlbum, "savedAt"> & {
  savedAt?: number;
};

export type SavedArtist = {
  id: string;
  name: string;
  thumbnailUrl: string | null;
  channelId: string | null;
  savedAt: number;
};

export type NewSavedArtist = Omit<SavedArtist, "savedAt"> & {
  savedAt?: number;
};

export type SavedPlaylistSong = {
  id: string;
  title: string;
  artistName: string | null;
  thumbnailUrl: string | null;
  duration: number;
  albumId: string | null;
  albumName: string | null;
  explicit: boolean;
  setVideoId: string | null;
  position: number;
};

export type SavedPlaylist = {
  id: string;
  name: string;
  browseId: string | null;
  isEditable: boolean;
  thumbnailUrl: string | null;
  createdAt: string | null;
  songs: SavedPlaylistSong[];
};

export type NewSavedPlaylist = Omit<SavedPlaylist, "songs"> & {
  songs?: SavedPlaylistSong[];
};

export type UserLibrary = {
  savedsong: SavedSong[];
  savedalbum: SavedAlbum[];
  savedartist: SavedArtist[];
  savedplaylist: SavedPlaylist[];
};
