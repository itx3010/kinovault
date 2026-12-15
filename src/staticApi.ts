import bundledServers from '../public/servers.json';
import type {
  CrewMember,
  GenresResponse,
  ImdbResolveResult,
  MediaType,
  MovieDetail,
  MovieListResponse,
  MovieSummary,
  PlayerResolveResponse,
  ProviderStatus,
  ResolvedServerEntry,
  SeasonDetail,
  TmdbFilterItem,
  Top10Range,
  Top10Response
} from './types';
import { filterTop10Movies, isValidTmdbMovie } from './top10Filter';

export const isStaticMode = import.meta.env.VITE_STATIC_MODE === 'true';

const BUILD_TMDB_KEY = String(import.meta.env.VITE_TMDB_API_KEY || '').trim();
const TMDB_KEY_STORAGE = 'kinovault:tmdb_key';
const PLAYER_BASE_STORAGE = 'kinovault:player_base_url';
const SERVERS_JSON_STORAGE = 'kinovault:servers_json';

const TMDB_CATALOG_FILTERS: TmdbFilterItem[] = [
  { id: 'trending', label: 'Trending Today', mediaType: 'all', genreId: null },
  { id: 'movies', label: 'Popular Movies', mediaType: 'movie', genreId: null },
  { id: 'tv', label: 'Popular TV', mediaType: 'tv', genreId: null },
  { id: 'movie:28', label: 'Action', mediaType: 'movie', genreId: 28 },
  { id: 'movie:878', label: 'Sci-Fi', mediaType: 'movie', genreId: 878 },
  { id: 'movie:18', label: 'Drama', mediaType: 'movie', genreId: 18 },
  { id: 'movie:53', label: 'Thriller', mediaType: 'movie', genreId: 53 },
  { id: 'movie:27', label: 'Horror', mediaType: 'movie', genreId: 27 },
  { id: 'movie:35', label: 'Comedy', mediaType: 'movie', genreId: 35 },
  { id: 'movie:16', label: 'Animation', mediaType: 'movie', genreId: 16 },
  { id: 'tv:10765', label: 'Sci-Fi TV', mediaType: 'tv', genreId: 10765 },
  { id: 'tv:80', label: 'Crime TV', mediaType: 'tv', genreId: 80 }
];

const VALID_REFERRERS = new Set<ReferrerPolicy>([
  'no-referrer',
  'no-referrer-when-downgrade',
  'origin',
  'origin-when-cross-origin',
  'same-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
  'unsafe-url'
]);

interface RawServerEntry {
  name?: string;
  movie?: string;
  tv?: string;
  referrer?: string;
  sandbox?: boolean;
}

interface RawServersConfig {
  servers: RawServerEntry[];
  backups: RawServerEntry[];
}

const DEFAULT_SERVERS_CONFIG: RawServersConfig = {
  servers: [
    {
      name: 'Server 1',
      movie: 'https://example.com/movie/{id}?autoplay={autoplay}&start={start}',
      tv: 'https://example.com/tv/{id}/{season}/{episode}?autoplay={autoplay}&start={start}',
      referrer: 'no-referrer',
      sandbox: true
    }
  ],
  backups: []
};

let tmdbGenreCache: { movie: Map<number, string>; tv: Map<number, string> } | null = null;
let onTheAirTvCache: { ids: Set<number>; expiresAt: number } | null = null;
const staticTop10Cache = new Map<string, { value: Top10Response; expiresAt: number }>();
const staticSeasonCache = new Map<string, { value: SeasonDetail; expiresAt: number }>();
const TOP10_TTL_MS = 15 * 60 * 1000;

export function clearStaticTop10Cache(): void {
  staticTop10Cache.clear();
  staticSeasonCache.clear();
  onTheAirTvCache = null;
}

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    return;
  }
}

function normalizeHttpUrl(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    }
  } catch {
    return 'https://example.com';
  }
  return 'https://example.com';
}

export function getSavedStaticTmdbKey(): string {
  return readStorage(TMDB_KEY_STORAGE).trim() || BUILD_TMDB_KEY;
}

export function hasStaticTmdbOverride(): boolean {
  return Boolean(readStorage(TMDB_KEY_STORAGE).trim());
}

export function hasSavedStaticTmdbKey(): boolean {
  return Boolean(getSavedStaticTmdbKey());
}

export function loadStaticPlayerConfig(): { playerBaseUrl: string; serversJson: string } {
  return {
    playerBaseUrl: normalizeHttpUrl(readStorage(PLAYER_BASE_STORAGE) || 'https://example.com'),
    serversJson: readStorage(SERVERS_JSON_STORAGE)
  };
}

export function saveStaticPlayerConfig(input: { playerBaseUrl: string; serversJson: string }): ProviderStatus {
  const cleanBase = normalizeHttpUrl(input.playerBaseUrl || 'https://example.com');
  const trimmedJson = input.serversJson.trim();

  if (trimmedJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmedJson);
    } catch {
      throw new Error('Player sources must be valid JSON with a "servers" array.');
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as RawServersConfig).servers)) {
      throw new Error('Player sources JSON must include a "servers" array.');
    }
    writeStorage(SERVERS_JSON_STORAGE, trimmedJson);
  } else {
    writeStorage(SERVERS_JSON_STORAGE, '');
  }

  writeStorage(PLAYER_BASE_STORAGE, cleanBase === 'https://example.com' ? '' : cleanBase);
  return buildStaticProviderStatus();
}

function isBearerToken(key: string): boolean {
  return key.startsWith('eyJ') && key.length > 60;
}

export function buildStaticProviderStatus(): ProviderStatus {
  const overrideKey = readStorage(TMDB_KEY_STORAGE).trim();
  const key = overrideKey || BUILD_TMDB_KEY;
  const hasTmdb = Boolean(key);
  const keyKind = isBearerToken(key) ? 'v4 Token' : 'v3 Key';
  return {
    releasesProvider: hasTmdb
      ? {
          id: 'tmdb',
          name: 'TMDB API',
          mode: overrideKey ? `Browser Override (${keyKind})` : `Build Env (${keyKind})`,
          active: true
        }
      : {
          id: 'tmdb-unconfigured',
          name: 'TMDB API',
          mode: 'Add your key in Settings (stored in browser)',
          active: false
        },
    tmdbConfigured: hasTmdb,
    playerBaseUrl: normalizeHttpUrl(readStorage(PLAYER_BASE_STORAGE) || 'https://example.com')
  };
}

export function staticFetchGenres(): GenresResponse {
  return {
    releases: [],
    tmdb: TMDB_CATALOG_FILTERS
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function delayMs(ms: number, signal?: AbortSignal): Promise<void> {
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

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 12000, maxRetries = 2): Promise<T> {
  let lastError: unknown = null;
  const callerSignal = init?.signal ?? undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (callerSignal?.aborted) {
      throw callerSignal.reason || new DOMException('Aborted', 'AbortError');
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const onCallerAbort = () => controller.abort();
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(
          (data as { status_message?: string; error?: string }).status_message ||
            (data as { error?: string }).error ||
            `Request failed (${res.status})`
        ) as Error & { status?: number };
        err.status = res.status;
        if (attempt < maxRetries && isRetryableStatus(res.status)) {
          lastError = err;
          await delayMs(350 * 2 ** attempt, callerSignal);
          continue;
        }
        throw err;
      }
      return data as T;
    } catch (err) {
      if (callerSignal?.aborted) throw err;
      lastError = err;
      const status = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 0;
      const shouldRetry = attempt < maxRetries && (status === 0 || isRetryableStatus(status));
      if (!shouldRetry) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw new Error('Request timed out while contacting TMDB. Please retry.');
        }
        throw err;
      }
      await delayMs(350 * 2 ** attempt, callerSignal);
    } finally {
      window.clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Request failed');
}

async function fetchTmdbDirect<T>(
  path: string,
  queryParams: Record<string, string | number | boolean | undefined> = {},
  explicitKey?: string,
  signal?: AbortSignal
): Promise<T> {
  const key = (explicitKey || '').trim() || getSavedStaticTmdbKey();
  if (!key) {
    throw new Error(
      'TMDB API key is missing. Open API Settings to save your TMDB key locally in this browser.'
    );
  }
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [k, v] of Object.entries(queryParams)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (isBearerToken(key)) {
    headers.Authorization = `Bearer ${key}`;
  } else {
    url.searchParams.set('api_key', key);
  }
  return fetchJson<T>(url.toString(), { headers, signal });
}

export async function staticSaveTmdbKey(rawKey: string): Promise<{ ok: boolean; status: ProviderStatus }> {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) {
    writeStorage(TMDB_KEY_STORAGE, '');
    tmdbGenreCache = null;
    clearStaticTop10Cache();
    return { ok: true, status: buildStaticProviderStatus() };
  }
  if (!/^[A-Za-z0-9._-]{20,512}$/.test(trimmed)) {
    throw new Error('Key format looks invalid. Paste a 32-character TMDB v3 API key or v4 Bearer token.');
  }
  try {
    await fetchTmdbDirect('/configuration', {}, trimmed);
  } catch {
    throw new Error('TMDB rejected this API key. Double-check your v3 API Key or v4 Read Access Token.');
  }
  writeStorage(TMDB_KEY_STORAGE, trimmed);
  tmdbGenreCache = null;
  clearStaticTop10Cache();
  return { ok: true, status: buildStaticProviderStatus() };
}

interface TmdbRawItem {
  id: number;
  media_type?: string;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  genres?: { id: number; name: string }[];
  genre_ids?: number[];
  vote_average?: number;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  runtime?: number;
  episode_run_time?: number[];
  created_by?: { name: string }[];
  credits?: { crew?: { job: string; name: string }[]; cast?: { name: string }[] };
  videos?: { results?: { site: string; type: string; key: string }[] };
  seasons?: { season_number: number; name?: string; episode_count?: number }[];
  number_of_seasons?: number;
  similar?: { results?: TmdbRawItem[] };
  recommendations?: { results?: TmdbRawItem[] };
}

async function getStaticTmdbGenreMaps(signal?: AbortSignal) {
  if (tmdbGenreCache) return tmdbGenreCache;
  const [movieGenres, tvGenres] = await Promise.all([
    fetchTmdbDirect<{ genres?: { id: number; name: string }[] }>(
      '/genre/movie/list',
      { language: 'en-US' },
      undefined,
      signal
    ),
    fetchTmdbDirect<{ genres?: { id: number; name: string }[] }>(
      '/genre/tv/list',
      { language: 'en-US' },
      undefined,
      signal
    )
  ]);
  tmdbGenreCache = {
    movie: new Map((movieGenres.genres || []).map((g) => [g.id, g.name])),
    tv: new Map((tvGenres.genres || []).map((g) => [g.id, g.name]))
  };
  return tmdbGenreCache;
}

function normalizeTmdbItem(
  item: TmdbRawItem,
  explicitType: MediaType | undefined,
  genreMaps?: { movie: Map<number, string>; tv: Map<number, string> },
  options?: { onTheAirIds?: Set<number> }
): MovieSummary {
  const mediaType: MediaType = explicitType || (item.media_type === 'tv' ? 'tv' : 'movie');
  const dateStr = mediaType === 'tv' ? item.first_air_date : item.release_date;
  const year = dateStr ? Number(String(dateStr).slice(0, 4)) : null;
  const lookup = genreMaps ? (mediaType === 'tv' ? genreMaps.tv : genreMaps.movie) : new Map<number, string>();
  const genres = Array.isArray(item.genres)
    ? item.genres.map((g) => g.name)
    : (item.genre_ids || []).map((id) => lookup.get(id)).filter((g): g is string => Boolean(g));
  const score =
    typeof item.vote_average === 'number' && item.vote_average > 0 ? Number(item.vote_average.toFixed(1)) : null;

  return {
    id: String(item.id),
    source: 'tmdb',
    mediaType,
    playable: true,
    playbackType: 'embed',
    title: item.title || item.name || item.original_title || item.original_name || 'Untitled',
    year: year && !Number.isNaN(year) ? year : null,
    releaseDate: dateStr ? String(dateStr) : null,
    ...(mediaType === 'tv' && options?.onTheAirIds ? { newEpisodes: options.onTheAirIds.has(Number(item.id)) } : {}),
    director: mediaType === 'tv' ? 'TMDB Series' : 'TMDB Feature',
    genres: genres.length ? genres.slice(0, 3) : [mediaType === 'tv' ? 'TV Series' : 'Movie'],
    summary: item.overview || 'No synopsis available.',
    posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w342${item.poster_path}` : null,
    backdropUrl: item.backdrop_path ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` : null,
    rating: score,
    tmdbScore: score,
    runtimeMinutes: item.runtime || (Array.isArray(item.episode_run_time) ? item.episode_run_time[0] || null : null),
    externalUrl: `https://www.themoviedb.org/${mediaType}/${item.id}`
  };
}

async function getStaticOnTheAirTvIds(signal?: AbortSignal): Promise<Set<number>> {
  if (onTheAirTvCache && Date.now() < onTheAirTvCache.expiresAt) {
    return onTheAirTvCache.ids;
  }
  try {
    const data = await fetchTmdbDirect<{ results?: TmdbRawItem[] }>(
      '/tv/on_the_air',
      { language: 'en-US', page: 1 },
      undefined,
      signal
    );
    const ids = new Set((data.results || []).map((item) => Number(item.id)).filter(Number.isFinite));
    onTheAirTvCache = { ids, expiresAt: Date.now() + TOP10_TTL_MS };
    return ids;
  } catch {
    return new Set();
  }
}

export async function staticFetchTmdbTop10(
  type: MediaType,
  range: Top10Range = 'week',
  signal?: AbortSignal
): Promise<Top10Response> {
  const cleanType: MediaType = type === 'tv' ? 'tv' : 'movie';
  const cleanRange: Top10Range = range === 'day' ? 'day' : 'week';
  const cacheKey = `${cleanType}:${cleanRange}`;
  const cached = staticTop10Cache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  const [genreMaps, trendingData, onTheAirIds] = await Promise.all([
    getStaticTmdbGenreMaps(signal),
    fetchTmdbDirect<{ results?: TmdbRawItem[] }>(
      `/trending/${cleanType}/${cleanRange}`,
      { language: 'en-US', page: 1 },
      undefined,
      signal
    ),
    cleanType === 'tv' ? getStaticOnTheAirTvIds(signal) : Promise.resolve(undefined)
  ]);

  const normOptions = onTheAirIds ? { onTheAirIds } : undefined;
  const trendingItems = (trendingData.results || []).map((item) =>
    normalizeTmdbItem(item, cleanType, genreMaps, normOptions)
  );
  let movies = filterTop10Movies(trendingItems, 10);

  if (movies.length < 10) {
    try {
      const popularData = await fetchTmdbDirect<{ results?: TmdbRawItem[] }>(
        `/${cleanType}/popular`,
        { language: 'en-US', page: 1 },
        undefined,
        signal
      );
      const popularItems = (popularData.results || []).map((item) =>
        normalizeTmdbItem(item, cleanType, genreMaps, normOptions)
      );
      movies = filterTop10Movies([...movies, ...popularItems], 10);
    } catch {
      movies = filterTop10Movies(movies, 10);
    }
  }

  const response: Top10Response = {
    provider: 'TMDB API',
    type: cleanType,
    range: cleanRange,
    fetchedAt: Date.now(),
    movies
  };
  staticTop10Cache.set(cacheKey, { value: response, expiresAt: Date.now() + TOP10_TTL_MS });
  return response;
}

export async function staticFetchTmdbTrending(page = 1, signal?: AbortSignal): Promise<MovieListResponse> {
  const safePage = Math.max(1, Math.min(20, Number(page) || 1));
  const [genreMaps, data] = await Promise.all([
    getStaticTmdbGenreMaps(signal),
    fetchTmdbDirect<{ results?: TmdbRawItem[]; total_results?: number; total_pages?: number }>(
      '/trending/all/day',
      { language: 'en-US', page: safePage },
      undefined,
      signal
    )
  ]);

  const movies = (data.results || [])
    .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
    .map((item) => normalizeTmdbItem(item, item.media_type as MediaType, genreMaps))
    .filter((movie) => isValidTmdbMovie(movie));

  return {
    provider: 'TMDB API',
    genre: 'trending',
    genreLabel: 'Trending Today',
    page: safePage,
    total: data.total_results || movies.length,
    totalPages: Math.min(data.total_pages || 1, 20),
    movies
  };
}

export async function staticFetchTmdbDiscover(
  params: { type: MediaType; genre?: string | number | null; sort?: string; page?: number },
  signal?: AbortSignal
): Promise<MovieListResponse> {
  const cleanType: MediaType = params.type === 'tv' ? 'tv' : 'movie';
  const safePage = Math.max(1, Math.min(20, Number(params.page) || 1));
  const cleanGenre = /^\d+$/.test(String(params.genre || '').trim()) ? String(params.genre).trim() : '';
  const safeSort = /^[a-z_]+\.(asc|desc)$/.test(String(params.sort || '')) ? String(params.sort) : 'popularity.desc';

  const [genreMaps, data] = await Promise.all([
    getStaticTmdbGenreMaps(signal),
    fetchTmdbDirect<{ results?: TmdbRawItem[]; total_results?: number; total_pages?: number }>(
      `/discover/${cleanType}`,
      {
        language: 'en-US',
        sort_by: safeSort,
        with_genres: cleanGenre || undefined,
        'vote_count.gte': safeSort === 'vote_average.desc' ? 200 : undefined,
        include_adult: false,
        page: safePage
      },
      undefined,
      signal
    )
  ]);

  const movies = (data.results || [])
    .map((item) => normalizeTmdbItem(item, cleanType, genreMaps))
    .filter((movie) => isValidTmdbMovie(movie));
  return {
    provider: 'TMDB API',
    genre: cleanGenre || cleanType,
    genreLabel: cleanType === 'tv' ? 'TV Series' : 'Movies',
    page: safePage,
    total: data.total_results || movies.length,
    totalPages: Math.min(data.total_pages || 1, 20),
    movies
  };
}

export async function staticSearchTmdbCatalog(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<MovieListResponse> {
  const cleaned = String(query || '').trim();
  if (!cleaned) return staticFetchTmdbTrending(page, signal);
  const safePage = Math.max(1, Math.min(20, Number(page) || 1));

  const [genreMaps, data] = await Promise.all([
    getStaticTmdbGenreMaps(signal),
    fetchTmdbDirect<{ results?: TmdbRawItem[]; total_results?: number; total_pages?: number }>(
      '/search/multi',
      {
        query: cleaned,
        include_adult: false,
        language: 'en-US',
        page: safePage
      },
      undefined,
      signal
    )
  ]);

  const movies = (data.results || [])
    .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
    .map((item) => normalizeTmdbItem(item, item.media_type as MediaType, genreMaps))
    .filter((movie) => isValidTmdbMovie(movie));

  return {
    provider: 'TMDB API',
    query: cleaned,
    page: safePage,
    total: data.total_results || movies.length,
    totalPages: Math.min(data.total_pages || 1, 20),
    movies
  };
}

export async function staticFetchTmdbDetail(
  type: MediaType,
  id: string,
  signal?: AbortSignal
): Promise<MovieDetail> {
  const cleanType: MediaType = type === 'tv' ? 'tv' : 'movie';
  const [genreMaps, data] = await Promise.all([
    getStaticTmdbGenreMaps(signal),
    fetchTmdbDirect<TmdbRawItem>(
      `/${cleanType}/${encodeURIComponent(id)}`,
      { language: 'en-US', append_to_response: 'credits,videos,similar,recommendations' },
      undefined,
      signal
    )
  ]);

  const director =
    cleanType === 'tv'
      ? (data.created_by || []).map((c) => c.name).filter(Boolean).slice(0, 2).join(', ') || 'TMDB Series'
      : (data.credits?.crew || []).find((c) => c.job === 'Director')?.name || 'TMDB Feature';
  const cast = (data.credits?.cast || []).slice(0, 12).map((c) => c.name);
  const keyJobs = new Set(['Director', 'Writer', 'Screenplay', 'Story', 'Producer', 'Executive Producer']);
  const seenCrew = new Set<string>();
  const crew: CrewMember[] = [];
  if (cleanType === 'tv') {
    for (const c of data.created_by || []) {
      if (!c?.name || seenCrew.has(`Creator:${c.name}`)) continue;
      seenCrew.add(`Creator:${c.name}`);
      crew.push({ name: c.name, role: 'Creator' });
    }
  }
  for (const c of data.credits?.crew || []) {
    if (!c?.name || !c?.job || !keyJobs.has(c.job)) continue;
    const key = `${c.job}:${c.name}`;
    if (seenCrew.has(key)) continue;
    seenCrew.add(key);
    crew.push({ name: c.name, role: c.job });
    if (crew.length >= 6) break;
  }
  const ytTrailer = (data.videos?.results || []).find(
    (v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser')
  );
  const seasons = Array.isArray(data.seasons)
    ? data.seasons
        .filter((s) => s.season_number > 0)
        .map((s) => ({
          seasonNumber: s.season_number,
          name: s.name || `Season ${s.season_number}`,
          episodeCount: s.episode_count || 1
        }))
    : [];

  const relatedRaw = [...(data.recommendations?.results || []), ...(data.similar?.results || [])];
  const seenRelated = new Set<number>();
  const related: MovieSummary[] = [];
  for (const item of relatedRaw) {
    if (!item?.id || seenRelated.has(item.id)) continue;
    seenRelated.add(item.id);
    const norm = normalizeTmdbItem(item, cleanType, genreMaps);
    if (!isValidTmdbMovie(norm)) continue;
    related.push(norm);
    if (related.length >= 12) break;
  }

  return {
    ...normalizeTmdbItem(data, cleanType, genreMaps),
    director,
    cast,
    crew,
    youtubeKey: ytTrailer?.key || null,
    numberOfSeasons: data.number_of_seasons || seasons.length || null,
    seasons,
    streams: [],
    subtitles: [],
    related
  };
}

interface TmdbRawSeason {
  season_number?: number;
  name?: string;
  overview?: string;
  episodes?: {
    episode_number?: number;
    name?: string;
    overview?: string;
    runtime?: number | null;
    still_path?: string | null;
    air_date?: string | null;
    vote_average?: number | null;
  }[];
}

export async function staticFetchTmdbSeason(
  id: string,
  seasonNumber: number,
  signal?: AbortSignal
): Promise<SeasonDetail> {
  const safeSeason = Math.max(1, Math.min(99, Math.floor(Number(seasonNumber)) || 1));
  const cacheKey = `${id}:${safeSeason}`;
  const cached = staticSeasonCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.value;
  }

  const data = await fetchTmdbDirect<TmdbRawSeason>(
    `/tv/${encodeURIComponent(id)}/season/${safeSeason}`,
    { language: 'en-US' },
    undefined,
    signal
  );

  const episodes = Array.isArray(data.episodes)
    ? data.episodes.map((ep) => ({
        episodeNumber: Number(ep.episode_number) || 1,
        name: ep.name || `Episode ${ep.episode_number || 1}`,
        overview: ep.overview || '',
        runtimeMinutes: typeof ep.runtime === 'number' && ep.runtime > 0 ? ep.runtime : null,
        stillUrl: ep.still_path ? `https://image.tmdb.org/t/p/w300${ep.still_path}` : null,
        airDate: ep.air_date || null,
        rating:
          typeof ep.vote_average === 'number' && ep.vote_average > 0
            ? Number(ep.vote_average.toFixed(1))
            : null
      }))
    : [];

  const result: SeasonDetail = {
    seasonNumber: Number(data.season_number) || safeSeason,
    name: data.name || `Season ${safeSeason}`,
    overview: data.overview || '',
    episodes
  };
  staticSeasonCache.set(cacheKey, { value: result, expiresAt: Date.now() + TOP10_TTL_MS });
  return result;
}

export async function staticResolveImdbId(
  rawImdbId: string,
  overrideTmdbKey?: string,
  signal?: AbortSignal
): Promise<ImdbResolveResult> {
  const match = String(rawImdbId || '').match(/tt\d+/i);
  if (!match) {
    throw new Error('Could not find a valid IMDb ID (expected format like tt0111161 or a full IMDb title URL).');
  }
  const imdbId = match[0].toLowerCase();
  const data = await fetchTmdbDirect<{ movie_results?: TmdbRawItem[]; tv_results?: TmdbRawItem[] }>(
    `/find/${encodeURIComponent(imdbId)}`,
    { external_source: 'imdb_id' },
    overrideTmdbKey,
    signal
  );

  const movieHit = Array.isArray(data.movie_results) && data.movie_results.length > 0 ? data.movie_results[0] : null;
  const tvHit = Array.isArray(data.tv_results) && data.tv_results.length > 0 ? data.tv_results[0] : null;

  if (!movieHit && !tvHit) {
    throw new Error(`No movie or TV show matched IMDb ID ${imdbId} on TMDB.`);
  }

  const playerBaseUrl = normalizeHttpUrl(readStorage(PLAYER_BASE_STORAGE) || 'https://example.com');

  if (movieHit) {
    return {
      imdbId,
      tmdbId: movieHit.id,
      mediaType: 'movie',
      title: movieHit.title || movieHit.original_title || imdbId,
      year: movieHit.release_date ? Number(movieHit.release_date.slice(0, 4)) : null,
      overview: movieHit.overview || 'No synopsis available.',
      posterUrl: movieHit.poster_path ? `https://image.tmdb.org/t/p/w342${movieHit.poster_path}` : null,
      rating: movieHit.vote_average ? Number(movieHit.vote_average.toFixed(1)) : null,
      playerBaseUrl
    };
  }

  return {
    imdbId,
    tmdbId: tvHit!.id,
    mediaType: 'tv',
    title: tvHit!.name || tvHit!.original_name || imdbId,
    year: tvHit!.first_air_date ? Number(tvHit!.first_air_date.slice(0, 4)) : null,
    overview: tvHit!.overview || 'No synopsis available.',
    posterUrl: tvHit!.poster_path ? `https://image.tmdb.org/t/p/w342${tvHit!.poster_path}` : null,
    rating: tvHit!.vote_average ? Number(tvHit!.vote_average.toFixed(1)) : null,
    playerBaseUrl
  };
}

let publicServersCache: RawServersConfig | null = null;

async function fetchPublicServersConfig(): Promise<RawServersConfig | null> {
  if (publicServersCache) return publicServersCache;
  const parsed = bundledServers as Partial<RawServersConfig>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.servers) || parsed.servers.length === 0) {
    return null;
  }
  publicServersCache = {
    servers: parsed.servers,
    backups: Array.isArray(parsed.backups) ? parsed.backups : []
  };
  return publicServersCache;
}

async function loadStaticServersConfig(): Promise<{ source: string; config: RawServersConfig }> {
  const saved = readStorage(SERVERS_JSON_STORAGE).trim();
  if (saved) {
    try {
      const parsed = JSON.parse(saved) as Partial<RawServersConfig>;
      return {
        source: 'browser-config',
        config: {
          servers: Array.isArray(parsed.servers) ? parsed.servers : [],
          backups: Array.isArray(parsed.backups) ? parsed.backups : []
        }
      };
    } catch {
      return { source: 'default', config: DEFAULT_SERVERS_CONFIG };
    }
  }

  const publicConfig = await fetchPublicServersConfig();
  if (publicConfig) {
    return { source: 'servers.json', config: publicConfig };
  }

  const baseUrl = normalizeHttpUrl(readStorage(PLAYER_BASE_STORAGE) || 'https://example.com');
  return {
    source: 'default',
    config: {
      servers: [
        {
          name: 'Server 1',
          movie: `${baseUrl}/movie/{id}?autoplay={autoplay}&start={start}`,
          tv: `${baseUrl}/tv/{id}/{season}/{episode}?autoplay={autoplay}&start={start}`,
          referrer: 'no-referrer',
          sandbox: true
        }
      ],
      backups: []
    }
  };
}

function sanitizeReferrer(value?: string): ReferrerPolicy {
  const normalized = String(value || '').trim().toLowerCase() as ReferrerPolicy;
  return VALID_REFERRERS.has(normalized) ? normalized : 'no-referrer';
}

function renderTemplate(template: string | undefined, tokens: Record<string, string>): string | null {
  if (typeof template !== 'string' || !template.trim()) return null;
  const replaced = template.replace(
    /\{(id|season|episode|autoplay|autoplayBit|start|title|uiScale)\}/g,
    (_, key: string) => encodeURIComponent(tokens[key] ?? '')
  );
  try {
    const parsed = new URL(replaced);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeServerList(
  entries: RawServerEntry[],
  type: MediaType,
  tokens: Record<string, string>
): ResolvedServerEntry[] {
  const results: ResolvedServerEntry[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const template = type === 'tv' ? entry.tv : entry.movie;
    const url = renderTemplate(template, tokens);
    if (!url) continue;
    results.push({
      name: String(entry.name || `Server ${results.length + 1}`).trim(),
      url,
      referrer: sanitizeReferrer(entry.referrer),
      sandbox: typeof entry.sandbox === 'boolean' ? entry.sandbox : false
    });
  }
  return results;
}

export async function staticResolvePlayerUrls(params: {
  type: MediaType;
  id: string;
  season?: number;
  episode?: number;
  autoplay?: boolean;
  start?: number;
  title?: string;
  uiScale?: string;
}): Promise<PlayerResolveResponse> {
  const cleanType: MediaType = params.type === 'tv' ? 'tv' : 'movie';
  const safeSeason = Math.max(1, Math.min(99, Math.floor(Number(params.season)) || 1));
  const safeEpisode = Math.max(1, Math.min(999, Math.floor(Number(params.episode)) || 1));
  const autoplayBool = params.autoplay !== false;
  const safeStart = Math.max(0, Math.floor(Number(params.start)) || 0);
  const safeTitle = String(params.title || '').trim().slice(0, 160);
  const safeUiScale = String(params.uiScale || '1').trim().slice(0, 16) || '1';

  const tokens: Record<string, string> = {
    id: String(params.id || '').trim(),
    season: String(safeSeason),
    episode: String(safeEpisode),
    autoplay: autoplayBool ? 'true' : 'false',
    autoplayBit: autoplayBool ? '1' : '0',
    start: String(safeStart),
    title: safeTitle,
    uiScale: safeUiScale
  };

  const { source, config } = await loadStaticServersConfig();
  return {
    configSource: source,
    type: cleanType,
    id: tokens.id,
    season: safeSeason,
    episode: safeEpisode,
    servers: normalizeServerList(config.servers, cleanType, tokens),
    backups: normalizeServerList(config.backups, cleanType, tokens)
  };
}
