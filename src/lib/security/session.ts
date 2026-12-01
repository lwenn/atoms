import 'server-only';
import { cookies } from 'next/headers';
import { getServerEnv } from '@/lib/env.server';
import {
  CLIENT_COOKIE_NAME,
  CLIENT_HEADER_NAME,
  verifyClientCookieEdge,
} from '@/lib/security/client-cookie';

export class UnauthorizedError extends Error {
  constructor(message = 'Missing or invalid client session') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export async function getRequestClientId(req?: Request): Promise<string> {
  const headerClientId = req?.headers.get(CLIENT_HEADER_NAME)?.trim();
  if (headerClientId) {
    return headerClientId;
  }

  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(CLIENT_COOKIE_NAME)?.value;
  if (rawCookie) {
    const { CLIENT_COOKIE_SECRET } = getServerEnv();
    const verified = await verifyClientCookieEdge(rawCookie, CLIENT_COOKIE_SECRET);
    if (verified) {
      return verified;
    }
  }

  throw new UnauthorizedError();
}
