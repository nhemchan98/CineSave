// movy-desktop/src/App.tsx
import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import Hls from 'hls.js';
import {
  Play,
  Download,
  FolderHeart,
  Compass,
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

function DocumentaryLogo() {
  return (
    <svg width="36" height="36" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" className="brand-svg">
      <defs>
        <linearGradient id="docGrad" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="55%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#F59E0B" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#docGrad)" fillOpacity="0.16" stroke="url(#docGrad)" strokeWidth="1.6" />
      <circle cx="20" cy="20" r="9.5" stroke="url(#docGrad)" strokeWidth="1.8" />
      <path d="M17.5 15.8L24.8 20L17.5 24.2V15.8Z" fill="#F8FAFC" />
    </svg>
  );
}

export default function App() {
  const [tab, setTab] = useState<'browse' | 'library'>('browse');
  const [browseUrl, setBrowseUrl] = useState(PRESET_SOURCES[0].url);
  const [lastCategoryUrl, setLastCategoryUrl] = useState(PRESET_SOURCES[0].url);
  const [pageNum, setPageNum] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isWebSearch, setIsWebSearch] = useState(false);
  const [movies, setMovies] = useState<MovieCard[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [catalogError, setCatalogError] = useState('');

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

  const [playerState, setPlayerState] = useState<{
    key: string;
    title: string;
    src: string;
    isHls: boolean;
    subtitles: string[];
    playlist?: DownloadedItem[];
    playlistIndex?: number;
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
  const cancelledIdsRef = useRef<Set<string>>(new Set());
  const lastSavedRef = useRef(0);

  useEffect(() => {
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
    const video = videoRef.current;
    if (!video || !playerState) return;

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
        fragLoadingTimeOut: 30000,
        manifestLoadingTimeOut: 25000,
        fragLoadingMaxRetry: 6,
        fragLoadingRetryDelay: 1000,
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
    if (!playerState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const video = videoRef.current;
      if (e.key === 'Escape') {
        setPlayerState(null);
      } else if (!video) {
        return;
      } else if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        if (e.target === video && e.key === ' ') return;
        e.preventDefault();
        if (video.paused) video.play().catch(() => {});
        else video.pause();
      } else if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        } else {
          video.requestFullscreen().catch(() => {});
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - 10);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        video.currentTime = Math.min(video.duration || video.currentTime + 10, video.currentTime + 10);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [playerState]);

  async function loadCatalog(url: string) {
    setBrowseUrl(url);
    const webSearch = url.startsWith('search:');
    setIsWebSearch(webSearch);
    if (!webSearch) {
      setLastCategoryUrl(url);
    }
    setPageNum(1);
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
        setMovies((prev) => {
          const seen = new Set(prev.map((m) => m.id));
          const fresh = res.movies.filter((m) => !seen.has(m.id));
          return [...prev, ...fresh];
        });
        setPageNum(nextPage);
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

  async function handlePlayOnline(movie: MovieCard, skipSeriesCheck = false) {
    if (!skipSeriesCheck && movie.url.includes('/tv/')) {
      return openSeriesModal(movie, 1);
    }
    setExtractingId(movie.id);
    setExtractingAction('play');
    setCatalogError('');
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

      setPlayerState({
        key: movie.id,
        title: res.title || movie.title,
        src: proxied,
        isHls: res.streamType !== 'mp4',
        subtitles: subs,
      });
    } catch (err) {
      setCatalogError(String(err));
    } finally {
      setExtractingId(null);
      setExtractingAction(null);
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
    const existing = progressMap[movie.id];
    if (existing && (existing.status === 'queued' || existing.status === 'downloading')) {
      return;
    }
    setDownloadTitles((prev) => ({
      ...prev,
      [movie.id]: { title: movie.title, poster: movie.poster },
    }));
    setShowDownloadsMenu(true);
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

  const offlineMap = new Map(downloads.map((d) => [d.id, d]));

  const filteredMovies = isWebSearch
    ? movies
    : movies.filter((m) => m.title.toLowerCase().includes(searchQuery.toLowerCase()));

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

  const featuredMovie =
    !searchQuery && filteredMovies.length > 0
      ? filteredMovies.find((m) => Number(m.year) <= 2025 && Number(m.rating) >= 8.0) ||
        filteredMovies.find((m) => Number(m.year) <= 2025 && Number(m.rating) >= 7.0) ||
        filteredMovies[0]
      : null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <DocumentaryLogo />
          <div className="brand-text">
            <h1>Documentary Film</h1>
            <span>Curated Knowledge &amp; Offline Cinema</span>
          </div>
        </div>

        <nav className="nav-pills">
          <button
            className={`nav-pill ${tab === 'browse' ? 'active' : ''}`}
            onClick={() => setTab('browse')}
          >
            <Compass size={16} />
            <span>Discover</span>
          </button>
          <button
            className={`nav-pill ${tab === 'library' ? 'active' : ''}`}
            onClick={() => {
              setTab('library');
              refreshLibrary();
            }}
          >
            <FolderHeart size={16} />
            <span>Offline Library</span>
            {downloads.length > 0 && <span className="pill-count">{downloads.length}</span>}
          </button>
        </nav>

        <div className="header-actions">
          <div className="search-pill">
            <Search size={15} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (isWebSearch && !e.target.value.trim()) {
                  setIsWebSearch(false);
                }
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="Search titles (Enter)..."
            />
            {searchQuery && (
              <button className="search-clear" onClick={() => setSearchQuery('')} title="Clear">
                <X size={13} />
              </button>
            )}
          </div>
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
                  <div className="dl-popover-empty">No active downloads</div>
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
                  <button className="dl-foot-btn" onClick={handleOpenFolder}>
                    Open Folder
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {tab === 'browse' && (
        <div className="subbar">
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
        </div>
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
              try {
                await pendingUpdate.downloadAndInstall();
                await relaunch();
              } catch (err) {
                setCatalogError(`Update failed: ${String(err)}`);
                setUpdatingApp(false);
              }
            }}
          >
            {updatingApp ? <Loader2 className="spin" size={14} /> : <Download size={14} />}
            <span>{updatingApp ? 'Installing...' : 'Update & Restart'}</span>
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
          <button onClick={() => setCatalogError('')}>
            <X size={14} />
          </button>
        </div>
      )}

      <main className="content">
        {tab === 'browse' ? (
          loadingCatalog ? (
            <div className="empty-state">
              <Loader2 className="spin" size={34} />
              <p>Loading collection...</p>
            </div>
          ) : (
            <>
              {featuredMovie && (
                <section className="hero">
                  <div
                    className="hero-backdrop"
                    style={{ backgroundImage: `url(${featuredMovie.poster})` }}
                  />
                  <div className="hero-overlay" />
                  <div className="hero-content">
                    <div className="hero-poster">
                      <img src={featuredMovie.poster} alt={featuredMovie.title} />
                    </div>
                    <div className="hero-info">
                      <div className="hero-tag">
                        <Sparkles size={13} />
                        <span>Featured Pick</span>
                      </div>
                      <h2>{featuredMovie.title}</h2>
                      <div className="hero-meta">
                        {featuredMovie.year && <span>{featuredMovie.year}</span>}
                        {featuredMovie.rating && (
                          <span className="hero-rating">
                            <Star size={13} fill="currentColor" />
                            {featuredMovie.rating}
                          </span>
                        )}
                        <span>HD Stream</span>
                      </div>
                      <div className="hero-actions">
                        <button
                          className="btn-hero-play"
                          onClick={() => {
                            const off = offlineMap.get(featuredMovie.id);
                            if (off) handlePlayOffline(off);
                            else handlePlayOnline(featuredMovie);
                          }}
                          disabled={extractingId === featuredMovie.id}
                        >
                          {extractingId === featuredMovie.id && extractingAction === 'play' ? (
                            <Loader2 className="spin" size={17} />
                          ) : (
                            <Play size={17} fill="currentColor" />
                          )}
                          <span>{offlineMap.has(featuredMovie.id) ? 'Play Offline' : 'Watch Now'}</span>
                        </button>
                        <button
                          className="btn-hero-dl"
                          onClick={() => handleDownload(featuredMovie)}
                          disabled={
                            extractingId === featuredMovie.id ||
                            progressMap[featuredMovie.id]?.status === 'downloading' ||
                            offlineMap.has(featuredMovie.id)
                          }
                        >
                          {offlineMap.has(featuredMovie.id) ? (
                            <CheckCircle2 size={17} className="ok-icon" />
                          ) : (extractingId === featuredMovie.id && extractingAction === 'download') ||
                            progressMap[featuredMovie.id]?.status === 'downloading' ? (
                            <Loader2 className="spin" size={17} />
                          ) : (
                            <Download size={17} />
                          )}
                          <span>
                            {offlineMap.has(featuredMovie.id)
                              ? 'Saved Offline'
                              : extractingId === featuredMovie.id && extractingAction === 'download'
                              ? 'Extracting...'
                              : progressMap[featuredMovie.id]?.status === 'downloading'
                              ? 'Downloading...'
                              : 'Save Offline'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              <div className="section-head">
                <h3>All Titles</h3>
                <span>{filteredMovies.length} available</span>
              </div>

              <div className="grid">
                {filteredMovies.map((movie) => {
                  const prog = progressMap[movie.id];
                  const isBusy = extractingId === movie.id;
                  const offlineItem = offlineMap.get(movie.id);
                  return (
                    <div key={movie.id} className="card">
                      <div
                        className="poster-wrap"
                        onClick={() =>
                          offlineItem
                            ? handlePlayOffline(offlineItem)
                            : !isBusy && handlePlayOnline(movie)
                        }
                      >
                        <img src={movie.poster} alt={movie.title} loading="lazy" />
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
                      </div>
                      <div className="card-body">
                        <h4 title={movie.title}>{movie.title}</h4>
                        <div className="card-footer">
                          <span className="meta">{movie.year || 'Documentary'}</span>
                          <button
                            className="mini-dl"
                            onClick={() => !offlineItem && handleDownload(movie)}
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
                        {isBusy && !prog && (
                          <div className="prog-line">Extracting stream...</div>
                        )}
                        {prog && prog.status === 'downloading' && (
                          <div className="prog-wrap">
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
                        )}
                        {prog && prog.status === 'error' && (
                          <div className="prog-line error">Download failed</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {movies.length > 0 && !isWebSearch && (
                <div className="load-more-wrap">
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
              <p>Your offline library is empty. Click the download icon on any title to save it for kids.</p>
            </div>
          </>
        ) : (
          <>
            <div className="section-head">
              <div>
                <h3>Saved Offline ({downloads.length})</h3>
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
                  <div key={group.name} className="card">
                    <div
                      className="poster-wrap"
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
                          <DocumentaryLogo />
                        </div>
                      )}
                      <div className="poster-hover">
                        <div className="play-circle">
                          {isSingle ? <Play size={22} fill="currentColor" /> : <Layers size={22} />}
                        </div>
                      </div>
                      {!isSingle && (
                        <span className="offline-tag">{group.items.length} Episodes</span>
                      )}
                      <span className="badge size-badge">{formatBytes(group.totalBytes)}</span>
                    </div>
                    <div className="card-body">
                      <h4 title={group.name}>{group.name}</h4>
                      <div className="card-footer">
                        <span className="meta">
                          {isSingle ? 'Offline MP4' : `${group.items.length} episodes`}
                        </span>
                        {isSingle && (
                          <button
                            className="mini-del"
                            onClick={() => handleDeleteOffline(firstItem)}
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
                {!seriesModal.loading && seriesModal.episodes.length > 0 && (
                  <button
                    className="btn-accent"
                    onClick={() => {
                      const eps = [...seriesModal.episodes];
                      setSeriesModal(null);
                      for (const ep of eps) {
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
                    <Download size={14} />
                    <span>Download All ({seriesModal.episodes.length})</span>
                  </button>
                )}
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
                          disabled={isBusy}
                          onClick={() => handleDownload(epCard, true)}
                          title="Save Offline"
                        >
                          <Download size={14} />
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
              <button className="btn-close" onClick={() => setOfflineGroupModal(null)}>
                <X size={20} />
              </button>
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
                <button className="btn-close" onClick={() => setPlayerState(null)}>
                  <X size={20} />
                </button>
              </div>
            </div>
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
                  localStorage.setItem(
                    `pos:${playerState.key}`,
                    String(Math.floor(e.currentTarget.currentTime))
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
          </div>
        </div>
      )}
    </div>
  );
}
