import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../server/index.mjs';

let server;
let baseUrl;

before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('KinoVault live API verification', () => {
  it('serves built frontend HTML at root', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    const ct = res.headers.get('content-type') || '';
    assert.match(ct, /text\/html/);
    const html = await res.text();
    assert.match(html, /<title>101<\/title>/);
  });

  it('reports healthy live providers without legacy watch provider', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, 'ok');
    assert.equal(data.providers.watchProvider, undefined);
    assert.ok(data.providers.releasesProvider);
  });

  it('lists genres for TMDB filters and new releases', async () => {
    const res = await fetch(`${baseUrl}/api/genres`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.watch, undefined);
    assert.ok(data.tmdb.length >= 8);
    assert.ok(data.releases.length >= 8);
  });

  it('returns 404 for removed legacy watch and subtitle endpoints', async () => {
    for (const path of [
      '/api/watch/movies?genre=featured',
      '/api/watch/search?q=chaplin',
      '/api/watch/movie/sample_id',
      '/api/subtitle/sample_id/captions.vtt'
    ]) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 404, `Expected 404 for ${path}`);
    }
  });

  it('fetches live new releases and searches IMDb', async () => {
    const relRes = await fetch(`${baseUrl}/api/releases/movies?genre=all`);
    assert.equal(relRes.status, 200);
    const relData = await relRes.json();
    assert.ok(relData.movies.length >= 5);

    const searchRes = await fetch(`${baseUrl}/api/releases/search?q=interstellar`);
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.ok(searchData.movies.length >= 1);
  });

  it('rejects malformed TMDB keys without crashing', async () => {
    const res = await fetch(`${baseUrl}/api/provider`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tmdbKey: 'short-bad-key' })
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.ok(data.error);
  });

  it('exposes PLAYER_BASE_URL and validates /api/tmdb/find resolution and error states', async () => {
    const providerRes = await fetch(`${baseUrl}/api/provider`);
    assert.equal(providerRes.status, 200);
    const provider = await providerRes.json();
    assert.ok(provider.playerBaseUrl.startsWith('http'));

    const badIdRes = await fetch(`${baseUrl}/api/tmdb/find?imdbId=not-an-imdb-id`);
    assert.equal(badIdRes.status, 400);
    const badIdData = await badIdRes.json();
    assert.match(badIdData.error, /IMDb ID/i);

    if (provider.tmdbConfigured) {
      const movieRes = await fetch(
        `${baseUrl}/api/tmdb/find?imdbId=${encodeURIComponent('https://www.imdb.com/title/tt0111161/')}`
      );
      assert.equal(movieRes.status, 200);
      const movieData = await movieRes.json();
      assert.equal(movieData.imdbId, 'tt0111161');
      assert.equal(movieData.mediaType, 'movie');
      assert.equal(movieData.tmdbId, 278);

      const tvRes = await fetch(`${baseUrl}/api/tmdb/find?imdbId=tt0903747`);
      assert.equal(tvRes.status, 200);
      const tvData = await tvRes.json();
      assert.equal(tvData.imdbId, 'tt0903747');
      assert.equal(tvData.mediaType, 'tv');
      assert.equal(tvData.tmdbId, 1396);

      const notFoundRes = await fetch(`${baseUrl}/api/tmdb/find?imdbId=tt999999999`);
      assert.equal(notFoundRes.status, 404);
    } else {
      const missingKeyRes = await fetch(
        `${baseUrl}/api/tmdb/find?imdbId=${encodeURIComponent('https://www.imdb.com/title/tt0111161/')}`
      );
      assert.equal(missingKeyRes.status, 400);
      const missingKeyData = await missingKeyRes.json();
      assert.match(missingKeyData.error, /TMDB API key is missing/i);
    }
  });

  it('resolves multi-server player URLs with URL-encoded placeholders and referrer policies', async () => {
    const movieRes = await fetch(
      `${baseUrl}/api/player/resolve?type=movie&id=278&autoplay=true&start=120&title=${encodeURIComponent('The Shawshank Redemption')}&uiScale=1.25`
    );
    assert.equal(movieRes.status, 200);
    const movieData = await movieRes.json();
    assert.equal(movieData.type, 'movie');
    assert.equal(movieData.id, '278');
    assert.ok(movieData.servers.length >= 1);
    assert.ok(movieData.servers[0].url.includes('278'));
    assert.ok(movieData.servers[0].referrer);

    const tvRes = await fetch(
      `${baseUrl}/api/player/resolve?type=tv&id=1396&season=2&episode=5&autoplay=false&start=30&title=${encodeURIComponent('Breaking Bad')}`
    );
    assert.equal(tvRes.status, 200);
    const tvData = await tvRes.json();
    assert.equal(tvData.type, 'tv');
    assert.equal(tvData.season, 2);
    assert.equal(tvData.episode, 5);
    assert.ok(tvData.servers.length >= 1);
    assert.ok(tvData.servers[0].url.includes('1396'));
    assert.equal(typeof tvData.servers[0].sandbox, 'boolean');
    if (tvData.configSource === 'servers.example.json') {
      assert.ok(tvData.servers[0].url.includes('/2/5'));
      if (tvData.servers[1]) {
        assert.ok(tvData.servers[1].url.includes('auto=0'));
        assert.ok(tvData.servers[1].url.includes('Breaking%20Bad'));
      }
    }

    const badTypeRes = await fetch(`${baseUrl}/api/player/resolve?type=anime&id=1`);
    assert.equal(badTypeRes.status, 400);

    const missingIdRes = await fetch(`${baseUrl}/api/player/resolve?type=movie`);
    assert.equal(missingIdRes.status, 400);
  });

  it('serves TMDB trending, discover, multi-search, and TV detail endpoints', async () => {
    const providerRes = await fetch(`${baseUrl}/api/provider`);
    const provider = await providerRes.json();
    if (!provider.tmdbConfigured) return;

    const trendingRes = await fetch(`${baseUrl}/api/tmdb/trending`);
    assert.equal(trendingRes.status, 200);
    const trending = await trendingRes.json();
    assert.ok(trending.movies.length >= 5);
    assert.ok(trending.movies.every((m) => m.mediaType === 'movie' || m.mediaType === 'tv'));
    const withPoster = trending.movies.find((m) => m.posterUrl);
    assert.ok(withPoster?.posterUrl.startsWith('https://image.tmdb.org/t/p/w342'));

    const discoverTvRes = await fetch(`${baseUrl}/api/tmdb/discover?type=tv`);
    assert.equal(discoverTvRes.status, 200);
    const discoverTv = await discoverTvRes.json();
    assert.ok(discoverTv.movies.length >= 5);
    assert.ok(discoverTv.movies.every((m) => m.mediaType === 'tv'));

    const searchRes = await fetch(`${baseUrl}/api/tmdb/search?q=${encodeURIComponent('Breaking Bad')}`);
    assert.equal(searchRes.status, 200);
    const searchData = await searchRes.json();
    assert.ok(searchData.movies.length >= 1);
    assert.ok(searchData.movies.every((m) => m.mediaType === 'movie' || m.mediaType === 'tv'));

    const tvDetailRes = await fetch(`${baseUrl}/api/tmdb/detail/tv/1396`);
    assert.equal(tvDetailRes.status, 200);
    const tvDetail = await tvDetailRes.json();
    assert.equal(tvDetail.mediaType, 'tv');
    assert.ok(tvDetail.numberOfSeasons >= 5);
    assert.ok(Array.isArray(tvDetail.crew));

    const seasonRes = await fetch(`${baseUrl}/api/tmdb/tv/1396/season/1`);
    assert.equal(seasonRes.status, 200);
    const seasonData = await seasonRes.json();
    assert.equal(seasonData.seasonNumber, 1);
    assert.ok(Array.isArray(seasonData.episodes) && seasonData.episodes.length >= 5);
    assert.equal(seasonData.episodes[0].episodeNumber, 1);
    assert.ok(seasonData.episodes[0].name.length > 0);
    const withStill = seasonData.episodes.find((ep) => ep.stillUrl);
    if (withStill) {
      assert.ok(withStill.stillUrl.startsWith('https://image.tmdb.org/t/p/w300'));
    }

    const badSeasonIdRes = await fetch(`${baseUrl}/api/tmdb/tv/not-a-number/season/1`);
    assert.equal(badSeasonIdRes.status, 400);

    const top10MoviesRes = await fetch(`${baseUrl}/api/tmdb/top10?type=movie&range=week`);
    assert.equal(top10MoviesRes.status, 200);
    const top10Movies = await top10MoviesRes.json();
    assert.equal(top10Movies.type, 'movie');
    assert.equal(top10Movies.range, 'week');
    assert.ok(top10Movies.movies.length >= 3 && top10Movies.movies.length <= 10);
    assert.ok(top10Movies.movies.every((m) => m.source === 'tmdb' && m.mediaType === 'movie' && m.posterUrl && m.title && (m.releaseDate || m.year)));

    const top10TvRes = await fetch(`${baseUrl}/api/tmdb/top10?type=tv&range=day`);
    assert.equal(top10TvRes.status, 200);
    const top10Tv = await top10TvRes.json();
    assert.equal(top10Tv.type, 'tv');
    assert.equal(top10Tv.range, 'day');
    assert.ok(top10Tv.movies.length >= 3 && top10Tv.movies.length <= 10);
    assert.ok(top10Tv.movies.every((m) => m.source === 'tmdb' && m.mediaType === 'tv' && m.posterUrl && m.title && (m.releaseDate || m.year)));
  });
});
