import {
  buildStaticProviderStatus,
  clearStaticTop10Cache,
  hasSavedStaticTmdbKey,
  hasStaticTmdbOverride,
  isStaticMode,
  loadStaticPlayerConfig,
  saveStaticPlayerConfig,
  staticFetchGenres,
  staticFetchTmdbDetail,
  staticFetchTmdbDiscover,
  staticFetchTmdbSeason,
  staticFetchTmdbTop10,
  staticFetchTmdbTrending,
  staticResolveImdbId,
  staticResolvePlayerUrls,
  staticSaveTmdbKey,
  staticSearchTmdbCatalog
} from './staticApi';
import {
  clearStaticLiveChannelsCache,
  staticFetchLiveChannels
} from './liveChannels';
import type { LiveChannelQuery } from './liveChannels';
import type {
  GenresResponse,
  ImdbResolveResult,
  LiveChannelsResponse,
  MediaType,
  MovieDetail,
  MovieListResponse,
  MovieSource,
  PlayerResolveResponse,
  ProviderStatus,
  SeasonDetail,
  Top10Range,
  Top10Response
} from './types';

export {
  hasSavedStaticTmdbKey,
  hasStaticTmdbOverride,
  isStaticMode,
  loadStaticPlayerConfig,
  saveStaticPlayerConfig
};

const TOP10_CLIENT_TTL_MS = 15 * 60 * 1000;
const top10MemoryCache = new Map<string, { value: Top10Response; expiresAt: number }>();
const seasonMemoryCache = new Map<string, { value: SeasonDetail; expiresAt: number }>();

export function clearTop10Cache(type?: MediaType, range?: Top10Range): void {
  if (type && range) {
    top10MemoryCache.delete(`${type}:${range}`);
  } else {
    top10MemoryCache.clear();
    seasonMemoryCache.clear();
  }
  clearStaticTop10Cache();
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function waitBackoff(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(signal?.reason || new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function apiGet<T>(path: string, signal?: AbortSignal, timeoutMs = 12000, maxRetries = 2): Promise<T> {
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (signal?.aborted) {
      throw signal.reason || new DOMException('Aborted', 'AbortError');
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const onCallerAbort = () => controller.abort();
    signal?.addEventListener('abort', onCallerAbort, { once: true });

    try {
      const res = await fetch(path, { signal: controller.signal, headers: { Accept: 'application/json' } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || `Request failed (${res.status})`) as Error & { status?: number };
        err.status = res.status;
        if (attempt < maxRetries && isRetryableStatus(res.status)) {
          lastError = err;
          await waitBackoff(350 * 2 ** attempt, signal);
          continue;
        }
        throw err;
      }
      return data as T;
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
      const status = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 0;
      const shouldRetry = attempt < maxRetries && (status === 0 || isRetryableStatus(status));
      if (!shouldRetry) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new Error('Request timed out. Please retry.');
        }
        throw err;
      }
      await waitBackoff(350 * 2 ** attempt, signal);
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onCallerAbort);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Request failed');
}

export function fetchGenres(signal?: AbortSignal): Promise<GenresResponse> {
  if (isStaticMode) return Promise.resolve(staticFetchGenres());
  return apiGet<GenresResponse>('/api/genres', signal);
}

export function fetchProviderStatus(signal?: AbortSignal): Promise<ProviderStatus> {
  if (isStaticMode) return Promise.resolve(buildStaticProviderStatus());
  return apiGet<ProviderStatus>('/api/provider', signal);
}

export async function saveTmdbKey(tmdbKey: string): Promise<{ ok: boolean; status: ProviderStatus }> {
  clearTop10Cache();
  if (isStaticMode) return staticSaveTmdbKey(tmdbKey);
  const res = await fetch('/api/provider', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ tmdbKey })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Unable to update API key (${res.status})`);
  }
  return data;
}

export async function fetchTmdbTop10(
  type: MediaType,
  range: Top10Range = 'week',
  signal?: AbortSignal,
  options?: { forceRefresh?: boolean }
): Promise<Top10Response> {
  const cleanType: MediaType = type === 'tv' ? 'tv' : 'movie';
  const cleanRange: Top10Range = range === 'day' ? 'day' : 'week';
  const cacheKey = `${cleanType}:${cleanRange}`;

  if (options?.forceRefresh) {
    clearTop10Cache(cleanType, cleanRange);
  } else {
    const cached = top10MemoryCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.value;
    }
  }

  const data = isStaticMode
    ? await staticFetchTmdbTop10(cleanType, cleanRange, signal)
    : await apiGet<Top10Response>(
        `/api/tmdb/top10?${new URLSearchParams({ type: cleanType, range: cleanRange }).toString()}`,
        signal
      );

  top10MemoryCache.set(cacheKey, { value: data, expiresAt: Date.now() + TOP10_CLIENT_TTL_MS });
  return data;
}

export function fetchTmdbTrending(page = 1, signal?: AbortSignal): Promise<MovieListResponse> {
  if (isStaticMode) return staticFetchTmdbTrending(page, signal);
  const sp = new URLSearchParams({ page: String(page) });
  return apiGet<MovieListResponse>(`/api/tmdb/trending?${sp.toString()}`, signal);
}

export function fetchTmdbDiscover(
  params: { type: MediaType; genre?: string | number | null; sort?: string; page?: number },
  signal?: AbortSignal
): Promise<MovieListResponse> {
  if (isStaticMode) return staticFetchTmdbDiscover(params, signal);
  const sp = new URLSearchParams({
    type: params.type,
    page: String(params.page ?? 1)
  });
  if (params.genre) sp.set('genre', String(params.genre));
  if (params.sort) sp.set('sort', params.sort);
  return apiGet<MovieListResponse>(`/api/tmdb/discover?${sp.toString()}`, signal);
}

export function searchTmdbCatalog(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<MovieListResponse> {
  if (isStaticMode) return staticSearchTmdbCatalog(query, page, signal);
  const sp = new URLSearchParams({ q: query, page: String(page) });
  return apiGet<MovieListResponse>(`/api/tmdb/search?${sp.toString()}`, signal);
}

export function fetchTmdbDetail(
  type: MediaType,
  id: string,
  signal?: AbortSignal
): Promise<MovieDetail> {
  if (isStaticMode) return staticFetchTmdbDetail(type, id, signal);
  return apiGet<MovieDetail>(`/api/tmdb/detail/${encodeURIComponent(type)}/${encodeURIComponent(id)}`, signal);
}

export async function fetchTmdbSeason(
  id: string,
  seasonNumber: number,
  signal?: AbortSignal
): Promise<SeasonDetail> {
  const safeSeason = Math.max(1, Math.min(99, Math.floor(Number(seasonNumber)) || 1));
  const cacheKey = `${id}:${safeSeason}`;
  const cached = seasonMemoryCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }
  const data = isStaticMode
    ? await staticFetchTmdbSeason(id, safeSeason, signal)
    : await apiGet<SeasonDetail>(
        `/api/tmdb/tv/${encodeURIComponent(id)}/season/${safeSeason}`,
        signal
      );
  seasonMemoryCache.set(cacheKey, { value: data, expiresAt: Date.now() + TOP10_CLIENT_TTL_MS });
  return data;
}

export function resolvePlayerUrls(
  params: {
    type: MediaType;
    id: string;
    season?: number;
    episode?: number;
    autoplay?: boolean;
    start?: number;
    title?: string;
    uiScale?: string;
  },
  signal?: AbortSignal
): Promise<PlayerResolveResponse> {
  if (isStaticMode) return Promise.resolve(staticResolvePlayerUrls(params));
  const sp = new URLSearchParams({
    type: params.type,
    id: params.id,
    season: String(params.season ?? 1),
    episode: String(params.episode ?? 1),
    autoplay: String(params.autoplay ?? true),
    start: String(params.start ?? 0),
    title: params.title ?? '',
    uiScale: params.uiScale ?? '1'
  });
  return apiGet<PlayerResolveResponse>(`/api/player/resolve?${sp.toString()}`, signal);
}

export function fetchReleaseDetail(
  source: MovieSource,
  id: string,
  signal?: AbortSignal
): Promise<MovieDetail> {
  return apiGet<MovieDetail>(`/api/releases/movie/${encodeURIComponent(source)}/${encodeURIComponent(id)}`, signal);
}

export async function resolveImdbId(
  imdbId: string,
  overrideTmdbKey?: string,
  signal?: AbortSignal
): Promise<ImdbResolveResult> {
  if (isStaticMode) return staticResolveImdbId(imdbId, overrideTmdbKey, signal);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (overrideTmdbKey && overrideTmdbKey.trim()) {
    headers['X-TMDB-Key'] = overrideTmdbKey.trim();
  }
  const sp = new URLSearchParams({ imdbId });
  const res = await fetch(`/api/tmdb/find?${sp.toString()}`, { signal, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Lookup failed (${res.status})`);
  }
  return data as ImdbResolveResult;
}

export function clearLiveChannelsCache(): void {
  clearStaticLiveChannelsCache();
}

export function fetchLiveChannels(
  params: LiveChannelQuery = {},
  signal?: AbortSignal
): Promise<LiveChannelsResponse> {
  if (isStaticMode) return staticFetchLiveChannels(params, signal);
  const sp = new URLSearchParams();
  if (params.q) sp.set('q', params.q);
  if (params.category) sp.set('category', params.category);
  if (params.country) sp.set('country', params.country);
  if (params.httpsOnly) sp.set('httpsOnly', '1');
  if (params.page) sp.set('page', String(params.page));
  if (params.limit) sp.set('limit', String(params.limit));
  if (params.refresh) sp.set('refresh', '1');
  const qs = sp.toString();
  return apiGet<LiveChannelsResponse>(`/api/live/channels${qs ? `?${qs}` : ''}`, signal, 20000, 1);
}
