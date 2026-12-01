export const CLIENT_COOKIE_NAME = 'atoms_client_id';
export const CLIENT_HEADER_NAME = 'x-atoms-client-id';

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function fromHex(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length || a.length === 0) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function computeHmacEdge(payload: string, secret: string): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await globalThis.crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(payload)
  );
  return toHex(new Uint8Array(sig));
}

export async function signClientIdEdge(
  clientId: string,
  secret: string
): Promise<string> {
  if (!clientId || !secret) {
    throw new Error('clientId and secret are required');
  }
  const hmac = await computeHmacEdge(`client:${clientId}`, secret);
  return `${clientId}.${hmac}`;
}

export async function verifyClientCookieEdge(
  cookieValue: string | undefined | null,
  secret: string
): Promise<string | null> {
  if (!cookieValue || !secret) {
    return null;
  }
  const dotIdx = cookieValue.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === cookieValue.length - 1) {
    return null;
  }
  const clientId = cookieValue.slice(0, dotIdx);
  const actualHex = cookieValue.slice(dotIdx + 1);
  const actualBytes = fromHex(actualHex);
  if (!actualBytes) {
    return null;
  }

  const expectedHex = await computeHmacEdge(`client:${clientId}`, secret);
  const expectedBytes = fromHex(expectedHex);
  if (!expectedBytes) {
    return null;
  }

  return timingSafeEqualBytes(actualBytes, expectedBytes) ? clientId : null;
}
