import { Bookmark, Play, Star } from 'lucide-react';
import type { MovieSummary, WatchProgress } from '../types';
import { PosterImage } from './PosterImage';

interface MovieCardProps {
  movie: MovieSummary;
  saved: boolean;
  progress?: WatchProgress;
  onSelect: (movie: MovieSummary) => void;
  onToggleSave: (movie: MovieSummary) => void;
}

export function MovieCard({ movie, saved, progress, onSelect, onToggleSave }: MovieCardProps) {
  const pct =
    progress && progress.duration > 0
      ? Math.min(100, Math.max(4, Math.round((progress.currentTime / progress.duration) * 100)))
      : 0;

  const isTmdb = movie.source === 'tmdb';
  const isTv = movie.mediaType === 'tv';

  const ctaLabel = isTmdb
    ? isTv
      ? 'Watch series'
      : 'Watch movie'
    : movie.playbackType === 'full_movie'
      ? pct > 0
        ? 'Resume film'
        : 'Watch full film'
      : movie.playbackType === 'trailer'
        ? 'Watch trailer'
        : 'View details';

  const badgeText = isTmdb
    ? isTv
      ? 'TV'
      : 'Movie'
    : movie.playbackType === 'full_movie'
      ? 'Full Film'
      : movie.playbackType === 'trailer'
        ? 'Trailer'
        : 'Catalog';

  const badgeClass = isTmdb
    ? `stream-badge ${isTv ? 'tv' : 'movie'}`
    : `stream-badge${movie.playbackType === 'full_movie' ? ' full' : ''}`;

  return (
    <article className="movie-card">
      <div
        className="poster-frame"
        onClick={() => onSelect(movie)}
        role="button"
        tabIndex={0}
        aria-label={`${ctaLabel}: ${movie.title}`}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(movie);
          }
        }}
      >
        <PosterImage src={movie.posterUrl} title={movie.title} year={movie.year} />

        <div className="poster-top-row">
          <span className={badgeClass}>{badgeText}</span>
          <button
            type="button"
            className="card-bookmark"
            aria-label={saved ? `Remove ${movie.title} from watchlist` : `Save ${movie.title} to watchlist`}
            aria-pressed={saved}
            title={saved ? 'Remove from watchlist' : 'Save to watchlist'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSave(movie);
            }}
          >
            <Bookmark size={15} fill={saved ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="poster-overlay">
          <div />
          <span className="card-play-cta">
            <Play size={14} fill="currentColor" />
            {ctaLabel}
          </span>
        </div>

        {pct > 0 ? (
          <div className="card-progress-bar" aria-label={`${pct}% watched`}>
            <span style={{ width: `${pct}%` }} />
          </div>
        ) : null}
      </div>

      <div className="card-meta">
        <div className="card-title-row">
          <button
            type="button"
            className="card-title"
            title={movie.title}
            onClick={() => onSelect(movie)}
          >
            {movie.title}
          </button>
          {movie.year ? <span className="card-year tabular">{movie.year}</span> : null}
        </div>

        <div className="card-sub-row">
          <span className="card-sub-text" title={movie.genres[0] || movie.director}>
            {movie.genres[0] || movie.director}
          </span>
          {movie.rating ? (
            <span className="card-rating tabular" title={isTmdb ? 'TMDB rating' : 'Audience rating'}>
              <Star size={12} fill="currentColor" />
              {movie.rating.toFixed(1)}
            </span>
          ) : movie.runtimeMinutes ? (
            <span className="tabular">{movie.runtimeMinutes}m</span>
          ) : null}
        </div>
      </div>
    </article>
  );
}
