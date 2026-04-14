export interface PlaylistTrack {
  id: string | null;
  uri: string | null;
  name: string;
  artists: string[];
  album: string;
}

export interface LanguageClassification {
  language: string;
  confidence: number;
  reason: string;
}

export interface AnalyzedTrack extends PlaylistTrack, LanguageClassification {}

export type GroupedTracks = Record<string, AnalyzedTrack[]>;

export interface AnalyzeResponse {
  playlistId: string;
  playlistName: string;
  totalTracks: number;
  groupedTracks: GroupedTracks;
}

export interface CreatedPlaylistSummary {
  id: string;
  name: string;
  language: string;
  trackCount: number;
  url: string;
}

export interface CreatePlaylistsResponse {
  createdPlaylists: CreatedPlaylistSummary[];
  skippedLanguages: string[];
}
