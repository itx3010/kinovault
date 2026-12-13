import type { MovieSummary, WatchProgress } from './types';

const THEME_KEY = 'kinovault:theme';
const WATCHLIST_KEY = 'kinovault:watchlist';
const PROGRESS_KEY = 'kinovault:progress';

export function movieKey(movie: Pick<MovieSummary, 'source' | 'id' | 'mediaType'>): string {
  return `${movie.source}:${movie.mediaType || 'movie'}:${movie.id}`;
}

export function loadTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    return 'dark';
  }
  return 'dark';
}

export function saveTheme(theme: 'dark' | 'light'): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    return;
  }
}

export function loadWatchlist(): MovieSummary[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWatchlist(items: MovieSummary[]): void {
  try {
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify(items));
  } catch {
    return;
  }
}

export function loadProgressMap(): Record<string, WatchProgress> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveProgressEntry(movie: MovieSummary, currentTime: number, duration: number): Record<string, WatchProgress> {
  const map = loadProgressMap();
  const key = movieKey(movie);
  if (duration > 30 && currentTime / duration > 0.96) {
    delete map[key];
  } else if (currentTime >= 5 && duration > 20) {
    map[key] = {
      movie,
      currentTime: Math.floor(currentTime),
      duration: Math.floor(duration),
      updatedAt: Date.now()
    };
  }
  const sortedEntries = Object.entries(map)
    .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
    .slice(0, 12);
  const trimmed = Object.fromEntries(sortedEntries);
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(trimmed));
  } catch {
    return trimmed;
  }
  return trimmed;
}

export function removeProgressEntry(key: string): Record<string, WatchProgress> {
  const map = loadProgressMap();
  delete map[key];
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch {
    return map;
  }
  return map;
}
