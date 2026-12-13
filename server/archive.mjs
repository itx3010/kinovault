import { TtlCache, fetchJsonWithTimeout } from './cache.mjs';

const cache = new TtlCache(10 * 60 * 1000, 400);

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

export const ARCHIVE_GENRES = [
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

const SORT_MAP = {
  popular: 'downloads desc',
  rating: 'avg_rating desc',
  newest: 'year desc',
  title: 'titleSorter asc'
};

export function isValidArchiveId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9._-]{2,120}$/.test(id);
}

function stripHtml(value) {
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

function isBlockedItem(doc) {
  const haystack = [
    doc.title,
    doc.identifier,
    Array.isArray(doc.subject) ? doc.subject.join(' ') : doc.subject
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return BLOCKED_TERMS.some((term) => haystack.includes(term));
}

function parseRuntimeMinutes(runtime) {
  if (!runtime) return null;
  const raw = Array.isArray(runtime) ? runtime[0] : String(runtime);
  const hhmmss = raw.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (hhmmss) {
    const a = Number(hhmmss[1]);
    const b = Number(hhmmss[2]);
    if (hhmmss[3] !== undefined) return a * 60 + b;
    return a;
  }
  const num = parseFloat(raw);
  if (!Number.isNaN(num) && num > 0) {
    return num > 400 ? Math.round(num / 60) : Math.round(num);
  }
  return null;
}

function extractGenreTags(subject, fallbackGenre) {
  const list = Array.isArray(subject)
    ? subject
    : typeof subject === 'string'
      ? subject.split(/[;,]/)
      : [];
  const cleaned = list
    .map((s) => String(s).trim())
    .filter((s) => s.length >= 3 && s.length <= 28 && !/^feature/i.test(s) && !/^public domain/i.test(s))
    .slice(0, 3);
  if (cleaned.length > 0) return cleaned;
  return fallbackGenre ? [fallbackGenre] : ['Feature Film'];
}

function normalizeArchiveDoc(doc, fallbackGenre = 'Classic') {
  const id = doc.identifier;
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

export async function listArchiveMovies({ genre = 'featured', sort = 'popular', page = 1, limit = 24 } = {}) {
  const genreConfig = ARCHIVE_GENRES.find((g) => g.id === genre) || ARCHIVE_GENRES[0];
  const sortExpr = SORT_MAP[sort] || SORT_MAP.popular;
  const safePage = Math.max(1, Math.min(20, Number(page) || 1));
  const safeLimit = Math.max(6, Math.min(48, Number(limit) || 24));
  const cacheKey = `ia:list:${genreConfig.id}:${sortExpr}:${safePage}:${safeLimit}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const fetchRows = safeLimit + 8;
  const params = new URLSearchParams();
  params.set('q', genreConfig.query);
  for (const field of ['identifier', 'title', 'year', 'creator', 'description', 'downloads', 'subject', 'avg_rating', 'num_reviews', 'runtime']) {
    params.append('fl[]', field);
  }
  params.append('sort[]', sortExpr);
  params.set('rows', String(fetchRows));
  params.set('page', String(safePage));
  params.set('output', 'json');

  const data = await fetchJsonWithTimeout(`https://archive.org/advancedsearch.php?${params.toString()}`);
  const docs = (data.response?.docs || []).filter((doc) => doc.identifier && !isBlockedItem(doc));
  const movies = docs.slice(0, safeLimit).map((doc) => normalizeArchiveDoc(doc, genreConfig.label));
  const total = Number(data.response?.numFound || movies.length);

  return cache.set(cacheKey, {
    provider: 'Internet Archive Feature Films',
    genre: genreConfig.id,
    genreLabel: genreConfig.label,
    page: safePage,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    movies
  });
}

export async function searchArchiveMovies({ query = '', page = 1, limit = 24 } = {}) {
  const cleaned = String(query || '').trim().replace(/[()":\\[\]{}^~*?]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return listArchiveMovies({ genre: 'featured', page, limit });
  }
  const safePage = Math.max(1, Math.min(10, Number(page) || 1));
  const safeLimit = Math.max(6, Math.min(48, Number(limit) || 24));
  const cacheKey = `ia:search:${cleaned.toLowerCase()}:${safePage}:${safeLimit}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const luceneQuery = `collection:(feature_films OR silent_films OR animationandcartoons) AND mediatype:(movies) AND format:(MPEG4) AND (title:(${cleaned}) OR creator:(${cleaned}) OR subject:(${cleaned}))`;
  const params = new URLSearchParams();
  params.set('q', luceneQuery);
  for (const field of ['identifier', 'title', 'year', 'creator', 'description', 'downloads', 'subject', 'avg_rating', 'num_reviews', 'runtime']) {
    params.append('fl[]', field);
  }
  params.append('sort[]', 'downloads desc');
  params.set('rows', String(safeLimit + 6));
  params.set('page', String(safePage));
  params.set('output', 'json');

  const data = await fetchJsonWithTimeout(`https://archive.org/advancedsearch.php?${params.toString()}`);
  const docs = (data.response?.docs || []).filter((doc) => doc.identifier && !isBlockedItem(doc));
  const movies = docs.slice(0, safeLimit).map((doc) => normalizeArchiveDoc(doc, 'Feature Film'));
  const total = Number(data.response?.numFound || movies.length);

  return cache.set(cacheKey, {
    provider: 'Internet Archive Feature Films',
    query: cleaned,
    page: safePage,
    total,
    totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    movies
  });
}

function encodeArchivePath(fileName) {
  return fileName
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function classifyStream(file, identifier) {
  const width = Number(file.width) || 0;
  const height = Number(file.height) || 0;
  const sizeBytes = Number(file.size) || 0;
  const durationSeconds = Math.round(Number(file.length) || 0);
  const format = String(file.format || 'MPEG4');
  const lowerName = file.name.toLowerCase();
  const is512 = /512kb/i.test(format) || /_512kb\.mp4$/i.test(lowerName);
  const isH264 = /h\.?264|mpeg4/i.test(format) || lowerName.endsWith('.mp4');

  let qualityLabel = 'Standard MP4';
  if (height >= 1000) qualityLabel = `HD ${height}p MP4`;
  else if (height >= 700) qualityLabel = `HD ${height}p MP4`;
  else if (height >= 450 && !is512) qualityLabel = `${height}p MP4`;
  else if (is512) qualityLabel = 'Fast Stream (512kb MP4)';
  else if (lowerName.endsWith('.webm')) qualityLabel = 'WebM Stream';
  else if (lowerName.endsWith('.ogv')) qualityLabel = 'Ogg Video';

  const score =
    (isH264 ? 1000 : 200) +
    (is512 ? -150 : 250) +
    Math.min(height, 1080) +
    Math.min(Math.round(sizeBytes / (10 * 1024 * 1024)), 200);

  return {
    name: file.name,
    label: qualityLabel,
    format,
    width: width || null,
    height: height || null,
    sizeBytes,
    durationSeconds,
    url: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeArchivePath(file.name)}`,
    score
  };
}

export async function getArchiveMovieDetail(identifier) {
  if (!isValidArchiveId(identifier)) {
    const err = new Error('Invalid movie identifier');
    err.status = 400;
    throw err;
  }

  const cacheKey = `ia:detail:${identifier}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const data = await fetchJsonWithTimeout(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
  if (!data || !data.metadata || !data.metadata.identifier) {
    const err = new Error('Movie not found on Internet Archive');
    err.status = 404;
    throw err;
  }

  const meta = data.metadata;
  const files = Array.isArray(data.files) ? data.files : [];

  const videoCandidates = files
    .filter((f) => {
      if (!f.name || f.source === 'metadata') return false;
      const lower = f.name.toLowerCase();
      if (!/\.(mp4|webm|ogv)$/i.test(lower)) return false;
      if (Number(f.size || 0) < 200000) return false;
      return true;
    })
    .map((f) => classifyStream(f, identifier))
    .sort((a, b) => b.score - a.score);

  const uniqueStreams = [];
  const seenLabels = new Set();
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
    .filter((f) => f.name && /\.(vtt|srt)$/i.test(f.name))
    .slice(0, 4)
    .map((f, index) => ({
      label: f.name.replace(/\.[^.]+$/, '').slice(-24) || `Captions ${index + 1}`,
      lang: 'en',
      format: f.name.toLowerCase().endsWith('.vtt') ? 'vtt' : 'srt',
      url: `/api/subtitle/${encodeURIComponent(identifier)}/${encodeURIComponent(f.name)}`
    }));

  const primaryStream = uniqueStreams[0] || null;
  const durationMinutes =
    primaryStream && primaryStream.durationSeconds > 60
      ? Math.round(primaryStream.durationSeconds / 60)
      : parseRuntimeMinutes(meta.runtime);

  const yearNum = meta.year ? parseInt(String(meta.year).slice(0, 4), 10) : meta.date ? parseInt(String(meta.date).slice(0, 4), 10) : null;
  const directorRaw = Array.isArray(meta.creator) ? meta.creator[0] : meta.creator;
  const genres = extractGenreTags(meta.subject, 'Feature Film');

  let related = [];
  try {
    const matchedGenre = ARCHIVE_GENRES.find((g) =>
      genres.some((tag) => tag.toLowerCase().includes(g.id) || g.label.toLowerCase().includes(tag.toLowerCase()))
    );
    const relList = await listArchiveMovies({ genre: matchedGenre ? matchedGenre.id : 'featured', limit: 9 });
    related = relList.movies.filter((m) => m.id !== identifier).slice(0, 6);
  } catch {
    related = [];
  }

  const detail = {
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
    licenseUrl: meta.licenseurl || null,
    language: Array.isArray(meta.language) ? meta.language[0] : meta.language || 'English',
    externalUrl: `https://archive.org/details/${encodeURIComponent(identifier)}`,
    streams: uniqueStreams,
    subtitles,
    related
  };

  return cache.set(cacheKey, detail);
}
