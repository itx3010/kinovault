import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Info,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Star
} from 'lucide-react';
import { fetchTmdbTop10 } from '../api';
import {
  loadTop10Range,
  movieKey,
  saveTop10Range,
  syncTop10RankChanges
} from '../storage';
import type { RankChange } from '../storage';
import { filterTop10Movies } from '../top10Filter';
import type { MediaType, MovieSummary, Top10Range, WatchProgress } from '../types';
import { PosterImage } from './PosterImage';
import { applyCardTilt, resetCardTilt, useHorizontalDragScroll, useInViewReveal } from './useInteractiveRow';

interface Top10RowProps {
  type: MediaType;
  id?: string;
  savedKeys: Set<string>;
  progressMap: Record<string, WatchProgress>;
  reloadSignal?: number;
  onSelect: (movie: MovieSummary) => void;
  onMoreInfo?: (movie: MovieSummary) => void;
  onToggleSave: (movie: MovieSummary) => void;
}

const NEW_RELEASE_WINDOW_DAYS = 30;
const MIN_TOP10_ITEMS = 3;

function isReleasedRecently(releaseDate?: string | null): boolean {
  if (!releaseDate || !/^\d{4}-\d{2}-\d{2}/.test(releaseDate)) return false;
  const releasedMs = Date.parse(`${releaseDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(releasedMs)) return false;
  const diffDays = (Date.now() - releasedMs) / (1000 * 60 * 60 * 24);
  return diffDays >= -1 && diffDays <= NEW_RELEASE_WINDOW_DAYS;
}

interface Top10CardProps {
  movie: MovieSummary;
  rank: number;
  type: MediaType;
  saved: boolean;
  progress?: WatchProgress;
  rankChange?: RankChange;
  onSelect: (movie: MovieSummary) => void;
  onMoreInfo?: (movie: MovieSummary) => void;
  onToggleSave: (movie: MovieSummary) => void;
}

const Top10Card = memo(function Top10Card({
  movie,
  rank,
  type,
  saved,
  progress,
  rankChange,
  onSelect,
  onMoreInfo,
  onToggleSave
}: Top10CardProps) {
  const isTopThree = rank <= 3;
  const isTen = rank >= 10;
  const isNewRelease = isReleasedRecently(movie.releaseDate);
  const showNewEpisodes = type === 'tv' && Boolean(movie.newEpisodes) && !isNewRelease;
  const pct =
    progress && progress.duration > 0
      ? Math.min(100, Math.max(4, Math.round((progress.currentTime / progress.duration) * 100)))
      : 0;

  return (
    <li className={`nf-top10-card${isTen ? ' is-ten' : ''}`}>
      <svg
        className={`nf-rank-svg${isTen ? ' is-ten' : ''}`}
        viewBox={isTen ? '0 0 156 150' : '0 0 108 150'}
        aria-hidden="true"
      >
        <text
          x={isTen ? '72' : '58'}
          y="134"
          textAnchor="middle"
          className={`nf-rank-text${isTopThree ? ' top-three' : ''}${isTen ? ' double' : ''}`}
        >
          {rank}
        </text>
      </svg>

      <div
        className="nf-top10-poster nf-tilt-card"
        role="button"
        tabIndex={0}
        aria-label={`Number ${rank}: ${movie.title}`}
        onClick={() => onSelect(movie)}
        onPointerMove={(e) => applyCardTilt(e)}
        onPointerLeave={resetCardTilt}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelect(movie);
          }
        }}
      >
        <PosterImage src={movie.posterUrl} title={movie.title} year={movie.year} />
        <div className="nf-tile-sheen" aria-hidden="true" />

        <div className="top10-badges-top">
          {isNewRelease ? (
            <span className="top10-badge new">NEW</span>
          ) : showNewEpisodes ? (
            <span className="top10-badge episodes">NEW EPISODES</span>
          ) : (
            <span />
          )}

          {movie.rating ? (
            <span className="top10-rating-chip tabular" aria-label={`Rated ${movie.rating.toFixed(1)}`}>
              <Star size={10} fill="currentColor" />
              {movie.rating.toFixed(1)}
            </span>
          ) : null}
        </div>

        {rankChange && rankChange.kind !== 'same' ? (
          <div
            className={`top10-rank-delta ${rankChange.kind} tabular`}
            title={
              rankChange.kind === 'up'
                ? `Up ${rankChange.delta} since previous snapshot`
                : rankChange.kind === 'down'
                  ? `Down ${rankChange.delta} since previous snapshot`
                  : 'New entry in Top 10'
            }
          >
            {rankChange.kind === 'up' ? (
              <>
                <ArrowUp size={10} strokeWidth={2.6} />
                <span>{rankChange.delta}</span>
              </>
            ) : rankChange.kind === 'down' ? (
              <>
                <ArrowDown size={10} strokeWidth={2.6} />
                <span>{rankChange.delta}</span>
              </>
            ) : (
              <>
                <Sparkles size={10} />
                <span>NEW</span>
              </>
            )}
          </div>
        ) : null}

        <div className="nf-tile-scrim" />

        <div className="nf-tile-hover top10-hover">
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
              className={`nf-circle-btn${saved ? ' saved' : ''}`}
              aria-label={saved ? `Remove ${movie.title} from My List` : `Add ${movie.title} to My List`}
              aria-pressed={saved}
              title={saved ? 'In My List' : '+ My List'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleSave(movie);
              }}
            >
              {saved ? <Check size={14} /> : <Plus size={14} />}
            </button>
            {onMoreInfo ? (
              <button
                type="button"
                className="nf-circle-btn info"
                aria-label={`More info about ${movie.title}`}
                title="Details & cast"
                onClick={(e) => {
                  e.stopPropagation();
                  onMoreInfo(movie);
                }}
              >
                <Info size={14} />
              </button>
            ) : null}
          </div>

          <div className="nf-tile-title" title={movie.title}>
            {movie.title}
          </div>

          <div className="nf-tile-meta tabular">
            {movie.year ? <span>{movie.year}</span> : null}
            {movie.rating ? (
              <span className="nf-match">
                <Star size={11} fill="currentColor" />
                {movie.rating.toFixed(1)}
              </span>
            ) : null}
          </div>

          {movie.genres.length > 0 ? (
            <div className="top10-hover-genres" title={movie.genres.slice(0, 2).join(' · ')}>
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
    </li>
  );
});

export function Top10Row({
  type,
  id,
  savedKeys,
  progressMap,
  reloadSignal = 0,
  onSelect,
  onMoreInfo,
  onToggleSave
}: Top10RowProps) {
  const [range, setRange] = useState<Top10Range>(() => loadTop10Range(type));
  const [movies, setMovies] = useState<MovieSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const rowRef = useRef<HTMLElement | null>(null);
  const scrollerRef = useRef<HTMLOListElement | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(true);
  const revealed = useInViewReveal(rowRef);
  const { dragging, isScrollable, scrollProgress, syncMetrics, dragHandlers } =
    useHorizontalDragScroll(scrollerRef);

  const heading = type === 'tv' ? 'Top 10 TV Shows' : 'Top 10 Movies';

  useEffect(() => {
    setRange(loadTop10Range(type));
  }, [type]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetchTmdbTop10(type, range, controller.signal, {
      forceRefresh: retryCount > 0 || reloadSignal > 0
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        const clean = filterTop10Movies(res.movies, 10);
        setMovies(clean);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setMovies([]);
        setError(err instanceof Error ? err.message : `Unable to load ${heading}.`);
        setLoading(false);
      });

    return () => controller.abort();
  }, [type, range, retryCount, reloadSignal, heading]);

  const rankChanges = useMemo(() => {
    if (movies.length < MIN_TOP10_ITEMS) return {} as Record<string, RankChange>;
    return syncTop10RankChanges(type, range, movies);
  }, [type, range, movies]);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 12);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 12);
    syncMetrics();
  }, [syncMetrics]);

  useEffect(() => {
    updateScrollState();
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [movies.length, loading, updateScrollState]);

  const scrollByPage = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(280, Math.round(el.clientWidth * 0.84));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const handleRangeChange = (nextRange: Top10Range) => {
    if (nextRange === range) return;
    saveTop10Range(type, nextRange);
    setRange(nextRange);
    setRetryCount(0);
    if (scrollerRef.current) {
      scrollerRef.current.scrollTo({ left: 0, behavior: 'auto' });
    }
  };

  if (!loading && !error && movies.length < MIN_TOP10_ITEMS) {
    return null;
  }

  return (
    <section
      ref={rowRef}
      id={id}
      className={`nf-row top10-section nf-reveal-row${revealed ? ' is-revealed' : ''}`}
      aria-label={heading}
    >
      <div className="top10-header">
        <h2 className="nf-row-title">{heading}</h2>
        <div className="top10-header-controls">
          {!loading && !error && isScrollable ? (
            <div className="nf-row-meter" aria-hidden="true">
              <span
                className="nf-row-meter-thumb"
                style={{ transform: `translateX(${Math.round(scrollProgress * 220)}%)` }}
              />
            </div>
          ) : null}
          <div className="top10-range-toggle" role="group" aria-label={`${heading} time window`}>
            <button
              type="button"
              className={`top10-range-btn${range === 'day' ? ' active' : ''}`}
              aria-pressed={range === 'day'}
              onClick={() => handleRangeChange('day')}
            >
              Today
            </button>
            <button
              type="button"
              className={`top10-range-btn${range === 'week' ? ' active' : ''}`}
              aria-pressed={range === 'week'}
              onClick={() => handleRangeChange('week')}
            >
              This Week
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="nf-row-track top10" aria-busy="true" aria-label={`Loading ${heading}`}>
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="top10-skeleton-card">
              <div className="top10-skeleton-rank" />
              <div className="top10-skeleton-poster" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="top10-error-bar" role="alert">
          <div className="top10-error-copy">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
          <button
            type="button"
            className="nf-ghost-btn top10-retry-btn"
            onClick={() => setRetryCount((c) => c + 1)}
          >
            <RefreshCw size={14} />
            Retry
          </button>
        </div>
      ) : (
        <div className="nf-row-rail">
          {canPrev ? (
            <button
              type="button"
              className="nf-paddle prev"
              aria-label={`Scroll ${heading} left`}
              onClick={() => scrollByPage(-1)}
            >
              <ChevronLeft size={28} />
            </button>
          ) : null}

          <ol
            ref={scrollerRef}
            className={`nf-row-track top10${dragging ? ' is-dragging' : ''}`}
            aria-label={`${heading} (${range === 'day' ? 'Today' : 'This Week'})`}
            onScroll={updateScrollState}
            {...dragHandlers}
          >
            {movies.map((movie, idx) => {
              const key = movieKey(movie);
              return (
                <Top10Card
                  key={key}
                  movie={movie}
                  rank={idx + 1}
                  type={type}
                  saved={savedKeys.has(key)}
                  progress={progressMap[key]}
                  rankChange={rankChanges[String(movie.id)]}
                  onSelect={onSelect}
                  onMoreInfo={onMoreInfo}
                  onToggleSave={onToggleSave}
                />
              );
            })}
          </ol>

          {canNext ? (
            <button
              type="button"
              className="nf-paddle next"
              aria-label={`Scroll ${heading} right`}
              onClick={() => scrollByPage(1)}
            >
              <ChevronRight size={28} />
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
