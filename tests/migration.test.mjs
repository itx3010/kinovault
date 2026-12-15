import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { runLegacyStorageMigration } from '../src/storage.ts';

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
    },
    snapshot() {
      return Object.fromEntries(store.entries());
    }
  };
}

describe('One-time legacy localStorage migration', () => {
  it('removes stale legacy entries while preserving valid TMDB items and unrelated settings', () => {
    const validMovie = {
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
      posterUrl: 'https://image.tmdb.org/t/p/w500/9cqNxx0GxF0bflZmeSMuL5tnGzr.jpg',
      backdropUrl: 'https://image.tmdb.org/t/p/w1280/zfbjgQE1uSd9wiPTX4VzsLi0rGG.jpg',
      rating: 8.7,
      runtimeMinutes: 142,
      externalUrl: 'https://www.themoviedb.org/movie/278'
    };

    const staleLegacyItem = {
      id: 'night_of_the_living_dead',
      source: 'legacy_provider',
      playable: true,
      playbackType: 'removed_type',
      title: 'Night of the Living Dead',
      year: 1968,
      director: 'George A. Romero',
      genres: ['Horror'],
      summary: 'Legacy item',
      posterUrl: 'https://example.invalid/img/night',
      rating: 4.5,
      runtimeMinutes: 96,
      externalUrl: 'https://example.invalid/details/night'
    };

    const storage = createMemoryStorage({
      'kinovault:watchlist': JSON.stringify([staleLegacyItem, validMovie]),
      'kinovault:progress': JSON.stringify({
        'legacy_provider:movie:night_of_the_living_dead': {
          movie: staleLegacyItem,
          currentTime: 120,
          duration: 5000,
          updatedAt: 2000
        },
        'tmdb:movie:278': {
          movie: validMovie,
          currentTime: 300,
          duration: 8520,
          updatedAt: 3000
        }
      }),
      'kinovault:skips': JSON.stringify({
        'legacy_provider:movie:night_of_the_living_dead': [{ start: 10, end: 20, action: 'blur' }],
        'tmdb:movie:278': [{ start: 30, end: 40, action: 'blur' }]
      }),
      'kinovault:popup_shield': 'true',
      'kinovault:servers_json': '{"servers":[{"name":"VidRift"}]}',
      'kinovault:tmdb_key': 'test_key_12345678901234567890',
      'kinovault:player_base_url': 'https://player.example.com',
      'kinovault:theme': 'dark'
    });

    const ranFirst = runLegacyStorageMigration(storage);
    assert.equal(ranFirst, true);

    const watchlist = JSON.parse(storage.getItem('kinovault:watchlist'));
    assert.equal(watchlist.length, 1);
    assert.equal(watchlist[0].id, '278');

    const progress = JSON.parse(storage.getItem('kinovault:progress'));
    assert.deepEqual(Object.keys(progress), ['tmdb:movie:278']);

    const skips = JSON.parse(storage.getItem('kinovault:skips'));
    assert.deepEqual(Object.keys(skips), ['tmdb:movie:278']);

    assert.equal(storage.getItem('kinovault:popup_shield'), 'true');
    assert.equal(storage.getItem('kinovault:servers_json'), '{"servers":[{"name":"VidRift"}]}');
    assert.equal(storage.getItem('kinovault:tmdb_key'), 'test_key_12345678901234567890');
    assert.equal(storage.getItem('kinovault:player_base_url'), 'https://player.example.com');
    assert.equal(storage.getItem('kinovault:theme'), 'dark');

    const ranSecond = runLegacyStorageMigration(storage);
    assert.equal(ranSecond, false);
  });
});
