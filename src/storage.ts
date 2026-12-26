import type { LiveChannel, MediaType, MovieSummary, Top10Range, WatchProgress } from './types';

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

const MAX_RECENT_SEARCHES = 8;
const MAX_TITLE_SERVERS = 100;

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
  try {
    const primaryRaw = storage.getItem(MY_LIST_KEY);
    const legacyRaw = storage.getItem(WATCHLIST_KEY);
    const primary = parseMovieArray(primaryRaw);
    const legacy = parseMovieArray(legacyRaw);

    if (primaryRaw !== null && legacyRaw === null) {
      return primary;
    }
    if (primaryRaw === null && legacyRaw !== null) {
      try {
        storage.setItem(MY_LIST_KEY, JSON.stringify(legacy));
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
  try {
    const payload = JSON.stringify(items);
    storage.setItem(MY_LIST_KEY, payload);
    storage.setItem(WATCHLIST_KEY, payload);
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

export function clearWatchHistory(storage: StorageLike | null = defaultStorage()): Record<string, WatchProgress> {
  if (storage) {
    try {
      storage.removeItem(PROGRESS_KEY);
    } catch {
      return {};
    }
  }
  return {};
}

export function loadRecentSearches(storage: StorageLike | null = defaultStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(RECENT_SEARCHES_KEY);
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
      storage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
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
      storage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
    } catch {
      return next;
    }
  }
  return next;
}

export function clearRecentSearches(storage: StorageLike | null = defaultStorage()): string[] {
  if (storage) {
    try {
      storage.removeItem(RECENT_SEARCHES_KEY);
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
    const raw = storage.getItem(LIVE_FAVORITES_KEY);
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
    storage.setItem(LIVE_FAVORITES_KEY, JSON.stringify(clean));
  } catch {
    return;
  }
}

export function loadRecentLiveChannels(storage: StorageLike | null = defaultStorage()): LiveChannel[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(LIVE_RECENT_KEY);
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
    storage.setItem(LIVE_RECENT_KEY, JSON.stringify(clean));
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
    storage.removeItem(LIVE_RECENT_KEY);
  } catch {
    return;
  }
}

