import type {
  GenresResponse,
  ImdbResolveResult,
  MediaType,
  MovieDetail,
  MovieListResponse,
  MovieSummary,
  PlayerResolveResponse,
  ProviderStatus,
  ResolvedServerEntry,
  TmdbFilterItem,
  WatchSort
} from './types';
import { isExcludedFromTop10 } from './top10Filter';

export const isStaticMode = import.meta.env.VITE_STATIC_MODE === 'true';

const BUILD_TMDB_KEY = String(import.meta.env.VITE_TMDB_API_KEY || '').trim();
const TMDB_KEY_STORAGE = 'kinovault:tmdb_key';
const PLAYER_BASE_STORAGE = 'kinovault:player_base_url';
const SERVERS_JSON_STORAGE = 'kinovault:servers_json';

const ARCHIVE_GENRES = [
  {
    id: 'featured',
    label: 'Featured Classics',
    query: 'collection:(feature_films) AND mediatype:(movies) AND format:(MPEG4) AND avg_rating:[4 TO 5] AND num_reviews:[10 TO 10000]'
  },
  {
    id: 'noir',
    label: 'Noir & Mystery',
    query: 'collection:(feature_films) AND mediatype:(movies) AND format:(MPEG4) AND subject:(noir OR mystery OR crime)'
  },
  {
    id: 'scifi',
    label: 'Sci-Fi',
    query: 'collection:(feature_films) AND mediatype:(movies) AND format:(MPEG4) AND subject:("sci-fi" OR "science fiction")'
  },
  {
    id: 'horror',
    label: 'Horror',
    query: 'collection:(feature_films) AND mediatype:(movies) AND format:(MPEG4) AND subject:(horror)'
  },
  {
    id: 'action',
    label: 'Action & Adventure',
    query: 'collection:(feature_films) AND mediatype:(movies) AND format:(MPEG4) AND subject:(action OR adventure OR western)'
  },
  {
    id: 'comedy',
    label: 'Comedy',
    query: 'collection:(feature_films) AND mediatype:(movies) AND format:(MPEG4) AND subject:(comedy)'
  },
  {
    id: 'drama',
    label: 'Drama',
    query: 'collection:(feature_films) AND mediatype:(movies) AND format:(MPEG4) AND subject:(drama)'
  },
  {
    id: 'animation',
    label: 'Animation',
    query: 'collection:(animationandcartoons OR feature_films) AND mediatype:(movies) AND format:(MPEG4) AND subject:(animation OR cartoon) AND avg_rating:[3.5 TO 5]'
  },
  {
    id: 'documentary',
    label: 'Documentary',
    query: 'collection:(feature_films OR opensource_movies) AND mediatype:(movies) AND format:(MPEG4) AND subject:(documentary) AND avg_rating:[4 TO 5]'
  },
  {
    id: 'silent',
    label: 'Silent Cinema',
    query: 'collection:(silent_films) AND mediatype:(movies) AND format:(MPEG4)'
  }
];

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

const BLOCKED_TERMS = [
  'sex madness',
  'reefer madness',
  'marihuana',
  'erotica',
  'nudist',
  'burlesque',
  'peep show',
  'porn',
  'xxx',
  'naked witch',
  'nudie'
];

const SORT_MAP: Record<WatchSort, string> = {
  popular: 'downloads desc',
  rating: 'avg_rating desc',
  newest: 'year desc',
  title: 'titleSorter asc'
};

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
    watchProvider: {
      id: 'internet-archive',
      name: 'Internet Archive Feature Films',
      mode: 'Full-Length Streaming (Direct Browser)',
      active: true
    },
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
    watch: ARCHIVE_GENRES.map(({ id, label }) => ({ id, label })),
    releases: [],
    tmdb: TMDB_CATALOG_FILTERS
  };
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { status_message?: string; error?: string }).status_message || (data as { error?: string }).error || `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

async function fetchTmdbDirect<T>(
  path: string,
  queryParams: Record<string, string | number | boolean | undefined> = {},
  explicitKey?: string,
  signal?: AbortSignal
): Promise<T> {
  const key = (explicitKey || '').trim() || getSavedStaticTmdbKey();
  if (!key) {
    throw new Error('TMDB API key is missing. Click the provider badge in the header to save your TMDB key locally in this browser.');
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
  return { ok: true, status: buildStaticProviderStatus() };
}

function stripHtml(value: unknown): string {
  if (!value) return '';
  const raw = Array.isArray(value) ? value.join(' ') : String(value);
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRuntimeMinutes(runtime: unknown): number | null {
  if (!runtime) return null;
  const raw = Array.isArray(runtime) ? String(runtime[0]) : String(runtime);
  const hhmmss = raw.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (hhmmss) {
    const a = Number(hhmmss[1]);
    const b = Number(hhmmss[2]);
    return hhmmss[3] !== undefined ? a * 60 + b : a;
  }
  const num = parseFloat(raw);
  if (!Number.isNaN(num) && num > 0) {
    return num > 400 ? Math.round(num / 60) : Math.round(num);
  }
  return null;
}

function extractGenreTags(subject: unknown, fallbackGenre: string): string[] {
  const list = Array.isArray(subject)
    ? subject
    : typeof subject === 'string'
      ? subject.split(/[;,]/)
      : [];
  const cleaned = list
    .map((s) => String(s).trim())
    .filter((s) => s.length >= 3 && s.length <= 28 && !/^feature/i.test(s) && !/^public domain/i.test(s))
    .slice(0, 3);
  return cleaned.length > 0 ? cleaned : [fallbackGenre || 'Feature Film'];
}

interface ArchiveDoc {
  identifier?: string;
  title?: string | string[];
  year?: string | number;
  creator?: string | string[];
  description?: string | string[];
  downloads?: number | string;
  subject?: string | string[];
  avg_rating?: number | string;
  num_reviews?: number | string;
  runtime?: string | string[];
}

function isBlockedArchiveDoc(doc: ArchiveDoc): boolean {
  const haystack = [
    Array.isArray(doc.title) ? doc.title.join(' ') : doc.title,
    doc.identifier,
    Array.isArray(doc.subject) ? doc.subject.join(' ') : doc.subject
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return BLOCKED_TERMS.some((term) => haystack.includes(term));
}

function normalizeArchiveDoc(doc: ArchiveDoc, fallbackGenre: string): MovieSummary {
  const id = String(doc.identifier || '');
  const yearNum = doc.year ? parseInt(String(doc.year).slice(0, 4), 10) : null;
  const ratingNum = doc.avg_rating ? Number(Number(doc.avg_rating).toFixed(1)) : null;
  const directorRaw = Array.isArray(doc.creator) ? doc.creator[0] : doc.creator;
  return {
    id,
    source: 'archive',
    playable: true,
    playbackType: 'full_movie',
    title: stripHtml(doc.title || id),
    year: yearNum && yearNum > 1880 && yearNum <= 2030 ? yearNum : null,
    director: directorRaw ? stripHtml(directorRaw) : 'Internet Archive Cinema',
    genres: extractGenreTags(doc.subject, fallbackGenre),
    summary: stripHtml(doc.description) || 'Public-domain feature film streamed in full from the Internet Archive.',
    posterUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
    rating: ratingNum,
    reviewCount: doc.num_reviews ? Number(doc.num_reviews) : 0,
    downloads: doc.downloads ? Number(doc.downloads) : 0,
    runtimeMinutes: parseRuntimeMinutes(doc.runtime),
    externalUrl: `https://archive.org/details/${encodeURIComponent(id)}`
  };
}

export async function staticFetchWatchMovies(
  params: { genre: string; sort: WatchSort; page: number; limit?: number },
  signal?: AbortSignal
): Promise<MovieListResponse> {
  const genreConfig = ARCHIVE_GENRES.find((g) => g.id === params.genre) || ARCHIVE_GENRES[0];
  const sortExpr = SORT_MAP[params.sort] || SORT_MAP.popular;
  const safePage = Math.max(1, Math.min(20, Number(params.page) || 1));
  const safeLimit = Math.max(6, Math.min(48, Number(params.limit) || 24));

  const sp = new URLSearchParams();
  sp.set('q', genreConfig.query);
  for (const field of ['identifier', 'title', 'year', 'creator', 'description', 'downloads', 'subject', 'avg_rating', 'num_reviews', 'runtime']) {
    sp.append('fl[]', field);
  }
  sp.append('sort[]', sortExpr);
  sp.set('rows', String(safeLimit + 8));
  sp.set('page', String(safePage));
  sp.set('output', 'json');

  const data = await fetchJson<{ response?: { docs?: ArchiveDoc[]; numFound?: number } }>(
    `https://archive.org/advancedsearch.php?${sp.toString()}`,
    { signal }
  );
  const docs = (data.response?.docs || []).filter((doc) => doc.identifier && !isBlockedArchiveDoc(doc));
  const movies = docs.slice(0, safeLimit).map((doc) => normalizeArchiveDoc(doc, genreConfig.label));
  const total = Number(data.response?.numFound || movies.length);

  return {
    provider: 'Internet Archive Feature Films',
    genre: genreConfig.id,
    genreLabel: genreConfig.label,
    page: safePage,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    movies
  };
}

export async function staticSearchWatchMovies(
  query: string,
  page = 1,
  signal?: AbortSignal
): Promise<MovieListResponse> {
  const cleaned = String(query || '').trim().replace(/[()":\\[\]{}^~*?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return staticFetchWatchMovies({ genre: 'featured', sort: 'popular', page }, signal);
  }
  const safePage = Math.max(1, Math.min(10, Number(page) || 1));
  const safeLimit = 24;
  const luceneQuery = `collection:(feature_films OR silent_films OR animationandcartoons) AND mediatype:(movies) AND format:(MPEG4) AND (title:(${cleaned}) OR creator:(${cleaned}) OR subject:(${cleaned}))`;

  const sp = new URLSearchParams();
  sp.set('q', luceneQuery);
  for (const field of ['identifier', 'title', 'year', 'creator', 'description', 'downloads', 'subject', 'avg_rating', 'num_reviews', 'runtime']) {
    sp.append('fl[]', field);
  }
  sp.append('sort[]', 'downloads desc');
  sp.set('rows', String(safeLimit + 6));
  sp.set('page', String(safePage));
  sp.set('output', 'json');

  const data = await fetchJson<{ response?: { docs?: ArchiveDoc[]; numFound?: number } }>(
    `https://archive.org/advancedsearch.php?${sp.toString()}`,
    { signal }
  );
  const docs = (data.response?.docs || []).filter((doc) => doc.identifier && !isBlockedArchiveDoc(doc));
  const movies = docs.slice(0, safeLimit).map((doc) => normalizeArchiveDoc(doc, 'Feature Film'));
  const total = Number(data.response?.numFound || movies.length);

  return {
    provider: 'Internet Archive Feature Films',
    query: cleaned,
    page: safePage,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    movies
  };
}

function encodeArchivePath(fileName: string): string {
  return fileName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

interface ArchiveFile {
  name?: string;
  source?: string;
  format?: string;
  width?: string | number;
  height?: string | number;
  size?: string | number;
  length?: string | number;
}

export async function staticFetchWatchDetail(identifier: string, signal?: AbortSignal): Promise<MovieDetail> {
  const data = await fetchJson<{
    metadata?: Record<string, unknown>;
    files?: ArchiveFile[];
    reviews?: { info?: { avg_rating?: number | string; num_reviews?: number | string } };
  }>(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, { signal });

  if (!data?.metadata?.identifier) {
    throw new Error('Movie not found on Internet Archive');
  }

  const meta = data.metadata;
  const files = Array.isArray(data.files) ? data.files : [];

  const videoCandidates = files
    .filter((f) => {
      if (!f.name || f.source === 'metadata') return false;
      if (!/\.(mp4|webm|ogv)$/i.test(f.name)) return false;
      return Number(f.size || 0) >= 200000;
    })
    .map((file) => {
      const name = String(file.name);
      const width = Number(file.width) || 0;
      const height = Number(file.height) || 0;
      const sizeBytes = Number(file.size) || 0;
      const durationSeconds = Math.round(Number(file.length) || 0);
      const format = String(file.format || 'MPEG4');
      const lowerName = name.toLowerCase();
      const is512 = /512kb/i.test(format) || /_512kb\.mp4$/i.test(lowerName);
      const isH264 = /h\.?264|mpeg4/i.test(format) || lowerName.endsWith('.mp4');

      let label = 'Standard MP4';
      if (height >= 700) label = `HD ${height}p MP4`;
      else if (height >= 450 && !is512) label = `${height}p MP4`;
      else if (is512) label = 'Fast Stream (512kb MP4)';
      else if (lowerName.endsWith('.webm')) label = 'WebM Stream';
      else if (lowerName.endsWith('.ogv')) label = 'Ogg Video';

      const score =
        (isH264 ? 1000 : 200) +
        (is512 ? -150 : 250) +
        Math.min(height, 1080) +
        Math.min(Math.round(sizeBytes / (10 * 1024 * 1024)), 200);

      return {
        label,
        format,
        width: width || null,
        height: height || null,
        sizeBytes,
        durationSeconds,
        url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeArchivePath(name)}`,
        score
      };
    })
    .sort((a, b) => b.score - a.score);

  const uniqueStreams: MovieDetail['streams'] = [];
  const seenLabels = new Set<string>();
  for (const s of videoCandidates) {
    const key = `${s.label}:${s.height || 0}`;
    if (!seenLabels.has(key) || uniqueStreams.length < 2) {
      seenLabels.add(key);
      uniqueStreams.push({
        label: uniqueStreams.some((u) => u.label === s.label) ? `${s.label} (${Math.round(s.sizeBytes / (1024 * 1024))} MB)` : s.label,
        url: s.url,
        format: s.format,
        width: s.width,
        height: s.height,
        sizeBytes: s.sizeBytes,
        durationSeconds: s.durationSeconds
      });
    }
    if (uniqueStreams.length >= 4) break;
  }

  const subtitles = files
    .filter((f) => f.name && /\.vtt$/i.test(f.name))
    .slice(0, 4)
    .map((f, idx) => ({
      label: String(f.name).replace(/\.[^.]+$/, '').slice(-24) || `Captions ${idx + 1}`,
      lang: 'en',
      format: 'vtt',
      url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeArchivePath(String(f.name))}`
    }));

  const primaryStream = uniqueStreams[0] || null;
  const durationMinutes =
    primaryStream && primaryStream.durationSeconds > 60
      ? Math.round(primaryStream.durationSeconds / 60)
      : parseRuntimeMinutes(meta.runtime);

  const yearRaw = meta.year ?? meta.date;
  const yearNum = yearRaw ? parseInt(String(yearRaw).slice(0, 4), 10) : null;
  const directorRaw = Array.isArray(meta.creator) ? meta.creator[0] : meta.creator;
  const genres = extractGenreTags(meta.subject, 'Feature Film');

  let related: MovieSummary[] = [];
  try {
    const matchedGenre = ARCHIVE_GENRES.find((g) =>
      genres.some((tag) => tag.toLowerCase().includes(g.id) || g.label.toLowerCase().includes(tag.toLowerCase()))
    );
    const relList = await staticFetchWatchMovies(
      { genre: matchedGenre ? matchedGenre.id : 'featured', sort: 'popular', page: 1, limit: 9 },
      signal
    );
    related = relList.movies.filter((m) => m.id !== identifier).slice(0, 6);
  } catch {
    related = [];
  }

  return {
    id: identifier,
    source: 'archive',
    playable: uniqueStreams.length > 0,
    playbackType: 'full_movie',
    title: stripHtml(meta.title || identifier),
    year: yearNum && yearNum > 1880 && yearNum <= 2030 ? yearNum : null,
    director: directorRaw ? stripHtml(directorRaw) : 'Internet Archive Cinema',
    genres,
    summary: stripHtml(meta.description) || 'Public-domain feature film streamed in full from the Internet Archive.',
    posterUrl: `https://archive.org/services/img/${encodeURIComponent(identifier)}`,
    rating: data.reviews?.info?.avg_rating ? Number(Number(data.reviews.info.avg_rating).toFixed(1)) : null,
    reviewCount: data.reviews?.info?.num_reviews ? Number(data.reviews.info.num_reviews) : 0,
    runtimeMinutes: durationMinutes,
    licenseUrl: typeof meta.licenseurl === 'string' ? meta.licenseurl : null,
    language: Array.isArray(meta.language) ? String(meta.language[0]) : typeof meta.language === 'string' ? meta.language : 'English',
    externalUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    streams: uniqueStreams,
    subtitles,
    related
  };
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
}

async function getStaticTmdbGenreMaps(signal?: AbortSignal) {
  if (tmdbGenreCache) return tmdbGenreCache;
  const [movieGenres, tvGenres] = await Promise.all([
    fetchTmdbDirect<{ genres?: { id: number; name: string }[] }>('/genre/movie/list', { language: 'en-US' }, undefined, signal),
    fetchTmdbDirect<{ genres?: { id: number; name: string }[] }>('/genre/tv/list', { language: 'en-US' }, undefined, signal)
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
  genreMaps?: { movie: Map<number, string>; tv: Map<number, string> }
): MovieSummary {
  const mediaType: MediaType = explicitType || (item.media_type === 'tv' ? 'tv' : 'movie');
  const dateStr = mediaType === 'tv' ? item.first_air_date : item.release_date;
  const year = dateStr ? Number(String(dateStr).slice(0, 4)) : null;
  const lookup = genreMaps ? (mediaType === 'tv' ? genreMaps.tv : genreMaps.movie) : new Map<number, string>();
  const genres = Array.isArray(item.genres)
    ? item.genres.map((g) => g.name)
    : (item.genre_ids || []).map((id) => lookup.get(id)).filter((g): g is string => Boolean(g));
  const score = typeof item.vote_average === 'number' && item.vote_average > 0 ? Number(item.vote_average.toFixed(1)) : null;

  return {
    id: String(item.id),
    source: 'tmdb',
    mediaType,
    playable: true,
    playbackType: 'embed',
    title: item.title || item.name || item.original_title || item.original_name || 'Untitled',
    year: year && !Number.isNaN(year) ? year : null,
    director: mediaType === 'tv' ? 'TMDB Series' : 'TMDB Feature',
    genres: genres.length ? genres.slice(0, 3) : [mediaType === 'tv' ? 'TV Series' : 'Movie'],
    summary: item.overview || 'No synopsis available.',
    posterUrl: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : null,
    backdropUrl: item.backdrop_path ? `https://image.tmdb.org/t/p/w1280${item.backdrop_path}` : null,
    rating: score,
    tmdbScore: score,
    runtimeMinutes: item.runtime || (Array.isArray(item.episode_run_time) ? item.episode_run_time[0] || null : null),
    externalUrl: `https://www.themoviedb.org/${mediaType}/${item.id}`
  };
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
    .filter((movie) => !isExcludedFromTop10(movie));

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
        include_adult: false,
        page: safePage
      },
      undefined,
      signal
    )
  ]);

  const movies = (data.results || [])
    .map((item) => normalizeTmdbItem(item, cleanType, genreMaps))
    .filter((movie) => !isExcludedFromTop10(movie));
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
    .filter((movie) => !isExcludedFromTop10(movie));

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
      { language: 'en-US', append_to_response: 'credits,videos,similar' },
      undefined,
      signal
    )
  ]);

  const director =
    cleanType === 'tv'
      ? (data.created_by || []).map((c) => c.name).filter(Boolean).slice(0, 2).join(', ') || 'TMDB Series'
      : (data.credits?.crew || []).find((c) => c.job === 'Director')?.name || 'TMDB Feature';
  const cast = (data.credits?.cast || []).slice(0, 8).map((c) => c.name);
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

  return {
    ...normalizeTmdbItem(data, cleanType, genreMaps),
    director,
    cast,
    youtubeKey: ytTrailer?.key || null,
    numberOfSeasons: data.number_of_seasons || seasons.length || null,
    seasons,
    streams: [],
    subtitles: [],
    related: (data.similar?.results || []).slice(0, 8).map((item) => normalizeTmdbItem(item, cleanType, genreMaps))
  };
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
      posterUrl: movieHit.poster_path ? `https://image.tmdb.org/t/p/w500${movieHit.poster_path}` : null,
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
    posterUrl: tvHit!.poster_path ? `https://image.tmdb.org/t/p/w500${tvHit!.poster_path}` : null,
    rating: tvHit!.vote_average ? Number(tvHit!.vote_average.toFixed(1)) : null,
    playerBaseUrl
  };
}

let publicServersCache: RawServersConfig | null = null;

async function fetchPublicServersConfig(): Promise<RawServersConfig | null> {
  if (publicServersCache) return publicServersCache;
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}servers.json`, { cache: 'no-store' });
    if (!res.ok) return null;
    const parsed = (await res.json()) as Partial<RawServersConfig>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.servers) || parsed.servers.length === 0) {
      return null;
    }
    publicServersCache = {
      servers: parsed.servers,
      backups: Array.isArray(parsed.backups) ? parsed.backups : []
    };
    return publicServersCache;
  } catch {
    return null;
  }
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
  const replaced = template.replace(/\{(id|season|episode|autoplay|autoplayBit|start|title|uiScale)\}/g, (_, key: string) =>
    encodeURIComponent(tokens[key] ?? '')
  );
  try {
    const parsed = new URL(replaced);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function normalizeServerList(entries: RawServerEntry[], type: MediaType, tokens: Record<string, string>): ResolvedServerEntry[] {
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
