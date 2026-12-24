export const RATE_WINDOW_MS = 60_000;
export const RATE_MAX_KEYS = 10_000;

export interface RateLimiter {
  readonly allow: (key: string, now: number) => boolean;
  readonly release: (key: string, at: number) => void;
}

export const createRateLimiter = (
  limit: number,
  windowMs: number = RATE_WINDOW_MS,
  maxKeys: number = RATE_MAX_KEYS,
): RateLimiter => {
  const hits = new Map<string, number[]>();
  const makeRoom = () => {
    const [oldest] = hits.keys();
    if (hits.size >= maxKeys && oldest !== undefined) hits.delete(oldest);
  };
  return {
    allow: (key, now) => {
      const recent = (hits.get(key) ?? []).filter((at) => at > now - windowMs);
      const allowed = recent.length < limit;
      if (allowed) recent.push(now);
      hits.delete(key);
      makeRoom();
      hits.set(key, recent);
      return allowed;
    },
    release: (key, at) => {
      const recent = hits.get(key) ?? [];
      const index = recent.lastIndexOf(at);
      if (index !== -1) recent.splice(index, 1);
      if (recent.length === 0) hits.delete(key);
    },
  };
};
