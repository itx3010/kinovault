import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupScanHits, mergeSkipMaps, normalizeRanges, rangeAt, sanitizeSkipMap } from '../src/skips.ts';

describe('skip ranges', () => {
  it('groups scan hits with two second padding and merges neighbours', () => {
    assert.deepEqual(groupScanHits([10, 12, 30], 31), [
      { start: 8, end: 14, action: 'blur' },
      { start: 28, end: 31, action: 'blur' }
    ]);
  });

  it('keeps skip and blur ranges separate when normalizing', () => {
    const ranges = normalizeRanges([
      { start: 5, end: 10, action: 'skip' },
      { start: 8, end: 12, action: 'blur' },
      { start: 9, end: 15, action: 'skip' }
    ]);
    assert.deepEqual(ranges, [
      { start: 5, end: 15, action: 'skip' },
      { start: 8, end: 12, action: 'blur' }
    ]);
  });

  it('merges local and shared maps per title', () => {
    const merged = mergeSkipMaps(
      { a: [{ start: 1, end: 3, action: 'skip' }] },
      { a: [{ start: 2, end: 6, action: 'skip' }], b: [{ start: 0, end: 1, action: 'blur' }] }
    );
    assert.deepEqual(merged, {
      a: [{ start: 1, end: 6, action: 'skip' }],
      b: [{ start: 0, end: 1, action: 'blur' }]
    });
  });

  it('drops malformed entries from untrusted json', () => {
    const map = sanitizeSkipMap({
      ok: [{ start: 1, end: 4, action: 'skip' }, { start: 'x', end: 2, action: 'skip' }, { start: 3, end: 3.1, action: 'blur' }],
      bad: 'nope',
      alsoBad: [{ start: 1, end: 5, action: 'delete' }]
    });
    assert.deepEqual(map, { ok: [{ start: 1, end: 4, action: 'skip' }] });
    assert.deepEqual(sanitizeSkipMap([1, 2]), {});
  });

  it('finds the active range for a time and action', () => {
    const ranges = [{ start: 5, end: 9, action: 'skip' }];
    assert.deepEqual(rangeAt(ranges, 6, 'skip'), ranges[0]);
    assert.equal(rangeAt(ranges, 9, 'skip'), null);
    assert.equal(rangeAt(ranges, 6, 'blur'), null);
  });
});
