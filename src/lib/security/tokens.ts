import crypto from 'node:crypto';

function computeHmacHex(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

function safeHexEqual(actualHex: string, expectedHex: string): boolean {
  if (
    actualHex.length !== expectedHex.length ||
    actualHex.length === 0 ||
    actualHex.length % 2 !== 0
  ) {
    return false;
  }
  if (!/^[0-9a-f]+$/i.test(actualHex) || !/^[0-9a-f]+$/i.test(expectedHex)) {
    return false;
  }
  const actualBuf = Buffer.from(actualHex.toLowerCase(), 'hex');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function signProjectToken(projectId: string, secret: string): string {
  if (!projectId || !secret) {
    throw new Error('projectId and secret are required');
  }
  return computeHmacHex(`project:${projectId}`, secret);
}

export function verifyProjectToken(
  projectId: string,
  token: string,
  secret: string
): boolean {
  if (!projectId || !token || !secret) {
    return false;
  }
  const expected = signProjectToken(projectId, secret);
  return safeHexEqual(token.trim(), expected);
}

export function signClientCookie(clientId: string, secret: string): string {
  if (!clientId || !secret) {
    throw new Error('clientId and secret are required');
  }
  const sig = computeHmacHex(`client:${clientId}`, secret);
  return `${clientId}.${sig}`;
}

export function verifyClientCookie(
  cookieValue: string | undefined | null,
  secret: string
): string | null {
  if (!cookieValue || !secret) {
    return null;
  }
  const dotIndex = cookieValue.lastIndexOf('.');
  if (dotIndex <= 0 || dotIndex === cookieValue.length - 1) {
    return null;
  }
  const clientId = cookieValue.slice(0, dotIndex);
  const sig = cookieValue.slice(dotIndex + 1);
  const expectedSig = computeHmacHex(`client:${clientId}`, secret);
  return safeHexEqual(sig, expectedSig) ? clientId : null;
}
