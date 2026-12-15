import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { TtlCache, fetchJsonWithTimeout } from './cache.mjs';

const cache = new TtlCache(10 * 60 * 1000, 300);

export const APPLE_GENRES = [
  { id: 'all', label: 'Top Releases', tmdbId: null },
  { id: '4401', label: 'Action & Adventure', tmdbId: 28 },
  { id: '4413', label: 'Sci-Fi & Fantasy', tmdbId: 878 },
  { id: '4406', label: 'Drama', tmdbId: 18 },
  { id: '4416', label: 'Thriller', tmdbId: 53 },
  { id: '4408', label: 'Horror', tmdbId: 27 },
  { id: '4404', label: 'Comedy', tmdbId: 35 },
  { id: '4405', label: 'Documentary', tmdbId: 99 },
  { id: '4402', label: 'Animation', tmdbId: 16 },
  { id: '4412', label: 'Romance', tmdbId: 10749 }
];

export const TMDB_CATALOG_FILTERS = [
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

const ENV_FILE = join(process.cwd(), '.env');

let runtimeTmdbKey = process.env.TMDB_API_KEY || loadEnvValue('TMDB_API_KEY') || '';

function normalizePlayerBaseUrl(raw) {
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

export function getPlayerBaseUrl() {
  return normalizePlayerBaseUrl(
    process.env.PLAYER_BASE_URL || loadEnvValue('PLAYER_BASE_URL') || 'https://example.com'
  );
}

function loadEnvValue(keyName) {
  if (!existsSync(ENV_FILE)) return '';
  try {
    const content = readFileSync(ENV_FILE, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      if (k === keyName) {
        return trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    return '';
  }
  return '';
}

function persistEnvValue(keyName, value) {
  let lines = [];
  if (existsSync(ENV_FILE)) {
    lines = readFileSync(ENV_FILE, 'utf8').split(/\r?\n/);
  }
  let replaced = false;
  const nextLines = lines.map((line) => {
    if (line.trim().startsWith(`${keyName}=`)) {
      replaced = true;
      return `${keyName}=${value}`;
    }
    return line;
  });
  if (!replaced) nextLines.push(`${keyName}=${value}`);
  writeFileSync(ENV_FILE, `${nextLines.filter((l, i, arr) => i < arr.length - 1 || l !== '').join('\n')}\n`, 'utf8');
}

function isBearerToken(key) {
  return key.startsWith('eyJ') && key.length > 60;
}

async function fetchTmdb(path, queryParams = {}, explicitKey = runtimeTmdbKey) {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [k, v] of Object.entries(queryParams)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }
  const headers = {};
  if (isBearerToken(explicitKey)) {
    headers.Authorization = `Bearer ${explicitKey}`;
  } else {
    url.searchParams.set('api_key', explicitKey);
  }
  return fetchJsonWithTimeout(url.toString(), { headers });
}

export function getProviderStatus() {
  const hasTmdb = Boolean(runtimeTmdbKey);
  return {
    releasesProvider: hasTmdb
      ? {
          id: 'tmdb',
          name: 'TMDB API',
          mode: isBearerToken(runtimeTmdbKey) ? 'v4 Read Access Token' : 'v3 API Key',
          active: true
        }
      : {
          id: 'apple-imdb',
          name: 'Apple TV + IMDb Live Feed',
          mode: 'Keyless Live Feed',
          active: true
        },
    tmdbConfigured: hasTmdb,
    playerBaseUrl: getPlayerBaseUrl()
  };
}

export async function findByImdbId(rawImdbId, overrideKey = '') {
  const match = String(rawImdbId || '').match(/tt\d+/i);
  if (!match) {
    const err = new Error('Could not find a valid IMDb ID (expected format like tt0111161 or a full IMDb title URL).');
    err.status = 400;
    throw err;
  }
  const imdbId = match[0].toLowerCase();
  const effectiveKey = String(overrideKey || '').trim() || runtimeTmdbKey;
  if (!effectiveKey) {
    const err = new Error('TMDB API key is missing. Set TMDB_API_KEY in .env or enter one in the TMDB API key field.');
    err.status = 400;
    throw err;
  }

  let data;
  try {
    data = await fetchTmdb(
      `/find/${encodeURIComponent(imdbId)}`,
      { external_source: 'imdb_id' },
      effectiveKey
    );
  } catch (upstreamErr) {
    if (upstreamErr && upstreamErr.status === 401) {
      const err = new Error('TMDB rejected the API key. Check your TMDB v3 API key or v4 Read Access Token.');
      err.status = 401;
      throw err;
    }
    throw upstreamErr;
  }

  const movieHit = Array.isArray(data.movie_results) && data.movie_results.length > 0 ? data.movie_results[0] : null;
  const tvHit = Array.isArray(data.tv_results) && data.tv_results.length > 0 ? data.tv_results[0] : null;

  if (!movieHit && !tvHit) {
    const err = new Error(`No movie or TV show matched IMDb ID ${imdbId} on TMDB.`);
    err.status = 404;
    throw err;
  }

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
      playerBaseUrl: getPlayerBaseUrl()
    };
  }

  return {
    imdbId,
    tmdbId: tvHit.id,
    mediaType: 'tv',
    title: tvHit.name || tvHit.original_name || imdbId,
    year: tvHit.first_air_date ? Number(tvHit.first_air_date.slice(0, 4)) : null,
    overview: tvHit.overview || 'No synopsis available.',
    posterUrl: tvHit.poster_path ? `https://image.tmdb.org/t/p/w342${tvHit.poster_path}` : null,
    rating: tvHit.vote_average ? Number(tvHit.vote_average.toFixed(1)) : null,
    playerBaseUrl: getPlayerBaseUrl()
  };
}

export async function updateTmdbKey(rawKey) {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) {
    runtimeTmdbKey = '';
    persistEnvValue('TMDB_API_KEY', '');
    cache.clear();
    return { ok: true, status: getProviderStatus() };
  }
  if (!/^[A-Za-z0-9._-]{20,512}$/.test(trimmed)) {
    const err = new Error('Key format looks invalid. Paste a 32-character TMDB v3 API key or v4 Bearer token.');
    err.status = 400;
    throw err;
  }
  try {
    await fetchTmdb('/configuration', {}, trimmed);
  } catch {
    const err = new Error('TMDB rejected this API key. Double-check your v3 API Key or v4 Read Access Token.');
    err.status = 401;
    throw err;
  }
  runtimeTmdbKey = trimmed;
  persistEnvValue('TMDB_API_KEY', trimmed);
  cache.clear();
  return { ok: true, status: getProviderStatus() };
}

function upscaleApplePoster(url) {
  if (!url) return null;
  return url.replace(/\/\d+x\d+bb\.(png|jpg)$/i, '/600x900bb.jpg');
}

function normalizeAppleEntry(entry) {
  const id = entry.id?.attributes?.['im:id'] || '';
  const images = Array.isArray(entry['im:image']) ? entry['im:image'] : [];
  const bestImage = images[images.length - 1]?.label || null;
  const links = Array.isArray(entry.link) ? entry.link : entry.link ? [entry.link] : [];
  const trailerLink = links.find((l) => l.attributes?.rel === 'enclosure')?.attributes?.href || null;
  const pageLink = links.find((l) => l.attributes?.rel === 'alternate')?.attributes?.href || null;
  const releaseStr = entry['im:releaseDate']?.label || entry['im:releaseDate']?.attributes?.label || '';
  const yearMatch = releaseStr.match(/\b(19|20)\d{2}\b/);

  return {
    id,
    source: 'apple',
    playable: Boolean(trailerLink),
    playbackType: 'trailer',
    title: entry['im:name']?.label || 'Untitled',
    year: yearMatch ? Number(yearMatch[0]) : null,
    director: entry['im:artist']?.label || 'Featured Release',
    genres: [entry.category?.attributes?.label || 'New Release'],
    summary: entry.summary?.label || 'Featured release from the live Apple TV movie catalog.',
    posterUrl: upscaleApplePoster(bestImage),
    rating: null,
    runtimeMinutes: null,
    price: entry['im:price']?.label || null,
    trailerUrl: trailerLink,
    externalUrl: pageLink
  };
}

function requireTmdbKey() {
  if (!runtimeTmdbKey) {
    const err = new Error('TMDB API key is missing. Add TMDB_API_KEY to .env or configure it in API Settings.');
    err.status = 400;
    throw err;
  }
  return runtimeTmdbKey;
}

async function getTmdbGenreMaps() {
  const cacheKey = 'tmdb:genre-maps';
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const [movieGenres, tvGenres] = await Promise.all([
    fetchTmdb('/genre/movie/list', { language: 'en-US' }),
    fetchTmdb('/genre/tv/list', { language: 'en-US' })
  ]);

  const maps = {
    movie: new Map((movieGenres.genres || []).map((g) => [g.id, g.name])),
    tv: new Map((tvGenres.genres || []).map((g) => [g.id, g.name]))
  };
  return cache.set(cacheKey, maps, 60 * 60 * 1000);
}

function normalizeTmdbItem(item, explicitType, genreMaps, options = {}) {
  const mediaType = explicitType || (item.media_type === 'tv' ? 'tv' : 'movie');
  const dateStr = mediaType === 'tv' ? item.first_air_date : item.release_date;
  const year = dateStr ? Number(String(dateStr).slice(0, 4)) : null;
  const lookup = genreMaps ? (mediaType === 'tv' ? genreMaps.tv : genreMaps.movie) : new Map();
  const genres = Array.isArray(item.genres)
    ? item.genres.map((g) => g.name)
    : (item.genre_ids || []).map((id) => lookup.get(id)).filter(Boolean);
  const score = typeof item.vote_average === 'number' && item.vote_average > 0 ? Number(item.vote_average.toFixed(1)) : null;

  return {
    id: String(item.id),
    source: 'tmdb',
    mediaType,
    playable: true,
    playbackType: 'embed',
    title: item.title || item.name || item.original_title || item.original_name || 'Untitled',
    year: year && !Number.isNaN(year) ? year : null,
    releaseDate: dateStr ? String(dateStr) : null,
    ...(mediaType === 'tv' && options.onTheAirIds ? { newEpisodes: options.onTheAirIds.has(Number(item.id)) } : {}),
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

export function isValidTmdbMovie(movie) {
  if (!movie || movie.source !== 'tmdb') return false;
  if (movie.playbackType && movie.playbackType !== 'embed') return false;
  if (!/^\d+$/.test(String(movie.id || '').trim())) return false;
  if (movie.posterUrl && !String(movie.posterUrl).startsWith('https://image.tmdb.org/')) return false;
  if (movie.backdropUrl && !String(movie.backdropUrl).startsWith('https://image.tmdb.org/')) return false;
  if (movie.externalUrl && !String(movie.externalUrl).startsWith('https://www.themoviedb.org/')) return false;
  return true;
}

export function isExcludedFromTop10(movie) {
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

export function filterTop10Movies(movies, limit = 10) {
  if (!Array.isArray(movies)) return [];
  const filtered = [];
  const seen = new Set();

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

const TOP10_TTL_MS = 15 * 60 * 1000;

async function getOnTheAirTvIds() {
  const cacheKey = 'tmdb:tv:on_the_air_ids';
  const cached = cache.get(cacheKey);
  if (cached) return cached;
  try {
    const data = await fetchTmdb('/tv/on_the_air', { language: 'en-US', page: 1 });
    const ids = new Set((data.results || []).map((item) => Number(item.id)).filter(Number.isFinite));
    return cache.set(cacheKey, ids, TOP10_TTL_MS);
  } catch {
    return new Set();
  }
}

export async function getTmdbTop10({ type = 'movie', range = 'week' } = {}) {
  requireTmdbKey();
  const cleanType = String(type || 'movie').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const cleanRange = String(range || 'week').toLowerCase() === 'day' ? 'day' : 'week';

  const cacheKey = `tmdb:top10:${cleanType}:${cleanRange}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const [genreMaps, trendingData, onTheAirIds] = await Promise.all([
    getTmdbGenreMaps(),
    fetchTmdb(`/trending/${cleanType}/${cleanRange}`, { language: 'en-US', page: 1 }),
    cleanType === 'tv' ? getOnTheAirTvIds() : Promise.resolve(null)
  ]);

  const normOptions = onTheAirIds ? { onTheAirIds } : {};
  const trendingItems = (trendingData.results || []).map((item) =>
    normalizeTmdbItem(item, cleanType, genreMaps, normOptions)
  );
  let movies = filterTop10Movies(trendingItems, 10);

  if (movies.length < 10) {
    try {
      const popularData = await fetchTmdb(`/${cleanType}/popular`, { language: 'en-US', page: 1 });
      const popularItems = (popularData.results || []).map((item) =>
        normalizeTmdbItem(item, cleanType, genreMaps, normOptions)
      );
      movies = filterTop10Movies([...movies, ...popularItems], 10);
    } catch {
      movies = filterTop10Movies(movies, 10);
    }
  }

  return cache.set(
    cacheKey,
    {
      provider: 'TMDB API',
      type: cleanType,
      range: cleanRange,
      fetchedAt: Date.now(),
      movies
    },
    TOP10_TTL_MS
  );
}

export async function listTmdbTrending({ page = 1 } = {}) {
  requireTmdbKey();
  const safePage = Math.max(1, Math.min(20, Number(page) || 1));
  const cacheKey = `tmdb:trending:all:${safePage}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const [genreMaps, data] = await Promise.all([
    getTmdbGenreMaps(),
    fetchTmdb('/trending/all/day', { language: 'en-US', page: safePage })
  ]);

  const movies = (data.results || [])
    .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
    .map((item) => normalizeTmdbItem(item, item.media_type, genreMaps))
    .filter((movie) => isValidTmdbMovie(movie));

  return cache.set(cacheKey, {
    provider: 'TMDB API',
    genre: 'trending',
    genreLabel: 'Trending Today',
    page: safePage,
    total: data.total_results || movies.length,
    totalPages: Math.min(data.total_pages || 1, 20),
    movies
  });
}

export async function discoverTmdbCatalog({ type = 'movie', genre = '', sort = 'popularity.desc', page = 1 } = {}) {
  requireTmdbKey();
  const cleanType = String(type || 'movie').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const safePage = Math.max(1, Math.min(20, Number(page) || 1));
  const cleanGenre = /^\d+$/.test(String(genre || '').trim()) ? String(genre).trim() : '';
  const safeSort = /^[a-z_]+\.(asc|desc)$/.test(String(sort || '')) ? String(sort) : 'popularity.desc';

  const cacheKey = `tmdb:discover:${cleanType}:${cleanGenre}:${safeSort}:${safePage}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const [genreMaps, data] = await Promise.all([
    getTmdbGenreMaps(),
    fetchTmdb(`/discover/${cleanType}`, {
      language: 'en-US',
      sort_by: safeSort,
      with_genres: cleanGenre || undefined,
      'vote_count.gte': safeSort === 'vote_average.desc' ? 200 : undefined,
      include_adult: false,
      page: safePage
    })
  ]);

  const movies = (data.results || [])
    .map((item) => normalizeTmdbItem(item, cleanType, genreMaps))
    .filter((movie) => isValidTmdbMovie(movie));
  return cache.set(cacheKey, {
    provider: 'TMDB API',
    genre: cleanGenre || cleanType,
    genreLabel: cleanType === 'tv' ? 'TV Series' : 'Movies',
    page: safePage,
    total: data.total_results || movies.length,
    totalPages: Math.min(data.total_pages || 1, 20),
    movies
  });
}

export async function searchTmdbMulti({ query = '', page = 1 } = {}) {
  requireTmdbKey();
  const cleaned = String(query || '').trim();
  if (!cleaned) return listTmdbTrending({ page });

  const safePage = Math.max(1, Math.min(20, Number(page) || 1));
  const cacheKey = `tmdb:multi:${cleaned.toLowerCase()}:${safePage}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const [genreMaps, data] = await Promise.all([
    getTmdbGenreMaps(),
    fetchTmdb('/search/multi', {
      query: cleaned,
      include_adult: false,
      language: 'en-US',
      page: safePage
    })
  ]);

  const movies = (data.results || [])
    .filter((item) => item.media_type === 'movie' || item.media_type === 'tv')
    .map((item) => normalizeTmdbItem(item, item.media_type, genreMaps));

  return cache.set(cacheKey, {
    provider: 'TMDB API',
    query: cleaned,
    page: safePage,
    total: data.total_results || movies.length,
    totalPages: Math.min(data.total_pages || 1, 20),
    movies
  });
}

export async function getTmdbItemDetail(type, id) {
  requireTmdbKey();
  const cleanType = String(type || 'movie').toLowerCase() === 'tv' ? 'tv' : 'movie';
  if (!/^\d{1,12}$/.test(String(id || ''))) {
    const err = new Error('Invalid TMDB ID');
    err.status = 400;
    throw err;
  }

  const cacheKey = `tmdb:detail:${cleanType}:${id}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const [genreMaps, data] = await Promise.all([
    getTmdbGenreMaps(),
    fetchTmdb(`/${cleanType}/${encodeURIComponent(id)}`, {
      language: 'en-US',
      append_to_response: 'credits,videos,similar,recommendations'
    })
  ]);

  const director =
    cleanType === 'tv'
      ? (data.created_by || []).map((c) => c.name).filter(Boolean).slice(0, 2).join(', ') || 'TMDB Series'
      : (data.credits?.crew || []).find((c) => c.job === 'Director')?.name || 'TMDB Feature';
  const cast = (data.credits?.cast || []).slice(0, 12).map((c) => c.name);
  const keyJobs = new Set(['Director', 'Writer', 'Screenplay', 'Story', 'Producer', 'Executive Producer']);
  const seenCrew = new Set();
  const crew = [];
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
  const seenRelated = new Set();
  const related = [];
  for (const item of relatedRaw) {
    if (!item?.id || seenRelated.has(item.id)) continue;
    seenRelated.add(item.id);
    const norm = normalizeTmdbItem(item, cleanType, genreMaps);
    if (!isValidTmdbMovie(norm)) continue;
    related.push(norm);
    if (related.length >= 12) break;
  }

  return cache.set(cacheKey, {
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
  });
}

export async function getTmdbSeasonDetail(id, seasonNumber) {
  requireTmdbKey();
  if (!/^\d{1,12}$/.test(String(id || ''))) {
    const err = new Error('Invalid TMDB TV ID');
    err.status = 400;
    throw err;
  }
  const safeSeason = Math.max(1, Math.min(99, Math.floor(Number(seasonNumber)) || 1));
  const cacheKey = `tmdb:tv:${id}:season:${safeSeason}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const data = await fetchTmdb(`/tv/${encodeURIComponent(id)}/season/${safeSeason}`, {
    language: 'en-US'
  });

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

  return cache.set(
    cacheKey,
    {
      seasonNumber: Number(data.season_number) || safeSeason,
      name: data.name || `Season ${safeSeason}`,
      overview: data.overview || '',
      episodes
    },
    15 * 60 * 1000
  );
}

function normalizeTmdbMovie(m, genreLookup = new Map()) {
  const year = m.release_date ? Number(m.release_date.slice(0, 4)) : null;
  const genres = Array.isArray(m.genres)
    ? m.genres.map((g) => g.name)
    : (m.genre_ids || []).map((id) => genreLookup.get(id)).filter(Boolean);
  return {
    id: String(m.id),
    source: 'tmdb',
    playable: true,
    playbackType: 'trailer',
    title: m.title || m.original_title || 'Untitled',
    year: year && !Number.isNaN(year) ? year : null,
    director: 'TMDB Catalog',
    genres: genres.length ? genres.slice(0, 3) : ['Feature Film'],
    summary: m.overview || 'No synopsis available.',
    posterUrl: m.poster_path ? `https://image.tmdb.org/t/p/w342${m.poster_path}` : null,
    backdropUrl: m.backdrop_path ? `https://image.tmdb.org/t/p/w1280${m.backdrop_path}` : null,
    rating: m.vote_average ? Number((m.vote_average / 2).toFixed(1)) : null,
    tmdbScore: m.vote_average ? Number(m.vote_average.toFixed(1)) : null,
    runtimeMinutes: m.runtime || null,
    externalUrl: `https://www.themoviedb.org/movie/${m.id}`
  };
}

export async function listReleaseMovies({ genre = 'all', page = 1 } = {}) {
  const genreCfg = APPLE_GENRES.find((g) => g.id === genre) || APPLE_GENRES[0];
  const safePage = Math.max(1, Math.min(10, Number(page) || 1));

  if (runtimeTmdbKey) {
    const cacheKey = `tmdb:list:${genreCfg.id}:${safePage}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;

    const genreList = await fetchTmdb('/genre/movie/list', { language: 'en-US' });
    const genreLookup = new Map((genreList.genres || []).map((g) => [g.id, g.name]));
    const data = genreCfg.tmdbId
      ? await fetchTmdb('/discover/movie', { with_genres: genreCfg.tmdbId, sort_by: 'popularity.desc', page: safePage })
      : await fetchTmdb('/trending/movie/week', { page: safePage });

    return cache.set(cacheKey, {
      provider: 'TMDB API',
      genre: genreCfg.id,
      genreLabel: genreCfg.label,
      page: safePage,
      total: data.total_results || 0,
      totalPages: Math.min(data.total_pages || 1, 20),
      movies: (data.results || []).map((m) => normalizeTmdbMovie(m, genreLookup))
    });
  }

  const cacheKey = `apple:list:${genreCfg.id}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const endpoint =
    genreCfg.id === 'all'
      ? 'https://itunes.apple.com/us/rss/topmovies/limit=40/json'
      : `https://itunes.apple.com/us/rss/topmovies/limit=36/genre=${encodeURIComponent(genreCfg.id)}/json`;
  const data = await fetchJsonWithTimeout(endpoint);
  const rawEntries = data.feed?.entry;
  const entries = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : [];
  const movies = entries.map(normalizeAppleEntry).filter((m) => m.id);

  return cache.set(cacheKey, {
    provider: 'Apple TV Live Feed',
    genre: genreCfg.id,
    genreLabel: genreCfg.label,
    page: 1,
    total: movies.length,
    totalPages: 1,
    movies
  });
}

export async function searchReleaseMovies({ query = '' } = {}) {
  const cleaned = String(query || '').trim();
  if (!cleaned) return listReleaseMovies({ genre: 'all' });

  if (runtimeTmdbKey) {
    const cacheKey = `tmdb:search:${cleaned.toLowerCase()}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;
    const genreList = await fetchTmdb('/genre/movie/list', { language: 'en-US' });
    const genreLookup = new Map((genreList.genres || []).map((g) => [g.id, g.name]));
    const data = await fetchTmdb('/search/movie', { query: cleaned, include_adult: false });
    return cache.set(cacheKey, {
      provider: 'TMDB API',
      query: cleaned,
      total: data.total_results || 0,
      movies: (data.results || []).slice(0, 24).map((m) => normalizeTmdbMovie(m, genreLookup))
    });
  }

  const cacheKey = `imdb:search:${cleaned.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const slug = cleaned.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const firstChar = /^[a-z0-9]/.test(slug) ? slug[0] : 'a';
  const [imdbResult, topFeed] = await Promise.allSettled([
    fetchJsonWithTimeout(`https://v3.sg.media-imdb.com/suggestion/${firstChar}/${encodeURIComponent(slug || 'movie')}.json`),
    listReleaseMovies({ genre: 'all' })
  ]);

  const results = [];
  const seen = new Set();

  if (topFeed.status === 'fulfilled') {
    const qLower = cleaned.toLowerCase();
    for (const m of topFeed.value.movies) {
      if (m.title.toLowerCase().includes(qLower) || m.director.toLowerCase().includes(qLower)) {
        seen.add(m.title.toLowerCase());
        results.push(m);
      }
    }
  }

  if (imdbResult.status === 'fulfilled') {
    for (const item of imdbResult.value.d || []) {
      if (!item.id || !item.id.startsWith('tt')) continue;
      if (item.qid && !['movie', 'tvMovie', 'short'].includes(item.qid)) continue;
      const titleKey = (item.l || '').toLowerCase();
      if (seen.has(titleKey)) continue;
      seen.add(titleKey);
      results.push({
        id: item.id,
        source: 'imdb',
        playable: false,
        playbackType: 'external',
        title: item.l || item.id,
        year: item.y || null,
        director: item.s || 'IMDb Feature Film',
        genres: [item.q === 'tvMovie' ? 'TV Movie' : 'Feature Film'],
        summary: item.s ? `Starring ${item.s}.` : 'Feature film indexed via IMDb.',
        posterUrl: item.i?.imageUrl || null,
        rating: null,
        runtimeMinutes: null,
        externalUrl: `https://www.imdb.com/title/${encodeURIComponent(item.id)}/`
      });
    }
  }

  return cache.set(cacheKey, {
    provider: 'Apple TV + IMDb Live Search',
    query: cleaned,
    total: results.length,
    movies: results
  });
}

export async function getReleaseMovieDetail(source, id) {
  if (!['apple', 'imdb', 'tmdb'].includes(source)) {
    const err = new Error('Unsupported movie source');
    err.status = 400;
    throw err;
  }
  if (!/^[A-Za-z0-9_-]{2,40}$/.test(id)) {
    const err = new Error('Invalid movie ID');
    err.status = 400;
    throw err;
  }

  const cacheKey = `rel:detail:${source}:${id}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  if (source === 'tmdb' && runtimeTmdbKey) {
    const data = await fetchTmdb(`/movie/${encodeURIComponent(id)}`, {
      append_to_response: 'credits,videos,similar'
    });
    const director = (data.credits?.crew || []).find((c) => c.job === 'Director')?.name || 'TMDB Catalog';
    const cast = (data.credits?.cast || []).slice(0, 6).map((c) => c.name);
    const ytTrailer = (data.videos?.results || []).find(
      (v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser')
    );
    return cache.set(cacheKey, {
      ...normalizeTmdbMovie(data),
      director,
      cast,
      youtubeKey: ytTrailer?.key || null,
      streams: [],
      subtitles: [],
      related: (data.similar?.results || []).slice(0, 6).map((m) => normalizeTmdbMovie(m))
    });
  }

  if (source === 'apple') {
    const [lookup, feed] = await Promise.all([
      fetchJsonWithTimeout(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&country=us`),
      listReleaseMovies({ genre: 'all' }).catch(() => ({ movies: [] }))
    ]);
    const item = lookup.results?.[0];
    const fromFeed = feed.movies.find((m) => m.id === id);
    if (!item && !fromFeed) {
      const err = new Error('Release not found');
      err.status = 404;
      throw err;
    }
    const trailerUrl = item?.previewUrl || fromFeed?.trailerUrl || null;
    const detail = {
      id,
      source: 'apple',
      playable: Boolean(trailerUrl),
      playbackType: 'trailer',
      title: item?.trackName || fromFeed?.title || 'Untitled',
      year: item?.releaseDate ? Number(item.releaseDate.slice(0, 4)) : fromFeed?.year || null,
      director: item?.artistName || fromFeed?.director || 'Featured Release',
      genres: [item?.primaryGenreName || fromFeed?.genres?.[0] || 'New Release'],
      summary: item?.longDescription || fromFeed?.summary || 'Official release from the Apple TV catalog.',
      posterUrl: upscaleApplePoster(item?.artworkUrl100) || fromFeed?.posterUrl || null,
      contentRating: item?.contentAdvisoryRating || null,
      runtimeMinutes: item?.trackTimeMillis ? Math.round(item.trackTimeMillis / 60000) : null,
      price: item?.trackPrice ? `$${item.trackPrice}` : fromFeed?.price || null,
      externalUrl: item?.trackViewUrl || fromFeed?.externalUrl || null,
      streams: trailerUrl
        ? [{ label: 'Official HD Trailer', url: trailerUrl, format: 'video/mp4', width: null, height: null, sizeBytes: 0, durationSeconds: 0 }]
        : [],
      subtitles: [],
      related: feed.movies.filter((m) => m.id !== id).slice(0, 6)
    };
    return cache.set(cacheKey, detail);
  }

  return cache.set(cacheKey, {
    id,
    source: 'imdb',
    playable: false,
    playbackType: 'external',
    title: id,
    year: null,
    director: 'IMDb Catalog',
    genres: ['Feature Film'],
    summary: 'View full theatrical details, cast, and legal streaming options on IMDb.',
    posterUrl: null,
    externalUrl: `https://www.imdb.com/title/${encodeURIComponent(id)}/`,
    streams: [],
    subtitles: [],
    related: []
  });
}
