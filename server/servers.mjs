import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const VALID_REFERRERS = new Set([
  'no-referrer',
  'no-referrer-when-downgrade',
  'origin',
  'origin-when-cross-origin',
  'same-origin',
  'strict-origin',
  'strict-origin-when-cross-origin',
  'unsafe-url'
]);

const DEFAULT_CONFIG = {
  servers: [
    {
      name: 'Server 1',
      movie: 'https://example.com/movie/{id}?autoplay={autoplay}&start={start}',
      tv: 'https://example.com/tv/{id}/{season}/{episode}?autoplay={autoplay}&start={start}',
      referrer: 'no-referrer'
    }
  ],
  backups: []
};

let cachedPath = '';
let cachedMtime = 0;
let cachedConfig = null;

function sanitizeReferrer(value) {
  const normalized = String(value || '').trim().toLowerCase();
  return VALID_REFERRERS.has(normalized) ? normalized : 'no-referrer';
}

function getServersConfigPaths() {
  const serverDir = join(process.cwd(), 'server');
  return {
    primary: join(serverDir, 'servers.json'),
    example: join(serverDir, 'servers.example.json')
  };
}

export function loadServersConfig() {
  const { primary, example } = getServersConfigPaths();
  const targetPath = existsSync(primary) ? primary : existsSync(example) ? example : '';

  if (!targetPath) {
    return { source: 'default', config: DEFAULT_CONFIG };
  }

  const mtime = statSync(targetPath).mtimeMs;
  if (cachedConfig && cachedPath === targetPath && cachedMtime === mtime) {
    return {
      source: targetPath.endsWith('servers.json') ? 'servers.json' : 'servers.example.json',
      config: cachedConfig
    };
  }

  try {
    const raw = JSON.parse(readFileSync(targetPath, 'utf8'));
    const config = {
      servers: Array.isArray(raw.servers) ? raw.servers : [],
      backups: Array.isArray(raw.backups) ? raw.backups : []
    };
    cachedPath = targetPath;
    cachedMtime = mtime;
    cachedConfig = config;
    return {
      source: targetPath.endsWith('servers.json') ? 'servers.json' : 'servers.example.json',
      config
    };
  } catch {
    return { source: 'default', config: DEFAULT_CONFIG };
  }
}

function renderTemplate(template, tokens) {
  if (typeof template !== 'string' || !template.trim()) return null;
  const replaced = template.replace(/\{(id|season|episode|autoplay|autoplayBit|start|title|uiScale)\}/g, (_, key) =>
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

function normalizeServerList(entries, type, tokens) {
  const results = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    const template = type === 'tv' ? entry.tv : entry.movie;
    const url = renderTemplate(template, tokens);
    if (!url) continue;
    results.push({
      name: String(entry.name || `Server ${results.length + 1}`).trim(),
      url,
      referrer: sanitizeReferrer(entry.referrer),
      sandbox: typeof entry.sandbox === 'boolean' ? entry.sandbox : true
    });
  }
  return results;
}

export function resolvePlayerServers({
  type = 'movie',
  id = '',
  season = 1,
  episode = 1,
  autoplay = 'true',
  start = 0,
  title = '',
  uiScale = '1'
} = {}) {
  const cleanType = String(type || '').toLowerCase();
  if (cleanType !== 'movie' && cleanType !== 'tv') {
    const err = new Error('Invalid media type. Expected "movie" or "tv".');
    err.status = 400;
    throw err;
  }

  const cleanId = String(id || '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(cleanId)) {
    const err = new Error('Invalid or missing media ID.');
    err.status = 400;
    throw err;
  }

  const safeSeason = Math.max(1, Math.min(99, Math.floor(Number(season)) || 1));
  const safeEpisode = Math.max(1, Math.min(999, Math.floor(Number(episode)) || 1));
  const autoplayBool = String(autoplay).toLowerCase() !== 'false' && String(autoplay) !== '0';
  const safeStart = Math.max(0, Math.floor(Number(start)) || 0);
  const safeTitle = String(title || '').trim().slice(0, 160);
  const safeUiScale = String(uiScale || '1').trim().slice(0, 16) || '1';

  const tokens = {
    id: cleanId,
    season: String(safeSeason),
    episode: String(safeEpisode),
    autoplay: autoplayBool ? 'true' : 'false',
    autoplayBit: autoplayBool ? '1' : '0',
    start: String(safeStart),
    title: safeTitle,
    uiScale: safeUiScale
  };

  const { source, config } = loadServersConfig();

  return {
    configSource: source,
    type: cleanType,
    id: cleanId,
    season: safeSeason,
    episode: safeEpisode,
    servers: normalizeServerList(config.servers, cleanType, tokens),
    backups: normalizeServerList(config.backups, cleanType, tokens)
  };
}
