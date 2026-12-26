import type { DownloadItem, LiveChannel, MediaType, MovieSummary, Top10Range, UserProfile, WatchProgress } from './types';

const THEME_KEY = 'kinovault:theme';
const WATCHLIST_KEY = 'kinovault:watchlist';
const MY_LIST_KEY = 'kinovault:my_list';
const PROGRESS_KEY = 'kinovault:progress';
const POPUP_SHIELD_KEY = 'kinovault:popup_shield';
const SKIPS_KEY = 'kinovault:skips';
const MIGRATION_V1_KEY = 'kinovault:storage_migration_v1';
const TOP10_RANGE_KEY = 'kinovault:top10_range';
const TOP10_PREV_KEY = 'kinovault:top10_prev';
const RECENT_SEARCHES_KEY = 'kinovault:recent_searches';
const TITLE_SERVERS_KEY = 'kinovault:title_servers';
const PREFERRED_SERVER_KEY = 'kinovault:preferred_server';
const PROFILES_KEY = 'kinovault:profiles';
const ACTIVE_PROFILE_KEY = 'kinovault:active_profile';
const DOWNLOADS_KEY = 'kinovault:downloads';

const MAX_PROFILES = 5;
const MAX_DOWNLOADS = 60;
const MAX_RECENT_SEARCHES = 8;
const MAX_TITLE_SERVERS = 100;

export const PROFILE_AVATAR_IDS = ['smile', 'cinema', 'star', 'bolt', 'cat', 'ghost', 'crown', 'mask'] as const;
export const PROFILE_COLORS = [
  '#e50914',
  '#2563eb',
  '#16a34a',
  '#d97706',
  '#7c3aed',
  '#0d9488',
  '#e11d48',
  '#475569'
] as const;

const DEFAULT_PROFILES: UserProfile[] = [
  { id: 'main', name: 'Main', avatarId: 'smile', color: '#e50914', isKids: false, createdAt: 1 },
  { id: 'kids', name: 'Kids', avatarId: 'star', color: '#2563eb', isKids: true, createdAt: 2 }
];

function scopedKey(baseKey: string, storage: StorageLike | null): string {
  if (!storage) return baseKey;
  try {
    const activeId = (storage.getItem(ACTIVE_PROFILE_KEY) || '').trim();
    if (!activeId || activeId === 'main') return baseKey;
    const suffix = baseKey.replace(/^kinovault:/, '');
    return `kinovault:p:${activeId}:${suffix}`;
  } catch {
    return baseKey;
  }
}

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

    for (const listKey of [WATCHLIST_KEY, MY_LIST_KEY]) {
      const rawList = storage.getItem(listKey);
      if (rawList) {
        try {
          const parsed = JSON.parse(rawList);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter(isValidStoredMovie);
            if (cleaned.length !== parsed.length) {
              storage.setItem(listKey, JSON.stringify(cleaned));
            }
          } else {
            storage.setItem(listKey, '[]');
          }
        } catch {
          storage.setItem(listKey, '[]');
        }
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

function parseMovieArray(raw: string | null): MovieSummary[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isValidStoredMovie) : [];
  } catch {
    return [];
  }
}

export function loadWatchlist(storage: StorageLike | null = defaultStorage()): MovieSummary[] {
  if (!storage) return [];
  const myListKey = scopedKey(MY_LIST_KEY, storage);
  const watchKey = scopedKey(WATCHLIST_KEY, storage);
  try {
    const primaryRaw = storage.getItem(myListKey);
    const legacyRaw = myListKey === MY_LIST_KEY ? storage.getItem(watchKey) : null;
    const primary = parseMovieArray(primaryRaw);
    const legacy = parseMovieArray(legacyRaw);

    if (primaryRaw !== null && legacyRaw === null) {
      return primary;
    }
    if (primaryRaw === null && legacyRaw !== null) {
      try {
        storage.setItem(myListKey, JSON.stringify(legacy));
      } catch {
        return legacy;
      }
      return legacy;
    }

    const seen = new Set<string>();
    const merged: MovieSummary[] = [];
    for (const item of [...primary, ...legacy]) {
      const key = movieKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  } catch {
    return [];
  }
}

export function saveWatchlist(
  items: MovieSummary[],
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  const myListKey = scopedKey(MY_LIST_KEY, storage);
  try {
    const payload = JSON.stringify(items);
    storage.setItem(myListKey, payload);
    if (myListKey === MY_LIST_KEY) {
      storage.setItem(WATCHLIST_KEY, payload);
    }
  } catch {
    return;
  }
}

export function loadProgressMap(storage: StorageLike | null = defaultStorage()): Record<string, WatchProgress> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(scopedKey(PROGRESS_KEY, storage));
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
  const storage = defaultStorage();
  const map = loadProgressMap(storage);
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
    storage?.setItem(scopedKey(PROGRESS_KEY, storage), JSON.stringify(trimmed));
  } catch {
    return trimmed;
  }
  return trimmed;
}

export function recordWatchOpen(
  movie: MovieSummary,
  options?: { season?: number; episode?: number }
): Record<string, WatchProgress> {
  const storage = defaultStorage();
  const map = loadProgressMap(storage);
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
    storage?.setItem(scopedKey(PROGRESS_KEY, storage), JSON.stringify(trimmed));
  } catch {
    return trimmed;
  }
  return trimmed;
}

export function removeProgressEntry(key: string): Record<string, WatchProgress> {
  const storage = defaultStorage();
  const map = loadProgressMap(storage);
  delete map[key];
  try {
    storage?.setItem(scopedKey(PROGRESS_KEY, storage), JSON.stringify(map));
  } catch {
    return map;
  }
  return map;
}

export function clearWatchHistory(storage: StorageLike | null = defaultStorage()): Record<string, WatchProgress> {
  if (storage) {
    try {
      storage.removeItem(scopedKey(PROGRESS_KEY, storage));
    } catch {
      return {};
    }
  }
  return {};
}

export function loadRecentSearches(storage: StorageLike | null = defaultStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(scopedKey(RECENT_SEARCHES_KEY, storage));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
      .slice(0, MAX_RECENT_SEARCHES);
  } catch {
    return [];
  }
}

export function addRecentSearch(
  query: string,
  storage: StorageLike | null = defaultStorage()
): string[] {
  const clean = String(query || '').trim();
  const current = loadRecentSearches(storage);
  if (!clean) return current;
  const lower = clean.toLowerCase();
  const next = [clean, ...current.filter((item) => item.toLowerCase() !== lower)].slice(0, MAX_RECENT_SEARCHES);
  if (storage) {
    try {
      storage.setItem(scopedKey(RECENT_SEARCHES_KEY, storage), JSON.stringify(next));
    } catch {
      return next;
    }
  }
  return next;
}

export function removeRecentSearch(
  query: string,
  storage: StorageLike | null = defaultStorage()
): string[] {
  const lower = String(query || '').trim().toLowerCase();
  const next = loadRecentSearches(storage).filter((item) => item.toLowerCase() !== lower);
  if (storage) {
    try {
      storage.setItem(scopedKey(RECENT_SEARCHES_KEY, storage), JSON.stringify(next));
    } catch {
      return next;
    }
  }
  return next;
}

export function clearRecentSearches(storage: StorageLike | null = defaultStorage()): string[] {
  if (storage) {
    try {
      storage.removeItem(scopedKey(RECENT_SEARCHES_KEY, storage));
    } catch {
      return [];
    }
  }
  return [];
}

interface TitleServerEntry {
  name: string;
  updatedAt: number;
}

function loadTitleServersMap(storage: StorageLike | null): Record<string, TitleServerEntry> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(TITLE_SERVERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, TitleServerEntry> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        val &&
        typeof val === 'object' &&
        typeof (val as TitleServerEntry).name === 'string' &&
        (val as TitleServerEntry).name.trim()
      ) {
        out[key] = {
          name: (val as TitleServerEntry).name.trim(),
          updatedAt: Number((val as TitleServerEntry).updatedAt) || 0
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function loadSavedServerForTitle(
  titleKey: string,
  storage: StorageLike | null = defaultStorage()
): string | null {
  const map = loadTitleServersMap(storage);
  return map[titleKey]?.name || null;
}

export function saveServerForTitle(
  titleKey: string,
  serverName: string,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage || !titleKey || !serverName.trim()) return;
  try {
    const map = loadTitleServersMap(storage);
    map[titleKey] = { name: serverName.trim(), updatedAt: Date.now() };
    const trimmed = Object.fromEntries(
      Object.entries(map)
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, MAX_TITLE_SERVERS)
    );
    storage.setItem(TITLE_SERVERS_KEY, JSON.stringify(trimmed));
  } catch {
    return;
  }
}

export function loadPreferredServer(storage: StorageLike | null = defaultStorage()): string {
  if (!storage) return '';
  try {
    return (storage.getItem(PREFERRED_SERVER_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function savePreferredServer(
  serverName: string,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    const clean = serverName.trim();
    if (clean) storage.setItem(PREFERRED_SERVER_KEY, clean);
    else storage.removeItem(PREFERRED_SERVER_KEY);
  } catch {
    return;
  }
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

const LIVE_FAVORITES_KEY = 'kinovault:live_favorites';
const LIVE_RECENT_KEY = 'kinovault:live_recent';
const LIVE_PROXY_URL_KEY = 'kinovault:live_proxy_url';
const MAX_RECENT_LIVE_CHANNELS = 12;

export function normalizeLiveProxyUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function loadLiveProxyUrl(storage: StorageLike | null = defaultStorage()): string {
  if (storage) {
    try {
      const saved = normalizeLiveProxyUrl(storage.getItem(LIVE_PROXY_URL_KEY) || '');
      if (saved) return saved;
    } catch {
      undefined;
    }
  }
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? String(import.meta.env.VITE_LIVE_PROXY_URL || '')
      : '';
  return normalizeLiveProxyUrl(envUrl);
}

export function hasSavedLiveProxyOverride(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    return Boolean(normalizeLiveProxyUrl(storage.getItem(LIVE_PROXY_URL_KEY) || ''));
  } catch {
    return false;
  }
}

export function saveLiveProxyUrl(
  rawUrl: string,
  storage: StorageLike | null = defaultStorage()
): string {
  const clean = normalizeLiveProxyUrl(rawUrl);
  if (rawUrl.trim() && !clean) {
    throw new Error('Enter a valid http:// or https:// Cloudflare Worker URL.');
  }
  if (storage) {
    try {
      if (clean) storage.setItem(LIVE_PROXY_URL_KEY, clean);
      else storage.removeItem(LIVE_PROXY_URL_KEY);
    } catch {
      return clean;
    }
  }
  return clean;
}

export function buildLiveProxiedUrl(streamUrl: string, customProxyUrl: string, isStatic: boolean): string | null {
  const cleanProxy = normalizeLiveProxyUrl(customProxyUrl);
  if (cleanProxy) {
    return `${cleanProxy}/?url=${encodeURIComponent(streamUrl)}`;
  }
  if (!isStatic) {
    return `/api/live/proxy?url=${encodeURIComponent(streamUrl)}`;
  }
  return null;
}

export function loadFavoriteLiveChannels(storage: StorageLike | null = defaultStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(scopedKey(LIVE_FAVORITES_KEY, storage));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(
      new Set(
        parsed
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      )
    );
  } catch {
    return [];
  }
}

export function saveFavoriteLiveChannels(
  ids: string[],
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    const clean = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
    storage.setItem(scopedKey(LIVE_FAVORITES_KEY, storage), JSON.stringify(clean));
  } catch {
    return;
  }
}

export function loadRecentLiveChannels(storage: StorageLike | null = defaultStorage()): LiveChannel[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(scopedKey(LIVE_RECENT_KEY, storage));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is LiveChannel =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          Array.isArray(item.streams) &&
          item.streams.length > 0
      )
      .slice(0, MAX_RECENT_LIVE_CHANNELS);
  } catch {
    return [];
  }
}

export function saveRecentLiveChannels(
  channels: LiveChannel[],
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    const seen = new Set<string>();
    const clean: LiveChannel[] = [];
    for (const ch of channels) {
      if (!ch || !ch.id || seen.has(ch.id) || !Array.isArray(ch.streams) || ch.streams.length === 0) continue;
      seen.add(ch.id);
      clean.push(ch);
      if (clean.length >= MAX_RECENT_LIVE_CHANNELS) break;
    }
    storage.setItem(scopedKey(LIVE_RECENT_KEY, storage), JSON.stringify(clean));
  } catch {
    return;
  }
}

export function recordRecentLiveChannel(
  channel: LiveChannel,
  storage: StorageLike | null = defaultStorage()
): LiveChannel[] {
  const existing = loadRecentLiveChannels(storage).filter((item) => item.id !== channel.id);
  const next = [channel, ...existing].slice(0, MAX_RECENT_LIVE_CHANNELS);
  saveRecentLiveChannels(next, storage);
  return next;
}

export function clearRecentLiveChannels(storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(scopedKey(LIVE_RECENT_KEY, storage));
  } catch {
    return;
  }
}

export function loadProfiles(storage: StorageLike | null = defaultStorage()): UserProfile[] {
  if (!storage) return DEFAULT_PROFILES.map((p) => ({ ...p }));
  try {
    const raw = storage.getItem(PROFILES_KEY);
    if (!raw) return DEFAULT_PROFILES.map((p) => ({ ...p }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_PROFILES.map((p) => ({ ...p }));
    const valid = parsed
      .filter(
        (item): item is UserProfile =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          item.id.trim().length > 0 &&
          typeof item.name === 'string' &&
          item.name.trim().length > 0
      )
      .slice(0, MAX_PROFILES)
      .map((item) => ({
        id: item.id.trim(),
        name: item.name.trim().slice(0, 24),
        avatarId: typeof item.avatarId === 'string' && item.avatarId ? item.avatarId : 'smile',
        color: typeof item.color === 'string' && item.color ? item.color : '#e50914',
        isKids: Boolean(item.isKids),
        createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now()
      }));
    return valid.length > 0 ? valid : DEFAULT_PROFILES.map((p) => ({ ...p }));
  } catch {
    return DEFAULT_PROFILES.map((p) => ({ ...p }));
  }
}

export function saveProfiles(
  profiles: UserProfile[],
  storage: StorageLike | null = defaultStorage()
): UserProfile[] {
  const clean = profiles.slice(0, MAX_PROFILES);
  if (storage) {
    try {
      storage.setItem(PROFILES_KEY, JSON.stringify(clean));
    } catch {
      return clean;
    }
  }
  return clean;
}

export function loadActiveProfileId(storage: StorageLike | null = defaultStorage()): string {
  const profiles = loadProfiles(storage);
  if (!storage) return profiles[0].id;
  try {
    const saved = (storage.getItem(ACTIVE_PROFILE_KEY) || '').trim();
    if (saved && profiles.some((p) => p.id === saved)) return saved;
  } catch {
    return profiles[0].id;
  }
  return profiles[0].id;
}

export function saveActiveProfileId(
  profileId: string,
  storage: StorageLike | null = defaultStorage()
): void {
  if (!storage) return;
  try {
    storage.setItem(ACTIVE_PROFILE_KEY, profileId.trim() || 'main');
  } catch {
    return;
  }
}

export function createProfile(
  input: { name: string; avatarId: string; color: string; isKids?: boolean },
  storage: StorageLike | null = defaultStorage()
): UserProfile[] {
  const existing = loadProfiles(storage);
  if (existing.length >= MAX_PROFILES) return existing;
  const cleanName = input.name.trim().slice(0, 24);
  if (!cleanName) return existing;
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 16) || 'user';
  const id = `p-${slug}-${Date.now().toString(36).slice(-4)}`;
  const next: UserProfile[] = [
    ...existing,
    {
      id,
      name: cleanName,
      avatarId: input.avatarId || 'smile',
      color: input.color || '#e50914',
      isKids: Boolean(input.isKids),
      createdAt: Date.now()
    }
  ];
  return saveProfiles(next, storage);
}

export function updateProfile(
  id: string,
  patch: { name?: string; avatarId?: string; color?: string; isKids?: boolean },
  storage: StorageLike | null = defaultStorage()
): UserProfile[] {
  const existing = loadProfiles(storage);
  const next = existing.map((p) => {
    if (p.id !== id) return p;
    const cleanName = typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim().slice(0, 24) : p.name;
    return {
      ...p,
      name: cleanName,
      avatarId: patch.avatarId || p.avatarId,
      color: patch.color || p.color,
      isKids: typeof patch.isKids === 'boolean' ? patch.isKids : p.isKids
    };
  });
  return saveProfiles(next, storage);
}

export function deleteProfile(
  id: string,
  storage: StorageLike | null = defaultStorage()
): UserProfile[] {
  const existing = loadProfiles(storage);
  if (existing.length <= 1) return existing;
  const next = existing.filter((p) => p.id !== id);
  if (storage && id !== 'main') {
    const suffixes = ['my_list', 'progress', 'recent_searches', 'live_favorites', 'live_recent', 'downloads'];
    for (const suffix of suffixes) {
      try {
        storage.removeItem(`kinovault:p:${id}:${suffix}`);
      } catch {
        continue;
      }
    }
  }
  saveProfiles(next, storage);
  if (loadActiveProfileId(storage) === id && next[0]) {
    saveActiveProfileId(next[0].id, storage);
  }
  return next;
}

export function downloadItemKey(movie: MovieSummary, season?: number, episode?: number): string {
  const base = movieKey(movie);
  if (movie.mediaType === 'tv' && season && episode) {
    return `${base}:s${season}e${episode}`;
  }
  return base;
}

export function loadDownloads(storage: StorageLike | null = defaultStorage()): DownloadItem[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(scopedKey(DOWNLOADS_KEY, storage));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is DownloadItem =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.key === 'string' &&
          Boolean(item.movie) &&
          typeof item.movie.title === 'string'
      )
      .map((item) => ({
        ...item,
        status: item.status === 'downloading' ? (item.hasLocalBlob ? 'ready' : 'saved') : item.status
      }))
      .slice(0, MAX_DOWNLOADS);
  } catch {
    return [];
  }
}

export function saveDownloads(
  items: DownloadItem[],
  storage: StorageLike | null = defaultStorage()
): DownloadItem[] {
  const clean = items.slice(0, MAX_DOWNLOADS);
  if (storage) {
    try {
      storage.setItem(scopedKey(DOWNLOADS_KEY, storage), JSON.stringify(clean));
    } catch {
      return clean;
    }
  }
  return clean;
}

export function upsertDownloadItem(
  item: DownloadItem,
  storage: StorageLike | null = defaultStorage()
): DownloadItem[] {
  const existing = loadDownloads(storage).filter((entry) => entry.key !== item.key);
  return saveDownloads([item, ...existing], storage);
}

export function removeDownloadItem(
  key: string,
  storage: StorageLike | null = defaultStorage()
): DownloadItem[] {
  const next = loadDownloads(storage).filter((entry) => entry.key !== key);
  return saveDownloads(next, storage);
}

