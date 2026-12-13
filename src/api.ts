import {
  buildStaticProviderStatus,
  hasSavedStaticTmdbKey,
  hasStaticTmdbOverride,
  isStaticMode,
  loadStaticPlayerConfig,
  saveStaticPlayerConfig,
  staticFetchGenres,
  staticFetchTmdbDetail,
  staticFetchTmdbDiscover,
  staticFetchTmdbTrending,
  staticFetchWatchDetail,
  staticFetchWatchMovies,
  staticResolveImdbId,
  staticResolvePlayerUrls,
  staticSaveTmdbKey,
  staticSearchTmdbCatalog,
  staticSearchWatchMovies
} from './staticApi';
import type {
  GenresResponse,
  ImdbResolveResult,
  MediaType,
  MovieDetail,
  MovieListResponse,
  MovieSource,
  PlayerResolveResponse,
  ProviderStatus,
  WatchSort
} from './types';

export {
  hasSavedStaticTmdbKey,
  hasStaticTmdbOverride,
  isStaticMode,
  loadStaticPlayerConfig,
  saveStaticPlayerConfig
};

async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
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

export function fetchWatchMovies(
  params: { genre: string; sort: WatchSort; page: number; limit?: number },
  signal?: AbortSignal
): Promise<MovieListResponse> {
  if (isStaticMode) return staticFetchWatchMovies(params, signal);
  const sp = new URLSearchParams({
    genre: params.genre,
    sort: params.sort,
    page: String(params.page),
    limit: String(params.limit ?? 24)
  });
  return apiGet<MovieListResponse>(`/api/watch/movies?${sp.toString()}`, signal);
}

export function searchWatchMovies(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<MovieListResponse> {
  if (isStaticMode) return staticSearchWatchMovies(query, page, signal);
  const sp = new URLSearchParams({ q: query, page: String(page), limit: '24' });
  return apiGet<MovieListResponse>(`/api/watch/search?${sp.toString()}`, signal);
}

export function fetchWatchDetail(id: string, signal?: AbortSignal): Promise<MovieDetail> {
  if (isStaticMode) return staticFetchWatchDetail(id, signal);
  return apiGet<MovieDetail>(`/api/watch/movie/${encodeURIComponent(id)}`, signal);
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
