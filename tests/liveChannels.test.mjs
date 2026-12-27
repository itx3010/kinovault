import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCountryCodeLookup,
  buildLiveChannelCatalog,
  EXTRA_PLAYLIST_SOURCES,
  isSafeUpstreamUrl,
  parseM3uPlaylist,
  parsePlexLineupChannels,
  toBrowserPlayableUrl,
  queryLiveChannels,
  rewriteM3u8Playlist
} from '../server/liveChannels.mjs';
import { createAppServer } from '../server/index.mjs';
import worker, {
  isSafeUpstreamUrl as workerIsSafeUrl,
  rewriteM3u8Playlist as workerRewriteM3u8
} from '../cloudflare-worker/live-proxy.js';

describe('live channels catalog builder and query', () => {
  const sampleCatalog = buildLiveChannelCatalog({
    channels: [
      {
        id: 'BBCNews.uk',
        name: 'BBC News',
        alt_names: ['BBC World'],
        network: 'BBC',
        country: 'GB',
        categories: ['news'],
        is_nsfw: false,
        website: 'https://www.bbc.com/news'
      },
      {
        id: 'NasaTV.us',
        name: 'NASA TV',
        alt_names: [],
        network: 'NASA',
        country: 'US',
        categories: ['science', 'documentary'],
        is_nsfw: false,
        website: 'https://www.nasa.gov'
      },
      {
        id: 'AdultChan.xx',
        name: 'Blocked Adult',
        country: 'US',
        categories: ['xxx'],
        is_nsfw: true
      }
    ],
    streams: [
      {
        channel: 'BBCNews.uk',
        url: 'https://opaque.example.org/play.php?id=1',
        quality: '1080p',
        labels: [],
        referrer: 'https://locked.example.org'
      },
      {
        channel: 'BBCNews.uk',
        url: 'http://cdn.example.org/bbc/low.m3u8',
        quality: '480p',
        labels: []
      },
      {
        channel: 'BBCNews.uk',
        url: 'https://cdn.example.org/bbc/hd.m3u8',
        quality: '1080p',
        labels: []
      },
      {
        channel: 'BBCNews.uk',
        url: 'https://cdn.example.org/bbc/hd.m3u8',
        quality: '1080p',
        labels: []
      },
      {
        channel: 'NasaTV.us',
        url: 'https://ntv1.akamaized.net/hls/live/2014075/NASA-NTV1-HLS/master.m3u8',
        quality: '720p',
        labels: []
      },
      {
        channel: 'AdultChan.xx',
        url: 'https://example.org/adult.m3u8',
        quality: '720p',
        labels: []
      },
      {
        channel: null,
        title: 'Local Civic Stream',
        url: 'http://civic.example.org/live.m3u8',
        quality: '720p',
        labels: []
      }
    ],
    logos: [
      { channel: 'BBCNews.uk', in_use: true, url: 'http://img.example.org/bbc.png' },
      { channel: 'BBCNews.uk', in_use: true, url: 'https://img.example.org/bbc.png' }
    ],
    categories: [
      { id: 'news', name: 'News' },
      { id: 'science', name: 'Science' },
      { id: 'documentary', name: 'Documentary' },
      { id: 'general', name: 'General' }
    ],
    countries: [
      { code: 'GB', name: 'United Kingdom' },
      { code: 'US', name: 'United States' }
    ]
  });

  it('excludes NSFW channels, deduplicates streams, prefers HTTPS direct HLS without header locks, and retains standalone streams', () => {
    assert.equal(sampleCatalog.total, 3);
    const bbc = sampleCatalog.channels.find((c) => c.id === 'BBCNews.uk');
    assert.ok(bbc);
    assert.equal(bbc.streams.length, 3);
    assert.equal(bbc.streams[0].url, 'https://cdn.example.org/bbc/hd.m3u8');
    assert.equal(bbc.logoUrl, 'https://img.example.org/bbc.png');
    assert.equal(bbc.countryName, 'United Kingdom');
    assert.equal(sampleCatalog.channels.some((c) => c.id === 'AdultChan.xx'), false);
    assert.equal(sampleCatalog.channels.some((c) => c.name === 'Local Civic Stream'), true);
  });

  it('filters by query, category, country, and httpsOnly', () => {
    const httpsRes = queryLiveChannels(sampleCatalog, { httpsOnly: true });
    assert.equal(httpsRes.filteredTotal, 2);
    assert.equal(httpsRes.channels.every((c) => c.streams.every((s) => s.https)), true);

    const ukNews = queryLiveChannels(sampleCatalog, { category: 'news', country: 'GB', q: 'bbc' });
    assert.equal(ukNews.filteredTotal, 1);
    assert.equal(ukNews.channels[0].id, 'BBCNews.uk');
  });
});

describe('live stream proxy safety and m3u8 rewriting', () => {
  it('blocks loopback, private IPv4, link-local, and non-HTTP schemes', () => {
    assert.equal(isSafeUpstreamUrl('https://stream.example.com/live.m3u8'), true);
    assert.equal(isSafeUpstreamUrl('http://127.0.0.1:8080/secret.m3u8'), false);
    assert.equal(isSafeUpstreamUrl('http://localhost/secret.m3u8'), false);
    assert.equal(isSafeUpstreamUrl('http://169.254.169.254/latest/meta-data/'), false);
    assert.equal(isSafeUpstreamUrl('http://10.0.0.5/internal.m3u8'), false);
    assert.equal(isSafeUpstreamUrl('http://192.168.1.1/stream.m3u8'), false);
    assert.equal(isSafeUpstreamUrl('file:///etc/passwd'), false);
  });

  it('rewrites relative and absolute HLS playlist entries and key URIs through the proxy', () => {
    const manifest = [
      '#EXTM3U',
      '#EXT-X-KEY:METHOD=AES-128,URI="keys/enc.key"',
      '#EXTINF:6.0,',
      'seg001.ts',
      'https://cdn.example.com/sub/seg002.ts'
    ].join('\n');

    const rewritten = rewriteM3u8Playlist(manifest, 'https://cdn.example.com/hls/master.m3u8');
    assert.match(rewritten, /URI="\/api\/live\/proxy\?url=https%3A%2F%2Fcdn\.example\.com%2Fhls%2Fkeys%2Fenc\.key"/);
    assert.match(rewritten, /\/api\/live\/proxy\?url=https%3A%2F%2Fcdn\.example\.com%2Fhls%2Fseg001\.ts/);
    assert.match(rewritten, /\/api\/live\/proxy\?url=https%3A%2F%2Fcdn\.example\.com%2Fsub%2Fseg002\.ts/);
  });

  it('serves /api/live/channels and rejects restricted URLs on /api/live/proxy', async () => {
    const server = createAppServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    try {
      const badProxy = await fetch(`${base}/api/live/proxy?url=${encodeURIComponent('http://127.0.0.1:3001/api/health')}`);
      assert.equal(badProxy.status, 400);

      const liveRes = await fetch(`${base}/api/live/channels?limit=12&httpsOnly=1`);
      assert.equal(liveRes.status, 200);
      const data = await liveRes.json();
      assert.ok(data.total > 1000, `Expected >1000 live channels, got ${data.total}`);
      assert.equal(data.channels.length, 12);
      assert.ok(data.categories.length > 5);
      assert.ok(data.countries.length > 20);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('Cloudflare Worker live stream proxy', () => {
  it('responds to ?health=1 and OPTIONS preflight with CORS headers', async () => {
    const preflight = await worker.fetch(new Request('https://kinovault-live-proxy.workers.dev/', { method: 'OPTIONS' }));
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get('access-control-allow-origin'), '*');

    const health = await worker.fetch(new Request('https://kinovault-live-proxy.workers.dev/?health=1'));
    assert.equal(health.status, 200);
    assert.equal(health.headers.get('access-control-allow-origin'), '*');
    const payload = await health.json();
    assert.equal(payload.ok, true);
    assert.equal(payload.service, 'kinovault-live-proxy');
  });

  it('rejects private/loopback URLs and rewrites HLS manifests to worker origin', async () => {
    assert.equal(workerIsSafeUrl('http://127.0.0.1/internal.m3u8'), false);
    assert.equal(workerIsSafeUrl('http://169.254.169.254/latest/meta-data'), false);
    assert.equal(workerIsSafeUrl('http://23.237.104.106:8080/USA_NBA/index.m3u8'), true);

    const blocked = await worker.fetch(
      new Request('https://kinovault-live-proxy.workers.dev/?url=' + encodeURIComponent('http://127.0.0.1:8080/x.m3u8'))
    );
    assert.equal(blocked.status, 400);

    const rewritten = workerRewriteM3u8(
      '#EXTM3U\n#EXTINF:6,\nchunk_1.ts',
      'http://23.237.104.106:8080/USA_NBA/index.m3u8',
      'https://kinovault-live-proxy.workers.dev'
    );
    assert.match(
      rewritten,
      /https:\/\/kinovault-live-proxy\.workers\.dev\/\?url=http%3A%2F%2F23\.237\.104\.106%3A8080%2FUSA_NBA%2Fchunk_1\.ts/
    );
  });
});

describe('extra M3U playlist sources', () => {
  it('registers every FAST and Free-TV source', () => {
    const ids = EXTRA_PLAYLIST_SOURCES.map((s) => s.id);
    for (const id of ['free-tv', 'pluto-tv', 'samsung-tv-plus', 'plex', 'roku']) {
      assert.ok(ids.includes(id), id);
    }
  });

  it('rewrites jmp2.uk Pluto redirects to a CORS-enabled stitcher URL and leaves other links alone', () => {
    const rewritten = toBrowserPlayableUrl('https://jmp2.uk/plu-638e10de75c3a30007092693.m3u8', 'session-1');
    const parsed = new URL(rewritten);
    assert.equal(parsed.hostname, 'service-stitcher.clusters.pluto.tv');
    assert.equal(parsed.pathname, '/stitch/hls/channel/638e10de75c3a30007092693/master.m3u8');
    assert.equal(parsed.searchParams.get('deviceId'), 'session-1');
    assert.equal(parsed.searchParams.get('sid'), 'session-1');
    assert.equal(toBrowserPlayableUrl('https://cdn.example.com/a.m3u8'), 'https://cdn.example.com/a.m3u8');
  });

  it('parses EXTINF entries, maps countries, merges duplicate names, and drops YouTube/Twitch links', () => {
    const lookup = buildCountryCodeLookup([{ code: 'GB', name: 'United Kingdom' }]);
    const playlist = [
      '#EXTM3U',
      '#EXTINF:-1 tvg-logo="https://img.example.com/a.png" group-title="United Kingdom",Alpha TV \u24BC',
      'https://cdn.example.com/alpha/index.m3u8',
      '#EXTINF:-1 tvg-country="US" group-title="Movies",Alpha TV',
      'https://cdn2.example.com/alpha.m3u8',
      '#EXTINF:-1 group-title="News, World",Beta News',
      'https://www.youtube.com/watch?v=abc',
      '#EXTINF:-1 group-title="Sports",Gamma Sports',
      'https://cdn.example.com/gamma.m3u8'
    ].join('\n');
    const parsed = parseM3uPlaylist(playlist, { id: 'pluto-tv', name: 'Pluto TV' }, lookup);
    assert.equal(parsed.channels.length, 2);
    assert.equal(parsed.streams.length, 3);
    const alpha = parsed.channels.find((c) => c.id === 'pluto-tv:alpha-tv');
    assert.equal(alpha.name, 'Alpha TV');
    assert.equal(alpha.country, 'GB');
    assert.deepEqual(alpha.categories, ['pluto-tv']);
    assert.deepEqual(parsed.streams[0].labels, ['Geo-blocked']);
    assert.ok(parsed.categories.some((c) => c.id === 'sports' && c.name === 'Sports'));

    const catalog = buildLiveChannelCatalog({ ...parsed, countries: [{ code: 'GB', name: 'United Kingdom' }] });
    const merged = catalog.channels.find((c) => c.id === 'pluto-tv:alpha-tv');
    assert.equal(merged.streams.length, 2);
    assert.equal(merged.logoUrl, 'https://img.example.com/a.png');
    assert.ok(catalog.categories.some((c) => c.id === 'pluto-tv' && c.name === 'Pluto TV'));
  });

  it('parses Plex live lineup channels, skips hidden and DRM feeds, and attaches the anonymous token', () => {
    const parsed = parsePlexLineupChannels(
      {
        MediaContainer: {
          Channel: [
            {
              slug: 'glory-kickboxing',
              title: 'GLORY Kickboxing',
              thumb: 'https://provider-static.plex.tv/glory.png',
              isHd: true,
              hidden: false,
              Media: [
                { drm: true, Part: [{ key: '/library/parts/drm-only.m3u8' }] },
                { drm: false, Part: [{ key: '/library/parts/abc-123.m3u8' }] }
              ]
            },
            {
              slug: 'hidden-chan',
              title: 'Hidden Channel',
              hidden: true,
              Media: [{ drm: false, Part: [{ key: '/library/parts/hidden.m3u8' }] }]
            },
            {
              slug: 'drm-only',
              title: 'DRM Only',
              hidden: false,
              Media: [{ drm: true, Part: [{ key: '/library/parts/locked.m3u8' }] }]
            }
          ]
        }
      },
      'tok_123'
    );

    assert.equal(parsed.channels.length, 1);
    assert.equal(parsed.channels[0].id, 'plex:glory-kickboxing');
    assert.equal(parsed.streams.length, 1);
    assert.equal(
      parsed.streams[0].url,
      'https://epg.provider.plex.tv/library/parts/abc-123.m3u8?X-Plex-Token=tok_123'
    );
    assert.equal(parsed.streams[0].quality, '1080p');
    assert.equal(parsed.logos[0].url, 'https://provider-static.plex.tv/glory.png');
  });

  it('drops known dead 401/404 upstream hosts and rewrites iptv-org Pluto jmp2.uk feeds in catalog build', () => {
    const built = buildLiveChannelCatalog({
      channels: [
        { id: 'DeadChan.qa', name: 'Dead Channel', country: 'QA', categories: ['sports'] },
        { id: 'PlutoChan.us', name: 'Pluto Channel', country: 'US', categories: ['movies'] }
      ],
      streams: [
        { channel: 'DeadChan.qa', url: 'http://edge02.cdn.omxx.net/live/ar/qa/bein/index.m3u8', quality: '1080p' },
        { channel: 'PlutoChan.us', url: 'https://jmp2.uk/plu-638e10de75c3a30007092693.m3u8', quality: '720p' }
      ],
      countries: [{ code: 'QA', name: 'Qatar' }, { code: 'US', name: 'United States' }]
    });

    assert.equal(built.channels.some((c) => c.id === 'DeadChan.qa'), false);
    const pluto = built.channels.find((c) => c.id === 'PlutoChan.us');
    assert.ok(pluto);
    assert.match(pluto.streams[0].url, /^https:\/\/service-stitcher\.clusters\.pluto\.tv\//);
  });
});
