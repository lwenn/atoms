import { NextResponse, type NextRequest } from 'next/server';
import {
  CLIENT_COOKIE_NAME,
  CLIENT_HEADER_NAME,
  signClientIdEdge,
  verifyClientCookieEdge,
} from '@/lib/security/client-cookie';

export async function middleware(request: NextRequest) {
  const secret = process.env.CLIENT_COOKIE_SECRET;
  const rawCookie = request.cookies.get(CLIENT_COOKIE_NAME)?.value;

  let clientId: string | null = null;
  if (secret && rawCookie) {
    clientId = await verifyClientCookieEdge(rawCookie, secret);
  }

  let needsSetCookie = false;
  let signedCookieValue: string | null = null;

  if (!clientId) {
    clientId = globalThis.crypto.randomUUID();
    if (secret) {
      signedCookieValue = await signClientIdEdge(clientId, secret);
      needsSetCookie = true;
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(CLIENT_HEADER_NAME, clientId);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  if (needsSetCookie && signedCookieValue) {
    response.cookies.set({
      name: CLIENT_COOKIE_NAME,
      value: signedCookieValue,
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
      secure: process.env.NODE_ENV === 'production',
    });
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
