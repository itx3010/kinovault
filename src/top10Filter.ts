import type { MovieSummary } from './types';

export function isValidTmdbMovie(movie: MovieSummary): boolean {
  if (!movie || movie.source !== 'tmdb') return false;
  if (movie.playbackType && movie.playbackType !== 'embed') return false;
  if (!/^\d+$/.test(String(movie.id || '').trim())) return false;
  if (movie.posterUrl && !String(movie.posterUrl).startsWith('https://image.tmdb.org/')) return false;
  if (movie.backdropUrl && !String(movie.backdropUrl).startsWith('https://image.tmdb.org/')) return false;
  if (movie.externalUrl && !String(movie.externalUrl).startsWith('https://www.themoviedb.org/')) return false;
  return true;
}

export function isExcludedFromTop10(movie: MovieSummary): boolean {
  if (!isValidTmdbMovie(movie)) return true;
  if (!movie.posterUrl) return true;
  const cleanTitle = String(movie.title || '').trim();
  if (!cleanTitle || cleanTitle === 'Untitled') return true;
  const hasReleaseDate = Boolean(
    (movie.releaseDate && /^\d{4}-\d{2}-\d{2}/.test(String(movie.releaseDate))) ||
      (typeof movie.year === 'number' && Number.isFinite(movie.year) && movie.year > 1880)
  );
  if (!hasReleaseDate) return true;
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
