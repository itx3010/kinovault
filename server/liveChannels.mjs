import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TtlCache } from './cache.mjs';

const RESOLVED_LIVE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'live');

const CATALOG_TTL_MS = 30 * 60 * 1000;
const liveCache = new TtlCache(CATALOG_TTL_MS, 8);

const KNOWN_COUNTRIES = [
  { code: 'AR', name: 'Argentina' },
  { code: 'AT', name: 'Austria' },
  { code: 'AU', name: 'Australia' },
  { code: 'BR', name: 'Brazil' },
  { code: 'CA', name: 'Canada' },
  { code: 'CH', name: 'Switzerland' },
  { code: 'CL', name: 'Chile' },
  { code: 'DE', name: 'Germany' },
  { code: 'DK', name: 'Denmark' },
  { code: 'ES', name: 'Spain' },
  { code: 'FR', name: 'France' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'IN', name: 'India' },
  { code: 'IT', name: 'Italy' },
  { code: 'KR', name: 'South Korea' },
  { code: 'MX', name: 'Mexico' },
  { code: 'NO', name: 'Norway' },
  { code: 'NZ', name: 'New Zealand' },
  { code: 'SE', name: 'Sweden' },
  { code: 'US', name: 'United States' }
];

const QUALITY_RANK = {
  '2160p': 6,
  '1440p': 5,
  '1080p': 4,
  '720p': 3,
  '576p': 2,
  '480p': 1,
  '360p': 0
};

function qualityScore(quality) {
  if (!quality || typeof quality !== 'string') return -1;
  const clean = quality.trim().toLowerCase();
  if (clean in QUALITY_RANK) return QUALITY_RANK[clean];
  const m = clean.match(/(\d{3,4})p/);
  return m ? Math.min(6, Math.floor(Number(m[1]) / 360)) : -1;
}

function isPenalizedLabel(labels) {
  if (!Array.isArray(labels) || labels.length === 0) return false;
  return labels.some((label) => /geo-blocked|not 24\/7/i.test(String(label || '')));
}

function isDirectHlsUrl(url) {
  return /\.m3u8(\?|$)/i.test(String(url || ''));
}

const DEAD_UPSTREAM_HOST_PATTERN = /(^|\.)(cdn\.omxx\.net|stream\.ottlive\.co\.in)$|^31\.148\.48\.15$/i;

function isDeadUpstreamUrl(url) {
  try {
    return DEAD_UPSTREAM_HOST_PATTERN.test(new URL(url).hostname);
  } catch {
    return true;
  }
}

function isRedirectorUrl(url) {
  try {
    return new URL(url).hostname.toLowerCase() === 'jmp2.uk';
  } catch {
    return false;
  }
}

function streamBrowserScore(stream) {
  let score = 0;
  if (stream.https) score += 100;
  if (!stream.userAgent && !stream.referrer) score += 60;
  if (isDirectHlsUrl(stream.url)) score += 40;
  if (!isPenalizedLabel(stream.labels)) score += 20;
  if (isRedirectorUrl(stream.url)) score -= 80;
  score += Math.max(0, qualityScore(stream.quality));
  return score;
}

function normalizeUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function isSafeUpstreamUrl(rawUrl) {
  const normalized = normalizeUrl(rawUrl);
  if (!normalized) return false;
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return false;
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    return false;
  }
  if (host === '::1' || host === '0:0:0:0:0:0:0:1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return false;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return false;
    }
  }
  return true;
}

export function rewriteM3u8Playlist(playlistText, baseUrl, proxyPrefix = '/api/live/proxy?url=') {
  const lines = String(playlistText || '').split(/\r?\n/);
  return lines
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (_match, uriVal) => {
          try {
            const resolved = new URL(uriVal, baseUrl).toString();
            if (!isSafeUpstreamUrl(resolved)) return `URI="${uriVal}"`;
            return `URI="${proxyPrefix}${encodeURIComponent(resolved)}"`;
          } catch {
            return `URI="${uriVal}"`;
          }
        });
      }
      try {
        const resolved = new URL(trimmed, baseUrl).toString();
        if (!isSafeUpstreamUrl(resolved)) return line;
        return `${proxyPrefix}${encodeURIComponent(resolved)}`;
      } catch {
        return line;
      }
    })
    .join('\n');
}

export function buildLiveChannelCatalog({
  channels = [],
  streams = [],
  logos = [],
  categories = [],
  countries = []
}) {
  const channelMap = new Map();
  for (const ch of channels) {
    if (!ch || !ch.id || ch.is_nsfw) continue;
    channelMap.set(ch.id, ch);
  }

  const countryNameMap = new Map();
  for (const c of countries) {
    if (c && c.code && c.name) {
      countryNameMap.set(String(c.code).toUpperCase(), String(c.name));
    }
  }

  const categoryNameMap = new Map();
  for (const cat of categories) {
    if (cat && cat.id && cat.name) {
      categoryNameMap.set(String(cat.id).toLowerCase(), String(cat.name));
    }
  }

  const logoMap = new Map();
  for (const logo of logos) {
    if (!logo || !logo.channel || logo.in_use === false) continue;
    const url = normalizeUrl(logo.url);
    if (!url) continue;
    const existing = logoMap.get(logo.channel);
    const isHttps = url.startsWith('https://');
    if (!existing || (!existing.startsWith('https://') && isHttps)) {
      logoMap.set(logo.channel, url);
    }
  }

  const grouped = new Map();
  const seenUrlsPerChannel = new Map();

  for (const stream of streams) {
    if (!stream) continue;
    const rawUrl = normalizeUrl(stream.url);
    if (!rawUrl || isDeadUpstreamUrl(rawUrl)) continue;
    const url = toBrowserPlayableUrl(rawUrl);

    const rawChannelId = typeof stream.channel === 'string' && stream.channel.trim() ? stream.channel.trim() : '';
    const matched = rawChannelId ? channelMap.get(rawChannelId) : null;
    if (rawChannelId && !matched) {
      const existsAsNsfw = channels.some((c) => c && c.id === rawChannelId && c.is_nsfw);
      if (existsAsNsfw) continue;
    }

    const fallbackTitle = typeof stream.title === 'string' ? stream.title.trim() : '';
    if (!matched && !fallbackTitle) continue;

    const key = matched
      ? matched.id
      : `standalone:${fallbackTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64)}`;

    let urlSet = seenUrlsPerChannel.get(key);
    if (!urlSet) {
      urlSet = new Set();
      seenUrlsPerChannel.set(key, urlSet);
    }
    if (urlSet.has(url)) continue;
    urlSet.add(url);

    const streamEntry = {
      url,
      quality: typeof stream.quality === 'string' && stream.quality.trim() ? stream.quality.trim() : null,
      title: fallbackTitle || null,
      labels: Array.isArray(stream.labels) ? stream.labels.filter((l) => typeof l === 'string' && l.trim()) : [],
      https: url.startsWith('https://'),
      referrer: typeof stream.referrer === 'string' && stream.referrer.trim() ? stream.referrer.trim() : null,
      userAgent: typeof stream.user_agent === 'string' && stream.user_agent.trim() ? stream.user_agent.trim() : null
    };

    let record = grouped.get(key);
    if (!record) {
      const countryCode = matched?.country ? String(matched.country).toUpperCase() : 'INT';
      const cats =
        Array.isArray(matched?.categories) && matched.categories.length > 0
          ? matched.categories.map((c) => String(c).toLowerCase()).filter(Boolean)
          : ['general'];
      const website = matched?.website ? normalizeUrl(matched.website) || null : null;
      record = {
        id: key,
        name: matched?.name || fallbackTitle,
        altNames: Array.isArray(matched?.alt_names) ? matched.alt_names : [],
        country: countryCode,
        countryName: countryNameMap.get(countryCode) || (countryCode === 'INT' ? 'International' : countryCode),
        categories: cats,
        logoUrl: matched ? logoMap.get(matched.id) || null : null,
        network: matched?.network || null,
        website,
        streams: [],
        quality: null,
        hasHttps: false
      };
      grouped.set(key, record);
    }

    record.streams.push(streamEntry);
    if (streamEntry.https) record.hasHttps = true;
  }

  const list = [];
  const categoryCounts = new Map();
  const countryCounts = new Map();

  for (const ch of grouped.values()) {
    ch.streams.sort((a, b) => {
      const sDiff = streamBrowserScore(b) - streamBrowserScore(a);
      if (sDiff !== 0) return sDiff;
      return a.url.localeCompare(b.url);
    });

    ch.quality = ch.streams.find((s) => s.quality)?.quality || null;

    const searchBlob = [ch.name, ...ch.altNames, ch.network || '', ch.country, ch.countryName, ...ch.categories]
      .join(' ')
      .toLowerCase();

    for (const catId of ch.categories) {
      categoryCounts.set(catId, (categoryCounts.get(catId) || 0) + 1);
    }
    countryCounts.set(ch.country, (countryCounts.get(ch.country) || 0) + 1);

    list.push({
      id: ch.id,
      name: ch.name,
      country: ch.country,
      countryName: ch.countryName,
      categories: ch.categories,
      logoUrl: ch.logoUrl,
      network: ch.network,
      website: ch.website,
      streams: ch.streams,
      quality: ch.quality,
      hasHttps: ch.hasHttps,
      _search: searchBlob
    });
  }

  list.sort((a, b) => {
    const aTop = a.streams[0] ? streamBrowserScore(a.streams[0]) : 0;
    const bTop = b.streams[0] ? streamBrowserScore(b.streams[0]) : 0;
    if (aTop !== bTop) return bTop - aTop;
    const aLogo = a.logoUrl ? 1 : 0;
    const bLogo = b.logoUrl ? 1 : 0;
    if (aLogo !== bLogo) return bLogo - aLogo;
    return a.name.localeCompare(b.name);
  });

  const categoryList = Array.from(categoryCounts.entries())
    .map(([id, count]) => ({
      id,
      name: categoryNameMap.get(id) || id.charAt(0).toUpperCase() + id.slice(1),
      count
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const countryList = Array.from(countryCounts.entries())
    .map(([code, count]) => ({
      code,
      name: countryNameMap.get(code) || (code === 'INT' ? 'International' : code),
      count
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  return {
    provider: 'Pluto TV + Samsung TV Plus + Plex Live TV + The Roku Channel',
    total: list.length,
    channels: list,
    categories: categoryList,
    countries: countryList,
    fetchedAt: Date.now()
  };
}

export function queryLiveChannels(catalog, options = {}) {
  const q = String(options.q || '').trim().toLowerCase();
  const category = String(options.category || '').trim().toLowerCase();
  const country = String(options.country || '').trim().toUpperCase();
  const httpsOnly = Boolean(options.httpsOnly);
  const page = Math.max(1, Number(options.page) || 1);
  const pageSize = Math.max(12, Math.min(120, Number(options.limit || options.pageSize) || 48));

  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const filtered = [];

  for (const ch of catalog.channels) {
    if (httpsOnly && !ch.hasHttps) continue;
    if (category && !ch.categories.includes(category)) continue;
    if (country && ch.country !== country) continue;
    if (tokens.length > 0 && !tokens.every((t) => ch._search.includes(t))) continue;

    if (httpsOnly) {
      const httpsStreams = ch.streams.filter((s) => s.https);
      if (httpsStreams.length === 0) continue;
      filtered.push({
        id: ch.id,
        name: ch.name,
        country: ch.country,
        countryName: ch.countryName,
        categories: ch.categories,
        logoUrl: ch.logoUrl,
        network: ch.network,
        website: ch.website,
        streams: httpsStreams,
        quality: httpsStreams.find((s) => s.quality)?.quality || ch.quality,
        hasHttps: true
      });
    } else {
      filtered.push({
        id: ch.id,
        name: ch.name,
        country: ch.country,
        countryName: ch.countryName,
        categories: ch.categories,
        logoUrl: ch.logoUrl,
        network: ch.network,
        website: ch.website,
        streams: ch.streams,
        quality: ch.quality,
        hasHttps: ch.hasHttps
      });
    }
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;

  return {
    provider: catalog.provider,
    total: catalog.total,
    filteredTotal: filtered.length,
    page: safePage,
    pageSize,
    totalPages,
    channels: filtered.slice(start, start + pageSize),
    categories: catalog.categories,
    countries: catalog.countries,
    fetchedAt: catalog.fetchedAt
  };
}

const FAST_PLAYLIST_BASE = 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists';

export const EXTRA_PLAYLIST_SOURCES = [
  { id: 'pluto-tv', name: 'Pluto TV', url: `${FAST_PLAYLIST_BASE}/plutotv_all.m3u` },
  { id: 'samsung-tv-plus', name: 'Samsung TV Plus', url: `${FAST_PLAYLIST_BASE}/samsungtvplus_all.m3u` },
  { id: 'plex', name: 'Plex Live TV', url: `${FAST_PLAYLIST_BASE}/plex_all.m3u` },
  { id: 'roku', name: 'The Roku Channel', url: `${FAST_PLAYLIST_BASE}/roku_all.m3u` }
];

const PLUTO_REDIRECT_PATTERN = /^https:\/\/jmp2\.uk\/plu-([0-9a-f]{24})\.m3u8$/i;
const plutoSessionId = randomUUID();

export function toBrowserPlayableUrl(url, sessionId = plutoSessionId) {
  const pluto = PLUTO_REDIRECT_PATTERN.exec(url || '');
  if (!pluto) return url;
  const params = new URLSearchParams({
    appName: 'web',
    appVersion: 'unknown',
    deviceDNT: '0',
    deviceId: sessionId,
    deviceMake: 'Chrome',
    deviceModel: 'web',
    deviceType: 'web',
    deviceVersion: 'unknown',
    serverSideAds: 'false',
    sid: sessionId
  });
  return `https://service-stitcher.clusters.pluto.tv/stitch/hls/channel/${pluto[1]}/master.m3u8?${params}`;
}

const UNPLAYABLE_HOST_PATTERN = /(^|\.)(youtube\.com|youtu\.be|twitch\.tv|dailymotion\.com|facebook\.com)$/i;
const CIRCLED_MARKER_PATTERN = /[\u24B6-\u24E9]/g;
const GEO_BLOCKED_MARKER = '\u24BC';

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function parseExtinfAttributes(line) {
  const attrs = {};
  const attrPattern = /([a-z0-9-]+)="([^"]*)"/gi;
  let match;
  while ((match = attrPattern.exec(line)) !== null) {
    attrs[match[1].toLowerCase()] = match[2].trim();
  }
  return attrs;
}

function extinfDisplayName(line) {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ',' && !inQuotes) return line.slice(i + 1).trim();
  }
  return '';
}

function isPlayableExtraUrl(url) {
  try {
    return !UNPLAYABLE_HOST_PATTERN.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

export function parseM3uPlaylist(text, source, countryCodeByName = new Map()) {
  const channels = [];
  const streams = [];
  const logos = [];
  const categories = [{ id: source.id, name: source.name }];
  const seenChannels = new Set();
  const seenCategories = new Set([source.id]);
  const lines = String(text || '').split(/\r?\n/);
  let pending = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      pending = { attrs: parseExtinfAttributes(line), title: extinfDisplayName(line) };
      continue;
    }
    if (line.startsWith('#')) continue;
    if (!pending) continue;

    const entry = pending;
    pending = null;
    const url = toBrowserPlayableUrl(normalizeUrl(line));
    if (!url || !isPlayableExtraUrl(url)) continue;

    const rawTitle = entry.title || entry.attrs['tvg-name'] || '';
    const geoBlocked = rawTitle.includes(GEO_BLOCKED_MARKER);
    const name = rawTitle.replace(CIRCLED_MARKER_PATTERN, '').replace(/\s+/g, ' ').trim();
    const nameSlug = slugify(name);
    if (!name || !nameSlug) continue;

    const group = entry.attrs['group-title'] || '';
    const tvgCountry = (entry.attrs['tvg-country'] || '').split(/[;,]/)[0].trim().toUpperCase();
    const groupCountry = countryCodeByName.get(group.toLowerCase()) || '';
    const country = /^[A-Z]{2}$/.test(tvgCountry) ? tvgCountry : groupCountry;

    const channelCategories = [source.id];
    if (group && !groupCountry && !(tvgCountry && group.toLowerCase() === tvgCountry.toLowerCase())) {
      const groupSlug = slugify(group);
      if (groupSlug && groupSlug !== source.id) {
        channelCategories.push(groupSlug);
        if (!seenCategories.has(groupSlug)) {
          seenCategories.add(groupSlug);
          categories.push({ id: groupSlug, name: group });
        }
      }
    }

    const channelId = `${source.id}:${nameSlug}`;
    if (!seenChannels.has(channelId)) {
      seenChannels.add(channelId);
      channels.push({
        id: channelId,
        name,
        alt_names: [source.name],
        network: source.name,
        country: country || null,
        categories: channelCategories,
        is_nsfw: false,
        website: null
      });
      const logoUrl = normalizeUrl(entry.attrs['tvg-logo']);
      if (logoUrl) logos.push({ channel: channelId, in_use: true, url: logoUrl });
    }

    streams.push({
      channel: channelId,
      title: name,
      url,
      quality: null,
      labels: geoBlocked ? ['Geo-blocked'] : [],
      referrer: null,
      user_agent: null
    });
  }

  return { channels, streams, logos, categories };
}

export function buildCountryCodeLookup(countries = KNOWN_COUNTRIES) {
  const lookup = new Map();
  for (const c of countries) {
    if (c && c.code && c.name) lookup.set(String(c.name).toLowerCase(), String(c.code).toUpperCase());
  }
  lookup.set('usa', 'US');
  lookup.set('uk', 'GB');
  lookup.set('nz', 'NZ');
  return lookup;
}

async function fetchTextWithTimeout(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'KinoVault/1.1' } });
    if (!res.ok) throw new Error(`Playlist request failed with status ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

const PLEX_ANON_URL = 'https://clients.plex.tv/api/v2/users/anonymous';
const PLEX_EPG_BASE = 'https://epg.provider.plex.tv';

export function parsePlexLineupChannels(payload, token) {
  const result = {
    channels: [],
    streams: [],
    logos: [],
    categories: [{ id: 'plex', name: 'Plex Live TV' }]
  };
  const list = payload?.MediaContainer?.Channel;
  if (!Array.isArray(list) || !token) return result;

  const seenChannels = new Set();
  const encodedToken = encodeURIComponent(token);

  for (const ch of list) {
    if (!ch || ch.hidden) continue;
    const name = typeof ch.title === 'string' ? ch.title.trim() : '';
    const slug = slugify(ch.slug || name);
    if (!name || !slug) continue;

    const mediaList = Array.isArray(ch.Media) ? ch.Media : [];
    const playableUrls = [];
    for (const media of mediaList) {
      if (!media || media.drm) continue;
      const partKey = media.Part?.[0]?.key;
      if (typeof partKey !== 'string' || !partKey.trim()) continue;
      const base = partKey.startsWith('http') ? partKey.trim() : `${PLEX_EPG_BASE}${partKey.trim()}`;
      const sep = base.includes('?') ? '&' : '?';
      const url = normalizeUrl(`${base}${sep}X-Plex-Token=${encodedToken}`);
      if (url) playableUrls.push(url);
    }
    if (playableUrls.length === 0) continue;

    const channelId = `plex:${slug}`;
    if (!seenChannels.has(channelId)) {
      seenChannels.add(channelId);
      result.channels.push({
        id: channelId,
        name,
        alt_names: ['Plex Live TV'],
        network: 'Plex Live TV',
        country: null,
        categories: ['plex'],
        is_nsfw: false,
        website: null
      });
      const logoUrl = normalizeUrl(ch.thumb);
      if (logoUrl) result.logos.push({ channel: channelId, in_use: true, url: logoUrl });
    }

    const quality = ch.isHd ? '1080p' : null;
    for (const url of playableUrls) {
      result.streams.push({
        channel: channelId,
        title: name,
        url,
        quality,
        labels: [],
        referrer: null,
        user_agent: null
      });
    }
  }

  return result;
}

async function loadPlexLiveChannels() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const authParams = new URLSearchParams({
      'X-Plex-Client-Identifier': plutoSessionId,
      'X-Plex-Product': 'Plex Web',
      'X-Plex-Version': '4.140.0',
      'X-Plex-Platform': 'Chrome'
    });
    const authRes = await fetch(`${PLEX_ANON_URL}?${authParams}`, {
      method: 'POST',
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!authRes.ok) return null;
    const authJson = await authRes.json();
    const token = typeof authJson?.authToken === 'string' ? authJson.authToken.trim() : '';
    if (!token) return null;

    const lineupRes = await fetch(
      `${PLEX_EPG_BASE}/lineups/plex/channels?X-Plex-Token=${encodeURIComponent(token)}`,
      {
        signal: controller.signal,
        headers: { Accept: 'application/json' }
      }
    );
    if (!lineupRes.ok) return null;
    const lineupJson = await lineupRes.json();
    const parsed = parsePlexLineupChannels(lineupJson, token);
    return parsed.channels.length > 0 ? parsed : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function loadExtraPlaylists(countries) {
  const lookup = buildCountryCodeLookup(countries);
  const results = await Promise.all(
    EXTRA_PLAYLIST_SOURCES.map(async (source) => {
      if (source.id === 'plex') {
        const livePlex = await loadPlexLiveChannels();
        if (livePlex) return livePlex;
      }
      return fetchTextWithTimeout(source.url)
        .then((text) => parseM3uPlaylist(text, source, lookup))
        .catch(() => null);
    })
  );
  const merged = { channels: [], streams: [], logos: [], categories: [] };
  for (const result of results) {
    if (!result) continue;
    merged.channels.push(...result.channels);
    merged.streams.push(...result.streams);
    merged.logos.push(...result.logos);
    merged.categories.push(...result.categories);
  }
  return merged;
}

async function loadVerifiedIptvOrg() {
  try {
    const raw = await readFile(path.join(RESOLVED_LIVE_DIR, 'iptv_org_verified.json'), 'utf8');
    const data = JSON.parse(raw);
    if (!Array.isArray(data?.streams) || data.streams.length === 0) return null;
    return data;
  } catch {
    return null;
  }
}

export async function getLiveChannelCatalog(forceRefresh = false) {
  if (!forceRefresh) {
    const cached = liveCache.get('catalog');
    if (cached) return cached;
  }

  const [verifiedIptv, extra] = await Promise.all([
    loadVerifiedIptvOrg(),
    loadExtraPlaylists(KNOWN_COUNTRIES)
  ]);

  const mergedCountries = [...KNOWN_COUNTRIES, ...(verifiedIptv?.countries || [])];
  const mergedChannels = [...(verifiedIptv?.channels || []), ...extra.channels];
  const mergedStreams = [...(verifiedIptv?.streams || []), ...extra.streams];
  const mergedLogos = [...(verifiedIptv?.logos || []), ...extra.logos];
  const mergedCategories = [...(verifiedIptv?.categories || []), ...extra.categories];

  if (mergedStreams.length === 0) {
    throw new Error('Unable to load live TV playlists.');
  }

  const catalog = buildLiveChannelCatalog({
    channels: mergedChannels,
    streams: mergedStreams,
    logos: mergedLogos,
    categories: mergedCategories,
    countries: mergedCountries
  });
  liveCache.set('catalog', catalog, CATALOG_TTL_MS);
  return catalog;
}

export async function listLiveChannels(params = {}) {
  const forceRefresh = params.refresh === '1' || params.refresh === true;
  const catalog = await getLiveChannelCatalog(forceRefresh);
  return queryLiveChannels(catalog, params);
}

export async function handleLiveStreamProxy(req, res, targetUrl) {
  if (!isSafeUpstreamUrl(targetUrl)) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Invalid or restricted stream URL.' }));
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  req.on('close', () => controller.abort());

  try {
    const upstream = await fetch(targetUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        Accept: '*/*'
      }
    });

    if (!upstream.ok) {
      res.writeHead(upstream.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(JSON.stringify({ error: `Stream returned HTTP ${upstream.status}` }));
      return;
    }

    const finalUrl = upstream.url || targetUrl;
    if (!isSafeUpstreamUrl(finalUrl)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Blocked redirect target.' }));
      return;
    }

    const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
    const isM3u8 =
      /mpegurl|m3u8/i.test(contentType) ||
      /\.m3u8(\?|$)/i.test(finalUrl);

    if (isM3u8) {
      const text = await upstream.text();
      const rewritten = rewriteM3u8Playlist(text, finalUrl);
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(rewritten);
      return;
    }

    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(buffer);
  } catch (err) {
    const isAbort = err && err.name === 'AbortError';
    res.writeHead(isAbort ? 504 : 502, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify({ error: isAbort ? 'Stream timed out.' : 'Unable to reach live stream.' }));
  } finally {
    clearTimeout(timeout);
  }
}
