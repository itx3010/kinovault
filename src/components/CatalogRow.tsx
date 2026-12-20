import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { movieKey } from '../storage';
import { filterTop10Movies } from '../top10Filter';
import type { MovieSummary, WatchProgress } from '../types';
import { MovieCard } from './MovieCard';
import { useHorizontalDragScroll, useInViewReveal } from './useInteractiveRow';

interface CatalogRowProps {
  title: string;
  movies: MovieSummary[];
  savedKeys: Set<string>;
  progressMap: Record<string, WatchProgress>;
  variant?: 'landscape' | 'top10';
  onSelect: (movie: MovieSummary) => void;
  onMoreInfo?: (movie: MovieSummary) => void;
  onToggleSave: (movie: MovieSummary) => void;
}

export function CatalogRow({
  title,
  movies,
  savedKeys,
  progressMap,
  variant = 'landscape',
  onSelect,
  onMoreInfo,
  onToggleSave
}: CatalogRowProps) {
  const rowRef = useRef<HTMLElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(true);
  const revealed = useInViewReveal(rowRef);
  const { dragging, isScrollable, scrollProgress, syncMetrics, dragHandlers } =
    useHorizontalDragScroll(scrollerRef);

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 12);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 12);
    syncMetrics();
  }, [syncMetrics]);

  useEffect(() => {
    updateScrollState();
    const el = scrollerRef.current;
    if (typeof ResizeObserver !== 'undefined' && el) {
      const ro = new ResizeObserver(updateScrollState);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [movies.length, updateScrollState]);

  const scrollByPage = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const distance = Math.max(280, Math.round(el.clientWidth * 0.84));
    el.scrollBy({ left: direction * distance, behavior: 'smooth' });
  };

  const displayMovies = variant === 'top10' ? filterTop10Movies(movies, 10) : movies;

  if (displayMovies.length === 0) return null;

  return (
    <section
      ref={rowRef}
      className={`nf-row nf-reveal-row${revealed ? ' is-revealed' : ''}`}
      aria-label={title}
    >
      <div className="nf-row-header">
        <h2 className="nf-row-title">{title}</h2>
        {isScrollable ? (
          <div className="nf-row-meter" aria-hidden="true">
            <span
              className="nf-row-meter-thumb"
              style={{ transform: `translateX(${Math.round(scrollProgress * 220)}%)` }}
            />
          </div>
        ) : null}
      </div>

      <div className="nf-row-rail">
        {canPrev ? (
          <button
            type="button"
            className="nf-paddle prev"
            aria-label={`Scroll ${title} left`}
            title="Scroll left"
            onClick={() => scrollByPage(-1)}
          >
            <ChevronLeft size={26} />
          </button>
        ) : null}

        <div
          ref={scrollerRef}
          className={`nf-row-track${variant === 'top10' ? ' top10' : ''}${dragging ? ' is-dragging' : ''}`}
          onScroll={updateScrollState}
          {...dragHandlers}
        >
          {displayMovies.map((movie, idx) => {
            const key = movieKey(movie);
            return (
              <MovieCard
                key={key}
                movie={movie}
                saved={savedKeys.has(key)}
                progress={progressMap[key]}
                rank={variant === 'top10' ? idx + 1 : undefined}
                onSelect={onSelect}
                onMoreInfo={onMoreInfo}
                onToggleSave={onToggleSave}
              />
            );
          })}
        </div>

        {canNext ? (
          <button
            type="button"
            className="nf-paddle next"
            aria-label={`Scroll ${title} right`}
            title="Scroll right"
            onClick={() => scrollByPage(1)}
          >
            <ChevronRight size={26} />
          </button>
        ) : null}
      </div>
    </section>
  );
}
