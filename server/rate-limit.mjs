/**
 * Lightweight zero-dependency IP sliding-window rate limiter & bounded LRU cache.
 * Designed for public Cloud Run instances without external Redis overhead.
 */

export function createRateLimiter({ windowMs = 60_000, max = 30, maxKeys = 5000 } = {}) {
  const buckets = new Map();

  function sweep(now) {
    for (const [key, entry] of buckets) {
      if (now >= entry.resetAt) buckets.delete(key);
    }
    if (buckets.size > maxKeys) {
      const overflow = buckets.size - maxKeys;
      let removed = 0;
      for (const key of buckets.keys()) {
        buckets.delete(key);
        if (++removed >= overflow) break;
      }
    }
  }

  return {
    check(key, now = Date.now()) {
      const k = String(key || 'unknown');
      if (buckets.size >= maxKeys) sweep(now);
      let entry = buckets.get(k);
      if (!entry || now >= entry.resetAt) {
        entry = { count: 0, resetAt: now + windowMs };
      }
      entry.count += 1;
      // Re-insert so Map maintains rough recency order
      buckets.delete(k);
      buckets.set(k, entry);
      const allowed = entry.count <= max;
      return {
        allowed,
        remaining: Math.max(0, max - entry.count),
        resetAt: entry.resetAt,
        retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
      };
    },
    size() {
      return buckets.size;
    },
    clear() {
      buckets.clear();
    },
  };
}

export function createLruCache(maxEntries = 500) {
  const store = new Map();
  return {
    get(key) {
      if (!store.has(key)) return undefined;
      const val = store.get(key);
      store.delete(key);
      store.set(key, val);
      return val;
    },
    set(key, value) {
      if (store.has(key)) store.delete(key);
      store.set(key, value);
      if (store.size > maxEntries) {
        const oldest = store.keys().next().value;
        if (oldest !== undefined) store.delete(oldest);
      }
    },
    has(key) {
      return store.has(key);
    },
    size() {
      return store.size;
    },
    clear() {
      store.clear();
    },
  };
}
