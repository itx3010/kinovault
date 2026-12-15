import { Check, Play, Plus, Star } from 'lucide-react';
import type { MovieSummary, WatchProgress } from '../types';
import { PosterImage } from './PosterImage';

interface MovieCardProps {
  movie: MovieSummary;
  saved: boolean;
  progress?: WatchProgress;
  rank?: number;
  onSelect: (movie: MovieSummary) => void;
  onToggleSave: (movie: MovieSummary) => void;
}

export function MovieCard({ movie, saved, progress, rank, onSelect, onToggleSave }: MovieCardProps) {
  const pct =
    progress && progress.duration > 0
      ? Math.min(100, Math.max(4, Math.round((progress.currentTime / progress.duration) * 100)))
      : 0;

  const isTv = movie.mediaType === 'tv';

  if (rank !== undefined) {
    return (
      <article className="nf-top10-card">
        <svg className="nf-rank-svg" viewBox="0 0 110 150" aria-hidden="true">
          <text
            x={rank >= 10 ? '48' : '60'}
            y="134"
            textAnchor="middle"
            className={`nf-rank-text${rank >= 10 ? ' double' : ''}`}
          >
            {rank}
          </text>
        </svg>
        <div
          className="nf-top10-poster"
          role="button"
          tabIndex={0}
          aria-label={`Play #${rank}: ${movie.title}`}
          onClick={() => onSelect(movie)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onSelect(movie);
            }
          }}
        >
          <PosterImage src={movie.posterUrl} title={movie.title} year={movie.year} />
          <div className="nf-tile-scrim" />
          <div className="nf-tile-hover">
            <div className="nf-tile-actions">
              <button
                type="button"
                className="nf-circle-btn play"
                aria-label={`Play ${movie.title}`}
                title="Play"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(movie);
                }}
              >
                <Play size={14} fill="currentColor" />
              </button>
              <button
                type="button"
                className="nf-circle-btn"
                aria-label={saved ? `Remove ${movie.title} from My List` : `Add ${movie.title} to My List`}
                aria-pressed={saved}
                title={saved ? 'Remove from My List' : 'Add to My List'}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleSave(movie);
                }}
              >
                {saved ? <Check size={14} /> : <Plus size={14} />}
              </button>
            </div>
            <div className="nf-tile-title" title={movie.title}>
              {movie.title}
            </div>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="nf-tile">
      <div
        className="nf-tile-media"
        role="button"
        tabIndex={0}
        aria-label={`${movie.title}${movie.year ? ` (${movie.year})` : ''}${movie.rating ? `, rated ${movie.rating.toFixed(1)}` : ''}`}
        onClick={() => onSelect(movie)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(movie);
          }
        }}
      >
        <PosterImage
          src={movie.posterUrl || movie.backdropUrl}
          title={movie.title}
          year={movie.year}
          className="nf-tile-img"
        />

        <div className="nf-tile-top-bar" aria-hidden="true">
          <span className="nf-type-pill">{isTv ? 'TV' : 'HD'}</span>
          {movie.rating ? (
            <span className="nf-rating-pill tabular">
              <Star size={10} fill="currentColor" />
              {movie.rating.toFixed(1)}
            </span>
          ) : null}
        </div>

        <div className="nf-tile-scrim" />

        <div className="nf-tile-base">
          <div className="nf-tile-title" title={movie.title}>
            {movie.title}
          </div>
          <div className="nf-tile-meta tabular">
            {movie.year ? <span>{movie.year}</span> : null}
            {movie.genres[0] ? <span className="nf-tile-genre">{movie.genres[0]}</span> : null}
          </div>
        </div>

        <div className="nf-tile-hover">
          <div className="nf-tile-actions">
            <button
              type="button"
              className="nf-circle-btn play"
              aria-label={`Play ${movie.title}`}
              title="Play"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(movie);
              }}
            >
              <Play size={14} fill="currentColor" />
            </button>
            <button
              type="button"
              className="nf-circle-btn"
              aria-label={saved ? `Remove ${movie.title} from My List` : `Add ${movie.title} to My List`}
              aria-pressed={saved}
              title={saved ? 'In My List' : 'Add to My List'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleSave(movie);
              }}
            >
              {saved ? <Check size={14} /> : <Plus size={14} />}
            </button>
          </div>

          <div className="nf-tile-title" title={movie.title}>
            {movie.title}
          </div>

          <div className="nf-tile-meta tabular">
            {movie.rating ? (
              <span className="nf-match">
                <Star size={11} fill="currentColor" />
                {movie.rating.toFixed(1)}
              </span>
            ) : null}
            {movie.year ? <span>{movie.year}</span> : null}
            <span className="nf-type-tag">{isTv ? 'Series' : 'Film'}</span>
          </div>

          {movie.genres.length > 0 ? (
            <div className="nf-tile-genres" title={movie.genres.slice(0, 2).join(' · ')}>
              {movie.genres.slice(0, 2).join(' · ')}
            </div>
          ) : null}
        </div>

        {pct > 0 ? (
          <div className="nf-progress-bar" aria-label={`${pct}% watched`}>
            <span style={{ width: `${pct}%` }} />
          </div>
        ) : null}
      </div>
    </article>
  );
}
