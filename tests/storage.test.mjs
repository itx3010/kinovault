import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addRecentSearch,
  clearRecentLiveChannels,
  clearRecentSearches,
  clearWatchHistory,
  createProfile,
  deleteProfile,
  downloadItemKey,
  loadActiveProfileId,
  loadDownloads,
  loadPreferredServer,
  loadProfiles,
  loadRecentLiveChannels,
  loadRecentSearches,
  loadSavedServerForTitle,
  loadWatchlist,
  recordRecentLiveChannel,
  removeDownloadItem,
  removeRecentSearch,
  saveActiveProfileId,
  savePreferredServer,
  saveServerForTitle,
  saveWatchlist,
  updateProfile,
  upsertDownloadItem
} from '../src/storage.ts';

function createMemoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    removeItem(key) {
      store.delete(key);
    }
  };
}

const SAMPLE_MOVIE = {
  id: '278',
  source: 'tmdb',
  mediaType: 'movie',
  playable: true,
  playbackType: 'embed',
  title: 'The Shawshank Redemption',
  year: 1994,
  director: 'Frank Darabont',
  genres: ['Drama'],
  summary: 'Two imprisoned men bond over a number of years.',
  posterUrl: 'https://image.tmdb.org/t/p/w342/9cqNxx0GxF0bflZmeSMuL5tnGzr.jpg',
  backdropUrl: 'https://image.tmdb.org/t/p/w1280/zfbjgQE1uSd9wiPTX4VzsLi0rGG.jpg',
  rating: 8.7,
  runtimeMinutes: 142,
  externalUrl: 'https://www.themoviedb.org/movie/278'
};

const SAMPLE_TV = {
  id: '1396',
  source: 'tmdb',
  mediaType: 'tv',
  playable: true,
  playbackType: 'embed',
  title: 'Breaking Bad',
  year: 2008,
  director: 'Vince Gilligan',
  genres: ['Drama', 'Crime'],
  summary: 'A chemistry teacher turns to cooking meth.',
  posterUrl: 'https://image.tmdb.org/t/p/w342/ztkUQFLlC19CCMYHW9o1zWhJRNq.jpg',
  backdropUrl: 'https://image.tmdb.org/t/p/w1280/tsRy63Mu5cu8etL1X7ZLyf7UP1M.jpg',
  rating: 8.9,
  runtimeMinutes: 47,
  externalUrl: 'https://www.themoviedb.org/tv/1396'
};

describe('My List sync and watch history clearing', () => {
  it('migrates legacy watchlist into kinovault:my_list and keeps both keys synced', () => {
    const storage = createMemoryStorage({
      'kinovault:watchlist': JSON.stringify([SAMPLE_MOVIE])
    });

    const loaded = loadWatchlist(storage);
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, '278');
    assert.equal(storage.getItem('kinovault:my_list'), JSON.stringify([SAMPLE_MOVIE]));

    saveWatchlist([SAMPLE_TV, SAMPLE_MOVIE], storage);
    assert.deepEqual(JSON.parse(storage.getItem('kinovault:my_list')).map((m) => m.id), ['1396', '278']);
    assert.deepEqual(JSON.parse(storage.getItem('kinovault:watchlist')).map((m) => m.id), ['1396', '278']);
  });

  it('merges and deduplicates my_list and legacy watchlist without duplicates', () => {
    const storage = createMemoryStorage({
      'kinovault:my_list': JSON.stringify([SAMPLE_TV, SAMPLE_MOVIE]),
      'kinovault:watchlist': JSON.stringify([SAMPLE_MOVIE])
    });

    const merged = loadWatchlist(storage);
    assert.deepEqual(merged.map((m) => m.id), ['1396', '278']);
  });

  it('clears watch history from storage', () => {
    const storage = createMemoryStorage({
      'kinovault:progress': JSON.stringify({
        'tmdb:movie:278': { movie: SAMPLE_MOVIE, currentTime: 100, duration: 5000, updatedAt: 1000 }
      })
    });

    const result = clearWatchHistory(storage);
    assert.deepEqual(result, {});
    assert.equal(storage.getItem('kinovault:progress'), null);
  });
});

describe('Recent searches storage', () => {
  it('adds, deduplicates case-insensitively, enforces max cap, removes, and clears', () => {
    const storage = createMemoryStorage();
    assert.deepEqual(loadRecentSearches(storage), []);

    addRecentSearch('  Inception  ', storage);
    addRecentSearch('Breaking Bad', storage);
    addRecentSearch('inception', storage);
    assert.deepEqual(loadRecentSearches(storage), ['inception', 'Breaking Bad']);

    for (let i = 1; i <= 10; i++) {
      addRecentSearch(`Query ${i}`, storage);
    }
    const capped = loadRecentSearches(storage);
    assert.equal(capped.length, 8);
    assert.equal(capped[0], 'Query 10');

    const afterRemove = removeRecentSearch('query 10', storage);
    assert.equal(afterRemove.length, 7);
    assert.equal(afterRemove[0], 'Query 9');

    const afterClear = clearRecentSearches(storage);
    assert.deepEqual(afterClear, []);
    assert.deepEqual(loadRecentSearches(storage), []);
  });
});

describe('Per-title and preferred server memory', () => {
  it('stores and retrieves last working server per title and global default server', () => {
    const storage = createMemoryStorage();
    assert.equal(loadSavedServerForTitle('tmdb:movie:278', storage), null);
    assert.equal(loadPreferredServer(storage), '');

    saveServerForTitle('tmdb:movie:278', 'VidRift', storage);
    saveServerForTitle('tmdb:tv:1396', 'Backup Alpha', storage);
    assert.equal(loadSavedServerForTitle('tmdb:movie:278', storage), 'VidRift');
    assert.equal(loadSavedServerForTitle('tmdb:tv:1396', storage), 'Backup Alpha');

    savePreferredServer('  VidRift  ', storage);
    assert.equal(loadPreferredServer(storage), 'VidRift');

    savePreferredServer('', storage);
    assert.equal(loadPreferredServer(storage), '');
  });
});

describe('Recent live TV channels storage', () => {
  it('records, deduplicates, caps at 12, and clears recent live channels', () => {
    const storage = createMemoryStorage();
    const makeChannel = (idx) => ({
      id: `ch-${idx}`,
      name: `Channel ${idx}`,
      country: 'US',
      countryName: 'United States',
      categories: ['news'],
      logoUrl: null,
      network: 'Pluto TV',
      website: null,
      streams: [{ url: `https://example.com/${idx}.m3u8`, quality: '1080p', title: null, labels: [], https: true, referrer: null, userAgent: null }],
      quality: '1080p',
      hasHttps: true
    });

    assert.deepEqual(loadRecentLiveChannels(storage), []);
    for (let i = 1; i <= 14; i += 1) {
      recordRecentLiveChannel(makeChannel(i), storage);
    }
    const list = loadRecentLiveChannels(storage);
    assert.equal(list.length, 12);
    assert.equal(list[0].id, 'ch-14');

    recordRecentLiveChannel(makeChannel(10), storage);
    const bumped = loadRecentLiveChannels(storage);
    assert.equal(bumped.length, 12);
    assert.equal(bumped[0].id, 'ch-10');

    clearRecentLiveChannels(storage);
    assert.deepEqual(loadRecentLiveChannels(storage), []);
  });
});

describe('Netflix-style profiles and per-profile data isolation', () => {
  it('creates, updates, switches, isolates My List and Downloads per profile, and deletes profiles', () => {
    const storage = createMemoryStorage();
    const defaults = loadProfiles(storage);
    assert.equal(defaults.length, 2);
    assert.equal(loadActiveProfileId(storage), 'main');

    saveWatchlist([SAMPLE_MOVIE], storage);
    const created = createProfile({ name: 'Alex', avatarId: 'crown', color: '#7c3aed', isKids: false }, storage);
    assert.equal(created.length, 3);
    const alex = created.find((p) => p.name === 'Alex');
    assert.ok(alex);

    saveActiveProfileId(alex.id, storage);
    assert.deepEqual(loadWatchlist(storage), []);
    saveWatchlist([SAMPLE_TV], storage);
    assert.deepEqual(loadWatchlist(storage).map((m) => m.id), ['1396']);

    const dlKey = downloadItemKey(SAMPLE_TV, 1, 2);
    assert.equal(dlKey, 'tmdb:tv:1396:s1e2');
    upsertDownloadItem(
      {
        key: dlKey,
        movie: SAMPLE_TV,
        season: 1,
        episode: 2,
        episodeName: 'Cat in the Bag',
        status: 'saved',
        progress: 0,
        sizeBytes: 0,
        hasLocalBlob: false,
        createdAt: 1,
        updatedAt: 1
      },
      storage
    );
    assert.equal(loadDownloads(storage).length, 1);

    saveActiveProfileId('main', storage);
    assert.deepEqual(loadWatchlist(storage).map((m) => m.id), ['278']);
    assert.equal(loadDownloads(storage).length, 0);

    saveActiveProfileId(alex.id, storage);
    removeDownloadItem(dlKey, storage);
    assert.equal(loadDownloads(storage).length, 0);

    const renamed = updateProfile(alex.id, { name: 'Jordan' }, storage);
    assert.ok(renamed.some((p) => p.id === alex.id && p.name === 'Jordan'));

    const remaining = deleteProfile(alex.id, storage);
    assert.equal(remaining.length, 2);
    assert.equal(loadActiveProfileId(storage), 'main');
  });
});
