import type {
  LiveCategorySummary,
  LiveChannel,
  LiveChannelsResponse,
  LiveCountrySummary,
  LiveStreamSource
} from './types';

const CATALOG_TTL_MS = 30 * 60 * 1000;

const KNOWN_COUNTRIES: RawCountry[] = [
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

interface RawChannel {
  id?: string;
  name?: string;
  alt_names?: string[];
  network?: string | null;
  country?: string;
  categories?: string[];
  is_nsfw?: boolean;
  website?: string | null;
}

interface RawStream {
  channel?: string | null;
  title?: string | null;
  url?: string;
  quality?: string | null;
  labels?: string[];
  referrer?: string | null;
  user_agent?: string | null;
}

interface RawLogo {
  channel?: string;
  in_use?: boolean;
  url?: string;
}

interface RawCategory {
  id?: string;
  name?: string;
}

interface RawCountry {
  code?: string;
  name?: string;
}

interface IndexedChannel extends LiveChannel {
  searchBlob: string;
}

interface LiveCatalogCache {
  provider: string;
  total: number;
  channels: IndexedChannel[];
  categories: LiveCategorySummary[];
  countries: LiveCountrySummary[];
  fetchedAt: number;
  expiresAt: number;
}

const QUALITY_RANK: Record<string, number> = {
  '2160p': 6,
  '1440p': 5,
  '1080p': 4,
  '720p': 3,
  '576p': 2,
  '480p': 1,
  '360p': 0
};

let staticCatalogCache: LiveCatalogCache | null = null;
let inFlightCatalogPromise: Promise<LiveCatalogCache> | null = null;

export function clearStaticLiveChannelsCache(): void {
  staticCatalogCache = null;
}

function qualityScore(quality: string | null): number {
  if (!quality) return -1;
  const clean = quality.trim().toLowerCase();
  if (clean in QUALITY_RANK) return QUALITY_RANK[clean];
  const m = clean.match(/(\d{3,4})p/);
  return m ? Math.min(6, Math.floor(Number(m[1]) / 360)) : -1;
}

function isPenalizedLabel(labels: string[]): boolean {
  return labels.some((label) => /geo-blocked|not 24\/7/i.test(label));
}

function isDirectHlsUrl(url: string): boolean {
  return /\.m3u8(\?|$)/i.test(url);
}

const DEAD_UPSTREAM_HOST_PATTERN = /(^|\.)(cdn\.omxx\.net|stream\.ottlive\.co\.in)$|^31\.148\.48\.15$/i;

function isDeadUpstreamUrl(url: string): boolean {
  try {
    return DEAD_UPSTREAM_HOST_PATTERN.test(new URL(url).hostname);
  } catch {
    return true;
  }
}

function isRedirectorUrl(url: string): boolean {
  try {
    return new URL(url).hostname.toLowerCase() === 'jmp2.uk';
  } catch {
    return false;
  }
}

function streamBrowserScore(stream: LiveStreamSource): number {
  let score = 0;
  if (stream.https) score += 100;
  if (!stream.userAgent && !stream.referrer) score += 60;
  if (isDirectHlsUrl(stream.url)) score += 40;
  if (!isPenalizedLabel(stream.labels)) score += 20;
  if (isRedirectorUrl(stream.url)) score -= 80;
  score += Math.max(0, qualityScore(stream.quality));
  return score;
}

function normalizeUrl(raw: unknown): string {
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

function buildIndexedCatalog(
  channels: RawChannel[],
  streams: RawStream[],
  logos: RawLogo[],
  categories: RawCategory[],
  countries: RawCountry[]
): LiveCatalogCache {
  const nsfwIds = new Set<string>();
  const channelMap = new Map<string, RawChannel>();
  for (const ch of channels) {
    if (!ch?.id) continue;
    if (ch.is_nsfw) {
      nsfwIds.add(ch.id);
      continue;
    }
    channelMap.set(ch.id, ch);
  }

  const countryNameMap = new Map<string, string>();
  for (const c of countries) {
    if (c?.code && c?.name) {
      countryNameMap.set(c.code.toUpperCase(), c.name);
    }
  }

  const categoryNameMap = new Map<string, string>();
  for (const cat of categories) {
    if (cat?.id && cat?.name) {
      categoryNameMap.set(cat.id.toLowerCase(), cat.name);
    }
  }

  const logoMap = new Map<string, string>();
  for (const logo of logos) {
    if (!logo?.channel || logo.in_use === false) continue;
    const url = normalizeUrl(logo.url);
    if (!url) continue;
    const existing = logoMap.get(logo.channel);
    if (!existing || (!existing.startsWith('https://') && url.startsWith('https://'))) {
      logoMap.set(logo.channel, url);
    }
  }

  const grouped = new Map<string, LiveChannel & { altNames: string[] }>();
  const seenUrlsPerChannel = new Map<string, Set<string>>();

  for (const stream of streams) {
    const rawUrl = normalizeUrl(stream?.url);
    if (!rawUrl || isDeadUpstreamUrl(rawUrl)) continue;
    const url = toBrowserPlayableUrl(rawUrl);

    const rawId = typeof stream.channel === 'string' ? stream.channel.trim() : '';
    if (rawId && nsfwIds.has(rawId)) continue;
    const matched = rawId ? channelMap.get(rawId) : undefined;
    const fallbackTitle = typeof stream.title === 'string' ? stream.title.trim() : '';
    if (!matched && !fallbackTitle) continue;

    const key = matched
      ? matched.id!
      : `standalone:${fallbackTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 64)}`;

    let urlSet = seenUrlsPerChannel.get(key);
    if (!urlSet) {
      urlSet = new Set();
      seenUrlsPerChannel.set(key, urlSet);
    }
    if (urlSet.has(url)) continue;
    urlSet.add(url);

    const streamEntry: LiveStreamSource = {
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
      const countryCode = matched?.country ? matched.country.toUpperCase() : 'INT';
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
        logoUrl: matched?.id ? logoMap.get(matched.id) || null : null,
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

  const indexed: IndexedChannel[] = [];
  const categoryCounts = new Map<string, number>();
  const countryCounts = new Map<string, number>();

  for (const ch of grouped.values()) {
    ch.streams.sort((a, b) => {
      const sDiff = streamBrowserScore(b) - streamBrowserScore(a);
      if (sDiff !== 0) return sDiff;
      return a.url.localeCompare(b.url);
    });
    ch.quality = ch.streams.find((s) => s.quality)?.quality || null;

    for (const catId of ch.categories) {
      categoryCounts.set(catId, (categoryCounts.get(catId) || 0) + 1);
    }
    countryCounts.set(ch.country, (countryCounts.get(ch.country) || 0) + 1);

    indexed.push({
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
      searchBlob: [ch.name, ...ch.altNames, ch.network || '', ch.country, ch.countryName, ...ch.categories]
        .join(' ')
        .toLowerCase()
    });
  }

  indexed.sort((a, b) => {
    const aTop = a.streams[0] ? streamBrowserScore(a.streams[0]) : 0;
    const bTop = b.streams[0] ? streamBrowserScore(b.streams[0]) : 0;
    if (aTop !== bTop) return bTop - aTop;
    const aLogo = a.logoUrl ? 1 : 0;
    const bLogo = b.logoUrl ? 1 : 0;
    if (aLogo !== bLogo) return bLogo - aLogo;
    return a.name.localeCompare(b.name);
  });

  const categoryList: LiveCategorySummary[] = Array.from(categoryCounts.entries())
    .map(([id, count]) => ({
      id,
      name: categoryNameMap.get(id) || id.charAt(0).toUpperCase() + id.slice(1),
      count
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const countryList: LiveCountrySummary[] = Array.from(countryCounts.entries())
    .map(([code, count]) => ({
      code,
      name: countryNameMap.get(code) || (code === 'INT' ? 'International' : code),
      count
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const now = Date.now();
  return {
    provider: 'Pluto TV + Samsung TV Plus + Plex Live TV + The Roku Channel',
    total: indexed.length,
    channels: indexed,
    categories: categoryList,
    countries: countryList,
    fetchedAt: now,
    expiresAt: now + CATALOG_TTL_MS
  };
}

interface ExtraPlaylistSource {
  id: string;
  name: string;
  url: string;
}

interface ParsedPlaylist {
  channels: RawChannel[];
  streams: RawStream[];
  logos: RawLogo[];
  categories: RawCategory[];
}

const FAST_PLAYLIST_BASE = 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists';

const RESOLVED_PLAYLIST_BASE = `${import.meta.env.BASE_URL}live`;

const EXTRA_PLAYLIST_SOURCES: ExtraPlaylistSource[] = [
  { id: 'pluto-tv', name: 'Pluto TV', url: `${FAST_PLAYLIST_BASE}/plutotv_all.m3u` },
  { id: 'samsung-tv-plus', name: 'Samsung TV Plus', url: `${RESOLVED_PLAYLIST_BASE}/samsungtvplus_all.m3u` },
  { id: 'plex', name: 'Plex Live TV', url: `${FAST_PLAYLIST_BASE}/plex_all.m3u` },
  { id: 'roku', name: 'The Roku Channel', url: `${RESOLVED_PLAYLIST_BASE}/roku_all.m3u` }
];

const PLUTO_REDIRECT_PATTERN = /^https:\/\/jmp2\.uk\/plu-([0-9a-f]{24})\.m3u8$/i;
const plutoSessionId = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}`;

export function toBrowserPlayableUrl(url: string, sessionId = plutoSessionId): string {
  const pluto = PLUTO_REDIRECT_PATTERN.exec(url);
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

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function parseExtinfAttributes(line: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrPattern = /([a-z0-9-]+)="([^"]*)"/gi;
  let match: RegExpExecArray | null;
  while ((match = attrPattern.exec(line)) !== null) {
    attrs[match[1].toLowerCase()] = match[2].trim();
  }
  return attrs;
}

function extinfDisplayName(line: string): string {
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ',' && !inQuotes) return line.slice(i + 1).trim();
  }
  return '';
}

function isPlayableExtraUrl(url: string): boolean {
  try {
    return !UNPLAYABLE_HOST_PATTERN.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function buildCountryCodeLookup(countries: RawCountry[]): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const c of countries) {
    if (c?.code && c?.name) lookup.set(c.name.toLowerCase(), c.code.toUpperCase());
  }
  lookup.set('usa', 'US');
  lookup.set('uk', 'GB');
  lookup.set('nz', 'NZ');
  return lookup;
}

function parseM3uPlaylist(text: string, source: ExtraPlaylistSource, countryCodeByName: Map<string, string>): ParsedPlaylist {
  const result: ParsedPlaylist = { channels: [], streams: [], logos: [], categories: [{ id: source.id, name: source.name }] };
  const seenChannels = new Set<string>();
  const seenCategories = new Set<string>([source.id]);
  let pending: { attrs: Record<string, string>; title: string } | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      pending = { attrs: parseExtinfAttributes(line), title: extinfDisplayName(line) };
      continue;
    }
    if (line.startsWith('#') || !pending) continue;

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
          result.categories.push({ id: groupSlug, name: group });
        }
      }
    }

    const channelId = `${source.id}:${nameSlug}`;
    if (!seenChannels.has(channelId)) {
      seenChannels.add(channelId);
      result.channels.push({
        id: channelId,
        name,
        alt_names: [source.name],
        network: source.name,
        country: country || undefined,
        categories: channelCategories,
        is_nsfw: false,
        website: null
      });
      const logoUrl = normalizeUrl(entry.attrs['tvg-logo']);
      if (logoUrl) result.logos.push({ channel: channelId, in_use: true, url: logoUrl });
    }

    result.streams.push({
      channel: channelId,
      title: name,
      url,
      quality: null,
      labels: geoBlocked ? ['Geo-blocked'] : [],
      referrer: null,
      user_agent: null
    });
  }

  return result;
}

async function fetchText(url: string, signal?: AbortSignal, timeoutMs = 20000): Promise<string> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onCallerAbort = () => controller.abort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`Playlist request failed (${res.status})`);
    return await res.text();
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

interface RawPlexMedia {
  drm?: boolean;
  Part?: Array<{ key?: string }>;
}

interface RawPlexChannel {
  id?: string;
  slug?: string;
  title?: string;
  thumb?: string;
  hidden?: boolean;
  isHd?: boolean;
  Media?: RawPlexMedia[];
}

interface RawPlexLineupResponse {
  MediaContainer?: {
    Channel?: RawPlexChannel[];
  };
}

const PLEX_ANON_URL = 'https://clients.plex.tv/api/v2/users/anonymous';
const PLEX_EPG_BASE = 'https://epg.provider.plex.tv';

function parsePlexLineupChannels(payload: RawPlexLineupResponse, token: string): ParsedPlaylist {
  const source: ExtraPlaylistSource = { id: 'plex', name: 'Plex Live TV', url: '' };
  const result: ParsedPlaylist = {
    channels: [],
    streams: [],
    logos: [],
    categories: [{ id: source.id, name: source.name }]
  };
  const list = payload?.MediaContainer?.Channel;
  if (!Array.isArray(list) || !token) return result;

  const seenChannels = new Set<string>();
  const encodedToken = encodeURIComponent(token);

  for (const ch of list) {
    if (!ch || ch.hidden) continue;
    const name = typeof ch.title === 'string' ? ch.title.trim() : '';
    const slug = slugify(ch.slug || name);
    if (!name || !slug) continue;

    const mediaList = Array.isArray(ch.Media) ? ch.Media : [];
    const playableUrls: string[] = [];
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
        alt_names: [source.name],
        network: source.name,
        country: undefined,
        categories: [source.id],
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

async function loadPlexLiveChannels(signal?: AbortSignal): Promise<ParsedPlaylist | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);
  const onCallerAbort = () => controller.abort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });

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
    const authJson = (await authRes.json()) as { authToken?: string };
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
    const lineupJson = (await lineupRes.json()) as RawPlexLineupResponse;
    const parsed = parsePlexLineupChannels(lineupJson, token);
    return parsed.channels.length > 0 ? parsed : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

async function loadExtraPlaylists(countries: RawCountry[], signal?: AbortSignal): Promise<ParsedPlaylist> {
  const lookup = buildCountryCodeLookup(countries);
  const results = await Promise.all(
    EXTRA_PLAYLIST_SOURCES.map(async (source) => {
      if (source.id === 'plex') {
        const livePlex = await loadPlexLiveChannels(signal);
        if (livePlex) return livePlex;
      }
      return fetchText(source.url, signal)
        .then((text) => parseM3uPlaylist(text, source, lookup))
        .catch(() => null);
    })
  );
  const merged: ParsedPlaylist = { channels: [], streams: [], logos: [], categories: [] };
  for (const result of results) {
    if (!result) continue;
    merged.channels.push(...result.channels);
    merged.streams.push(...result.streams);
    merged.logos.push(...result.logos);
    merged.categories.push(...result.categories);
  }
  return merged;
}

interface VerifiedIptvPayload {
  channels?: RawChannel[];
  streams?: RawStream[];
  logos?: RawLogo[];
  categories?: RawCategory[];
  countries?: RawCountry[];
}

async function loadVerifiedIptvOrg(signal?: AbortSignal): Promise<VerifiedIptvPayload | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);
  const onCallerAbort = () => controller.abort();
  signal?.addEventListener('abort', onCallerAbort, { once: true });
  try {
    const res = await fetch(`${RESOLVED_PLAYLIST_BASE}/iptv_org_verified.json`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return null;
    const data = (await res.json()) as VerifiedIptvPayload;
    if (!Array.isArray(data?.streams) || data.streams.length === 0) return null;
    return data;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onCallerAbort);
  }
}

async function ensureStaticCatalog(forceRefresh: boolean, signal?: AbortSignal): Promise<LiveCatalogCache> {
  if (!forceRefresh && staticCatalogCache && Date.now() < staticCatalogCache.expiresAt) {
    return staticCatalogCache;
  }

  if (!forceRefresh && inFlightCatalogPromise) {
    return inFlightCatalogPromise;
  }

  const loadPromise = Promise.all([
    loadVerifiedIptvOrg(signal),
    loadExtraPlaylists(KNOWN_COUNTRIES, signal)
  ])
    .then(([verifiedIptv, extra]) => {
      const mergedCountries = [...KNOWN_COUNTRIES, ...(verifiedIptv?.countries || [])];
      const mergedChannels = [...(verifiedIptv?.channels || []), ...extra.channels];
      const mergedStreams = [...(verifiedIptv?.streams || []), ...extra.streams];
      const mergedLogos = [...(verifiedIptv?.logos || []), ...extra.logos];
      const mergedCategories = [...(verifiedIptv?.categories || []), ...extra.categories];

      if (mergedStreams.length === 0) {
        throw new Error('Unable to load live TV playlists.');
      }
      const built = buildIndexedCatalog(
        mergedChannels,
        mergedStreams,
        mergedLogos,
        mergedCategories,
        mergedCountries
      );
      staticCatalogCache = built;
      return built;
    })
    .finally(() => {
      inFlightCatalogPromise = null;
    });

  inFlightCatalogPromise = loadPromise;
  return loadPromise;
}

export interface LiveChannelQuery {
  q?: string;
  category?: string;
  country?: string;
  httpsOnly?: boolean;
  page?: number;
  limit?: number;
  refresh?: boolean;
}

export async function staticFetchLiveChannels(
  params: LiveChannelQuery = {},
  signal?: AbortSignal
): Promise<LiveChannelsResponse> {
  const catalog = await ensureStaticCatalog(Boolean(params.refresh), signal);
  const q = String(params.q || '').trim().toLowerCase();
  const category = String(params.category || '').trim().toLowerCase();
  const country = String(params.country || '').trim().toUpperCase();
  const httpsOnly = Boolean(params.httpsOnly);
  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.max(12, Math.min(120, Number(params.limit) || 48));
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

  const filtered: LiveChannel[] = [];
  for (const ch of catalog.channels) {
    if (httpsOnly && !ch.hasHttps) continue;
    if (category && !ch.categories.includes(category)) continue;
    if (country && ch.country !== country) continue;
    if (tokens.length > 0 && !tokens.every((t) => ch.searchBlob.includes(t))) continue;

    const streams = httpsOnly ? ch.streams.filter((s) => s.https) : ch.streams;
    if (streams.length === 0) continue;

    filtered.push({
      id: ch.id,
      name: ch.name,
      country: ch.country,
      countryName: ch.countryName,
      categories: ch.categories,
      logoUrl: ch.logoUrl,
      network: ch.network,
      website: ch.website,
      streams,
      quality: streams.find((s) => s.quality)?.quality || ch.quality,
      hasHttps: httpsOnly ? true : ch.hasHttps
    });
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
