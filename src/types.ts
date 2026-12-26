export interface MovieCard {
  id: string;
  title: string;
  year: string;
  rating: string;
  poster: string;
  backdrop?: string;
  logo?: string;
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

export type AccentTheme = 'crimson' | 'ocean' | 'emerald' | 'amber';
export type CardSize = 'compact' | 'standard' | 'large';
export type UiLang = 'en' | 'km';

export interface UiPrefs {
  accent: AccentTheme;
  cardSize: CardSize;
  dockLabels: boolean;
  heroAutoPlay: boolean;
  defaultLang: string;
  uiLang: UiLang;
}

export interface DiscordPrefs {
  enabled: boolean;
  clientId: string;
}

export const KEYBOARD_SHORTCUTS: ReadonlyArray<{ keys: string[]; label: string }> = [
  { keys: ['/'], label: 'Focus search bar' },
  { keys: ['Ctrl', 'K'], label: 'Quick search / paste link' },
  { keys: ['Space', 'K'], label: 'Play / Pause video' },
  { keys: ['F'], label: 'Toggle fullscreen (Direct player)' },
  { keys: ['M'], label: 'Mute / Unmute audio' },
  { keys: ['←', '→'], label: 'Seek backward / forward 10s' },
  { keys: ['Esc'], label: 'Close modal, menu, or player' },
  { keys: ['?'], label: 'Show keyboard shortcuts' },
];
