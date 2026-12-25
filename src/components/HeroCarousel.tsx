import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Info, Play, Plus, Check, Star } from 'lucide-react';
import type { MovieCard } from '../types';

interface HeroCarouselProps {
  items: MovieCard[];
  watchlistIds: Set<string>;
  externalPaused?: boolean;
  onPlay: (movie: MovieCard) => void;
  onToggleWatchlist: (movie: MovieCard) => void;
  onOpenDetails: (movie: MovieCard) => void;
}

export function HeroCarousel({
  items,
  watchlistIds,
  externalPaused = false,
  onPlay,
  onToggleWatchlist,
  onOpenDetails,
}: HeroCarouselProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const count = items.length;
  const safeIndex = count > 0 ? index % count : 0;
  const active = items[safeIndex];

  useEffect(() => {
    if (count <= 1 || paused || externalPaused) return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % count);
    }, 7000);
    return () => window.clearInterval(id);
  }, [count, paused, externalPaused]);

  if (!active) return null;

  const isSaved = watchlistIds.has(active.id);
  const mediaLabel =
    active.mediaType === 'tv' || active.url.includes('/tv/') ? 'SERIES' : 'MOVIE';
  const counterLabel = `${String(safeIndex + 1).padStart(2, '0')} / ${String(count).padStart(2, '0')}`;

  return (
    <section
      className="hero-banner"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        className="hero-backdrop"
        style={{
          backgroundImage: `url("${active.backdrop || active.poster}")`,
        }}
      />
      <div className="hero-vignette" />
      <div className="hero-vignette-bottom" />

      {count > 1 && (
        <>
          <button
            className="hero-nav hero-nav-left"
            onClick={() => setIndex((i) => (i - 1 + count) % count)}
            aria-label="Previous featured title"
          >
            <ChevronLeft size={22} />
          </button>
          <button
            className="hero-nav hero-nav-right"
            onClick={() => setIndex((i) => (i + 1) % count)}
            aria-label="Next featured title"
          >
            <ChevronRight size={22} />
          </button>
        </>
      )}

      <div className="hero-inner">
        <div className="hero-eyebrow">
          <span className="hero-eyebrow-tag">FEATURED</span>
          <span className="hero-eyebrow-count">{counterLabel}</span>
        </div>

        <h1 className="hero-title">{active.title}</h1>

        <div className="hero-meta">
          {active.rating && (
            <span className="hero-rating">
              <Star size={13} fill="currentColor" />
              {active.rating}
            </span>
          )}
          {active.year && <span>• {active.year}</span>}
          <span className="hero-type-pill">{mediaLabel}</span>
        </div>

        {active.overview && (
          <p className="hero-overview">{active.overview}</p>
        )}

        <div className="hero-actions">
          <button className="hero-btn-primary" onClick={() => onPlay(active)}>
            <Play size={16} fill="currentColor" />
            <span>Play</span>
          </button>
          <button
            className={`hero-btn-icon ${isSaved ? 'saved' : ''}`}
            onClick={() => onToggleWatchlist(active)}
            title={isSaved ? 'Remove from Watchlist' : 'Add to Watchlist'}
          >
            {isSaved ? <Check size={18} /> : <Plus size={18} />}
          </button>
          <button
            className="hero-btn-icon"
            onClick={() => onOpenDetails(active)}
            title="More details & trailer"
          >
            <Info size={18} />
          </button>
        </div>

        {count > 1 && (
          <div className="hero-dots">
            {items.map((item, idx) => (
              <button
                key={item.id}
                className={`hero-dot ${idx === safeIndex ? 'active' : ''}`}
                onClick={() => setIndex(idx)}
                aria-label={`Show ${item.title}`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
