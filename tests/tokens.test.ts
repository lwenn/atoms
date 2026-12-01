import { describe, expect, it } from 'vitest';
import {
  signClientCookie,
  signProjectToken,
  verifyClientCookie,
  verifyProjectToken,
} from '@/lib/security/tokens';

const TEST_SECRET = '0123456789abcdef0123456789abcdef';

describe('security tokens', () => {
  it('verifies valid project token and rejects cross-project or tampered tokens', () => {
    const projectA = '11111111-1111-1111-1111-111111111111';
    const projectB = '22222222-2222-2222-2222-222222222222';
    const tokenA = signProjectToken(projectA, TEST_SECRET);

    expect(verifyProjectToken(projectA, tokenA, TEST_SECRET)).toBe(true);
    expect(verifyProjectToken(projectB, tokenA, TEST_SECRET)).toBe(false);
    expect(verifyProjectToken(projectA, tokenA.slice(0, -2) + '00', TEST_SECRET)).toBe(
      false
    );
    expect(verifyProjectToken(projectA, tokenA.slice(0, 10), TEST_SECRET)).toBe(false);
    expect(verifyProjectToken(projectA, '', TEST_SECRET)).toBe(false);
  });

  it('round-trips client cookie signing and rejects tampered values', () => {
    const clientId = 'client_abc_123';
    const signed = signClientCookie(clientId, TEST_SECRET);

    expect(verifyClientCookie(signed, TEST_SECRET)).toBe(clientId);
    expect(verifyClientCookie(`${signed}x`, TEST_SECRET)).toBeNull();
    expect(verifyClientCookie('invalid-cookie', TEST_SECRET)).toBeNull();
    expect(verifyClientCookie(undefined, TEST_SECRET)).toBeNull();
  });
});
