export class TtlCache {
  constructor(defaultTtlMs = 10 * 60 * 1000, maxEntries = 300) {
    this.defaultTtlMs = defaultTtlMs;
    this.maxEntries = maxEntries;
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = this.defaultTtlMs) {
    if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
  }

  clear() {
    this.store.clear();
  }

  get size() {
    return this.store.size;
  }
}

function isRetryableStatus(status) {
  return status === 429 || (status >= 500 && status <= 599);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 10000, maxRetries = 2) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          'User-Agent': 'KinoVault/1.1',
          Accept: 'application/json',
          ...(options.headers || {})
        }
      });
      if (!res.ok) {
        const err = new Error(`Upstream request failed with status ${res.status}`);
        err.status = res.status;
        if (attempt < maxRetries && isRetryableStatus(res.status)) {
          lastError = err;
          await sleep(350 * 2 ** attempt);
          continue;
        }
        throw err;
      }
      return await res.json();
    } catch (err) {
      lastError = err;
      const status = err && typeof err.status === 'number' ? err.status : 0;
      const shouldRetry = attempt < maxRetries && (status === 0 || isRetryableStatus(status));
      if (!shouldRetry) throw err;
      await sleep(350 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new Error('Upstream request failed');
}
