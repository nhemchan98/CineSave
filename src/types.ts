export interface MovieCard {
  id: string;
  title: string;
  year: string;
  rating: string;
  poster: string;
  backdrop?: string;
  overview?: string;
  mediaType?: 'movie' | 'tv';
  url: string;
}

export interface HomeRow {
  id: string;
  title: string;
  moreUrl: string;
  items: MovieCard[];
}

export interface HomeFeedResult {
  ok: boolean;
  featured: MovieCard[];
  rows: HomeRow[];
  error?: string;
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profile: string;
}

export interface VideoItem {
  key: string;
  name: string;
  type: string;
  official: boolean;
}

export interface MediaDetails {
  ok: boolean;
  id: string;
  tmdbId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  overview: string;
  year: string;
  rating: string;
  matchPercent: number;
  runtime: number;
  seasonsCount: number;
  episodesCount: number;
  status: string;
  homepage?: string;
  genres: string[];
  poster: string;
  backdrop: string;
  url: string;
  cast: CastMember[];
  videos: VideoItem[];
  error?: string;
}

export interface SubtitleTrack {
  url: string;
  referer?: string;
}

export interface StreamResult {
  ok: boolean;
  title?: string;
  poster?: string;
  streamUrl?: string;
  streamType?: 'hls' | 'mp4';
  referer?: string;
  userAgent?: string;
  subtitles?: SubtitleTrack[];
  error?: string;
}

export interface DownloadedItem {
  id: string;
  title: string;
  folder: string;
  poster: string;
  local_poster: string;
  local_subtitle: string;
  filename: string;
  path: string;
  size_bytes: number;
}

export interface DownloadProgress {
  id: string;
  title?: string;
  status: 'queued' | 'downloading' | 'completed' | 'error' | 'cancelled';
  percent?: number;
  time_str?: string;
  size_str?: string;
  detail: string;
}

export interface EpisodeItem {
  episode: number;
  title: string;
  duration: string;
}

export interface HistoryItem extends MovieCard {
  watchedAt: number;
  progressSec?: number;
  durationSec?: number;
}
