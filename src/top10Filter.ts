import type { MovieSummary } from './types';

const EXCLUDED_TOP10_PATTERN =
  /internet\s*archive|archive\.org|free[-_\s]*movies?|public[-_\s]*domain/i;

export function isExcludedFromTop10(movie: MovieSummary): boolean {
  if (!movie || movie.source !== 'tmdb') return true;
  if (movie.playbackType === 'full_movie') return true;
  if (!/^\d+$/.test(String(movie.id || '').trim())) return true;

  const fields = [
    movie.id,
    movie.source,
    movie.director,
    movie.externalUrl || '',
    movie.posterUrl || '',
    movie.backdropUrl || '',
    ...(Array.isArray(movie.genres) ? movie.genres : [])
  ];

  return fields.some((value) => EXCLUDED_TOP10_PATTERN.test(String(value)));
}

export function filterTop10Movies(movies: MovieSummary[], limit = 10): MovieSummary[] {
  if (!Array.isArray(movies)) return [];
  const filtered: MovieSummary[] = [];
  const seen = new Set<string>();

  for (const movie of movies) {
    if (isExcludedFromTop10(movie)) continue;
    const key = `${movie.mediaType || 'movie'}:${movie.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    filtered.push(movie);
    if (filtered.length >= limit) break;
  }

  return filtered;
}
