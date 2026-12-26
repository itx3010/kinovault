import http from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APPLE_GENRES,
  TMDB_CATALOG_FILTERS,
  discoverTmdbCatalog,
  filterTop10Movies,
  findByImdbId,
  getProviderStatus,
  getReleaseMovieDetail,
  getTmdbItemDetail,
  getTmdbSeasonDetail,
  getTmdbTop10,
  listReleaseMovies,
  listTmdbTrending,
  searchReleaseMovies,
  searchTmdbMulti,
  updateTmdbKey
} from './releases.mjs';
import { handleLiveStreamProxy, listLiveChannels } from './liveChannels.mjs';
import { resolvePlayerServers } from './servers.mjs';

const DIST_DIR = process.env.KINOVAULT_DIST_DIR || join(process.cwd(), 'dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2'
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function serveStaticFile(res, pathname) {
  if (!existsSync(DIST_DIR)) {
    sendJson(res, 200, {
      name: 'KinoVault API',
      message: 'API server is running. Run npm run build to serve the production web app, or npm run dev for development.'
    });
    return;
  }

  const safePath = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = join(DIST_DIR, safePath);
  if (!filePath.startsWith(DIST_DIR) || !existsSync(filePath) || statSync(filePath).isDirectory()) {
    filePath = join(DIST_DIR, 'index.html');
  }

  const ext = extname(filePath).toLowerCase();
  const content = readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable'
  });
  res.end(content);
}

export function createAppServer() {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const { pathname, searchParams } = url;

      if (pathname === '/api/health' && req.method === 'GET') {
        return sendJson(res, 200, {
          status: 'ok',
          timestamp: new Date().toISOString(),
          providers: getProviderStatus()
        });
      }

      if (pathname === '/api/genres' && req.method === 'GET') {
        return sendJson(res, 200, {
          releases: APPLE_GENRES.map(({ id, label }) => ({ id, label })),
          tmdb: TMDB_CATALOG_FILTERS.map(({ id, label, mediaType, genreId }) => ({ id, label, mediaType, genreId }))
        });
      }

      if (pathname === '/api/provider' && req.method === 'GET') {
        return sendJson(res, 200, getProviderStatus());
      }

      if (pathname === '/api/provider' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = await updateTmdbKey(body.tmdbKey || '');
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/live/channels' && req.method === 'GET') {
        const result = await listLiveChannels({
          q: searchParams.get('q') || '',
          category: searchParams.get('category') || '',
          country: searchParams.get('country') || '',
          httpsOnly: searchParams.get('httpsOnly') === '1' || searchParams.get('httpsOnly') === 'true',
          page: searchParams.get('page') || 1,
          limit: searchParams.get('limit') || 48,
          refresh: searchParams.get('refresh') === '1'
        });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/live/proxy' && req.method === 'GET') {
        const targetUrl = searchParams.get('url') || '';
        return await handleLiveStreamProxy(req, res, targetUrl);
      }

      if (pathname === '/api/player/resolve' && req.method === 'GET') {
        const result = resolvePlayerServers({
          type: searchParams.get('type') || 'movie',
          id: searchParams.get('id') || '',
          season: searchParams.get('season') || 1,
          episode: searchParams.get('episode') || 1,
          autoplay: searchParams.get('autoplay') ?? 'true',
          start: searchParams.get('start') || 0,
          title: searchParams.get('title') || '',
          uiScale: searchParams.get('uiScale') || '1'
        });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/tmdb/top10' && req.method === 'GET') {
        const result = await getTmdbTop10({
          type: searchParams.get('type') || 'movie',
          range: searchParams.get('range') || 'week'
        });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/tmdb/trending' && req.method === 'GET') {
        const result = await listTmdbTrending({
          page: searchParams.get('page') || 1
        });
        const movies = searchParams.get('top10') === '1' ? filterTop10Movies(result.movies, 10) : result.movies;
        return sendJson(res, 200, { ...result, movies });
      }

      if (pathname === '/api/tmdb/discover' && req.method === 'GET') {
        const result = await discoverTmdbCatalog({
          type: searchParams.get('type') || 'movie',
          genre: searchParams.get('genre') || '',
          sort: searchParams.get('sort') || 'popularity.desc',
          page: searchParams.get('page') || 1
        });
        const movies = searchParams.get('top10') === '1' ? filterTop10Movies(result.movies, 10) : result.movies;
        return sendJson(res, 200, { ...result, movies });
      }

      if (pathname === '/api/tmdb/search' && req.method === 'GET') {
        const result = await searchTmdbMulti({
          query: searchParams.get('q') || '',
          page: searchParams.get('page') || 1
        });
        return sendJson(res, 200, result);
      }

      const tmdbSeasonMatch = pathname.match(/^\/api\/tmdb\/tv\/([^/]+)\/season\/(\d+)$/);
      if (tmdbSeasonMatch && req.method === 'GET') {
        const id = decodeURIComponent(tmdbSeasonMatch[1]);
        const seasonNum = Number(tmdbSeasonMatch[2]);
        const seasonDetail = await getTmdbSeasonDetail(id, seasonNum);
        return sendJson(res, 200, seasonDetail);
      }

      const tmdbDetailMatch = pathname.match(/^\/api\/tmdb\/detail\/(movie|tv)\/([^/]+)$/);
      if (tmdbDetailMatch && req.method === 'GET') {
        const mediaType = tmdbDetailMatch[1];
        const id = decodeURIComponent(tmdbDetailMatch[2]);
        const detail = await getTmdbItemDetail(mediaType, id);
        return sendJson(res, 200, detail);
      }

      if (pathname === '/api/tmdb/find' && req.method === 'GET') {
        const imdbParam = searchParams.get('imdbId') || searchParams.get('q') || '';
        const overrideKey = typeof req.headers['x-tmdb-key'] === 'string' ? req.headers['x-tmdb-key'] : '';
        const result = await findByImdbId(imdbParam, overrideKey);
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/releases/movies' && req.method === 'GET') {
        const result = await listReleaseMovies({
          genre: searchParams.get('genre') || 'all',
          page: searchParams.get('page') || 1
        });
        return sendJson(res, 200, result);
      }

      if (pathname === '/api/releases/search' && req.method === 'GET') {
        const result = await searchReleaseMovies({
          query: searchParams.get('q') || ''
        });
        return sendJson(res, 200, result);
      }

      const releaseDetailMatch = pathname.match(/^\/api\/releases\/movie\/([^/]+)\/([^/]+)$/);
      if (releaseDetailMatch && req.method === 'GET') {
        const source = decodeURIComponent(releaseDetailMatch[1]);
        const id = decodeURIComponent(releaseDetailMatch[2]);
        const detail = await getReleaseMovieDetail(source, id);
        return sendJson(res, 200, detail);
      }

      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { error: 'Endpoint not found' });
      }

      serveStaticFile(res, pathname);
    } catch (err) {
      const status = err && typeof err.status === 'number' ? err.status : 500;
      const message = status < 500 ? err.message : 'Unable to reach movie service right now. Please retry.';
      sendJson(res, status, { error: message });
    }
  });
}

const isEntrypoint = process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1]);
if (isEntrypoint) {
  const port = Number(process.env.PORT || 3001);
  const server = createAppServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`KinoVault server running at http://127.0.0.1:${port}`);
  });
}
