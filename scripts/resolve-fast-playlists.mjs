import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAYLIST_BASE = 'https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists';
const REDIRECTOR_HOST = 'jmp2.uk';
const BROWSER_BLOCKED_HOSTS = [/(^|\.)samsungtv\.plus$/i];
const CONCURRENCY = 24;
const REQUEST_TIMEOUT_MS = 10000;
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

async function mapWithConcurrency(items, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await worker(items[index]);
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
  const resolved = await mapWithConcurrency(entries, (entry) => resolveRedirect(entry.url));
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

await mkdir(outputDir, { recursive: true });
for (const fileName of PLAYLISTS) {
  try {
    await resolvePlaylist(fileName);
  } catch (error) {
    console.warn(`Skipping ${fileName}: ${error.message}`);
  }
}
