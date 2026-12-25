import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  Star,
  X,
} from 'lucide-react';
import type {
  DownloadProgress,
  EpisodeItem,
  MediaDetails,
  MovieCard,
} from '../types';

interface DetailModalProps {
  movie: MovieCard;
  initialSeason?: number;
  initialEpisode?: number;
  inWatchlist: boolean;
  isOffline: boolean;
  offlineMap: Map<string, unknown>;
  progressMap: Record<string, DownloadProgress>;
  onClose: () => void;
  onPlay: (movie: MovieCard, skipSeriesCheck?: boolean) => void;
  onDownload: (movie: MovieCard, skipSeriesCheck?: boolean) => void;
  onToggleWatchlist: (movie: MovieCard) => void;
}

function formatRuntime(mins: number): string {
  if (!mins || mins <= 0) return '';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function DetailModal({
  movie,
  initialSeason = 1,
  initialEpisode,
  inWatchlist,
  isOffline,
  offlineMap,
  progressMap,
  onClose,
  onPlay,
  onDownload,
  onToggleWatchlist,
}: DetailModalProps) {
  const [details, setDetails] = useState<MediaDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTrailerKey, setActiveTrailerKey] = useState<string | null>(null);

  const [season, setSeason] = useState(initialSeason);
  const [episodes, setEpisodes] = useState<EpisodeItem[]>([]);
  const [loadingEps, setLoadingEps] = useState(false);

  const castRowRef = useRef<HTMLDivElement | null>(null);
  const isSeries =
    movie.mediaType === 'tv' || movie.url.includes('/tv/') || details?.mediaType === 'tv';

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    setActiveTrailerKey(null);
    setSeason(initialSeason);
    setEpisodes([]);
    invoke<MediaDetails>('get_media_details', { url: movie.url })
      .then((res) => {
        if (!alive) return;
        if (res.ok) {
          setDetails(res);
        } else {
          setError(res.error || 'Could not load details.');
        }
      })
      .catch((err) => {
        if (alive) setError(String(err));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [movie.url]);

  useEffect(() => {
    if (!isSeries) return;
    let alive = true;
    setLoadingEps(true);
    invoke<{ ok: boolean; episodes: EpisodeItem[]; error?: string }>('list_episodes', {
      tvUrl: movie.url,
      season,
    })
      .then((res) => {
        if (alive && res.ok) setEpisodes(res.episodes || []);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingEps(false);
      });
    return () => {
      alive = false;
    };
  }, [isSeries, movie.url, season]);

  const title = details?.title || movie.title;
  const year = details?.year || movie.year;
  const rating = details?.rating || movie.rating;
  const poster = details?.poster || movie.poster;
  const backdrop = details?.backdrop || movie.backdrop || movie.poster;
  const overview = details?.overview || movie.overview || '';
  const matchPercent = details?.matchPercent || (rating ? Math.min(99, Math.round(Number(rating) * 10)) : 0);
  const prog = progressMap[movie.id];
  const isDownloading = prog?.status === 'downloading' || prog?.status === 'queued';

  const cardForActions: MovieCard = {
    ...movie,
    title,
    year,
    rating,
    poster,
    backdrop,
    overview,
    mediaType: isSeries ? 'tv' : 'movie',
  };

  function handlePrimaryPlay() {
    if (isSeries) {
      const targetEpNum =
        season === initialSeason && initialEpisode ? initialEpisode : episodes[0]?.episode || 1;
      const matchedEp = episodes.find((e) => e.episode === targetEpNum);
      const epTitle = matchedEp?.title ? ` - ${matchedEp.title}` : '';
      const epCard: MovieCard = {
        ...cardForActions,
        id: `${movie.id}-s${season}e${targetEpNum}`,
        title: `${title} S${season}E${targetEpNum}${epTitle}`,
        url: `${movie.url}?season=${season}&episode=${targetEpNum}`,
      };
      onClose();
      onPlay(epCard, true);
      return;
    }
    onClose();
    onPlay(cardForActions, true);
  }

  function scrollCast(dir: -1 | 1) {
    castRowRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });
  }

  const seasonOptions = details?.seasonsCount
    ? Array.from({ length: Math.min(details.seasonsCount, 30) }, (_, i) => i + 1)
    : [1];

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="detail-modal" onClick={(e) => e.stopPropagation()}>
        <div className="detail-close-anchor">
          <button className="detail-close-btn" onClick={onClose} aria-label="Close details">
            <X size={18} />
          </button>
        </div>

        {/* Backdrop header banner */}
        <div className="detail-hero">
          <div
            className="detail-hero-bg"
            style={{ backgroundImage: backdrop ? `url("${backdrop}")` : undefined }}
          />
          <div className="detail-hero-fade" />
        </div>

        <div className="detail-body">
          <div className="detail-top-grid">
            <img className="detail-poster" src={poster} alt={title} />

            <div className="detail-info">
              <div className="detail-kicker">
                {isSeries ? 'SERIES' : 'MOVIE'}
                {details?.tmdbId ? ` • #${details.tmdbId}` : ''}
              </div>
              <h1 className="detail-title">{title}</h1>

              <div className="detail-badges">
                {matchPercent > 0 && (
                  <span className="detail-match">{matchPercent}% Match</span>
                )}
                {year && <span>• {year}</span>}
                {isSeries && details?.seasonsCount ? (
                  <span>
                    • {details.seasonsCount} Season{details.seasonsCount > 1 ? 's' : ''}
                  </span>
                ) : details?.runtime ? (
                  <span>• {formatRuntime(details.runtime)}</span>
                ) : null}
                <span className="hd-pill">HD</span>
                {rating && (
                  <span className="detail-star">
                    <Star size={12} fill="currentColor" />
                    {rating}
                  </span>
                )}
              </div>

              <div className="detail-actions">
                <button className="detail-btn-play" onClick={handlePrimaryPlay}>
                  <Play size={16} fill="currentColor" />
                  <span>
                    {isSeries
                      ? `Play S${season} E${season === initialSeason && initialEpisode ? initialEpisode : episodes[0]?.episode || 1}`
                      : 'Play Now'}
                  </span>
                </button>
                <button
                  className={`detail-btn-secondary ${inWatchlist ? 'saved' : ''}`}
                  onClick={() => onToggleWatchlist(cardForActions)}
                >
                  {inWatchlist ? <Check size={16} /> : <Plus size={16} />}
                  <span>{inWatchlist ? 'In Watchlist' : 'Add to List'}</span>
                </button>
                {!isSeries && (
                  <button
                    className="detail-btn-secondary"
                    disabled={isOffline || isDownloading}
                    onClick={() => onDownload(cardForActions, true)}
                  >
                    {isDownloading ? (
                      <Loader2 className="spin" size={16} />
                    ) : isOffline ? (
                      <CheckCircle2 size={16} className="ok-icon" />
                    ) : (
                      <Download size={16} />
                    )}
                    <span>
                      {isOffline
                        ? 'Saved'
                        : isDownloading
                        ? prog?.percent
                          ? `${Math.round(prog.percent)}%`
                          : 'Downloading'
                        : 'Download'}
                    </span>
                  </button>
                )}
                {details?.homepage && (
                  <button
                    className="detail-btn-secondary"
                    onClick={() => {
                      openUrl(details.homepage!).catch(() => {
                        window.open(details.homepage!, '_blank', 'noopener,noreferrer');
                      });
                    }}
                    title={details.homepage}
                  >
                    <ExternalLink size={15} />
                    <span>Official Page</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="detail-loading">
              <Loader2 className="spin" size={22} />
              <span>Loading details...</span>
            </div>
          ) : error ? (
            <div className="detail-error">{error}</div>
          ) : null}

          {/* Synopsis + Meta columns */}
          <div className="detail-meta-grid">
            <div>
              <h4 className="detail-section-label">SYNOPSIS</h4>
              <p className="detail-overview">
                {overview || 'No synopsis available for this title.'}
              </p>
            </div>
            <div className="detail-side-meta">
              {details?.genres && details.genres.length > 0 && (
                <div>
                  <h4 className="detail-section-label">GENRES</h4>
                  <div className="detail-genre-list">
                    {details.genres.map((g) => (
                      <span key={g} className="detail-genre-pill">
                        {g}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {details?.status && (
                <div>
                  <h4 className="detail-section-label">STATUS</h4>
                  <p className="detail-status-val">{details.status}</p>
                </div>
              )}
            </div>
          </div>

          {/* Series Episodes section */}
          {isSeries && (
            <section className="detail-section">
              <div className="detail-section-head">
                <h3 className="detail-heading">
                  <span className="heading-bar" />
                  Episodes
                </h3>
                <div className="detail-ep-toolbar">
                  <select
                    className="sort-select"
                    value={season}
                    onChange={(e) => setSeason(Number(e.target.value))}
                  >
                    {seasonOptions.map((s) => (
                      <option key={s} value={s}>
                        Season {s}
                      </option>
                    ))}
                  </select>
                  {!loadingEps && episodes.length > 0 && (() => {
                    const missing = episodes.filter(
                      (ep) => !offlineMap.has(`${movie.id}-s${season}e${ep.episode}`)
                    );
                    return (
                      <button
                        className="chip"
                        disabled={missing.length === 0}
                        onClick={() => {
                          for (const ep of missing) {
                            onDownload(
                              {
                                ...cardForActions,
                                id: `${movie.id}-s${season}e${ep.episode}`,
                                title: `${title} S${season}E${ep.episode} - ${ep.title}`,
                                url: `${movie.url}?season=${season}&episode=${ep.episode}`,
                              },
                              true
                            );
                          }
                        }}
                      >
                        {missing.length === 0 ? 'All Saved' : `Download All (${missing.length})`}
                      </button>
                    );
                  })()}
                </div>
              </div>
              {loadingEps ? (
                <div className="detail-loading">
                  <Loader2 className="spin" size={18} />
                  <span>Loading episodes...</span>
                </div>
              ) : episodes.length === 0 ? (
                <p className="detail-muted">No episodes found for Season {season}.</p>
              ) : (
                <div className="detail-ep-list">
                  {episodes.map((ep) => {
                    const epId = `${movie.id}-s${season}e${ep.episode}`;
                    const epCard: MovieCard = {
                      ...cardForActions,
                      id: epId,
                      title: `${title} S${season}E${ep.episode} - ${ep.title}`,
                      url: `${movie.url}?season=${season}&episode=${ep.episode}`,
                    };
                    const epSaved = offlineMap.has(epId);
                    const epProg = progressMap[epId];
                    const epBusy =
                      epProg?.status === 'downloading' ||
                      epProg?.status === 'queued';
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
                            onClick={() => {
                              onClose();
                              onPlay(epCard, true);
                            }}
                          >
                            <Play size={14} fill="currentColor" />
                            <span>Play</span>
                          </button>
                          <button
                            className="mini-dl"
                            disabled={epSaved || epBusy}
                            onClick={() => onDownload(epCard, true)}
                            title={epSaved ? 'Already saved offline' : 'Download episode'}
                          >
                            {epBusy ? (
                              <Loader2 className="spin" size={14} />
                            ) : epSaved ? (
                              <CheckCircle2 size={14} className="ok-icon" />
                            ) : (
                              <Download size={14} />
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Cast horizontal strip */}
          {details?.cast && details.cast.length > 0 && (
            <section className="detail-section">
              <div className="detail-section-head">
                <h3 className="detail-heading">
                  <span className="heading-idx">[01]</span> Cast
                </h3>
                <div className="cast-nav-group">
                  <button
                    className="cast-arrow"
                    onClick={() => scrollCast(-1)}
                    aria-label="Scroll cast left"
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    className="cast-arrow"
                    onClick={() => scrollCast(1)}
                    aria-label="Scroll cast right"
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>
              </div>
              <div className="cast-row" ref={castRowRef}>
                {details.cast.map((person) => (
                  <div key={`${person.id}-${person.character}`} className="cast-card">
                    {person.profile ? (
                      <img src={person.profile} alt={person.name} loading="lazy" />
                    ) : (
                      <div className="cast-fallback">
                        {person.name.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <strong title={person.name}>{person.name}</strong>
                    <span title={person.character}>{person.character}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Trailers section */}
          {details?.videos && details.videos.length > 0 && (
            <section className="detail-section">
              <div className="detail-section-head">
                <h3 className="detail-heading">
                  <span className="heading-bar" />
                  Trailer
                </h3>
                {activeTrailerKey && (
                  <button
                    className="chip"
                    onClick={() => setActiveTrailerKey(null)}
                  >
                    Close Player
                  </button>
                )}
              </div>

              {activeTrailerKey && (
                <div className="trailer-embed-wrap">
                  <iframe
                    src={`https://www.youtube.com/embed/${activeTrailerKey}?autoplay=1&rel=0`}
                    title="Trailer player"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                    allowFullScreen
                  />
                </div>
              )}

              <div className="trailer-row">
                {details.videos.map((v) => (
                  <button
                    key={v.key}
                    className={`trailer-card ${activeTrailerKey === v.key ? 'active' : ''}`}
                    onClick={() => setActiveTrailerKey(v.key)}
                  >
                    <div className="trailer-thumb">
                      <img
                        src={`https://img.youtube.com/vi/${v.key}/hqdefault.jpg`}
                        alt={v.name}
                        loading="lazy"
                      />
                      <div className="trailer-play-badge">
                        <Play size={16} fill="currentColor" />
                      </div>
                    </div>
                    <div className="trailer-label">
                      <span className="trailer-type">{v.type.toUpperCase()}</span>
                      <strong title={v.name}>{v.name}</strong>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
