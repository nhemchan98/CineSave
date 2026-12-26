import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { DownloadedItem, DownloadProgress, MovieCard } from '../types';

export interface PlayerState {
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
}

interface VideoPlayerProps {
  playerState: PlayerState;
  videoRef: React.MutableRefObject<HTMLVideoElement | null>;
  playbackRate: number;
  switchingServer: boolean;
  playerError?: string;
  isOffline: boolean;
  downloadProgress?: DownloadProgress;
  onBack: () => void;
  onDownload: (movie: MovieCard) => void;
  onSwitchServer: () => void;
  onRetryDirect?: () => void;
  onClearError: () => void;
  onCycleSpeed: () => void;
  onPlayNext: () => void;
  onProgress: (cur: number, dur: number) => void;
  onError: (msg: string) => void;
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function VideoPlayer({
  playerState,
  videoRef,
  playbackRate,
  switchingServer,
  playerError,
  isOffline,
  downloadProgress,
  onBack,
  onDownload,
  onSwitchServer,
  onRetryDirect,
  onClearError,
  onCycleSpeed,
  onPlayNext,
  onProgress,
  onError,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lastSavedRef = useRef(0);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [playing, setPlaying] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [subsEnabled, setSubsEnabled] = useState(true);
  const [waitSec, setWaitSec] = useState(0);
  const [fitMode, setFitMode] = useState<'fit' | 'fill' | 'zoom'>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('fd_player_prefs') || '{}');
      return raw.fitMode === 'fill' || raw.fitMode === 'zoom' ? raw.fitMode : 'fit';
    } catch {
      return 'fit';
    }
  });

  function cycleFitMode() {
    const order: Array<'fit' | 'fill' | 'zoom'> = ['fit', 'fill', 'zoom'];
    const next = order[(order.indexOf(fitMode) + 1) % order.length];
    setFitMode(next);
    try {
      const prev = JSON.parse(localStorage.getItem('fd_player_prefs') || '{}');
      localStorage.setItem('fd_player_prefs', JSON.stringify({ ...prev, fitMode: next }));
    } catch {}
  }

  const isLoadingDirect = !playerState.useVidyEmbed && !playerState.src && !playerError;
  useEffect(() => {
    if (!isLoadingDirect) {
      setWaitSec(0);
      return;
    }
    setWaitSec(0);
    const id = window.setInterval(() => setWaitSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isLoadingDirect, playerState.key]);

  const hasNext =
    Boolean(playerState.playlist) &&
    playerState.playlistIndex !== undefined &&
    playerState.playlistIndex + 1 < (playerState.playlist?.length || 0);

  const revealControls = () => {
    setControlsVisible(true);
    if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    if (!playerState.useVidyEmbed && playing) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setControlsVisible(true);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (playerState.useVidyEmbed) {
      setControlsVisible(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
      return;
    }
    if (!playing) {
      setControlsVisible(true);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    } else {
      revealControls();
    }
  }, [playing, playerState.useVidyEmbed]);

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }

  function skip(delta: number) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + delta));
    revealControls();
  }

  function handleSeek(e: React.ChangeEvent<HTMLInputElement>) {
    const v = videoRef.current;
    if (!v) return;
    const t = Number(e.target.value);
    v.currentTime = t;
    setCurrentTime(t);
  }

  function handleVolume(e: React.ChangeEvent<HTMLInputElement>) {
    const v = videoRef.current;
    const next = Number(e.target.value);
    setVolume(next);
    setMuted(next === 0);
    if (v) {
      v.volume = next;
      v.muted = next === 0;
    }
    try {
      const prev = JSON.parse(localStorage.getItem('fd_player_prefs') || '{}');
      localStorage.setItem(
        'fd_player_prefs',
        JSON.stringify({ ...prev, volume: next, muted: next === 0 })
      );
    } catch {}
  }

  function toggleMute() {
    const v = videoRef.current;
    if (!v) return;
    const next = !v.muted;
    v.muted = next;
    setMuted(next);
    try {
      const prev = JSON.parse(localStorage.getItem('fd_player_prefs') || '{}');
      localStorage.setItem('fd_player_prefs', JSON.stringify({ ...prev, muted: next }));
    } catch {}
  }

  function toggleSubtitles() {
    const v = videoRef.current;
    if (!v || !v.textTracks) return;
    const next = !subsEnabled;
    setSubsEnabled(next);
    for (let i = 0; i < v.textTracks.length; i++) {
      v.textTracks[i].mode = next && i === 0 ? 'showing' : 'hidden';
    }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      containerRef.current?.requestFullscreen?.().catch(() => {});
    }
  }

  function togglePiP() {
    const v = videoRef.current;
    if (!v) return;
    if (document.pictureInPictureElement) {
      document.exitPictureInPicture().catch(() => {});
    } else if (v.requestPictureInPicture) {
      v.requestPictureInPicture().catch(() => {});
    }
  }

  const progBusy =
    downloadProgress?.status === 'downloading' || downloadProgress?.status === 'queued';
  const progPct = downloadProgress?.percent ? Math.round(downloadProgress.percent) : 0;
  const playPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;

  const showFullTopbar =
    playerState.useVidyEmbed || controlsVisible || !playerState.src || Boolean(playerError);

  return (
    <div
      ref={containerRef}
      className={`theater-modal ${!controlsVisible && !playerState.useVidyEmbed ? 'hide-cursor' : ''}`}
      onMouseMove={revealControls}
      onPointerMove={revealControls}
      onPointerDown={revealControls}
      onTouchStart={revealControls}
    >
      {/* Always-accessible subtle corner exit button when auto-hidden */}
      {!showFullTopbar && (
        <button
          className="theater-corner-close"
          onClick={onBack}
          title="Close player (Esc)"
          aria-label="Close player"
        >
          <X size={18} />
        </button>
      )}

      {/* Top Bar: docked above Web Player iframe to avoid overlapping its controls, floating over direct video */}
      <div
        className={`theater-topbar ${
          playerState.useVidyEmbed ? 'docked visible' : showFullTopbar ? 'visible' : ''
        }`}
      >
        <div className="theater-top-left">
          <button className="theater-back-btn" onClick={onBack} title="Back (Esc)">
            <ArrowLeft size={18} />
            <span>Back</span>
          </button>
          <span className="theater-title">{playerState.title}</span>
        </div>

        <div className="theater-top-right">
          {playerState.movie && (
            <button
              className="theater-pill-btn"
              disabled={isOffline || progBusy}
              onClick={() => onDownload(playerState.movie!)}
              title={isOffline ? 'Already downloaded' : 'Download video'}
            >
              {progBusy ? (
                <Loader2 className="spin" size={14} />
              ) : isOffline || downloadProgress?.status === 'completed' ? (
                <CheckCircle2 size={14} className="ok-icon" />
              ) : (
                <Download size={14} />
              )}
              <span>
                {isOffline || downloadProgress?.status === 'completed'
                  ? 'Saved'
                  : downloadProgress?.status === 'downloading'
                  ? progPct > 0
                    ? `${progPct}%`
                    : 'Downloading...'
                  : downloadProgress?.status === 'queued'
                  ? 'Queued'
                  : 'Download'}
              </span>
            </button>
          )}

          {playerState.vidyEmbedUrl && !isLoadingDirect && (
            <button
              className={`theater-pill-btn ${!playerState.useVidyEmbed ? 'active' : ''}`}
              disabled={switchingServer}
              onClick={onSwitchServer}
              title={
                playerState.useVidyEmbed
                  ? 'Switch to Direct Player'
                  : 'Switch to Web Player'
              }
            >
              {switchingServer && <Loader2 className="spin" size={13} />}
              <span>
                {switchingServer
                  ? 'Loading Direct...'
                  : playerState.useVidyEmbed
                  ? 'Use Direct Player'
                  : 'Switch to Web'}
              </span>
            </button>
          )}

          {hasNext && (
            <button className="theater-pill-accent" onClick={onPlayNext}>
              <SkipForward size={14} />
              <span>Next Episode</span>
            </button>
          )}

          <button
            className="theater-close-btn"
            onClick={onBack}
            title="Close player (Esc)"
            aria-label="Close player"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Floating Error Toast (visible above iframe/video when playing) */}
      {playerError && (playerState.useVidyEmbed || playerState.src) && (
        <div className="theater-error-toast">
          <span>{playerError}</span>
          <button onClick={onClearError} aria-label="Dismiss error">
            ×
          </button>
        </div>
      )}

      {/* Video Surface */}
      {playerState.useVidyEmbed && playerState.vidyEmbedUrl ? (
        <iframe
          src={playerState.vidyEmbedUrl}
          className="theater-iframe"
          allow="encrypted-media; autoplay *; fullscreen *"
          allowFullScreen
          title={playerState.title}
        />
      ) : !playerState.src ? (
        <div className="theater-loading-state">
          {(playerState.movie?.backdrop || playerState.movie?.poster) && (
            <div
              className="theater-loading-bg"
              style={{
                backgroundImage: `url("${playerState.movie.backdrop || playerState.movie.poster}")`,
              }}
            />
          )}
          <div className="theater-loading-card">
            {playerError ? (
              <>
                <p className="theater-loading-err">{playerError}</p>
                <div className="theater-loading-actions">
                  {playerState.vidyEmbedUrl && (
                    <button className="theater-pill-accent" onClick={onSwitchServer}>
                      Try Web Player
                    </button>
                  )}
                  {onRetryDirect && playerState.movie && (
                    <button className="theater-pill-btn" onClick={onRetryDirect}>
                      Retry Direct
                    </button>
                  )}
                  <button className="theater-pill-btn" onClick={onBack}>
                    Back
                  </button>
                </div>
              </>
            ) : (
              <>
                <Loader2 className="spin accent-icon" size={40} />
                <p>
                  Extracting HD stream...{waitSec > 0 ? ` (${waitSec}s)` : ''}
                </p>
                {waitSec >= 10 && (
                  <span className="theater-loading-hint">
                    Taking longer than usual — you can switch to Web Player anytime.
                  </span>
                )}
                {playerState.vidyEmbedUrl && (
                  <button className="theater-pill-btn" onClick={onSwitchServer}>
                    Switch to Web Player
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <>
          <video
            ref={videoRef}
            playsInline
            crossOrigin="anonymous"
            className={`theater-video mode-${fitMode}`}
            onClick={togglePlay}
            onDoubleClick={toggleFullscreen}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onWaiting={() => setBuffering(true)}
            onPlaying={() => setBuffering(false)}
            onCanPlay={() => setBuffering(false)}
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              try {
                const prefs = JSON.parse(localStorage.getItem('fd_player_prefs') || '{}');
                if (typeof prefs.volume === 'number') {
                  v.volume = Math.max(0, Math.min(1, prefs.volume));
                }
                if (typeof prefs.muted === 'boolean') {
                  v.muted = prefs.muted;
                }
              } catch {}
              setVolume(v.volume);
              setMuted(v.muted);
            }}
            onProgress={(e) => {
              const v = e.currentTarget;
              if (v.buffered.length > 0) {
                setBufferedEnd(v.buffered.end(v.buffered.length - 1));
              }
            }}
            onEnded={() => {
              if (hasNext) onPlayNext();
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              setCurrentTime(v.currentTime);
              if (v.duration) setDuration(v.duration);
              const now = Date.now();
              if (now - lastSavedRef.current > 3000) {
                lastSavedRef.current = now;
                onProgress(Math.floor(v.currentTime), Math.floor(v.duration || 0));
              }
            }}
            onError={(e) => {
              const err = e.currentTarget.error;
              onError(`Video playback error: ${err?.message || 'Code ' + err?.code}`);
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

          {buffering && (
            <div className="theater-spinner">
              <Loader2 className="spin" size={44} />
            </div>
          )}

          {/* Custom Bottom Transport Bar */}
          <div className={`theater-controls ${controlsVisible ? 'visible' : ''}`}>
            <div className="theater-seek-wrap">
              <div className="theater-seek-track">
                <div className="theater-seek-buf" style={{ width: `${bufPct}%` }} />
                <div className="theater-seek-fill" style={{ width: `${playPct}%` }} />
              </div>
              <input
                type="range"
                min={0}
                max={duration || 0}
                step={0.5}
                value={Math.min(currentTime, duration || 0)}
                onChange={handleSeek}
                aria-label="Seek timeline"
                className="theater-seek-input"
              />
            </div>

            <div className="theater-ctrl-row">
              <div className="theater-ctrl-group">
                <button className="theater-icon-btn" onClick={togglePlay} title="Play / Pause (Space)">
                  {playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
                </button>
                <button className="theater-icon-btn" onClick={() => skip(-10)} title="Back 10s">
                  <RotateCcw size={18} />
                </button>
                <button className="theater-icon-btn" onClick={() => skip(10)} title="Forward 10s">
                  <RotateCw size={18} />
                </button>
                <div className="theater-vol-group">
                  <button className="theater-icon-btn" onClick={toggleMute} title="Mute (M)">
                    {muted || volume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={handleVolume}
                    className="theater-vol-slider"
                    aria-label="Volume"
                  />
                </div>
                <span className="theater-time">
                  {formatClock(currentTime)} / {formatClock(duration)}
                </span>
              </div>

              <div className="theater-ctrl-group">
                {playerState.subtitles.length > 0 && (
                  <button
                    className={`theater-icon-btn ${subsEnabled ? 'active-accent' : ''}`}
                    onClick={toggleSubtitles}
                    title="Toggle subtitles"
                  >
                    <Subtitles size={18} />
                  </button>
                )}
                <button
                  type="button"
                  className={`theater-speed-btn ${fitMode !== 'fit' ? 'active-mode' : ''}`}
                  onClick={cycleFitMode}
                  title="Video scale mode (Fit / Fill / Zoom to remove black borders)"
                >
                  {fitMode === 'fit' ? 'Fit' : fitMode === 'fill' ? 'Fill' : 'Zoom'}
                </button>
                <button className="theater-speed-btn" onClick={onCycleSpeed} title="Playback speed">
                  {playbackRate}x
                </button>
                <button className="theater-icon-btn" onClick={togglePiP} title="Picture in Picture">
                  <PictureInPicture2 size={18} />
                </button>
                <button className="theater-icon-btn" onClick={toggleFullscreen} title="Fullscreen (F)">
                  {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
