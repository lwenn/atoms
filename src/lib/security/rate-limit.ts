interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

/**
 * In-memory sliding-window rate limiter keyed by client identifier (e.g. ip:projectId).
 */
export function checkRateLimit(
  key: string,
  limit = 30,
  windowMs = 60_000,
  now = Date.now()
): RateLimitResult {
  const cutoff = now - windowMs;
  const entry = buckets.get(key);
  const active = entry ? entry.timestamps.filter((ts) => ts > cutoff) : [];

  if (active.length >= limit) {
    const oldest = active[0] ?? now;
    buckets.set(key, { timestamps: active });
    return {
      allowed: false,
      remaining: 0,
      resetAt: oldest + windowMs,
    };
  }

  active.push(now);
  buckets.set(key, { timestamps: active });

  // Opportunistic cleanup to keep map bounded
  if (buckets.size > 5_000) {
    for (const [k, v] of buckets.entries()) {
      const valid = v.timestamps.filter((ts) => ts > cutoff);
      if (valid.length === 0) {
        buckets.delete(k);
      }
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - active.length),
    resetAt: (active[0] ?? now) + windowMs,
  };
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = req.headers.get('x-real-ip')?.trim();
  return realIp || '127.0.0.1';
}
