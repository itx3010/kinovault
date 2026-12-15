import type { MovieSummary } from './types';

export function isExcludedFromTop10(movie: MovieSummary): boolean {
  if (!movie || movie.source !== 'tmdb') return true;
  if (movie.playbackType && movie.playbackType !== 'embed') return true;
  if (!/^\d+$/.test(String(movie.id || '').trim())) return true;
  if (movie.posterUrl && !String(movie.posterUrl).startsWith('https://image.tmdb.org/')) return true;
  if (movie.backdropUrl && !String(movie.backdropUrl).startsWith('https://image.tmdb.org/')) return true;
  if (movie.externalUrl && !String(movie.externalUrl).startsWith('https://www.themoviedb.org/')) return true;
  return false;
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
