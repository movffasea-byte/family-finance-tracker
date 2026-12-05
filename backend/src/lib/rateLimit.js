// Tiny in-memory limiter for failed logins. One backend instance, so memory is enough;
// the counts reset when the service restarts.

export function createFailureLimiter({ max, windowMs }) {
  const hits = new Map(); // key -> { count, resetAt }

  const live = (key, now) => {
    const entry = hits.get(key);
    if (entry && entry.resetAt <= now) hits.delete(key);
    return hits.get(key);
  };

  return {
    blocked(key, now = Date.now()) {
      return (live(key, now)?.count ?? 0) >= max;
    },
    fail(key, now = Date.now()) {
      const entry = live(key, now) ?? { count: 0, resetAt: now + windowMs };
      entry.count += 1;
      hits.set(key, entry);
      if (hits.size > 10000) for (const k of hits.keys()) live(k, now); // drop expired entries
    },
    clear(key) {
      hits.delete(key);
    },
  };
}
