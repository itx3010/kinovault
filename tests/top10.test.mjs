import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterTop10Movies as filterFrontendTop10, isExcludedFromTop10 as isFrontendExcluded } from '../src/top10Filter.ts';
import { filterTop10Movies as filterBackendTop10, isExcludedFromTop10 as isBackendExcluded } from '../server/releases.mjs';

function tmdbMovie(id, overrides = {}) {
  return {
    id: String(id),
    source: 'tmdb',
    mediaType: 'movie',
    playable: true,
    playbackType: 'embed',
    title: `TMDB Title ${id}`,
    year: 2025,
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
  tmdbMovie('1007', { source: 'imdb', playbackType: 'external' })
];

describe('Top 10 strict TMDB filter (frontend & backend)', () => {
  it('excludes non-TMDB, non-numeric, and untrusted-URL entries', () => {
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
      EXCLUDED_SAMPLES[2],
      ...cleanList.slice(1, 5),
      EXCLUDED_SAMPLES[4],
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
