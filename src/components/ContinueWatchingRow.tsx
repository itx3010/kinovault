import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import { formatTimeLeft } from '../captions';
import { movieKey } from '../storage';
import type { MovieSummary, WatchProgress } from '../types';
import { PosterImage } from './PosterImage';

interface ContinueWatchingRowProps {
  progressMap: Record<string, WatchProgress>;
  onResume: (movie: MovieSummary) => void;
  onRemove: (key: string) => void;
}

const FINISHED_RATIO = 0.95;

function subtitleFor(progress: WatchProgress): string {
  const { movie } = progress;
  if (movie.mediaType === 'tv') {
    return `S${progress.season || 1}:E${progress.episode || 1}`;
  }
  return [movie.year, movie.genres[0]].filter(Boolean).join(' · ');
}

export function ContinueWatchingRow({ progressMap, onResume, onRemove }: ContinueWatchingRowProps) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(true);

  const entries = useMemo(
    () =>
      Object.entries(progressMap)
        .filter(([, p]) => p.duration <= 0 || p.currentTime / p.duration <= FINISHED_RATIO)
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt),
    [progressMap]
  );

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanPrev(el.scrollLeft > 12);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 12);
  }, []);

  useEffect(() => {
    updateScrollState();
    window.addEventListener('resize', updateScrollState);
    return () => window.removeEventListener('resize', updateScrollState);
  }, [entries.length, updateScrollState]);

  const scrollByPage = (direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(280, Math.round(el.clientWidth * 0.84)), behavior: 'smooth' });
  };

  if (entries.length === 0) return null;

  return (
    <section className="nf-row" aria-label="Continue Watching">
      <div className="nf-row-header">
        <h2 className="nf-row-title">Continue Watching</h2>
      </div>
      <div className="nf-row-rail">
        {canPrev ? (
          <button
            type="button"
            className="nf-paddle prev"
            aria-label="Scroll Continue Watching left"
            title="Scroll left"
            onClick={() => scrollByPage(-1)}
          >
            <ChevronLeft size={26} />
          </button>
        ) : null}

        <div ref={scrollerRef} className="nf-row-track cw-track" onScroll={updateScrollState}>
          {entries.map(([key, progress]) => {
            const { movie } = progress;
            const hasTimedProgress = progress.duration > 0 && progress.currentTime > 0;
            const ratio = hasTimedProgress ? Math.min(1, progress.currentTime / progress.duration) : 0.06;
            const rightLabel = hasTimedProgress
              ? formatTimeLeft(progress.duration - progress.currentTime)
              : 'Resume';
            return (
              <div key={key || movieKey(movie)} className="nf-tile cw-tile">
                <div
                  className="nf-tile-media cw-media"
                  role="button"
                  tabIndex={0}
                  aria-label={`Resume ${movie.title}`}
                  onClick={() => onResume(movie)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onResume(movie);
                    }
                  }}
                >
                  <PosterImage
                    src={movie.backdropUrl || movie.posterUrl}
                    title={movie.title}
                    year={movie.year}
                    className="nf-tile-img"
                  />
                  <div className="cw-play" aria-hidden="true">
                    <Play size={22} fill="currentColor" />
                  </div>
                  <button
                    type="button"
                    className="cw-remove"
                    aria-label={`Remove ${movie.title} from Continue Watching`}
                    title="Remove from row"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemove(key);
                    }}
                  >
                    <X size={16} />
                  </button>
                  <div className="cw-progress" aria-hidden="true">
                    <span style={{ width: `${ratio * 100}%` }} />
                  </div>
                </div>
                <div className="cw-meta">
                  <div className="cw-title" title={movie.title}>
                    {movie.title}
                  </div>
                  <div className="cw-sub tabular">
                    <span>{subtitleFor(progress)}</span>
                    <span>{rightLabel}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {canNext ? (
          <button
            type="button"
            className="nf-paddle next"
            aria-label="Scroll Continue Watching right"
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
