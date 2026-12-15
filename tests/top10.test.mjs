import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterTop10Movies as filterFrontendTop10, isExcludedFromTop10 as isFrontendExcluded } from '../src/top10Filter.ts';
import { filterTop10Movies as filterBackendTop10, isExcludedFromTop10 as isBackendExcluded } from '../server/releases.mjs';
import { loadTop10Range, saveTop10Range, syncTop10RankChanges } from '../src/storage.ts';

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

function tmdbMovie(id, overrides = {}) {
  return {
    id: String(id),
    source: 'tmdb',
    mediaType: 'movie',
    playable: true,
    playbackType: 'embed',
    title: `TMDB Title ${id}`,
    year: 2025,
    releaseDate: '2025-05-10',
    director: 'TMDB Feature',
    genres: ['Action'],
    summary: 'A clean TMDB title.',
    posterUrl: `https://image.tmdb.org/t/p/w500/${id}.jpg`,
    backdropUrl: `https://image.tmdb.org/t/p/w1280/${id}.jpg`,
    rating: 8.1,
    runtimeMinutes: 120,
    externalUrl: `https://www.themoviedb.org/movie/${id}`,
    ...overrides
  };
}

const EXCLUDED_SAMPLES = [
  tmdbMovie('1001', { source: 'legacy', playbackType: 'external' }),
  tmdbMovie('1002', { externalUrl: 'https://example.invalid/details/legacy_film' }),
  tmdbMovie('non-numeric-id', {}),
  tmdbMovie('1004', { posterUrl: 'https://example.invalid/services/img/legacy' }),
  tmdbMovie('1005', { backdropUrl: 'https://example.invalid/bg/legacy.jpg' }),
  tmdbMovie('1006', { source: 'apple', playbackType: 'trailer' }),
  tmdbMovie('1007', { source: 'imdb', playbackType: 'external' }),
  tmdbMovie('1008', { posterUrl: null }),
  tmdbMovie('1009', { title: '' }),
  tmdbMovie('1010', { title: 'Untitled' }),
  tmdbMovie('1011', { year: null, releaseDate: null })
];

describe('Top 10 strict TMDB filter (frontend & backend)', () => {
  it('excludes non-TMDB, non-numeric, untrusted-URL, missing-poster, missing-title, and undated entries', () => {
    for (const sample of EXCLUDED_SAMPLES) {
      assert.equal(isFrontendExcluded(sample), true, `frontend should exclude ${sample.id}`);
      assert.equal(isBackendExcluded(sample), true, `backend should exclude ${sample.id}`);
    }
    const clean = tmdbMovie(550);
    assert.equal(isFrontendExcluded(clean), false);
    assert.equal(isBackendExcluded(clean), false);
  });

  it('filters excluded items before slicing to 10 and dedupes by mediaType + id', () => {
    const cleanList = Array.from({ length: 12 }, (_, idx) => tmdbMovie(2000 + idx));
    const mixed = [
      EXCLUDED_SAMPLES[0],
      cleanList[0],
      cleanList[0],
      EXCLUDED_SAMPLES[7],
      ...cleanList.slice(1, 5),
      EXCLUDED_SAMPLES[10],
      ...cleanList.slice(5)
    ];

    const frontTop10 = filterFrontendTop10(mixed, 10);
    const backTop10 = filterBackendTop10(mixed, 10);

    assert.equal(frontTop10.length, 10);
    assert.equal(backTop10.length, 10);
    assert.deepEqual(
      frontTop10.map((m) => m.id),
      cleanList.slice(0, 10).map((m) => m.id)
    );
    assert.deepEqual(
      backTop10.map((m) => m.id),
      cleanList.slice(0, 10).map((m) => m.id)
    );
  });
});

describe('Top 10 range & daily rank-change snapshots', () => {
  it('defaults to week and persists range choices per media type under kinovault:top10_range', () => {
    const storage = createMemoryStorage({ 'kinovault:popup_shield': 'true' });
    assert.equal(loadTop10Range('movie', storage), 'week');
    assert.equal(loadTop10Range('tv', storage), 'week');

    saveTop10Range('movie', 'day', storage);
    assert.equal(loadTop10Range('movie', storage), 'day');
    assert.equal(loadTop10Range('tv', storage), 'week');
    assert.equal(storage.getItem('kinovault:popup_shield'), 'true');
  });

  it('snapshots at most once per day and computes up, down, new, and same markers on rollover', () => {
    const storage = createMemoryStorage();
    const day1 = new Date(2026, 11, 15, 10, 0, 0);
    const day1Later = new Date(2026, 11, 15, 18, 0, 0);
    const day2 = new Date(2026, 11, 16, 9, 0, 0);

    const initial = syncTop10RankChanges('movie', 'week', [{ id: '10' }, { id: '20' }, { id: '30' }], {
      storage,
      now: day1
    });
    assert.equal(initial['10'].kind, 'same');

    // Same calendar day must not overwrite snapshot
    syncTop10RankChanges('movie', 'week', [{ id: '30' }, { id: '10' }, { id: '20' }], {
      storage,
      now: day1Later
    });
    const storedAfterSameDay = JSON.parse(storage.getItem('kinovault:top10_prev'));
    assert.deepEqual(storedAfterSameDay['movie:week'].ranks, { '10': 1, '20': 2, '30': 3 });

    // Next day rolls over and computes diffs against Day 1 ranks
    const rolled = syncTop10RankChanges('movie', 'week', [{ id: '30' }, { id: '20' }, { id: '10' }, { id: '40' }], {
      storage,
      now: day2
    });
    assert.deepEqual(rolled['30'], { kind: 'up', delta: 2 });
    assert.deepEqual(rolled['20'], { kind: 'same' });
    assert.deepEqual(rolled['10'], { kind: 'down', delta: 2 });
    assert.deepEqual(rolled['40'], { kind: 'new' });
  });
});
