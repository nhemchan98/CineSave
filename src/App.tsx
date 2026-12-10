// movy-desktop/src/App.tsx
import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getVersion } from '@tauri-apps/api/app';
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
  SkipForward,
  Layers,
  Bookmark,
  History,
  PictureInPicture2,
  RefreshCw,
  ArrowUp,
} from 'lucide-react';
import './App.css';

interface MovieCard {
  id: string;
  title: string;
  year: string;
  rating: string;
  poster: string;
  url: string;
}

interface SubtitleTrack {
  url: string;
  referer?: string;
}

interface StreamResult {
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

interface DownloadedItem {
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

interface OfflineGroup {
  name: string;
  poster: string;
  totalBytes: number;
  items: DownloadedItem[];
}

interface DownloadProgress {
  id: string;
  title?: string;
  status: 'queued' | 'downloading' | 'completed' | 'error' | 'cancelled';
  percent?: number;
  time_str?: string;
  size_str?: string;
  detail: string;
}

interface QueuedDownload {
  movie: MovieCard;
}

const PRESET_SOURCES = [
  { label: 'Documentary', url: 'https://www.movy.sx/browse/movie?genres=documentary' },
  { label: 'Doc Series', url: 'https://www.movy.sx/browse/tv?genres=documentary' },
  { label: 'Adventure', url: 'https://www.movy.sx/browse/movie?genres=adventure' },
  { label: 'Animation', url: 'https://www.movy.sx/browse/movie?genres=animation' },
  { label: 'Family', url: 'https://www.movy.sx/browse/movie?genres=family' },
  { label: 'History', url: 'https://www.movy.sx/browse/movie?genres=history' },
  { label: 'Science & Nature', url: 'https://www.movy.sx/browse/movie?genres=science-fiction' },
];

interface EpisodeItem {
  episode: number;
  title: string;
  duration: string;
}

interface HistoryItem extends MovieCard {
  watchedAt: number;
  progressSec?: number;
  durationSec?: number;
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
  const [browseUrl, setBrowseUrl] = useState(PRESET_SOURCES[0].url);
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
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [extractingAction, setExtractingAction] = useState<'play' | 'download' | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<Update | null>(null);
  const [updatingApp, setUpdatingApp] = useState(false);
  const [updatePercent, setUpdatePercent] = useState<number | null>(null);
  const [appVersion, setAppVersion] = useState('0.1.1');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateNote, setUpdateNote] = useState('');
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showSearchHero, setShowSearchHero] = useState(false);
  const [switchingServer, setSwitchingServer] = useState(false);
  const [sortBy, setSortBy] = useState<'default' | 'rating' | 'year' | 'title'>('default');
  const [showScrollTop, setShowScrollTop] = useState(false);

  const [playerState, setPlayerState] = useState<{
    key: string;
    title: string;
    src: string;
    isHls: boolean;
    subtitles: string[];
    playlist?: DownloadedItem[];
    playlistIndex?: number;
    vidyEmbedUrl?: string;
    useVidyEmbed?: boolean;
    movie?: MovieCard;
  } | null>(null);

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
  const lastSavedRef = useRef(0);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 480);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    localStorage.setItem('cinesave_watchlist', JSON.stringify(watchlist));
  }, [watchlist]);

  useEffect(() => {
    localStorage.setItem('cinesave_history', JSON.stringify(watchHistory));
  }, [watchHistory]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (playerState) {
        const video = videoRef.current;
        if (e.key === 'Escape') {
          e.preventDefault();
          setSwitchingServer(false);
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
        if (offlineGroupModal) setOfflineGroupModal(null);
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
  }, [playerState, offlineGroupModal, seriesModal]);

  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => {});
    invoke<number>('get_proxy_port')
      .then(setProxyPort)
      .catch(() => {});

    loadCatalog(PRESET_SOURCES[0].url);
    refreshLibrary();

    check()
      .then((u) => {
        if (u) setPendingUpdate(u);
      })
      .catch(() => {});

    const unlistenPromise = listen<DownloadProgress>('download-progress', (event) => {
      const payload = event.payload;
      setProgressMap((prev) => ({ ...prev, [payload.id]: payload }));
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
    const video = videoRef.current;
    if (!video || !playerState || playerState.useVidyEmbed) {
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
    if (tab !== 'browse' || loadingCatalog || loadingMore || isWebSearch || !hasMore || movies.length === 0) return;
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

  async function loadCatalog(url: string) {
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
      } else {
        setCatalogError(res.error || 'Failed to load catalog');
      }
    } catch (err) {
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

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && searchQuery.trim()) {
      loadCatalog(`search:${searchQuery.trim()}`);
      setTab('browse');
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

  async function handlePickLocation() {
    try {
      const picked = await invoke<string | null>('pick_download_location');
      if (picked) {
        setDownloadLocation(picked);
        await refreshLibrary();
      }
    } catch (err) {
      setCatalogError(String(err));
    }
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
      const base =
        mediaType === 'tv'
          ? `https://www.vidy.st/tv/${tmdbId}/${u.searchParams.get('season') || 1}/${u.searchParams.get('episode') || 1}`
          : `https://www.vidy.st/movie/${tmdbId}`;
      const progressParam = startSec > 5 ? `&progress=${startSec}` : '';
      return `${base}?color=e50914&autoplay=true${progressParam}`;
    } catch {
      return undefined;
    }
  }

  async function handlePlayOnline(movie: MovieCard, skipSeriesCheck = false) {
    if (!skipSeriesCheck && movie.url.includes('/tv/')) {
      return openSeriesModal(movie, 1);
    }
    setCatalogError('');
    const savedPos = Number(localStorage.getItem(`pos:${movie.id}`) || 0);
    const vidyUrl = buildVidyEmbedUrl(movie.url, savedPos);
    if (vidyUrl) {
      recordHistory(movie);
      setPlayerState({
        key: movie.id,
        title: movie.title,
        src: '',
        isHls: false,
        subtitles: [],
        vidyEmbedUrl: vidyUrl,
        useVidyEmbed: true,
        movie,
      });
      return;
    }

    setExtractingId(movie.id);
    setExtractingAction('play');
    try {
      const res = await invoke<StreamResult>('extract_stream', { movieUrl: movie.url });
      if (!res.ok || !res.streamUrl) {
        setCatalogError(res.error || 'Could not extract video stream');
        return;
      }

      const ref = res.referer || 'https://www.movy.sx/';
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
      setPlayerState({
        key: movie.id,
        title: res.title || movie.title,
        src: proxied,
        isHls: res.streamType !== 'mp4',
        subtitles: subs,
        movie,
      });
    } catch (err) {
      setCatalogError(String(err));
    } finally {
      setExtractingId(null);
      setExtractingAction(null);
    }
  }

  async function handleSwitchServer() {
    if (!playerState) return;
    if (!playerState.useVidyEmbed) {
      if (playerState.vidyEmbedUrl) {
        setPlayerState((prev) => (prev ? { ...prev, useVidyEmbed: true } : prev));
      }
      return;
    }
    if (playerState.src) {
      setPlayerState((prev) => (prev ? { ...prev, useVidyEmbed: false } : prev));
      return;
    }
    if (!playerState.movie) return;
    setSwitchingServer(true);
    setCatalogError('');
    try {
      const res = await invoke<StreamResult>('extract_stream', { movieUrl: playerState.movie.url });
      if (!res.ok || !res.streamUrl) {
        setCatalogError(res.error || 'Could not extract Movy stream');
        return;
      }
      const ref = res.referer || 'https://www.movy.sx/';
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
      setPlayerState((prev) =>
        prev
          ? {
              ...prev,
              title: res.title || prev.title,
              src: proxied,
              isHls: res.streamType !== 'mp4',
              subtitles: subs,
              useVidyEmbed: false,
            }
          : prev
      );
    } catch (err) {
      setCatalogError(String(err));
    } finally {
      setSwitchingServer(false);
    }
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

      const ref = res.referer || 'https://www.movy.sx/';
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
    : movies.filter((m) => m.title.toLowerCase().includes(searchQuery.toLowerCase()));

  const filteredMovies =
    sortBy === 'default'
      ? baseMovies
      : [...baseMovies].sort((a, b) => {
          if (sortBy === 'rating') return (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0);
          if (sortBy === 'year') return (parseInt(b.year) || 0) - (parseInt(a.year) || 0);
          return a.title.localeCompare(b.title);
        });

  const filteredWatchlist = watchlist.filter((m) =>
    m.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredHistory = watchHistory.filter((m) =>
    m.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredDownloads = downloads.filter(
    (d) =>
      d.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (d.folder || '').toLowerCase().includes(searchQuery.toLowerCase())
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

  const activeOfflineGroup = offlineGroupModal
    ? offlineGroups.find((g) => g.name === offlineGroupModal) || null
    : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-title">CineSave</span>
        </div>

        <nav className="nav-links">
          <button
            className={`nav-link ${tab === 'browse' && browseUrl === PRESET_SOURCES[0].url && !showSearchHero ? 'active' : ''}`}
            onClick={() => {
              setTab('browse');
              setShowSearchHero(false);
              setSearchQuery('');
              loadCatalog(PRESET_SOURCES[0].url);
            }}
          >
            <span>Home</span>
          </button>
          <button
            className={`nav-link ${tab === 'browse' && browseUrl === PRESET_SOURCES[1].url && !showSearchHero ? 'active' : ''}`}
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
            className={`nav-link ${showSearchHero || (tab === 'browse' && browseUrl !== PRESET_SOURCES[0].url && browseUrl !== PRESET_SOURCES[1].url) ? 'active' : ''}`}
            onClick={() => {
              setTab('browse');
              setShowSearchHero(true);
              if (browseUrl === PRESET_SOURCES[0].url || browseUrl === PRESET_SOURCES[1].url) {
                loadCatalog(PRESET_SOURCES[2].url);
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
                    <label className="dl-limit-wrap" title="Max simultaneous downloads">
                      <span>Max:</span>
                      <select
                        value={maxConcurrent}
                        onChange={(e) => setMaxConcurrent(Number(e.target.value))}
                        className="dl-limit-select"
                      >
                        <option value={1}>1</option>
                        <option value={2}>2</option>
                        <option value={3}>3</option>
                        <option value={5}>5</option>
                      </select>
                    </label>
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
                        {downloads.length} saved offline ({formatBytes(totalOfflineBytes)})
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
                                  p.time_str ? p.time_str.split('.')[0] : null,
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
                            <div className="dl-item-sub err-text" title={p.detail}>
                              {p.detail || 'Download failed'}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="dl-popover-foot">
                  <button className="dl-foot-btn" onClick={handlePickLocation}>
                    <FolderCog size={13} />
                    <span>{downloadLocation ? downloadLocation.split('\\').slice(-1)[0] : 'Browse Location'}</span>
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
                    Open Folder
                  </button>
                </div>
              </div>
            )}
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
                : 'Search for movies, documentaries, series...'
            }
          />
          {!searchQuery && <kbd className="search-kbd">/</kbd>}
          {searchQuery && (
            <button className="search-clear" onClick={() => setSearchQuery('')} title="Clear">
              <X size={15} />
            </button>
          )}
          <button
            className="btn-search-white"
            onClick={() => {
              if (searchQuery.trim()) {
                loadCatalog(`search:${searchQuery.trim()}`);
                setTab('browse');
              }
            }}
          >
            Search
          </button>
        </div>

        {tab === 'browse' && (
          <div className="genre-chips">
            {PRESET_SOURCES.map((src) => (
              <button
                key={src.url}
                className={`chip ${browseUrl === src.url ? 'active' : ''}`}
                onClick={() => loadCatalog(src.url)}
                disabled={loadingCatalog}
              >
                {src.label}
              </button>
            ))}
          </div>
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

      {extractingId && extractingAction === 'play' && extractingId.includes('-s') && (
        <div className="info-banner">
          <Loader2 className="spin" size={16} />
          <span>Loading episode stream...</span>
        </div>
      )}

      {catalogError && (
        <div className="error-banner">
          <AlertCircle size={16} />
          <span>{catalogError}</span>
          {tab === 'browse' && (
            <button
              className="chip"
              style={{ marginLeft: 'auto', padding: '3px 10px', fontSize: '0.75rem' }}
              onClick={() => {
                setCatalogError('');
                loadCatalog(browseUrl);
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

      <main className="content">
        {tab === 'browse' ? (
          loadingCatalog ? (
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
                  const isBusy = extractingId === movie.id;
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
                          : !isBusy && handlePlayOnline(movie)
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
                  const isBusy = extractingId === item.id;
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
                  const isBusy = extractingId === movie.id;
                  const offlineItem = offlineMap.get(movie.id);
                  return (
                    <div
                      key={movie.id}
                      className="card"
                      onClick={() =>
                        offlineItem
                          ? handlePlayOffline(offlineItem)
                          : !isBusy && handlePlayOnline(movie)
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
                        <img src="/logo.png" alt="CineSave" className="placeholder-logo" />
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
                  const isBusy = extractingId === epId;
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

      {playerState && (
        <div className="player-modal">
          <div className="player-box">
            <div className="player-header">
              <h2>{playerState.title}</h2>
              <div className="series-head-actions">
                {playerState.movie && (() => {
                  const m = playerState.movie;
                  const isOffline = offlineMap.has(m.id);
                  const prog = progressMap[m.id];
                  const isBusy = prog?.status === 'downloading' || prog?.status === 'queued';
                  const pct = prog?.percent ? Math.round(prog.percent) : 0;
                  return (
                    <button
                      className="chip"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      disabled={isOffline || isBusy}
                      onClick={() => handleDownload(m, true)}
                      title={isOffline ? 'Already saved offline' : 'Download for offline'}
                    >
                      {isBusy ? (
                        <Loader2 className="spin" size={14} />
                      ) : isOffline || prog?.status === 'completed' ? (
                        <CheckCircle2 size={14} className="ok-icon" />
                      ) : (
                        <Download size={14} />
                      )}
                      <span>
                        {isOffline || prog?.status === 'completed'
                          ? 'Saved'
                          : prog?.status === 'downloading'
                          ? pct > 0
                            ? `${pct}%`
                            : 'Downloading...'
                          : prog?.status === 'queued'
                          ? 'Queued'
                          : 'Download'}
                      </span>
                    </button>
                  );
                })()}
                {playerState.vidyEmbedUrl && (
                  <button
                    className={`chip ${playerState.useVidyEmbed ? 'active' : ''}`}
                    disabled={switchingServer}
                    onClick={handleSwitchServer}
                    title="Switch stream server"
                  >
                    {switchingServer
                      ? 'Loading Movy...'
                      : playerState.useVidyEmbed
                      ? 'Server: Vidy.st'
                      : 'Server: Movy'}
                  </button>
                )}
                {!playerState.useVidyEmbed && (
                  <>
                    <button
                      className="chip"
                      onClick={() => {
                        const speeds = [1, 1.25, 1.5, 2];
                        const next = speeds[(speeds.indexOf(playbackRate) + 1) % speeds.length];
                        setPlaybackRate(next);
                      }}
                      title="Playback speed"
                    >
                      {playbackRate}x
                    </button>
                    <button
                      className="chip"
                      onClick={() => {
                        const v = videoRef.current;
                        if (!v) return;
                        if (document.pictureInPictureElement) {
                          document.exitPictureInPicture().catch(() => {});
                        } else if (v.requestPictureInPicture) {
                          v.requestPictureInPicture().catch(() => {});
                        }
                      }}
                      title="Picture in Picture"
                    >
                      <PictureInPicture2 size={14} />
                    </button>
                  </>
                )}
                {playerState.playlist &&
                  playerState.playlistIndex !== undefined &&
                  playerState.playlistIndex + 1 < playerState.playlist.length && (
                    <button
                      className="btn-accent"
                      onClick={() => {
                        const nextIdx = playerState.playlistIndex! + 1;
                        handlePlayOffline(
                          playerState.playlist![nextIdx],
                          playerState.playlist,
                          nextIdx
                        );
                      }}
                    >
                      <SkipForward size={14} />
                      <span>Next Episode</span>
                    </button>
                  )}
                <button
                  className="btn-close"
                  onClick={() => {
                    setSwitchingServer(false);
                    setPlayerState(null);
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            {playerState.useVidyEmbed && playerState.vidyEmbedUrl ? (
              <iframe
                src={playerState.vidyEmbedUrl}
                className="video-el"
                style={{ border: 'none' }}
                allow="encrypted-media; autoplay *; fullscreen *"
                allowFullScreen
                title={playerState.title}
              />
            ) : (
            <video
              ref={videoRef}
              controls
              playsInline
              crossOrigin="anonymous"
              className="video-el"
              onEnded={() => {
                if (
                  playerState.playlist &&
                  playerState.playlistIndex !== undefined &&
                  playerState.playlistIndex + 1 < playerState.playlist.length
                ) {
                  const nextIdx = playerState.playlistIndex + 1;
                  handlePlayOffline(
                    playerState.playlist[nextIdx],
                    playerState.playlist,
                    nextIdx
                  );
                }
              }}
              onTimeUpdate={(e) => {
                const now = Date.now();
                if (now - lastSavedRef.current > 3000) {
                  lastSavedRef.current = now;
                  const cur = Math.floor(e.currentTarget.currentTime);
                  const dur = Math.floor(e.currentTarget.duration || 0);
                  localStorage.setItem(`pos:${playerState.key}`, String(cur));
                  setWatchHistory((prev) =>
                    prev.map((h) =>
                      h.id === playerState.key ? { ...h, progressSec: cur, durationSec: dur } : h
                    )
                  );
                }
              }}
              onError={(e) => {
                const err = e.currentTarget.error;
                setCatalogError(`Video playback error: ${err?.message || 'Code ' + err?.code}`);
              }}
            >
              {playerState.subtitles.map((subUrl, i) => (
                <track
                  key={subUrl}
                  kind="subtitles"
                  src={subUrl}
                  label={`Subtitle ${i + 1}`}
                  default={i === 0}
                />
              ))}
            </video>
            )}
          </div>
        </div>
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
