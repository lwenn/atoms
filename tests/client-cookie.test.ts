import { describe, expect, it } from 'vitest';
import {
  signClientIdEdge,
  verifyClientCookieEdge,
} from '@/lib/security/client-cookie';

const TEST_SECRET = '0123456789abcdef0123456789abcdef';

describe('client-cookie edge HMAC', () => {
  it('signs and verifies clientId via Web Crypto subtle', async () => {
    const clientId = '550e8400-e29b-41d4-a716-446655440000';
    const signed = await signClientIdEdge(clientId, TEST_SECRET);

    expect(signed.startsWith(`${clientId}.`)).toBe(true);
    expect(await verifyClientCookieEdge(signed, TEST_SECRET)).toBe(clientId);
  });

  it('rejects tampered, wrong-secret, or malformed cookies', async () => {
    const clientId = '550e8400-e29b-41d4-a716-446655440000';
    const signed = await signClientIdEdge(clientId, TEST_SECRET);

    expect(await verifyClientCookieEdge(`${signed}00`, TEST_SECRET)).toBeNull();
    expect(
      await verifyClientCookieEdge(
        signed.replace(clientId, '660e8400-e29b-41d4-a716-446655440000'),
        TEST_SECRET
      )
    ).toBeNull();
    expect(await verifyClientCookieEdge(signed, 'different-secret-value-123456')).toBeNull();
    expect(await verifyClientCookieEdge('malformed', TEST_SECRET)).toBeNull();
    expect(await verifyClientCookieEdge(undefined, TEST_SECRET)).toBeNull();
  });
});
