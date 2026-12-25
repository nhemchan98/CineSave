// movy-desktop/src/App.tsx
import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getVersion } from '@tauri-apps/api/app';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import Hls from 'hls.js';
import {
  Play,
  Download,
  FolderHeart,
  Search,
  Trash2,
  Loader2,
  X,
  CheckCircle2,
  AlertCircle,
  Star,
  Sparkles,
  PlusCircle,
  FolderCog,
  FolderOpen,
  Layers,
  Bookmark,
  History,
  RefreshCw,
  ArrowUp,
  Settings,
  ChevronRight,
  Minus,
  Square,
  Copy,
  RotateCw,
} from 'lucide-react';
import type {
  DownloadedItem,
  DownloadProgress,
  EpisodeItem,
  HistoryItem,
  HomeFeedResult,
  HomeRow,
  MediaDetails,
  MovieCard,
  StreamResult,
} from './types';
import { HeroCarousel } from './components/HeroCarousel';
import { DetailModal } from './components/DetailModal';
import { SettingsModal } from './components/SettingsModal';
import { VideoPlayer, type PlayerState } from './components/VideoPlayer';
import './App.css';

interface OfflineGroup {
  name: string;
  poster: string;
  totalBytes: number;
  items: DownloadedItem[];
}

interface QueuedDownload {
  movie: MovieCard;
}

const PRESET_SOURCES = [
  { label: 'Documentary', url: 'https://www.vidy.st/browse/movie?genres=documentary' },
  { label: 'Doc Series', url: 'https://www.vidy.st/browse/tv?genres=documentary' },
  { label: 'Anime', url: 'https://www.vidy.st/browse/tv?genres=animation&lang=ja' },
  { label: 'Adventure', url: 'https://www.vidy.st/browse/movie?genres=adventure' },
  { label: 'Animation', url: 'https://www.vidy.st/browse/movie?genres=animation' },
  { label: 'Family', url: 'https://www.vidy.st/browse/movie?genres=family' },
  { label: 'History', url: 'https://www.vidy.st/browse/movie?genres=history' },
  { label: 'Science & Nature', url: 'https://www.vidy.st/browse/movie?genres=science-fiction' },
];

const LANG_FILTERS = [
  { label: 'All Regions', code: '' },
  { label: 'English', code: 'en' },
  { label: 'Korean', code: 'ko' },
  { label: 'Japanese', code: 'ja' },
  { label: 'Chinese', code: 'zh' },
  { label: 'Thai', code: 'th' },
  { label: 'Khmer', code: 'km' },
];

function withLangParam(baseUrl: string, lang: string): string {
  try {
    const u = new URL(baseUrl);
    if (lang) u.searchParams.set('lang', lang);
    else u.searchParams.delete('lang');
    u.searchParams.delete('page');
    return u.toString();
  } catch {
    return baseUrl;
  }
}

function fuzzyMatch(query: string, text: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = (text || '').toLowerCase();
  if (hay.includes(q)) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.every((tok) => hay.includes(tok))) return true;
  // Subsequence fallback (e.g. "jfr ep" -> "Jeffrey Epstein")
  let qi = 0;
  for (let i = 0; i < hay.length && qi < q.length; i++) {
    if (q[qi] === ' ') {
      qi++;
      i--;
      continue;
    }
    if (hay[i] === q[qi]) qi++;
  }
  return qi >= q.length;
}

function formatBytes(bytes: number): string {
  if (!bytes) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function formatSizeStr(raw?: string): string {
  if (!raw) return '';
  const m = raw.match(/([\d.]+)\s*KiB/i);
  if (m) {
    const kb = Number(m[1]);
    if (kb >= 1024 * 1024) return `${(kb / (1024 * 1024)).toFixed(2)} GB`;
    if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
    return `${Math.round(kb)} KB`;
  }
  return raw;
}

function parseSizeBytes(raw?: string): number {
  if (!raw) return 0;
  const m = raw.match(/([\d.]+)\s*(GiB|GB|MiB|MB|KiB|KB|B)\b/i);
  if (!m) return 0;
  const val = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (unit === 'gib' || unit === 'gb') return val * 1024 * 1024 * 1024;
  if (unit === 'mib' || unit === 'mb') return val * 1024 * 1024;
  if (unit === 'kib' || unit === 'kb') return val * 1024;
  return val;
}

function formatEta(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0 || sec > 86400) return '';
  const total = Math.round(sec);
  if (total < 60) return `~${total}s left`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m < 60) return `~${m}m ${s}s left`;
  const h = Math.floor(m / 60);
  return `~${h}h ${m % 60}m left`;
}

const PLAYER_PREFS_KEY = 'fd_player_prefs';

function readPlayerPrefs(): { playbackRate: number; volume: number; muted: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(PLAYER_PREFS_KEY) || '{}');
    return {
      playbackRate: Number(raw.playbackRate) || 1,
      volume: typeof raw.volume === 'number' ? Math.max(0, Math.min(1, raw.volume)) : 1,
      muted: Boolean(raw.muted),
    };
  } catch {
    return { playbackRate: 1, volume: 1, muted: false };
  }
}

function parseExternalWatchLink(raw: string): {
  mediaType?: 'movie' | 'tv';
  tmdbId: string;
  season?: number;
  episode?: number;
} | null {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed) && !/^(www\.)?(1tube\.org|vidy\.st|themoviedb\.org|movy\.sx)\//i.test(trimmed)) {
    return null;
  }
  try {
    const u = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();

    if (host === '1tube.org') {
      const m = u.pathname.match(/^\/watch\/(\d+)(?:\/(\d+)\/(\d+))?/i);
      if (!m) return null;
      const tParam = (u.searchParams.get('type') || '').toLowerCase();
      const hasEp = Boolean(m[2] && m[3]);
      return {
        mediaType: hasEp ? 'tv' : tParam === 'tv' ? 'tv' : tParam === 'movie' ? 'movie' : undefined,
        tmdbId: m[1],
        season: m[2] ? Number(m[2]) : undefined,
        episode: m[3] ? Number(m[3]) : undefined,
      };
    }

    if (host === 'vidy.st' || host === 'movy.sx' || host === 'themoviedb.org') {
      const m = u.pathname.match(/\/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?/i);
      if (!m) return null;
      const qSeason = Number(u.searchParams.get('season') || m[3] || 0);
      const qEpisode = Number(u.searchParams.get('episode') || m[4] || 0);
      return {
        mediaType: m[1].toLowerCase() === 'tv' ? 'tv' : 'movie',
        tmdbId: m[2],
        season: qSeason > 0 ? qSeason : undefined,
        episode: qEpisode > 0 ? qEpisode : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}

function withPageParam(baseUrl: string, page: number): string {
  if (page <= 1) return baseUrl;
  try {
    const u = new URL(baseUrl);
    u.searchParams.set('page', String(page));
    return u.toString();
  } catch {
    return baseUrl;
  }
}

export default function App() {
  const [tab, setTab] = useState<'browse' | 'library' | 'history' | 'watchlist'>('browse');
  const [homeMode, setHomeMode] = useState(true);
  const [homeFeatured, setHomeFeatured] = useState<MovieCard[]>([]);
  const [homeRows, setHomeRows] = useState<HomeRow[]>([]);
  const [loadingHome, setLoadingHome] = useState(false);
  const [recommended, setRecommended] = useState<{ seedTitle: string; items: MovieCard[] } | null>(null);
  const [dlStats, setDlStats] = useState<Record<string, { speedBps: number; etaSec: number }>>({});
  const [scrolled, setScrolled] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [detailMovie, setDetailMovie] = useState<MovieCard | null>(null);
  const [detailTarget, setDetailTarget] = useState<{ season?: number; episode?: number }>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [browseUrl, setBrowseUrl] = useState(PRESET_SOURCES[0].url);
  const [selectedLang, setSelectedLang] = useState('');
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [lastCategoryUrl, setLastCategoryUrl] = useState(PRESET_SOURCES[0].url);
  const [pageNum, setPageNum] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isWebSearch, setIsWebSearch] = useState(false);
  const [movies, setMovies] = useState<MovieCard[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState('');

  const [watchlist, setWatchlist] = useState<MovieCard[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('cinesave_watchlist') || '[]');
    } catch {
      return [];
    }
  });
  const [watchHistory, setWatchHistory] = useState<HistoryItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('cinesave_history') || '[]');
    } catch {
      return [];
    }
  });

  const [downloads, setDownloads] = useState<DownloadedItem[]>([]);
  const [downloadLocation, setDownloadLocation] = useState('');
  const [progressMap, setProgressMap] = useState<Record<string, DownloadProgress>>({});
  const [downloadTitles, setDownloadTitles] = useState<Record<string, { title: string; poster: string }>>({});
  const [showDownloadsMenu, setShowDownloadsMenu] = useState(false);
  const [maxConcurrent, setMaxConcurrent] = useState<number>(1);
  const [downloadQueue, setDownloadQueue] = useState<QueuedDownload[]>([]);
  const [runningCount, setRunningCount] = useState(0);
  const [pendingUpdate, setPendingUpdate] = useState<Update | null>(null);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [updatePercent, setUpdatePercent] = useState<number | null>(null);
  const [appVersion, setAppVersion] = useState('0.1.1');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateNote, setUpdateNote] = useState('');
  const [playbackRate, setPlaybackRate] = useState(() => readPlayerPrefs().playbackRate);
  const [showSearchHero, setShowSearchHero] = useState(false);
  const [switchingServer, setSwitchingServer] = useState(false);
  const [playerError, setPlayerError] = useState('');
  const [sortBy, setSortBy] = useState<'default' | 'rating' | 'year' | 'title'>('default');
  const [showScrollTop, setShowScrollTop] = useState(false);

  const [playerState, setPlayerState] = useState<PlayerState | null>(null);

  const [offlineGroupModal, setOfflineGroupModal] = useState<string | null>(null);

  const [seriesModal, setSeriesModal] = useState<{
    movie: MovieCard;
    season: number;
    episodes: EpisodeItem[];
    loading: boolean;
  } | null>(null);

  const [proxyPort, setProxyPort] = useState(18765);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const dlAnchorRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const cancelledIdsRef = useRef<Set<string>>(new Set());
  const activePlayerKeyRef = useRef<string>('');
  const downloadMoviesRef = useRef<Record<string, MovieCard>>({});
  const dlRateRef = useRef<Record<string, { bytes: number; ts: number; bps: number }>>({});
  const lastRecSeedRef = useRef('');

  useEffect(() => {
    const onScroll = () => {
      setShowScrollTop(window.scrollY > 480);
      setScrolled(window.scrollY > 36);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    try {
      const prev = JSON.parse(localStorage.getItem(PLAYER_PREFS_KEY) || '{}');
      localStorage.setItem(PLAYER_PREFS_KEY, JSON.stringify({ ...prev, playbackRate }));
    } catch {}
  }, [playbackRate]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    try {
      const win = getCurrentWindow();
      win.isMaximized().then(setIsMaximized).catch(() => {});
      win.onResized(() => {
        win.isMaximized().then(setIsMaximized).catch(() => {});
      }).then((fn) => {
        unlisten = fn;
      }).catch(() => {});
    } catch {}
    return () => {
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    localStorage.setItem('cinesave_watchlist', JSON.stringify(watchlist));
  }, [watchlist]);

  useEffect(() => {
    localStorage.setItem('cinesave_history', JSON.stringify(watchHistory));
  }, [watchHistory]);

  useEffect(() => {
    const hasOverlay = Boolean(
      detailMovie || settingsOpen || playerState || seriesModal || offlineGroupModal
    );
    if (!hasOverlay) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [detailMovie, settingsOpen, playerState, seriesModal, offlineGroupModal]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (playerState) {
        const video = videoRef.current;
        if (e.key === 'Escape') {
          e.preventDefault();
          setSwitchingServer(false);
          setPlayerError('');
          setPlayerState(null);
          return;
        }
        if (inInput || !video) return;
        if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
          e.preventDefault();
          video.paused ? video.play().catch(() => {}) : video.pause();
        } else if (e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          } else {
            video.requestFullscreen().catch(() => {});
          }
        } else if (e.key === 'm' || e.key === 'M') {
          e.preventDefault();
          video.muted = !video.muted;
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          video.currentTime = Math.min(video.duration || video.currentTime + 10, video.currentTime + 10);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          video.currentTime = Math.max(0, video.currentTime - 10);
        }
        return;
      }

      if (e.key === 'Escape') {
        if (settingsOpen) setSettingsOpen(false);
        else if (detailMovie) setDetailMovie(null);
        else if (offlineGroupModal) setOfflineGroupModal(null);
        else if (seriesModal) setSeriesModal(null);
        return;
      }

      if (!inInput && (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'))) {
        e.preventDefault();
        setShowSearchHero(true);
        setTimeout(() => searchInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playerState, offlineGroupModal, seriesModal, detailMovie, settingsOpen]);

  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => {});
    invoke<number>('get_proxy_port')
      .then(setProxyPort)
      .catch(() => {});

    loadHomeFeed();
    refreshLibrary();

    check()
      .then((u) => {
        if (u) setPendingUpdate(u);
      })
      .catch(() => {});

    const unlistenPromise = listen<DownloadProgress>('download-progress', (event) => {
      const payload = event.payload;
      setProgressMap((prev) => ({ ...prev, [payload.id]: payload }));
      if (payload.status === 'downloading') {
        const bytes = parseSizeBytes(payload.size_str);
        const now = Date.now();
        const prevRate = dlRateRef.current[payload.id];
        if (bytes > 0 && prevRate && now - prevRate.ts >= 450 && bytes >= prevRate.bytes) {
          const instBps = ((bytes - prevRate.bytes) * 1000) / (now - prevRate.ts);
          const bps = prevRate.bps > 0 ? prevRate.bps * 0.6 + instBps * 0.4 : instBps;
          dlRateRef.current[payload.id] = { bytes, ts: now, bps };
          let etaSec = 0;
          if (payload.percent && payload.percent > 1 && payload.percent < 100 && bps > 0) {
            const totalEst = bytes / (payload.percent / 100);
            etaSec = (totalEst - bytes) / bps;
          }
          setDlStats((prev) => ({ ...prev, [payload.id]: { speedBps: bps, etaSec } }));
        } else if (bytes > 0 && !prevRate) {
          dlRateRef.current[payload.id] = { bytes, ts: now, bps: 0 };
        }
      } else {
        delete dlRateRef.current[payload.id];
        setDlStats((prev) => {
          if (!(payload.id in prev)) return prev;
          const next = { ...prev };
          delete next[payload.id];
          return next;
        });
      }
      if (payload.status === 'completed') {
        refreshLibrary();
      }
    });

    return () => {
      unlistenPromise.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, playerState]);

  useEffect(() => {
    activePlayerKeyRef.current = playerState?.key || '';
  }, [playerState?.key]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !playerState || playerState.useVidyEmbed || !playerState.src) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const restoreTime = () => {
      const saved = Number(localStorage.getItem(`pos:${playerState.key}`) || 0);
      if (saved > 5 && video.duration && saved < video.duration - 10) {
        video.currentTime = saved;
      }
    };

    if (playerState.isHls && Hls.isSupported()) {
      let netRetries = 0;
      const hls = new Hls({
        enableWorker: false,
        lowLatencyMode: false,
        abrEwmaDefaultEstimate: 500000,
        maxBufferLength: 60,
        maxMaxBufferLength: 120,
        fragLoadingTimeOut: 45000,
        manifestLoadingTimeOut: 35000,
        fragLoadingMaxRetry: 8,
        fragLoadingRetryDelay: 1500,
      });
      hls.loadSource(playerState.src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        restoreTime();
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.ERROR, (_, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && netRetries < 3) {
            netRetries++;
            hls.startLoad();
          } else {
            setCatalogError(`Player error: ${data.type} - ${data.details}`);
          }
        }
      });
      hlsRef.current = hls;
    } else {
      video.src = playerState.src;
      video.onloadedmetadata = () => {
        restoreTime();
      };
      video.play().catch(() => {});
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [playerState]);

  useEffect(() => {
    if (tab !== 'browse') return;
    const q = searchQuery.trim();
    if (!q) {
      if (isWebSearch) {
        loadCatalog(lastCategoryUrl);
      }
      return;
    }
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      loadCatalog(`search:${q}`);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchQuery, tab]);

  useEffect(() => {
    if (runningCount >= maxConcurrent || downloadQueue.length === 0) return;
    const available = maxConcurrent - runningCount;
    const toStart = downloadQueue.slice(0, available);
    setDownloadQueue((prev) => prev.slice(toStart.length));
    for (const item of toStart) {
      runQueuedDownload(item.movie);
    }
  }, [downloadQueue, runningCount, maxConcurrent]);

  useEffect(() => {
    if (!showDownloadsMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (dlAnchorRef.current && !dlAnchorRef.current.contains(e.target as Node)) {
        setShowDownloadsMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [showDownloadsMenu]);

  useEffect(() => {
    if (tab !== 'browse' || homeMode || loadingCatalog || loadingMore || isWebSearch || !hasMore || movies.length === 0) return;
    const el = loadMoreRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          handleLoadMore();
        }
      },
      { rootMargin: '240px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [tab, loadingCatalog, loadingMore, isWebSearch, hasMore, movies.length, pageNum, browseUrl]);

  async function loadHomeFeed() {
    setHomeMode(true);
    setIsWebSearch(false);
    setLoadingHome(true);
    setApiStatus('checking');
    setCatalogError('');
    try {
      const res = await invoke<HomeFeedResult>('fetch_home_feed');
      if (res.ok) {
        setHomeFeatured(res.featured || []);
        setHomeRows(res.rows || []);
        setApiStatus('online');
      } else {
        setApiStatus('offline');
        setCatalogError(res.error || 'Failed to load home feed');
      }
    } catch (err) {
      setApiStatus('offline');
      setCatalogError(String(err));
    } finally {
      setLoadingHome(false);
    }
  }

  async function loadCatalog(url: string) {
    setHomeMode(false);
    setBrowseUrl(url);
    const webSearch = url.startsWith('search:');
    setIsWebSearch(webSearch);
    if (!webSearch) {
      setLastCategoryUrl(url);
    }
    setPageNum(1);
    setHasMore(true);
    setLoadingCatalog(true);
    setCatalogError('');
    try {
      const res = await invoke<{ ok: boolean; movies: MovieCard[]; error?: string }>(
        'browse_catalog',
        { url }
      );
      if (res.ok) {
        setMovies(res.movies);
        setApiStatus('online');
      } else {
        setApiStatus('offline');
        setCatalogError(res.error || 'Failed to load catalog');
      }
    } catch (err) {
      setApiStatus('offline');
      setCatalogError(String(err));
    } finally {
      setLoadingCatalog(false);
    }
  }

  async function handleLoadMore() {
    const nextPage = pageNum + 1;
    setLoadingMore(true);
    setCatalogError('');
    try {
      const res = await invoke<{ ok: boolean; movies: MovieCard[]; error?: string }>(
        'browse_catalog',
        { url: withPageParam(browseUrl, nextPage) }
      );
      if (res.ok) {
        if (res.movies.length === 0) {
          setHasMore(false);
        } else {
          setMovies((prev) => {
            const seen = new Set(prev.map((m) => m.id));
            const fresh = res.movies.filter((m) => !seen.has(m.id));
            if (fresh.length === 0) setHasMore(false);
            return [...prev, ...fresh];
          });
          setPageNum(nextPage);
        }
      } else {
        setCatalogError(res.error || 'Could not load next page');
      }
    } catch (err) {
      setCatalogError(String(err));
    } finally {
      setLoadingMore(false);
    }
  }

  async function submitSearch() {
    const q = searchQuery.trim();
    if (!q) return;

    const parsedLink = parseExternalWatchLink(q);
    if (parsedLink) {
      setCatalogError('');
      setLoadingCatalog(true);
      try {
        const candidates: Array<'movie' | 'tv'> = parsedLink.mediaType
          ? [parsedLink.mediaType]
          : ['movie', 'tv'];
        let resolved: MediaDetails | null = null;
        for (const mediaType of candidates) {
          const url = `https://www.vidy.st/${mediaType}/${parsedLink.tmdbId}`;
          const res = await invoke<MediaDetails>('get_media_details', { url });
          if (res.ok && res.id) {
            resolved = res;
            break;
          }
        }
        if (!resolved) {
          setCatalogError(`Could not find TMDB #${parsedLink.tmdbId} from that link.`);
          return;
        }
        const card: MovieCard = {
          id: resolved.id,
          title: resolved.title,
          year: resolved.year,
          rating: resolved.rating,
          poster: resolved.poster,
          backdrop: resolved.backdrop,
          overview: resolved.overview,
          mediaType: resolved.mediaType,
          url: resolved.url,
        };
        setDetailTarget({
          season: parsedLink.season,
          episode: parsedLink.episode,
        });
        setDetailMovie(card);
        setShowSearchHero(false);
        setSearchQuery('');
      } catch (err) {
        setCatalogError(String(err));
      } finally {
        setLoadingCatalog(false);
      }
      return;
    }

    loadCatalog(`search:${q}`);
    setTab('browse');
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && searchQuery.trim()) {
      void submitSearch();
    }
  }

  async function refreshLibrary() {
    try {
      const [list, loc] = await Promise.all([
        invoke<DownloadedItem[]>('list_downloads'),
        invoke<string>('get_download_location'),
      ]);
      setDownloads(list);
      setDownloadLocation(loc);
    } catch (err) {
      console.error(err);
    }
  }

  function handlePickLocation() {
    setShowDownloadsMenu(false);
    setSettingsOpen(true);
  }

  async function openSeriesModal(movie: MovieCard, season = 1) {
    setSeriesModal({ movie, season, episodes: [], loading: true });
    setCatalogError('');
    try {
      const res = await invoke<{ ok: boolean; episodes: EpisodeItem[]; error?: string }>(
        'list_episodes',
        { tvUrl: movie.url, season }
      );
      if (res.ok) {
        setSeriesModal({ movie, season, episodes: res.episodes, loading: false });
      } else {
        setCatalogError(res.error || 'Failed to load episodes');
        setSeriesModal(null);
      }
    } catch (err) {
      setCatalogError(String(err));
      setSeriesModal(null);
    }
  }

  function recordHistory(movie: MovieCard) {
    setWatchHistory((prev) => {
      const existing = prev.find((h) => h.id === movie.id);
      const next: HistoryItem = {
        ...movie,
        watchedAt: Date.now(),
        progressSec: existing?.progressSec,
        durationSec: existing?.durationSec,
      };
      return [next, ...prev.filter((h) => h.id !== movie.id)].slice(0, 40);
    });
  }

  function toggleWatchlist(movie: MovieCard) {
    setWatchlist((prev) =>
      prev.some((w) => w.id === movie.id)
        ? prev.filter((w) => w.id !== movie.id)
        : [movie, ...prev]
    );
  }

  function buildVidyEmbedUrl(movieUrl: string, startSec = 0): string | undefined {
    try {
      const u = new URL(movieUrl);
      const m = u.pathname.match(/\/(movie|tv)\/(\d+)/i);
      if (!m) return undefined;
      const mediaType = m[1].toLowerCase();
      const tmdbId = m[2];
      const host = u.hostname.replace(/^www\./i, '').toLowerCase();
      const embedOrigin =
        host && host !== 'movy.sx' && host !== '1tube.org' && host !== 'themoviedb.org'
          ? u.origin
          : 'https://www.vidy.st';
      const base =
        mediaType === 'tv'
          ? `${embedOrigin}/tv/${tmdbId}/${u.searchParams.get('season') || 1}/${u.searchParams.get('episode') || 1}`
          : `${embedOrigin}/movie/${tmdbId}`;
      const progressParam = startSec > 5 ? `&progress=${startSec}` : '';
      return `${base}?color=e50914&autoplay=true${progressParam}`;
    } catch {
      return undefined;
    }
  }

  async function loadDirectStream(movie: MovieCard) {
    setSwitchingServer(true);
    setPlayerError('');
    setCatalogError('');
    const requestKey = movie.id;
    activePlayerKeyRef.current = requestKey;
    try {
      const res = await invoke<StreamResult>('extract_stream', { movieUrl: movie.url });
      if (activePlayerKeyRef.current !== requestKey) return;
      if (!res.ok || !res.streamUrl) {
        setPlayerError(res.error || 'No video source available on server for this title.');
        return;
      }
      const ref = res.referer || 'https://www.vidy.st/';
      const ua = res.userAgent || '';
      const proxied = `http://127.0.0.1:${proxyPort}/proxy?url=${encodeURIComponent(
        res.streamUrl
      )}&ref=${encodeURIComponent(ref)}&ua=${encodeURIComponent(ua)}`;
      const subs = (res.subtitles || []).map(
        (s) =>
          `http://127.0.0.1:${proxyPort}/proxy?url=${encodeURIComponent(
            s.url
          )}&ref=${encodeURIComponent(s.referer || ref)}&ua=${encodeURIComponent(ua)}`
      );
      recordHistory({ ...movie, title: res.title || movie.title });
      setPlayerState((prev) =>
        prev && prev.key === requestKey
          ? {
              ...prev,
              title: res.title || prev.title,
              src: proxied,
              isHls: res.streamType !== 'mp4',
              subtitles: subs,
            }
          : prev
      );
    } catch (err) {
      if (activePlayerKeyRef.current === requestKey) {
        setPlayerError(String(err));
      }
    } finally {
      if (activePlayerKeyRef.current === requestKey) {
        setSwitchingServer(false);
      }
    }
  }

  async function handlePlayOnline(movie: MovieCard, skipSeriesCheck = false) {
    if (!skipSeriesCheck && movie.url.includes('/tv/')) {
      return openSeriesModal(movie, 1);
    }
    setCatalogError('');
    setPlayerError('');
    setSwitchingServer(false);
    const savedPos = Number(localStorage.getItem(`pos:${movie.id}`) || 0);
    const vidyUrl = buildVidyEmbedUrl(movie.url, savedPos);
    recordHistory(movie);
    if (vidyUrl) {
      setPlayerState({
        key: movie.id,
        title: movie.title,
        src: '',
        isHls: true,
        subtitles: [],
        vidyEmbedUrl: vidyUrl,
        useVidyEmbed: true,
        movie,
      });
      return;
    }
    setPlayerState({
      key: movie.id,
      title: movie.title,
      src: '',
      isHls: true,
      subtitles: [],
      vidyEmbedUrl: undefined,
      useVidyEmbed: false,
      movie,
    });
    await loadDirectStream(movie);
  }

  async function handleSwitchServer() {
    if (!playerState) return;
    if (!playerState.useVidyEmbed) {
      if (playerState.vidyEmbedUrl) {
        setPlayerError('');
        setSwitchingServer(false);
        setPlayerState((prev) => (prev ? { ...prev, useVidyEmbed: true } : prev));
      }
      return;
    }
    if (playerState.src) {
      setPlayerError('');
      setPlayerState((prev) => (prev ? { ...prev, useVidyEmbed: false } : prev));
      return;
    }
    if (!playerState.movie) return;
    setPlayerState((prev) => (prev ? { ...prev, useVidyEmbed: false } : prev));
    await loadDirectStream(playerState.movie);
  }

  async function runQueuedDownload(movie: MovieCard) {
    cancelledIdsRef.current.delete(movie.id);
    setRunningCount((c) => c + 1);
    setCatalogError('');
    setProgressMap((prev) => ({
      ...prev,
      [movie.id]: {
        id: movie.id,
        status: 'downloading',
        percent: 0,
        detail: 'Extracting stream...',
      },
    }));
    try {
      const res = await invoke<StreamResult>('extract_stream', { movieUrl: movie.url });
      if (cancelledIdsRef.current.has(movie.id)) {
        return;
      }
      if (!res.ok || !res.streamUrl) {
        const errMsg = res.error || 'Could not extract stream for download';
        setProgressMap((prev) => ({
          ...prev,
          [movie.id]: { id: movie.id, status: 'error', detail: errMsg },
        }));
        return;
      }

      const ref = res.referer || 'https://www.vidy.st/';
      const ua = res.userAgent || '';
      const dlTitle = movie.url.includes('/tv/') ? movie.title : res.title || movie.title;
      const folderName = movie.url.includes('/tv/')
        ? res.title || dlTitle.replace(/\s+S\d+E\d+.*$/i, '').trim()
        : dlTitle;

      setDownloadTitles((prev) => ({
        ...prev,
        [movie.id]: { title: dlTitle, poster: movie.poster },
      }));

      await invoke<string>('download_video', {
        id: movie.id,
        title: dlTitle,
        folder: folderName,
        poster: movie.poster,
        subtitleUrl: res.subtitles?.[0]?.url || null,
        streamUrl: res.streamUrl,
        referer: ref,
        userAgent: ua,
      });
    } catch (err) {
      const msg = String(err);
      if (!msg.toLowerCase().includes('cancelled')) {
        setProgressMap((prev) => ({
          ...prev,
          [movie.id]: { id: movie.id, status: 'error', detail: msg },
        }));
      }
    } finally {
      setRunningCount((c) => Math.max(0, c - 1));
    }
  }

  function handleDownload(movie: MovieCard, skipSeriesCheck = false) {
    if (!skipSeriesCheck && movie.url.includes('/tv/')) {
      return openSeriesModal(movie, 1);
    }
    if (offlineMap.has(movie.id)) {
      return;
    }
    const existing = progressMap[movie.id];
    if (existing && (existing.status === 'queued' || existing.status === 'downloading')) {
      return;
    }
    setDownloadTitles((prev) => ({
      ...prev,
      [movie.id]: { title: movie.title, poster: movie.poster },
    }));
    downloadMoviesRef.current[movie.id] = movie;
    if (!playerState) setShowDownloadsMenu(true);
    setProgressMap((prev) => ({
      ...prev,
      [movie.id]: {
        id: movie.id,
        status: 'queued',
        percent: 0,
        detail: 'Queued...',
      },
    }));
    setDownloadQueue((prev) => [...prev, { movie }]);
  }

  async function handleCancelDownload(id: string) {
    cancelledIdsRef.current.add(id);
    setDownloadQueue((prev) => prev.filter((q) => q.movie.id !== id));
    try {
      await invoke('cancel_download', { id });
      setProgressMap((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } catch (err) {
      console.error(err);
    }
  }

  async function handleOpenFolder() {
    try {
      await invoke('open_downloads_folder');
    } catch (err) {
      console.error(err);
    }
  }

  function handlePlayOffline(item: DownloadedItem, playlist?: DownloadedItem[], playlistIndex?: number) {
    const subs = item.local_subtitle
      ? [`http://127.0.0.1:${proxyPort}/local?path=${encodeURIComponent(item.local_subtitle)}`]
      : [];
    setPlayerState({
      key: item.id || item.filename,
      title: `${item.title} · Offline`,
      src: `http://127.0.0.1:${proxyPort}/local?path=${encodeURIComponent(item.path)}`,
      isHls: false,
      subtitles: subs,
      playlist,
      playlistIndex,
    });
  }

  async function handleDeleteOffline(item: DownloadedItem) {
    try {
      await invoke('delete_download', { filename: item.filename, path: item.path });
      localStorage.removeItem(`pos:${item.id || item.filename}`);
      setProgressMap((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      await refreshLibrary();
    } catch (err) {
      console.error(err);
    }
  }

  async function handleDeleteOfflineGroup(group: OfflineGroup) {
    setOfflineGroupModal(null);
    for (const item of group.items) {
      try {
        await invoke('delete_download', { filename: item.filename, path: item.path });
        localStorage.removeItem(`pos:${item.id || item.filename}`);
        setProgressMap((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
      } catch (err) {
        console.error(err);
      }
    }
    await refreshLibrary();
  }

  const activeDownloadsList = Object.values(progressMap).filter(
    (p) =>
      p.status === 'queued' ||
      p.status === 'downloading' ||
      p.status === 'completed' ||
      p.status === 'error'
  );
  const downloadingItems = activeDownloadsList.filter((p) => p.status === 'downloading');
  const activeCount = activeDownloadsList.filter(
    (p) => p.status === 'downloading' || p.status === 'queued'
  ).length;
  const topPercent = downloadingItems.length > 0 ? Math.round(downloadingItems[0].percent || 0) : 0;
  const totalOfflineBytes = downloads.reduce((sum, d) => sum + d.size_bytes, 0);

  const offlineMap = new Map(downloads.map((d) => [d.id, d]));
  const watchlistIds = new Set(watchlist.map((w) => w.id));
  const historyMap = new Map(watchHistory.map((h) => [h.id, h]));

  const baseMovies = isWebSearch
    ? movies
    : movies.filter((m) => fuzzyMatch(searchQuery, m.title));

  const filteredMovies =
    sortBy === 'default'
      ? baseMovies
      : [...baseMovies].sort((a, b) => {
          if (sortBy === 'rating') return (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0);
          if (sortBy === 'year') return (parseInt(b.year) || 0) - (parseInt(a.year) || 0);
          return a.title.localeCompare(b.title);
        });

  const filteredWatchlist = watchlist.filter((m) => fuzzyMatch(searchQuery, m.title));

  const filteredHistory = watchHistory.filter((m) => fuzzyMatch(searchQuery, m.title));

  const filteredDownloads = downloads.filter(
    (d) =>
      fuzzyMatch(searchQuery, d.title) || fuzzyMatch(searchQuery, d.folder || '')
  );

  const offlineGroups: OfflineGroup[] = (() => {
    const map = new Map<string, OfflineGroup>();
    for (const item of filteredDownloads) {
      const seriesMatch = item.title.match(/^(.*?)\s+S\d+E\d+\b/i);
      const groupName = seriesMatch
        ? seriesMatch[1].trim()
        : item.folder && item.folder !== item.title
        ? item.folder
        : item.title;
      const existing = map.get(groupName);
      if (existing) {
        existing.items.push(item);
        existing.totalBytes += item.size_bytes;
        if (!existing.poster && (item.local_poster || item.poster)) {
          existing.poster = item.local_poster
            ? `http://127.0.0.1:${proxyPort}/local?path=${encodeURIComponent(item.local_poster)}`
            : item.poster;
        }
      } else {
        const posterSrc = item.local_poster
          ? `http://127.0.0.1:${proxyPort}/local?path=${encodeURIComponent(item.local_poster)}`
          : item.poster;
        map.set(groupName, {
          name: groupName,
          poster: posterSrc,
          totalBytes: item.size_bytes,
          items: [item],
        });
      }
    }
    for (const g of map.values()) {
      g.items.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }));
    }
    return Array.from(map.values());
  })();

  const recSeed = watchHistory[0] || watchlist[0] || null;
  useEffect(() => {
    if (!recSeed) {
      setRecommended(null);
      lastRecSeedRef.current = '';
      return;
    }
    const baseMatch = recSeed.url.match(/\/(movie|tv)\/(\d+)/i);
    if (!baseMatch) return;
    const mediaType = baseMatch[1].toLowerCase();
    const tmdbId = baseMatch[2];
    const seedKey = `${mediaType}-${tmdbId}`;
    if (lastRecSeedRef.current === seedKey) return;
    lastRecSeedRef.current = seedKey;
    const seedTitle = recSeed.title.replace(/\s+S\d+E\d+.*$/i, '').trim();
    let alive = true;
    invoke<{ ok: boolean; movies: MovieCard[] }>('fetch_recommendations', {
      mediaType,
      tmdbId,
    })
      .then((res) => {
        if (alive && res.ok && res.movies?.length > 0) {
          setRecommended({ seedTitle, items: res.movies });
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [recSeed?.url, recSeed?.title]);

  const activeOfflineGroup = offlineGroupModal
    ? offlineGroups.find((g) => g.name === offlineGroupModal) || null
    : null;

  const overlayTopbar = tab === 'browse' && homeMode && !scrolled && !showSearchHero;

  return (
    <div className="app-shell">
      <header
        className={`topbar ${overlayTopbar ? 'topbar-overlay' : ''}`}
        data-tauri-drag-region
      >
        <div
          className="brand"
          onClick={() => {
            setTab('browse');
            setShowSearchHero(false);
            setSearchQuery('');
            loadHomeFeed();
          }}
        >
          <img src="/logo.png" alt="Film Download" className="brand-logo" />
          <span className="brand-title">
            <span className="brand-film">Film</span>
            <span className="brand-dl"> Download</span>
          </span>
        </div>

        <nav className="nav-links">
          <button
            className={`nav-link ${tab === 'browse' && homeMode && !showSearchHero ? 'active' : ''}`}
            onClick={() => {
              setTab('browse');
              setShowSearchHero(false);
              setSearchQuery('');
              loadHomeFeed();
            }}
          >
            <span>Home</span>
          </button>
          <button
            className={`nav-link ${tab === 'browse' && !homeMode && browseUrl === PRESET_SOURCES[1].url && !showSearchHero ? 'active' : ''}`}
            onClick={() => {
              setTab('browse');
              setShowSearchHero(false);
              setSearchQuery('');
              loadCatalog(PRESET_SOURCES[1].url);
            }}
          >
            <span>Series</span>
          </button>
          <button
            className={`nav-link ${showSearchHero || (tab === 'browse' && !homeMode && browseUrl !== PRESET_SOURCES[1].url) ? 'active' : ''}`}
            onClick={() => {
              setTab('browse');
              setShowSearchHero(true);
              if (homeMode || browseUrl === PRESET_SOURCES[1].url) {
                loadCatalog(PRESET_SOURCES[0].url);
              }
            }}
          >
            <span>Explore</span>
          </button>
          <button
            className={`nav-link ${tab === 'history' ? 'active' : ''}`}
            onClick={() => {
              setTab('history');
              setShowSearchHero(false);
              setSearchQuery('');
            }}
          >
            <span>History</span>
          </button>
          <button
            className={`nav-link ${tab === 'watchlist' ? 'active' : ''}`}
            onClick={() => {
              setTab('watchlist');
              setShowSearchHero(false);
              setSearchQuery('');
            }}
          >
            <span>Watchlist</span>
            {watchlist.length > 0 && <span className="pill-count">{watchlist.length}</span>}
          </button>
          <button
            className={`nav-link ${tab === 'library' ? 'active' : ''}`}
            onClick={() => {
              setTab('library');
              setShowSearchHero(false);
              setSearchQuery('');
              refreshLibrary();
            }}
          >
            <span>Offline Library</span>
            {downloads.length > 0 && <span className="pill-count">{downloads.length}</span>}
          </button>
        </nav>

        <div className="header-actions">
          <button
            className={`icon-top-btn ${showSearchHero ? 'active' : ''}`}
            onClick={() => {
              setShowSearchHero((v) => !v);
              setTimeout(() => searchInputRef.current?.focus(), 40);
            }}
            title="Search & Categories (/)"
          >
            <Search size={16} />
          </button>
          <button
            className={`icon-top-btn ${settingsOpen ? 'active' : ''}`}
            onClick={() => setSettingsOpen(true)}
            title="Download Folder Settings"
          >
            <Settings size={16} />
          </button>
          <div className="dl-menu-anchor" ref={dlAnchorRef}>
            <button
              className={`dl-top-btn ${activeCount > 0 ? 'busy' : ''} ${showDownloadsMenu ? 'active' : ''}`}
              onClick={() => setShowDownloadsMenu((v) => !v)}
              title={
                activeCount > 0
                  ? `${downloadingItems.length} downloading, ${activeCount - downloadingItems.length} queued`
                  : 'Download Manager'
              }
            >
              {activeCount > 0 ? <Loader2 className="spin" size={15} /> : <Download size={15} />}
              <span>
                {activeCount > 0
                  ? topPercent > 0
                    ? `${activeCount} · ${topPercent}%`
                    : activeCount
                  : 'Downloads'}
              </span>
            </button>

            {showDownloadsMenu && (
              <div className="dl-popover">
                <div className="dl-popover-head">
                  <span>Downloads ({activeCount})</span>
                  <div className="dl-head-btns">
                    <div className="dl-limit-wrap" title="Max simultaneous downloads">
                      <span>Max</span>
                      <div className="dl-seg">
                        {[1, 2, 3].map((n) => (
                          <button
                            key={n}
                            type="button"
                            className={`dl-seg-btn ${maxConcurrent === n ? 'active' : ''}`}
                            onClick={() => setMaxConcurrent(n)}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                    {activeCount > 1 && (
                      <button
                        className="dl-clear-btn"
                        onClick={async () => {
                          setDownloadQueue([]);
                          for (const item of activeDownloadsList) {
                            if (item.status === 'downloading' || item.status === 'queued') {
                              await handleCancelDownload(item.id);
                            }
                          }
                        }}
                      >
                        Cancel All
                      </button>
                    )}
                    {activeDownloadsList.some((p) => p.status !== 'downloading' && p.status !== 'queued') && (
                      <button
                        className="dl-clear-btn"
                        onClick={() =>
                          setProgressMap((prev) => {
                            const next: Record<string, DownloadProgress> = {};
                            for (const [k, v] of Object.entries(prev)) {
                              if (v.status === 'downloading' || v.status === 'queued') next[k] = v;
                            }
                            return next;
                          })
                        }
                      >
                        Clear
                      </button>
                    )}
                    <button onClick={() => setShowDownloadsMenu(false)}>
                      <X size={14} />
                    </button>
                  </div>
                </div>
                {activeDownloadsList.length === 0 ? (
                  <div className="dl-popover-empty">
                    <div className="dl-empty-icon">
                      <Download size={18} />
                    </div>
                    <span>No active downloads</span>
                    {downloads.length > 0 && (
                      <button
                        className="dl-empty-link"
                        onClick={() => {
                          setShowDownloadsMenu(false);
                          setTab('library');
                          refreshLibrary();
                        }}
                      >
                        <FolderOpen size={13} />
                        <span>{downloads.length} saved offline ({formatBytes(totalOfflineBytes)})</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="dl-popover-list">
                    {activeDownloadsList.map((p) => {
                      const info = downloadTitles[p.id];
                      const pct = p.percent ? Math.round(p.percent) : 0;
                      const sizeLabel = formatSizeStr(p.size_str);
                      return (
                        <div key={p.id} className="dl-item">
                          <div className="dl-item-top">
                            <span className="dl-item-title">{info?.title || p.title || p.id}</span>
                            {p.status === 'downloading' || p.status === 'queued' ? (
                              <button
                                className="prog-cancel"
                                onClick={() => handleCancelDownload(p.id)}
                                title="Cancel"
                              >
                                <X size={13} />
                              </button>
                            ) : p.status === 'completed' ? (
                              <CheckCircle2 size={14} className="ok-icon" />
                            ) : (
                              <AlertCircle size={14} className="err-icon" />
                            )}
                          </div>
                          {p.status === 'queued' && (
                            <div className="dl-item-sub">Queued (waiting slot)...</div>
                          )}
                          {p.status === 'downloading' && (
                            <>
                              <div className="prog-bar-bg">
                                <div
                                  className="prog-bar-fill"
                                  style={{
                                    width: `${
                                      pct > 0 ? Math.max(4, pct) : p.time_str ? 55 : 8
                                    }%`,
                                  }}
                                />
                              </div>
                              <div className="dl-item-sub">
                                {[
                                  pct > 0 ? `${pct}%` : null,
                                  dlStats[p.id]?.speedBps
                                    ? `${(dlStats[p.id].speedBps / (1024 * 1024)).toFixed(1)} MB/s`
                                    : null,
                                  dlStats[p.id]?.etaSec ? formatEta(dlStats[p.id].etaSec) : null,
                                  sizeLabel || null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ') || 'Starting...'}
                              </div>
                            </>
                          )}
                          {p.status === 'completed' && (
                            <div className="dl-done-row">
                              <span className="dl-item-sub ok-text">Saved to Offline Library</span>
                              <button
                                className="dl-open-btn"
                                onClick={() => invoke('reveal_in_folder', { path: p.detail }).catch(() => handleOpenFolder())}
                                title="Show file in folder"
                              >
                                <FolderOpen size={12} />
                                <span>Open Folder</span>
                              </button>
                            </div>
                          )}
                          {p.status === 'error' && (
                            <div className="dl-done-row">
                              <div className="dl-item-sub err-text" title={p.detail}>
                                {p.detail || 'Download failed'}
                              </div>
                              {downloadMoviesRef.current[p.id] && (
                                <button
                                  className="dl-open-btn"
                                  onClick={() => {
                                    const m = downloadMoviesRef.current[p.id];
                                    setProgressMap((prev) => {
                                      const next = { ...prev };
                                      delete next[p.id];
                                      return next;
                                    });
                                    handleDownload(m, true);
                                  }}
                                  title="Retry download"
                                >
                                  <RotateCw size={12} />
                                  <span>Retry</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="dl-popover-foot">
                  <button
                    className="dl-foot-btn"
                    onClick={handlePickLocation}
                    title={downloadLocation || 'Change download folder'}
                  >
                    <FolderCog size={13} />
                    <span>Save Path</span>
                  </button>
                  <button
                    className="dl-foot-btn"
                    disabled={checkingUpdate}
                    onClick={async () => {
                      setCheckingUpdate(true);
                      setUpdateNote('');
                      try {
                        const u = await check();
                        if (u) {
                          setPendingUpdate(u);
                          setShowDownloadsMenu(false);
                        } else {
                          setUpdateNote('Up to date');
                          setTimeout(() => setUpdateNote(''), 2500);
                        }
                      } catch {
                        setUpdateNote('Check failed');
                        setTimeout(() => setUpdateNote(''), 2500);
                      } finally {
                        setCheckingUpdate(false);
                      }
                    }}
                    title="Check for app updates"
                  >
                    <RefreshCw size={12} className={checkingUpdate ? 'spin' : ''} />
                    <span>{updateNote || `v${appVersion}`}</span>
                  </button>
                  <button className="dl-foot-btn" onClick={handleOpenFolder}>
                    <FolderOpen size={13} />
                    <span>Open Folder</span>
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="win-controls">
            <button
              className="win-btn"
              onClick={() => getCurrentWindow().minimize().catch(() => {})}
              title="Minimize"
            >
              <Minus size={14} />
            </button>
            <button
              className="win-btn"
              onClick={() => {
                const win = getCurrentWindow();
                win.toggleMaximize().then(() => win.isMaximized().then(setIsMaximized)).catch(() => {});
              }}
              title={isMaximized ? 'Restore' : 'Maximize'}
            >
              {isMaximized ? <Copy size={11} /> : <Square size={11} />}
            </button>
            <button
              className="win-btn win-close"
              onClick={() => getCurrentWindow().close().catch(() => {})}
              title="Close"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      </header>

      {showSearchHero && (
      <section className="search-hero">
        <h2>What would you like to watch?</h2>
        <div className="search-bar-lg">
          <Search size={18} />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (isWebSearch && !e.target.value.trim()) {
                setIsWebSearch(false);
              }
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder={
              tab === 'library'
                ? 'Filter offline library...'
                : tab === 'history'
                ? 'Filter watch history...'
                : tab === 'watchlist'
                ? 'Filter watchlist...'
                : 'Search titles or paste 1tube.org/watch/... link'
            }
          />
          {!searchQuery && <kbd className="search-kbd">/</kbd>}
          {searchQuery && (
            <button className="search-clear" onClick={() => setSearchQuery('')} title="Clear">
              <X size={15} />
            </button>
          )}
          <button className="btn-search-white" onClick={() => void submitSearch()}>
            Search
          </button>
        </div>

        {tab === 'browse' && (
          <>
            <div className="genre-chips">
              {PRESET_SOURCES.map((src) => (
                <button
                  key={src.url}
                  className={`chip ${browseUrl === src.url || browseUrl === withLangParam(src.url, selectedLang) ? 'active' : ''}`}
                  onClick={() => {
                    const nextUrl = src.label === 'Anime' ? src.url : withLangParam(src.url, selectedLang);
                    if (src.label === 'Anime') setSelectedLang('ja');
                    loadCatalog(nextUrl);
                  }}
                  disabled={loadingCatalog}
                >
                  {src.label}
                </button>
              ))}
            </div>
            <div className="lang-chips">
              {LANG_FILTERS.map((lf) => (
                <button
                  key={lf.code || 'all'}
                  className={`lang-chip ${selectedLang === lf.code ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedLang(lf.code);
                    const base = browseUrl.startsWith('search:') ? PRESET_SOURCES[0].url : browseUrl;
                    loadCatalog(withLangParam(base, lf.code));
                  }}
                  disabled={loadingCatalog}
                >
                  {lf.label}
                </button>
              ))}
            </div>
          </>
        )}
      </section>
      )}

      {pendingUpdate && (
        <div className="info-banner">
          <Sparkles size={16} />
          <span>New version v{pendingUpdate.version} is available!</span>
          <button
            className="btn-accent"
            style={{ marginLeft: 'auto' }}
            disabled={updatingApp}
            onClick={async () => {
              setUpdatingApp(true);
              setUpdatePercent(0);
              let downloaded = 0;
              let total = 0;
              try {
                await pendingUpdate.downloadAndInstall((event) => {
                  if (event.event === 'Started') {
                    total = event.data.contentLength || 0;
                  } else if (event.event === 'Progress') {
                    downloaded += event.data.chunkLength;
                    if (total > 0) {
                      setUpdatePercent(Math.min(99, Math.round((downloaded / total) * 100)));
                    }
                  } else if (event.event === 'Finished') {
                    setUpdatePercent(100);
                  }
                });
                await relaunch();
              } catch (err) {
                setCatalogError(`Update failed: ${String(err)}`);
                setUpdatingApp(false);
                setUpdatePercent(null);
              }
            }}
          >
            {updatingApp ? <Loader2 className="spin" size={14} /> : <Download size={14} />}
            <span>
              {updatingApp
                ? updatePercent !== null
                  ? `Updating ${updatePercent}%...`
                  : 'Installing...'
                : 'Update & Restart'}
            </span>
          </button>
        </div>
      )}

      {catalogError && (
        <div className="error-banner">
          <AlertCircle size={16} />
          <span>{catalogError}</span>
          {tab === 'browse' &&
            !catalogError.toLowerCase().includes('no video source') &&
            !catalogError.toLowerCase().includes('playback error') && (
            <button
              className="chip"
              style={{ marginLeft: 'auto', padding: '3px 10px', fontSize: '0.75rem' }}
              onClick={() => {
                setCatalogError('');
                if (homeMode) loadHomeFeed();
                else loadCatalog(browseUrl);
              }}
            >
              Retry
            </button>
          )}
          <button
            style={tab === 'browse' ? { marginLeft: 4 } : undefined}
            onClick={() => setCatalogError('')}
          >
            <X size={14} />
          </button>
        </div>
      )}

      <main className={`content ${tab === 'browse' && homeMode ? 'content-home' : ''}`}>
        {tab === 'browse' ? (
          homeMode ? (
            loadingHome ? (
              <div className="home-loading-wrap">
                <div className="hero-skeleton" />
                <div className="home-rows-wrap">
                  <div className="section-head">
                    <h3>Loading Trending...</h3>
                    <span>Fetching featured titles</span>
                  </div>
                  <div className="hrow-scroll">
                    {Array.from({ length: 8 }).map((_, idx) => (
                      <div key={idx} className="skeleton-card hrow-card" />
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <HeroCarousel
                  items={homeFeatured}
                  watchlistIds={watchlistIds}
                  externalPaused={Boolean(detailMovie || settingsOpen || playerState)}
                  onPlay={(m) =>
                    m.mediaType === 'tv' || m.url.includes('/tv/')
                      ? setDetailMovie(m)
                      : handlePlayOnline(m)
                  }
                  onToggleWatchlist={toggleWatchlist}
                  onOpenDetails={(m) => setDetailMovie(m)}
                />
                <div className="home-rows-wrap">
                  {watchHistory.length > 0 && (
                    <section className="home-row-section">
                      <div className="section-head home-row-head">
                        <h3 className="home-row-title">
                          <span className="heading-bar" />
                          <span>Continue Watching</span>
                        </h3>
                        <button
                          className="home-see-all"
                          onClick={() => {
                            setTab('history');
                            setShowSearchHero(false);
                          }}
                        >
                          <span>See All</span>
                          <ChevronRight size={14} />
                        </button>
                      </div>
                      <div className="hrow-scroll">
                        {watchHistory.slice(0, 12).map((item) => {
                          const pct =
                            item.progressSec && item.durationSec && item.durationSec > 0
                              ? Math.min(100, Math.round((item.progressSec / item.durationSec) * 100))
                              : 0;
                          return (
                            <div
                              key={`cw-${item.id}`}
                              className="card hrow-card"
                              onClick={() => handlePlayOnline(item, item.id.includes('-s'))}
                            >
                              <img src={item.poster} alt={item.title} loading="lazy" />
                              <div className="card-grad" />
                              <div className="poster-hover">
                                <div className="play-circle">
                                  <Play size={22} fill="currentColor" />
                                </div>
                              </div>
                              {item.rating && (
                                <span className="badge">
                                  <Star size={11} fill="currentColor" />
                                  {item.rating}
                                </span>
                              )}
                              <div className="card-overlay-bottom">
                                <div className="card-overlay-row">
                                  <div className="card-overlay-text">
                                    <h4 title={item.title}>{item.title}</h4>
                                    <span className="meta">
                                      {pct > 0 ? `${pct}% watched` : 'Resume'}
                                    </span>
                                  </div>
                                </div>
                                {pct > 0 && (
                                  <div className="prog-bar-bg">
                                    <div
                                      className="prog-bar-fill"
                                      style={{ width: `${Math.max(5, pct)}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {recommended && recommended.items.length > 0 && (
                    <section className="home-row-section">
                      <div className="section-head home-row-head">
                        <h3 className="home-row-title">
                          <span className="heading-idx">★</span>
                          <span>Because You Watched {recommended.seedTitle}</span>
                        </h3>
                      </div>
                      <div className="hrow-scroll">
                        {recommended.items.map((movie) => {
                          const offlineItem = offlineMap.get(movie.id);
                          const inWatchlist = watchlistIds.has(movie.id);
                          return (
                            <div
                              key={`rec-${movie.id}`}
                              className="card hrow-card"
                              onClick={() =>
                                offlineItem
                                  ? handlePlayOffline(offlineItem)
                                  : setDetailMovie(movie)
                              }
                            >
                              <img src={movie.poster} alt={movie.title} loading="lazy" />
                              <div className="card-grad" />
                              <div className="poster-hover">
                                <div className="play-circle">
                                  <Play size={22} fill="currentColor" />
                                </div>
                              </div>
                              {offlineItem && <span className="offline-tag">Offline</span>}
                              {movie.rating && (
                                <span className="badge">
                                  <Star size={11} fill="currentColor" />
                                  {movie.rating}
                                </span>
                              )}
                              <div className="card-overlay-bottom">
                                <div className="card-overlay-row">
                                  <div className="card-overlay-text">
                                    <h4 title={movie.title}>{movie.title}</h4>
                                    <span className="meta">
                                      {movie.year || (movie.mediaType === 'tv' ? 'Series' : 'Movie')}
                                    </span>
                                  </div>
                                  <div className="card-mini-actions">
                                    <button
                                      className={`mini-bm ${inWatchlist ? 'saved' : ''}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleWatchlist(movie);
                                      }}
                                      title={
                                        inWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'
                                      }
                                    >
                                      <Bookmark
                                        size={13}
                                        fill={inWatchlist ? 'currentColor' : 'none'}
                                      />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {homeRows.map((row, rowIdx) => (
                    <section key={row.id} className="home-row-section">
                      <div className="section-head home-row-head">
                        <h3 className="home-row-title">
                          <span className="heading-idx">
                            [{String(rowIdx + 1).padStart(2, '0')}]
                          </span>
                          <span>{row.title}</span>
                        </h3>
                        {row.moreUrl && (
                          <button
                            className="home-see-all"
                            onClick={() => {
                              setShowSearchHero(false);
                              loadCatalog(row.moreUrl);
                            }}
                          >
                            <span>See All</span>
                            <ChevronRight size={14} />
                          </button>
                        )}
                      </div>
                      <div className="hrow-scroll">
                        {row.items.map((movie) => {
                          const prog = progressMap[movie.id];
                          const offlineItem = offlineMap.get(movie.id);
                          const inWatchlist = watchlistIds.has(movie.id);
                          const isBusy = false;
                          return (
                            <div
                              key={`${row.id}-${movie.id}`}
                              className="card hrow-card"
                              onClick={() =>
                                offlineItem
                                  ? handlePlayOffline(offlineItem)
                                  : setDetailMovie(movie)
                              }
                            >
                              <img src={movie.poster} alt={movie.title} loading="lazy" />
                              <div className="card-grad" />
                              <div className="poster-hover">
                                <div className="play-circle">
                                  {isBusy ? (
                                    <Loader2 className="spin" size={22} />
                                  ) : (
                                    <Play size={22} fill="currentColor" />
                                  )}
                                </div>
                              </div>
                              {offlineItem && <span className="offline-tag">Offline</span>}
                              {movie.rating && (
                                <span className="badge">
                                  <Star size={11} fill="currentColor" />
                                  {movie.rating}
                                </span>
                              )}
                              <div className="card-overlay-bottom">
                                <div className="card-overlay-row">
                                  <div className="card-overlay-text">
                                    <h4 title={movie.title}>{movie.title}</h4>
                                    <span className="meta">
                                      {movie.year || (movie.mediaType === 'tv' ? 'Series' : 'Movie')}
                                    </span>
                                  </div>
                                  <div className="card-mini-actions">
                                    <button
                                      className={`mini-bm ${inWatchlist ? 'saved' : ''}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleWatchlist(movie);
                                      }}
                                      title={
                                        inWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'
                                      }
                                    >
                                      <Bookmark
                                        size={13}
                                        fill={inWatchlist ? 'currentColor' : 'none'}
                                      />
                                    </button>
                                    <button
                                      className="mini-dl"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (!offlineItem) {
                                          if (movie.mediaType === 'tv' || movie.url.includes('/tv/')) {
                                            setDetailMovie(movie);
                                          } else {
                                            handleDownload(movie);
                                          }
                                        }
                                      }}
                                      disabled={
                                        isBusy ||
                                        prog?.status === 'downloading' ||
                                        Boolean(offlineItem)
                                      }
                                      title={offlineItem ? 'Already saved offline' : 'Save Offline'}
                                    >
                                      {prog?.status === 'downloading' ? (
                                        <Loader2 className="spin" size={14} />
                                      ) : prog?.status === 'completed' || offlineItem ? (
                                        <CheckCircle2 size={14} className="ok-icon" />
                                      ) : (
                                        <Download size={14} />
                                      )}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              </>
            )
          ) : loadingCatalog ? (
            <>
              <div className="section-head">
                <h3>Loading Collection...</h3>
                <span>Fetching titles</span>
              </div>
              <div className="grid">
                {Array.from({ length: 16 }).map((_, idx) => (
                  <div key={idx} className="skeleton-card" />
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="section-head">
                <h3>All Titles</h3>
                <div className="section-head-right">
                  <select
                    className="sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'default' | 'rating' | 'year' | 'title')}
                    title="Sort titles"
                  >
                    <option value="default">Sort: Default</option>
                    <option value="rating">Top Rated</option>
                    <option value="year">Newest</option>
                    <option value="title">A–Z</option>
                  </select>
                  <span>{filteredMovies.length} available</span>
                </div>
              </div>

              <div className="grid">
                {filteredMovies.map((movie) => {
                  const prog = progressMap[movie.id];
                  const isBusy = false;
                  const offlineItem = offlineMap.get(movie.id);
                  const inWatchlist = watchlistIds.has(movie.id);
                  const hist = historyMap.get(movie.id);
                  const watchedPct =
                    hist && hist.progressSec && hist.durationSec && hist.durationSec > 0
                      ? Math.min(100, Math.round((hist.progressSec / hist.durationSec) * 100))
                      : 0;
                  return (
                    <div
                      key={movie.id}
                      className="card"
                      onClick={() =>
                        offlineItem
                          ? handlePlayOffline(offlineItem)
                          : setDetailMovie(movie)
                      }
                    >
                      <img src={movie.poster} alt={movie.title} loading="lazy" />
                      <div className="card-grad" />
                      <div className="poster-hover">
                        <div className="play-circle">
                          {isBusy ? <Loader2 className="spin" size={22} /> : <Play size={22} fill="currentColor" />}
                        </div>
                      </div>
                      {offlineItem && <span className="offline-tag">Offline</span>}
                      {movie.rating && (
                        <span className="badge">
                          <Star size={11} fill="currentColor" />
                          {movie.rating}
                        </span>
                      )}
                      <div className="card-overlay-bottom">
                        <div className="card-overlay-row">
                          <div className="card-overlay-text">
                            <h4 title={movie.title}>{movie.title}</h4>
                            <span className="meta">{movie.year || 'Documentary'}</span>
                          </div>
                          <div className="card-mini-actions">
                            <button
                              className={`mini-bm ${inWatchlist ? 'saved' : ''}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleWatchlist(movie);
                              }}
                              title={inWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'}
                            >
                              <Bookmark size={13} fill={inWatchlist ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              className="mini-dl"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!offlineItem) handleDownload(movie);
                              }}
                              disabled={isBusy || prog?.status === 'downloading' || Boolean(offlineItem)}
                              title={offlineItem ? 'Already saved offline' : 'Save Offline'}
                            >
                            {prog?.status === 'downloading' ? (
                              <Loader2 className="spin" size={14} />
                            ) : prog?.status === 'completed' || offlineItem ? (
                              <CheckCircle2 size={14} className="ok-icon" />
                            ) : (
                              <Download size={14} />
                            )}
                          </button>
                          </div>
                        </div>
                        {prog && prog.status === 'downloading' ? (
                          <div className="prog-wrap" onClick={(e) => e.stopPropagation()}>
                            <div className="prog-bar-bg">
                              <div
                                className="prog-bar-fill"
                                style={{
                                  width: `${
                                    prog.percent && prog.percent > 0
                                      ? Math.max(4, Math.round(prog.percent))
                                      : prog.time_str
                                      ? 55
                                      : 8
                                  }%`,
                                }}
                              />
                            </div>
                            <div className="prog-meta">
                              <span>
                                {prog.percent && prog.percent > 0
                                  ? `${Math.round(prog.percent)}%`
                                  : prog.time_str || 'Starting...'}{' '}
                                {prog.size_str ? `· ${prog.size_str}` : ''}
                              </span>
                              <button
                                className="prog-cancel"
                                onClick={() => handleCancelDownload(movie.id)}
                                title="Cancel download"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          </div>
                        ) : (
                          watchedPct > 0 && (
                            <div className="prog-bar-bg" title={`${watchedPct}% watched`}>
                              <div className="prog-bar-fill" style={{ width: `${Math.max(5, watchedPct)}%` }} />
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
                {loadingMore &&
                  Array.from({ length: 8 }).map((_, idx) => (
                    <div key={`more-${idx}`} className="skeleton-card" />
                  ))}
              </div>

              {movies.length > 0 && !isWebSearch && hasMore && (
                <div className="load-more-wrap" ref={loadMoreRef}>
                  <button
                    className="load-more-btn"
                    onClick={handleLoadMore}
                    disabled={loadingMore}
                  >
                    {loadingMore ? <Loader2 className="spin" size={16} /> : <PlusCircle size={16} />}
                    <span>{loadingMore ? 'Loading...' : `Load More (Page ${pageNum + 1})`}</span>
                  </button>
                </div>
              )}
            </>
          )
        ) : tab === 'history' ? (
          <>
            <div className="section-head">
              <h3>Watch History ({filteredHistory.length})</h3>
              {watchHistory.length > 0 && (
                <button className="chip" onClick={() => setWatchHistory([])}>
                  Clear History
                </button>
              )}
            </div>
            {filteredHistory.length === 0 ? (
              <div className="empty-state">
                <History size={42} />
                <p>No watch history yet. Play any title to track your progress here.</p>
              </div>
            ) : (
              <div className="grid">
                {filteredHistory.map((item) => {
                  const pct =
                    item.progressSec && item.durationSec && item.durationSec > 0
                      ? Math.min(100, Math.round((item.progressSec / item.durationSec) * 100))
                      : 0;
                  const isBusy = false;
                  return (
                    <div
                      key={item.id}
                      className="card"
                      onClick={() => !isBusy && handlePlayOnline(item, item.id.includes('-s'))}
                    >
                      <img src={item.poster} alt={item.title} loading="lazy" />
                      <div className="card-grad" />
                      <div className="poster-hover">
                        <div className="play-circle">
                          {isBusy ? <Loader2 className="spin" size={22} /> : <Play size={22} fill="currentColor" />}
                        </div>
                      </div>
                      {item.rating && (
                        <span className="badge">
                          <Star size={11} fill="currentColor" />
                          {item.rating}
                        </span>
                      )}
                      <div className="card-overlay-bottom">
                        <div className="card-overlay-row">
                          <div className="card-overlay-text">
                            <h4 title={item.title}>{item.title}</h4>
                            <span className="meta">{pct > 0 ? `${pct}% watched` : item.year || 'Watched'}</span>
                          </div>
                          <button
                            className="mini-del"
                            onClick={(e) => {
                              e.stopPropagation();
                              setWatchHistory((prev) => prev.filter((h) => h.id !== item.id));
                            }}
                            title="Remove from History"
                          >
                            <X size={13} />
                          </button>
                        </div>
                        {pct > 0 && (
                          <div className="prog-bar-bg">
                            <div className="prog-bar-fill" style={{ width: `${Math.max(4, pct)}%` }} />
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : tab === 'watchlist' ? (
          <>
            <div className="section-head">
              <h3>Watchlist ({filteredWatchlist.length})</h3>
              <span>Saved for later</span>
            </div>
            {filteredWatchlist.length === 0 ? (
              <div className="empty-state">
                <Bookmark size={42} />
                <p>Your watchlist is empty. Click the bookmark icon on any title to save it here.</p>
              </div>
            ) : (
              <div className="grid">
                {filteredWatchlist.map((movie) => {
                  const isBusy = false;
                  const offlineItem = offlineMap.get(movie.id);
                  return (
                    <div
                      key={movie.id}
                      className="card"
                      onClick={() =>
                        offlineItem
                          ? handlePlayOffline(offlineItem)
                          : setDetailMovie(movie)
                      }
                    >
                      <img src={movie.poster} alt={movie.title} loading="lazy" />
                      <div className="card-grad" />
                      <div className="poster-hover">
                        <div className="play-circle">
                          {isBusy ? <Loader2 className="spin" size={22} /> : <Play size={22} fill="currentColor" />}
                        </div>
                      </div>
                      {offlineItem && <span className="offline-tag">Offline</span>}
                      {movie.rating && (
                        <span className="badge">
                          <Star size={11} fill="currentColor" />
                          {movie.rating}
                        </span>
                      )}
                      <div className="card-overlay-bottom">
                        <div className="card-overlay-row">
                          <div className="card-overlay-text">
                            <h4 title={movie.title}>{movie.title}</h4>
                            <span className="meta">{movie.year || 'Documentary'}</span>
                          </div>
                          <div className="card-mini-actions">
                            <button
                              className="mini-bm saved"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleWatchlist(movie);
                              }}
                              title="Remove from Watchlist"
                            >
                              <Bookmark size={13} fill="currentColor" />
                            </button>
                            <button
                              className="mini-dl"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!offlineItem) handleDownload(movie);
                              }}
                              disabled={isBusy || Boolean(offlineItem)}
                              title={offlineItem ? 'Already saved offline' : 'Save Offline'}
                            >
                              {offlineItem ? <CheckCircle2 size={14} className="ok-icon" /> : <Download size={14} />}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        ) : downloads.length === 0 ? (
          <>
            <div className="section-head">
              <div>
                <h3>Saved Offline (0)</h3>
                {downloadLocation && <span className="loc-path" title={downloadLocation}>{downloadLocation}</span>}
              </div>
              <div className="lib-actions">
                <button className="chip" onClick={handlePickLocation}>
                  <FolderCog size={14} />
                  <span>Browse Location</span>
                </button>
                <button className="chip" onClick={handleOpenFolder}>
                  Open Folder
                </button>
              </div>
            </div>
            <div className="empty-state">
              <FolderHeart size={42} />
              <p>Your offline library is empty. Click the download icon on any title to save it for offline viewing.</p>
            </div>
          </>
        ) : (
          <>
            <div className="section-head">
              <div>
                <h3>
                  Saved Offline ({downloads.length} · {formatBytes(totalOfflineBytes)})
                </h3>
                {downloadLocation && <span className="loc-path" title={downloadLocation}>{downloadLocation}</span>}
              </div>
              <div className="lib-actions">
                <button className="chip" onClick={handlePickLocation}>
                  <FolderCog size={14} />
                  <span>Browse Location</span>
                </button>
                <button className="chip" onClick={handleOpenFolder}>
                  Open Folder
                </button>
              </div>
            </div>
            <div className="grid">
              {offlineGroups.map((group) => {
                const isSingle = group.items.length === 1;
                const firstItem = group.items[0];
                return (
                  <div
                    key={group.name}
                    className="card"
                    onClick={() =>
                      isSingle
                        ? handlePlayOffline(firstItem)
                        : setOfflineGroupModal(group.name)
                    }
                  >
                    {group.poster ? (
                      <img src={group.poster} alt={group.name} />
                    ) : (
                      <div className="poster-placeholder">
                        <img src="/logo.png" alt="Film Download" className="placeholder-logo" />
                      </div>
                    )}
                    <div className="card-grad" />
                    <div className="poster-hover">
                      <div className="play-circle">
                        {isSingle ? <Play size={22} fill="currentColor" /> : <Layers size={22} />}
                      </div>
                    </div>
                    {!isSingle && (
                      <span className="offline-tag">{group.items.length} Episodes</span>
                    )}
                    <span className="badge size-badge">{formatBytes(group.totalBytes)}</span>
                    <div className="card-overlay-bottom">
                      <div className="card-overlay-row">
                        <div className="card-overlay-text">
                          <h4 title={group.name}>{group.name}</h4>
                          <span className="meta">
                            {isSingle ? 'Offline MP4' : `${group.items.length} episodes`}
                          </span>
                        </div>
                        {isSingle && (
                          <button
                            className="mini-del"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteOffline(firstItem);
                            }}
                            title="Delete file"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </main>

      {seriesModal && (
        <div className="player-modal">
          <div className="series-box">
            <div className="player-header">
              <h2>
                {seriesModal.movie.title} · Season {seriesModal.season}
              </h2>
              <div className="series-head-actions">
                {!seriesModal.loading && seriesModal.episodes.length > 0 && (() => {
                  const missingEps = seriesModal.episodes.filter(
                    (ep) => !offlineMap.has(`${seriesModal.movie.id}-s${seriesModal.season}e${ep.episode}`)
                  );
                  return (
                    <button
                      className="btn-accent"
                      disabled={missingEps.length === 0}
                      onClick={() => {
                        setSeriesModal(null);
                        for (const ep of missingEps) {
                          const epId = `${seriesModal.movie.id}-s${seriesModal.season}e${ep.episode}`;
                          const epCard: MovieCard = {
                            ...seriesModal.movie,
                            id: epId,
                            title: `${seriesModal.movie.title} S${seriesModal.season}E${ep.episode} - ${ep.title}`,
                            url: `${seriesModal.movie.url}?season=${seriesModal.season}&episode=${ep.episode}`,
                          };
                          handleDownload(epCard, true);
                        }
                      }}
                    >
                      {missingEps.length === 0 ? <CheckCircle2 size={14} /> : <Download size={14} />}
                      <span>
                        {missingEps.length === 0
                          ? 'All Saved'
                          : `Download All (${missingEps.length})`}
                      </span>
                    </button>
                  );
                })()}
                <button
                  className="chip"
                  disabled={seriesModal.loading || seriesModal.season <= 1}
                  onClick={() => openSeriesModal(seriesModal.movie, seriesModal.season - 1)}
                >
                  Prev Season
                </button>
                <button
                  className="chip"
                  disabled={seriesModal.loading}
                  onClick={() => openSeriesModal(seriesModal.movie, seriesModal.season + 1)}
                >
                  Next Season
                </button>
                <button className="btn-close" onClick={() => setSeriesModal(null)}>
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="series-list">
              {seriesModal.loading ? (
                <div className="empty-state">
                  <Loader2 className="spin" size={28} />
                  <p>Loading episodes...</p>
                </div>
              ) : seriesModal.episodes.length === 0 ? (
                <div className="empty-state">
                  <p>No episodes found for Season {seriesModal.season}.</p>
                </div>
              ) : (
                seriesModal.episodes.map((ep) => {
                  const epId = `${seriesModal.movie.id}-s${seriesModal.season}e${ep.episode}`;
                  const epUrl = `${seriesModal.movie.url}?season=${seriesModal.season}&episode=${ep.episode}`;
                  const epCard: MovieCard = {
                    ...seriesModal.movie,
                    id: epId,
                    title: `${seriesModal.movie.title} S${seriesModal.season}E${ep.episode} - ${ep.title}`,
                    url: epUrl,
                  };
                  const isBusy = false;
                  const isSaved = offlineMap.has(epId);
                  return (
                    <div key={epId} className="ep-row">
                      <div className="ep-info">
                        <strong>
                          E{ep.episode}. {ep.title}
                        </strong>
                        {ep.duration && <span>{ep.duration}</span>}
                      </div>
                      <div className="ep-actions">
                        <button
                          className="btn-accent"
                          disabled={isBusy}
                          onClick={() => {
                            setSeriesModal(null);
                            handlePlayOnline(epCard, true);
                          }}
                        >
                          {isBusy ? <Loader2 className="spin" size={14} /> : <Play size={14} />}
                          <span>Watch</span>
                        </button>
                        <button
                          className="mini-dl"
                          disabled={isBusy || isSaved}
                          onClick={() => handleDownload(epCard, true)}
                          title={isSaved ? 'Already saved offline' : 'Save Offline'}
                        >
                          {isSaved ? <CheckCircle2 size={14} className="ok-icon" /> : <Download size={14} />}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {activeOfflineGroup && (
        <div className="player-modal">
          <div className="series-box">
            <div className="player-header">
              <h2>
                {activeOfflineGroup.name} · {activeOfflineGroup.items.length} Episodes (Offline)
              </h2>
              <div className="series-head-actions">
                <button
                  className="chip danger-chip"
                  onClick={() => handleDeleteOfflineGroup(activeOfflineGroup)}
                >
                  <Trash2 size={14} />
                  <span>Delete Folder</span>
                </button>
                <button className="btn-close" onClick={() => setOfflineGroupModal(null)}>
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="series-list">
              {activeOfflineGroup.items.map((item, idx) => (
                <div key={item.path} className="ep-row">
                  <div className="ep-info">
                    <strong>{item.title}</strong>
                    <span>{formatBytes(item.size_bytes)}</span>
                  </div>
                  <div className="ep-actions">
                    <button
                      className="btn-accent"
                      onClick={() => {
                        setOfflineGroupModal(null);
                        handlePlayOffline(item, activeOfflineGroup.items, idx);
                      }}
                    >
                      <Play size={14} />
                      <span>Play</span>
                    </button>
                    <button
                      className="mini-del"
                      onClick={() => handleDeleteOffline(item)}
                      title="Delete episode"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {detailMovie && (
        <DetailModal
          movie={detailMovie}
          initialSeason={detailTarget.season}
          initialEpisode={detailTarget.episode}
          inWatchlist={watchlistIds.has(detailMovie.id)}
          isOffline={offlineMap.has(detailMovie.id)}
          offlineMap={offlineMap}
          progressMap={progressMap}
          onClose={() => {
            setDetailMovie(null);
            setDetailTarget({});
          }}
          onPlay={(m, skip) => handlePlayOnline(m, skip)}
          onDownload={(m, skip) => handleDownload(m, skip)}
          onToggleWatchlist={toggleWatchlist}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          currentPath={downloadLocation}
          offlineCount={downloads.length}
          offlineBytes={totalOfflineBytes}
          apiStatus={apiStatus}
          maxConcurrent={maxConcurrent}
          playbackRate={playbackRate}
          appVersion={appVersion}
          checkingUpdate={checkingUpdate}
          updateNote={updateNote}
          onChangeMaxConcurrent={setMaxConcurrent}
          onChangePlaybackRate={setPlaybackRate}
          onCheckUpdate={async () => {
            setCheckingUpdate(true);
            setUpdateNote('');
            try {
              const u = await check();
              if (u) {
                setPendingUpdate(u);
                setSettingsOpen(false);
              } else {
                setUpdateNote('Up to date');
                setTimeout(() => setUpdateNote(''), 2500);
              }
            } catch {
              setUpdateNote('Check failed');
              setTimeout(() => setUpdateNote(''), 2500);
            } finally {
              setCheckingUpdate(false);
            }
          }}
          onClose={() => setSettingsOpen(false)}
          onSaved={(newPath) => {
            setDownloadLocation(newPath);
            refreshLibrary();
          }}
          onOpenFolder={handleOpenFolder}
        />
      )}

      {playerState && (
        <VideoPlayer
          playerState={playerState}
          videoRef={videoRef}
          playbackRate={playbackRate}
          switchingServer={switchingServer}
          playerError={playerError}
          isOffline={Boolean(playerState.movie && offlineMap.has(playerState.movie.id))}
          downloadProgress={playerState.movie ? progressMap[playerState.movie.id] : undefined}
          onBack={() => {
            setSwitchingServer(false);
            setPlayerError('');
            setPlayerState(null);
          }}
          onDownload={(m) => handleDownload(m, true)}
          onSwitchServer={handleSwitchServer}
          onRetryDirect={() => {
            if (playerState.movie) void loadDirectStream(playerState.movie);
          }}
          onClearError={() => setPlayerError('')}
          onCycleSpeed={() => {
            const speeds = [1, 1.25, 1.5, 2];
            setPlaybackRate(speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length]);
          }}
          onPlayNext={() => {
            if (
              playerState.playlist &&
              playerState.playlistIndex !== undefined &&
              playerState.playlistIndex + 1 < playerState.playlist.length
            ) {
              const nextIdx = playerState.playlistIndex + 1;
              handlePlayOffline(playerState.playlist[nextIdx], playerState.playlist, nextIdx);
            }
          }}
          onProgress={(cur, dur) => {
            localStorage.setItem(`pos:${playerState.key}`, String(cur));
            setWatchHistory((prev) =>
              prev.map((h) =>
                h.id === playerState.key ? { ...h, progressSec: cur, durationSec: dur } : h
              )
            );
          }}
          onError={(msg) => setPlayerError(msg)}
        />
      )}
      {showScrollTop && !playerState && (
        <button
          className="scroll-top-btn"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          title="Back to top"
        >
          <ArrowUp size={18} />
        </button>
      )}
    </div>
  );
}
