import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAYLIST_BASE = 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists';
const IPTV_API_BASE = 'https://iptv-org.github.io/api';
const ORIGIN = 'https://itx3010.github.io';
const REDIRECTOR_HOST = 'jmp2.uk';
const BROWSER_BLOCKED_HOSTS = [/(^|\.)samsungtv\.plus$/i];
const FAST_CONCURRENCY = 24;
const IPTV_CONCURRENCY = 40;
const REQUEST_TIMEOUT_MS = 8000;
const VERIFY_TIMEOUT_MS = 4000;
const HOST_FAIL_CIRCUIT_THRESHOLD = 8;
const MAX_IPTV_CANDIDATES = Number(process.env.IPTV_VERIFY_LIMIT || 3500);
const PLAYLISTS = ['roku_all.m3u', 'samsungtvplus_all.m3u'];

const outputDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'live');

async function resolveRedirect(url) {
  if (new URL(url).hostname !== REDIRECTOR_HOST) return url;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      const location = res.headers.get('location');
      if (location) return new URL(location, url).href;
      if (res.status < 500) return null;
    } catch {
      continue;
    }
  }
  return null;
}

function isBrowserPlayable(url) {
  const host = new URL(url).hostname;
  return url.startsWith('https://') && !BROWSER_BLOCKED_HOSTS.some((pattern) => pattern.test(host));
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await worker(items[index], index);
      }
    })
  );
  return results;
}

async function resolvePlaylist(fileName) {
  const res = await fetch(`${PLAYLIST_BASE}/${fileName}`);
  if (!res.ok) throw new Error(`${fileName}: HTTP ${res.status}`);
  const lines = (await res.text()).split(/\r?\n/);
  const entries = [];
  const header = [];
  let pendingInfo = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXTM3U')) header.push(line);
    else if (line.startsWith('#EXTINF')) pendingInfo = line;
    else if (!line.startsWith('#') && pendingInfo) {
      entries.push({ info: pendingInfo, url: line });
      pendingInfo = null;
    }
  }
  const resolved = await mapWithConcurrency(entries, FAST_CONCURRENCY, (entry) => resolveRedirect(entry.url));
  const output = [header[0] || '#EXTM3U'];
  let kept = 0;
  entries.forEach((entry, index) => {
    const url = resolved[index];
    if (!url || !isBrowserPlayable(url)) return;
    output.push(entry.info, url);
    kept++;
  });
  await writeFile(path.join(outputDir, fileName), `${output.join('\n')}\n`, 'utf8');
  console.log(`${fileName}: kept ${kept} of ${entries.length} streams`);
}

function hasValidCors(acao) {
  if (!acao) return false;
  const clean = acao.trim().toLowerCase();
  return clean === '*' || clean === ORIGIN.toLowerCase();
}

function interleaveByHost(items) {
  const buckets = new Map();
  for (const item of items) {
    let host = 'other';
    try {
      host = new URL(item.url).hostname.toLowerCase();
    } catch {
      host = 'other';
    }
    let list = buckets.get(host);
    if (!list) {
      list = [];
      buckets.set(host, list);
    }
    list.push(item);
  }
  const queues = Array.from(buckets.values());
  const out = [];
  let idx = 0;
  while (out.length < items.length) {
    let pushed = false;
    for (const q of queues) {
      if (idx < q.length) {
        out.push(q[idx]);
        pushed = true;
      }
    }
    if (!pushed) break;
    idx += 1;
  }
  return out;
}

async function verifyIptvStream(url, hostFailCounts, hostSucceeded) {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }

  if (!hostSucceeded.has(host) && (hostFailCounts.get(host) || 0) >= HOST_FAIL_CIRCUIT_THRESHOLD) {
    return null;
  }

  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
      headers: {
        Origin: ORIGIN,
        Accept: '*/*'
      }
    });
    if (res.status !== 200) {
      hostFailCounts.set(host, (hostFailCounts.get(host) || 0) + 1);
      await res.body?.cancel().catch(() => undefined);
      return null;
    }

    const finalUrl = res.url || url;
    if (!finalUrl.startsWith('https://') || !hasValidCors(res.headers.get('access-control-allow-origin'))) {
      hostFailCounts.set(host, (hostFailCounts.get(host) || 0) + 1);
      await res.body?.cancel().catch(() => undefined);
      return null;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType && /text\/html|video\/mp2t|image\/|audio\//i.test(contentType)) {
      hostFailCounts.set(host, (hostFailCounts.get(host) || 0) + 1);
      await res.body?.cancel().catch(() => undefined);
      return null;
    }

    const body = (await res.text()).replace(/^\uFEFF/, '').trimStart();
    if (!body.startsWith('#EXTM3U')) {
      hostFailCounts.set(host, (hostFailCounts.get(host) || 0) + 1);
      return null;
    }
    if (/METHOD=SAMPLE-AES|KEYFORMAT="urn:uuid:edef8ba9/i.test(body)) {
      return null;
    }
    const hasMediaLine = body.split(/\r?\n/).some((line) => {
      const t = line.trim();
      return t.length > 0 && !t.startsWith('#');
    });
    if (!hasMediaLine) return null;

    hostSucceeded.add(host);
    return finalUrl;
  } catch {
    hostFailCounts.set(host, (hostFailCounts.get(host) || 0) + 1);
    return null;
  }
}

async function resolveVerifiedIptvOrg() {
  const [channels, streams, logos, categories, countries] = await Promise.all([
    fetch(`${IPTV_API_BASE}/channels.json`).then((r) => r.json()),
    fetch(`${IPTV_API_BASE}/streams.json`).then((r) => r.json()),
    fetch(`${IPTV_API_BASE}/logos.json`).then((r) => r.json()).catch(() => []),
    fetch(`${IPTV_API_BASE}/categories.json`).then((r) => r.json()).catch(() => []),
    fetch(`${IPTV_API_BASE}/countries.json`).then((r) => r.json()).catch(() => [])
  ]);

  const nsfwIds = new Set(channels.filter((c) => c?.is_nsfw && c.id).map((c) => c.id));
  const channelMap = new Map();
  for (const ch of channels) {
    if (!ch?.id || ch.is_nsfw) continue;
    channelMap.set(ch.id, ch);
  }

  const logoChannels = new Set(
    logos
      .filter((l) => l?.channel && l.in_use !== false && typeof l.url === 'string' && l.url.startsWith('https://'))
      .map((l) => l.channel)
  );

  const rawCandidates = [];
  const seenUrls = new Set();
  const seenChannelCandidate = new Set();
  for (const s of streams) {
    if (!s || typeof s.url !== 'string') continue;
    const url = s.url.trim();
    if (!url.startsWith('https://') || !/\.m3u8(\?|$)/i.test(url)) continue;
    if (/^https:\/\/jmp2\.uk\//i.test(url)) continue;
    if (s.user_agent || s.referrer) continue;
    const chId = typeof s.channel === 'string' ? s.channel.trim() : '';
    if (chId && nsfwIds.has(chId)) continue;
    if (!chId || !channelMap.has(chId)) continue;
    if (Array.isArray(s.labels) && s.labels.some((l) => /geo-blocked|not 24\/7/i.test(String(l || '')))) continue;
    if (seenUrls.has(url) || seenChannelCandidate.has(chId)) continue;
    seenUrls.add(url);
    seenChannelCandidate.add(chId);
    const hasLogo = logoChannels.has(chId) ? 1 : 0;
    const isHd = /1080p|720p/i.test(String(s.quality || '')) ? 1 : 0;
    rawCandidates.push({ ...s, channel: chId, url, _rank: hasLogo * 2 + isHd });
  }

  rawCandidates.sort((a, b) => b._rank - a._rank);
  const candidates = interleaveByHost(rawCandidates.slice(0, MAX_IPTV_CANDIDATES));
  const hostFailCounts = new Map();
  const hostSucceeded = new Set();
  const startedAt = Date.now();
  let checkedCount = 0;
  let passedCount = 0;

  const verifiedUrls = await mapWithConcurrency(candidates, IPTV_CONCURRENCY, async (entry) => {
    const ok = await verifyIptvStream(entry.url, hostFailCounts, hostSucceeded);
    checkedCount += 1;
    if (ok) passedCount += 1;
    if (checkedCount % 1000 === 0 || checkedCount === candidates.length) {
      const sec = ((Date.now() - startedAt) / 1000).toFixed(0);
      console.log(`iptv-org progress: ${checkedCount}/${candidates.length} (${passedCount} verified, ${sec}s)`);
    }
    return ok;
  });

  const verifiedStreams = [];
  const usedChannelIds = new Set();
  const usedCategoryIds = new Set(['iptv-org']);
  const usedCountryCodes = new Set();

  candidates.forEach((stream, idx) => {
    const okUrl = verifiedUrls[idx];
    if (!okUrl) return;
    const chId = typeof stream.channel === 'string' ? stream.channel.trim() : '';
    const matched = chId ? channelMap.get(chId) : null;
    if (!matched && !(typeof stream.title === 'string' && stream.title.trim())) return;

    if (matched) usedChannelIds.add(matched.id);
    verifiedStreams.push({
      channel: matched ? matched.id : null,
      title: stream.title || matched?.name || null,
      url: okUrl,
      quality: stream.quality || null,
      labels: []
    });
  });

  const verifiedChannels = [];
  for (const id of usedChannelIds) {
    const ch = channelMap.get(id);
    if (!ch) continue;
    const rawCats = Array.isArray(ch.categories) ? ch.categories.map((c) => String(c).toLowerCase()).filter(Boolean) : [];
    const mergedCats = ['iptv-org', ...rawCats.filter((c) => c !== 'iptv-org')];
    for (const catId of mergedCats) usedCategoryIds.add(catId);
    if (ch.country) usedCountryCodes.add(String(ch.country).toUpperCase());

    verifiedChannels.push({
      id: ch.id,
      name: ch.name,
      alt_names: Array.isArray(ch.alt_names) ? ch.alt_names : [],
      network: ch.network || null,
      country: ch.country || null,
      categories: mergedCats,
      is_nsfw: false,
      website: ch.website || null
    });
  }

  const verifiedLogos = [];
  const seenLogoChannel = new Set();
  for (const logo of logos) {
    if (!logo?.channel || logo.in_use === false || !usedChannelIds.has(logo.channel)) continue;
    if (typeof logo.url !== 'string' || !logo.url.startsWith('https://')) continue;
    if (seenLogoChannel.has(logo.channel)) continue;
    seenLogoChannel.add(logo.channel);
    verifiedLogos.push({ channel: logo.channel, in_use: true, url: logo.url });
  }

  const verifiedCategories = [
    { id: 'iptv-org', name: 'IPTV Verified' },
    ...categories
      .filter((c) => c?.id && c?.name && usedCategoryIds.has(String(c.id).toLowerCase()))
      .map((c) => ({ id: String(c.id).toLowerCase(), name: String(c.name) }))
  ];

  const verifiedCountries = countries
    .filter((c) => c?.code && c?.name && usedCountryCodes.has(String(c.code).toUpperCase()))
    .map((c) => ({ code: String(c.code).toUpperCase(), name: String(c.name) }));

  const payload = {
    verifiedAt: Date.now(),
    channels: verifiedChannels,
    streams: verifiedStreams,
    logos: verifiedLogos,
    categories: verifiedCategories,
    countries: verifiedCountries
  };

  await writeFile(path.join(outputDir, 'iptv_org_verified.json'), JSON.stringify(payload), 'utf8');
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `iptv_org_verified.json: kept ${verifiedStreams.length} of ${candidates.length} streams (${verifiedChannels.length} channels, ${verifiedCountries.length} countries) in ${elapsedSec}s`
  );
}

await mkdir(outputDir, { recursive: true });
for (const fileName of PLAYLISTS) {
  try {
    await resolvePlaylist(fileName);
  } catch (error) {
    console.warn(`Skipping ${fileName}: ${error.message}`);
  }
}

try {
  await resolveVerifiedIptvOrg();
} catch (error) {
  console.warn(`Skipping iptv_org_verified.json: ${error.message}`);
}
