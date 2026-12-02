import { describe, expect, it } from 'vitest';
import { checkRateLimit } from '../src/lib/security/rate-limit';

describe('sliding-window rate limiter', () => {
  it('enforces limit within window and resets after expiration', () => {
    const key = `test:${Math.random().toString(36).slice(2)}`;
    const t0 = 1_000_000;

    expect(checkRateLimit(key, 3, 60_000, t0)).toMatchObject({
      allowed: true,
      remaining: 2,
    });
    expect(checkRateLimit(key, 3, 60_000, t0 + 1000)).toMatchObject({
      allowed: true,
      remaining: 1,
    });
    expect(checkRateLimit(key, 3, 60_000, t0 + 2000)).toMatchObject({
      allowed: true,
      remaining: 0,
    });
    expect(checkRateLimit(key, 3, 60_000, t0 + 3000)).toMatchObject({
      allowed: false,
      remaining: 0,
    });

    // After t0 + 60_000ms, the first slot expires
    expect(checkRateLimit(key, 3, 60_000, t0 + 60_001)).toMatchObject({
      allowed: true,
      remaining: 0,
    });
  });
});
