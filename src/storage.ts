import type { MediaType, MovieSummary, Top10Range, WatchProgress } from './types';

const THEME_KEY = 'kinovault:theme';
const WATCHLIST_KEY = 'kinovault:watchlist';
const PROGRESS_KEY = 'kinovault:progress';
const POPUP_SHIELD_KEY = 'kinovault:popup_shield';
const SKIPS_KEY = 'kinovault:skips';
const MIGRATION_V1_KEY = 'kinovault:storage_migration_v1';
const TOP10_RANGE_KEY = 'kinovault:top10_range';
const TOP10_PREV_KEY = 'kinovault:top10_prev';

export type RankChange =
  | { kind: 'up'; delta: number }
  | { kind: 'down'; delta: number }
  | { kind: 'new' }
  | { kind: 'same' };

interface Top10SnapshotBucket {
  date: string;
  ranks: Record<string, number>;
  prevRanks: Record<string, number> | null;
}

type Top10SnapshotStore = Record<string, Top10SnapshotBucket>;

const VALID_SOURCES = new Set<string>(['tmdb', 'apple', 'imdb']);
const VALID_PLAYBACK_TYPES = new Set<string>(['embed', 'trailer', 'external']);
const VALID_KEY_PREFIXES = ['tmdb:', 'apple:', 'imdb:'];

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function hasValidKeyPrefix(key: string): boolean {
  return VALID_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

function isTrustedMediaUrl(source: string, url: unknown, kind: 'image' | 'external'): boolean {
  if (url === null || url === undefined || url === '') return true;
  if (typeof url !== 'string') return false;
  if (source === 'tmdb') {
    return kind === 'image'
      ? url.startsWith('https://image.tmdb.org/')
      : url.startsWith('https://www.themoviedb.org/');
  }
  if (source === 'apple') {
    return /^https:\/\/([a-z0-9-]+\.)?(apple\.com|mzstatic\.com)\//i.test(url);
  }
  if (source === 'imdb') {
    return /^https:\/\/([a-z0-9-]+\.)?(imdb\.com|media-amazon\.com)\//i.test(url);
  }
  return false;
}

export function isValidStoredMovie(value: unknown): value is MovieSummary {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== 'string' || !item.id.trim()) return false;
  if (typeof item.source !== 'string' || !VALID_SOURCES.has(item.source)) return false;
  if (typeof item.title !== 'string' || !item.title.trim()) return false;
  if (
    item.playbackType !== undefined &&
    (typeof item.playbackType !== 'string' || !VALID_PLAYBACK_TYPES.has(item.playbackType))
  ) {
    return false;
  }
  if (item.source === 'tmdb' && !/^\d+$/.test(item.id.trim())) return false;
  if (!isTrustedMediaUrl(item.source, item.posterUrl, 'image')) return false;
  if (!isTrustedMediaUrl(item.source, item.backdropUrl, 'image')) return false;
  if (!isTrustedMediaUrl(item.source, item.externalUrl, 'external')) return false;
  return true;
}

export function runLegacyStorageMigration(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    if (storage.getItem(MIGRATION_V1_KEY) === 'done') return false;

    const rawWatchlist = storage.getItem(WATCHLIST_KEY);
    if (rawWatchlist) {
      try {
        const parsed = JSON.parse(rawWatchlist);
        if (Array.isArray(parsed)) {
          const cleaned = parsed.filter(isValidStoredMovie);
          if (cleaned.length !== parsed.length) {
            storage.setItem(WATCHLIST_KEY, JSON.stringify(cleaned));
          }
        } else {
          storage.setItem(WATCHLIST_KEY, '[]');
        }
      } catch {
        storage.setItem(WATCHLIST_KEY, '[]');
      }
    }

    const rawProgress = storage.getItem(PROGRESS_KEY);
    if (rawProgress) {
      try {
        const parsed = JSON.parse(rawProgress);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const entries = Object.entries(parsed as Record<string, unknown>);
          const cleaned: Record<string, WatchProgress> = {};
          let changed = false;
          for (const [key, val] of entries) {
            if (
              hasValidKeyPrefix(key) &&
              val &&
              typeof val === 'object' &&
              isValidStoredMovie((val as WatchProgress).movie)
            ) {
              cleaned[key] = val as WatchProgress;
            } else {
              changed = true;
            }
          }
          if (changed) {
            storage.setItem(PROGRESS_KEY, JSON.stringify(cleaned));
          }
        } else {
          storage.setItem(PROGRESS_KEY, '{}');
        }
      } catch {
        storage.setItem(PROGRESS_KEY, '{}');
      }
    }

    const rawSkips = storage.getItem(SKIPS_KEY);
    if (rawSkips) {
      try {
        const parsed = JSON.parse(rawSkips);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const entries = Object.entries(parsed as Record<string, unknown>);
          const cleaned: Record<string, unknown> = {};
          let changed = false;
          for (const [key, val] of entries) {
            if (hasValidKeyPrefix(key)) {
              cleaned[key] = val;
            } else {
              changed = true;
            }
          }
          if (changed) {
            storage.setItem(SKIPS_KEY, JSON.stringify(cleaned));
          }
        } else {
          storage.setItem(SKIPS_KEY, '{}');
        }
      } catch {
        storage.setItem(SKIPS_KEY, '{}');
      }
    }

    storage.setItem(MIGRATION_V1_KEY, 'done');
    return true;
  } catch {
    return false;
  }
}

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

export function loadPopupShield(): boolean {
  try {
    const saved = localStorage.getItem(POPUP_SHIELD_KEY);
    if (saved === 'false') return false;
  } catch {
    return true;
  }
  return true;
}

export function savePopupShield(enabled: boolean): void {
  try {
    localStorage.setItem(POPUP_SHIELD_KEY, enabled ? 'true' : 'false');
  } catch {
    return;
  }
}

export function loadWatchlist(): MovieSummary[] {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidStoredMovie) : [];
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
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, WatchProgress> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (hasValidKeyPrefix(key) && val && typeof val === 'object' && isValidStoredMovie((val as WatchProgress).movie)) {
        out[key] = val as WatchProgress;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveProgressEntry(
  movie: MovieSummary,
  currentTime: number,
  duration: number
): Record<string, WatchProgress> {
  const map = loadProgressMap();
  const key = movieKey(movie);
  if (duration > 30 && currentTime / duration > 0.95) {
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

export function recordWatchOpen(
  movie: MovieSummary,
  options?: { season?: number; episode?: number }
): Record<string, WatchProgress> {
  const map = loadProgressMap();
  const key = movieKey(movie);
  const existing = map[key];
  const fallbackDuration = movie.runtimeMinutes && movie.runtimeMinutes > 0 ? movie.runtimeMinutes * 60 : 0;
  const sameEpisode =
    movie.mediaType !== 'tv' ||
    ((existing?.season || 1) === (options?.season || 1) && (existing?.episode || 1) === (options?.episode || 1));

  map[key] = {
    movie,
    currentTime: sameEpisode && existing ? existing.currentTime : 0,
    duration: sameEpisode && existing && existing.duration > 0 ? existing.duration : fallbackDuration,
    updatedAt: Date.now(),
    ...(movie.mediaType === 'tv'
      ? { season: options?.season || existing?.season || 1, episode: options?.episode || existing?.episode || 1 }
      : {})
  };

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

export function loadTop10Range(
  type: MediaType,
  storage: StorageLike | null = defaultStorage()
): Top10Range {
  if (!storage) return 'week';
  try {
    const raw = storage.getItem(TOP10_RANGE_KEY);
    if (!raw) return 'week';
    if (raw === 'day' || raw === 'week') return raw;
    const parsed = JSON.parse(raw) as Partial<Record<MediaType, string>>;
    const val = parsed?.[type];
    return val === 'day' ? 'day' : 'week';
  } catch {
    return 'week';
  }
}

export function saveTop10Range(
  type: MediaType,
  range: Top10Range,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    const existingRaw = storage.getItem(TOP10_RANGE_KEY);
    let next: Record<MediaType, Top10Range> = { movie: 'week', tv: 'week' };
    if (existingRaw === 'day' || existingRaw === 'week') {
      next = { movie: existingRaw, tv: existingRaw };
    } else if (existingRaw) {
      const parsed = JSON.parse(existingRaw) as Partial<Record<MediaType, string>>;
      next = {
        movie: parsed?.movie === 'day' ? 'day' : 'week',
        tv: parsed?.tv === 'day' ? 'day' : 'week'
      };
    }
    next[type] = range === 'day' ? 'day' : 'week';
    storage.setItem(TOP10_RANGE_KEY, JSON.stringify(next));
  } catch {
    return;
  }
}

function localDateStamp(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function syncTop10RankChanges(
  type: MediaType,
  range: Top10Range,
  movies: Pick<MovieSummary, 'id'>[],
  options?: { storage?: StorageLike | null; now?: Date }
): Record<string, RankChange> {
  const storage = options && 'storage' in options ? options.storage ?? null : defaultStorage();
  const today = localDateStamp(options?.now);
  const bucketKey = `${type}:${range}`;
  const currentRanks: Record<string, number> = {};
  movies.forEach((m, idx) => {
    currentRanks[String(m.id)] = idx + 1;
  });

  let store: Top10SnapshotStore = {};
  if (storage) {
    try {
      const raw = storage.getItem(TOP10_PREV_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          store = parsed as Top10SnapshotStore;
        }
      }
    } catch {
      store = {};
    }
  }

  let bucket = store[bucketKey];
  if (!bucket || typeof bucket !== 'object' || typeof bucket.date !== 'string') {
    bucket = { date: today, ranks: currentRanks, prevRanks: null };
    store[bucketKey] = bucket;
    if (storage) {
      try {
        storage.setItem(TOP10_PREV_KEY, JSON.stringify(store));
      } catch {
        // Ignore storage quota errors
      }
    }
  } else if (bucket.date !== today) {
    bucket = {
      date: today,
      ranks: currentRanks,
      prevRanks: bucket.ranks && typeof bucket.ranks === 'object' ? bucket.ranks : null
    };
    store[bucketKey] = bucket;
    if (storage) {
      try {
        storage.setItem(TOP10_PREV_KEY, JSON.stringify(store));
      } catch {
        // Ignore storage quota errors
      }
    }
  }

  const prev = bucket.prevRanks;
  const changes: Record<string, RankChange> = {};
  for (const [id, rank] of Object.entries(currentRanks)) {
    if (!prev) {
      changes[id] = { kind: 'same' };
      continue;
    }
    const prevRank = prev[id];
    if (typeof prevRank !== 'number') {
      changes[id] = { kind: 'new' };
    } else if (prevRank > rank) {
      changes[id] = { kind: 'up', delta: prevRank - rank };
    } else if (prevRank < rank) {
      changes[id] = { kind: 'down', delta: rank - prevRank };
    } else {
      changes[id] = { kind: 'same' };
    }
  }
  return changes;
}
