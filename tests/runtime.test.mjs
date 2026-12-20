import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function loadDetectWebsiteRuntime() {
  const src = readFileSync(join(ROOT, 'src', 'runtime.ts'), 'utf8');
  const match = src.match(/export function detectWebsiteRuntime\([\s\S]*?\n\}/);
  assert.ok(match, 'detectWebsiteRuntime should exist in src/runtime.ts');
  const body = match[0]
    .replace(/^export function detectWebsiteRuntime\([^)]*\):\s*boolean\s*\{/, '')
    .replace(/\}$/, '');
  return new Function('probe', body);
}

describe('website-only runtime detection', () => {
  const detectWebsiteRuntime = loadDetectWebsiteRuntime();

  it('returns true for desktop and mobile web browsers on public or dev hosts', () => {
    assert.equal(
      detectWebsiteRuntime({
        isElectron: false,
        isCapacitorNative: false,
        buildPlatform: '',
        hostname: 'itx3010.github.io',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'
      }),
      true
    );

    assert.equal(
      detectWebsiteRuntime({
        isElectron: false,
        isCapacitorNative: false,
        buildPlatform: '',
        hostname: 'itx3010.github.io',
        userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/131.0 Mobile'
      }),
      true
    );

    assert.equal(
      detectWebsiteRuntime({
        isElectron: false,
        isCapacitorNative: false,
        buildPlatform: '',
        hostname: 'localhost',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0'
      }),
      true
    );
  });

  it('returns false for Electron desktop, Capacitor native, Android builds, and Android GeckoView loopback', () => {
    assert.equal(
      detectWebsiteRuntime({
        isElectron: true,
        isCapacitorNative: false,
        buildPlatform: '',
        hostname: '127.0.0.1',
        userAgent: 'Electron/45.0'
      }),
      false
    );

    assert.equal(
      detectWebsiteRuntime({
        isElectron: false,
        isCapacitorNative: true,
        buildPlatform: '',
        hostname: 'localhost',
        userAgent: 'Mozilla/5.0 (Linux; Android 13)'
      }),
      false
    );

    assert.equal(
      detectWebsiteRuntime({
        isElectron: false,
        isCapacitorNative: false,
        buildPlatform: 'android',
        hostname: '127.0.0.1',
        userAgent: 'Mozilla/5.0 (Android 12; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0'
      }),
      false
    );

    assert.equal(
      detectWebsiteRuntime({
        isElectron: false,
        isCapacitorNative: false,
        buildPlatform: '',
        hostname: '127.0.0.1',
        userAgent: 'Mozilla/5.0 (Android 12; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0'
      }),
      false
    );
  });
});
