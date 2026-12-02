import 'server-only';
import { NextResponse } from 'next/server';
import { countDistinct, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { appRecords, projects } from '@/lib/db/schema';
import { getServerEnv } from '@/lib/env.server';
import { checkRateLimit, getClientIp } from '@/lib/security/rate-limit';
import { verifyProjectToken } from '@/lib/security/tokens';

export const MAX_COLLECTIONS_PER_PROJECT = 20;
export const MAX_RECORDS_PER_PROJECT = 1_000;
export const MAX_RECORD_BYTES = 64 * 1024;
export const BAAS_WRITES_PER_MINUTE = 30;

export const BAAS_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Atoms-App-Token',
};

const uuidSchema = z.string().uuid();
export const collectionNameSchema = z
  .string()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/, 'Invalid collection name');

export function baasJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: BAAS_CORS_HEADERS,
  });
}

export function flattenAppRecord(row: {
  id: string;
  data: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}): Record<string, unknown> {
  return {
    ...row.data,
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function verifyBaasRequest(
  req: Request,
  projectId: string,
  collection: string
): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  if (!uuidSchema.safeParse(projectId).success) {
    return { ok: false, response: baasJson({ error: 'Invalid projectId' }, 400) };
  }
  if (!collectionNameSchema.safeParse(collection).success) {
    return {
      ok: false,
      response: baasJson(
        { error: 'Invalid collection name (allowed: a-z, A-Z, 0-9, _, -; max 64)' },
        400
      ),
    };
  }

  const token = req.headers.get('x-atoms-app-token')?.trim() ?? '';
  const { APP_TOKEN_SECRET } = getServerEnv();
  if (!verifyProjectToken(projectId, token, APP_TOKEN_SECRET)) {
    return { ok: false, response: baasJson({ error: 'Unauthorized app token' }, 401) };
  }

  const db = getDb();
  const [exists] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!exists) {
    return { ok: false, response: baasJson({ error: 'Project not found' }, 404) };
  }

  return { ok: true };
}

export async function enforceBaasWriteGuards(
  req: Request,
  projectId: string,
  collection: string,
  data: Record<string, unknown>,
  checkCreateQuotas: boolean
): Promise<NextResponse | null> {
  const ip = getClientIp(req);
  const rate = checkRateLimit(
    `baas:${ip}:${projectId}`,
    BAAS_WRITES_PER_MINUTE,
    60_000
  );
  if (!rate.allowed) {
    return baasJson(
      { error: 'Too many write requests, please try again shortly' },
      429
    );
  }

  const byteSize = Buffer.byteLength(JSON.stringify(data), 'utf8');
  if (byteSize > MAX_RECORD_BYTES) {
    return baasJson(
      { error: `Record payload exceeds ${MAX_RECORD_BYTES} bytes limit` },
      413
    );
  }

  if (!checkCreateQuotas) {
    return null;
  }

  const db = getDb();
  const [counts] = await db
    .select({
      totalRecords: sql<number>`count(*)::int`,
      collectionCount: countDistinct(appRecords.collection),
    })
    .from(appRecords)
    .where(eq(appRecords.projectId, projectId));

  if ((counts?.totalRecords ?? 0) >= MAX_RECORDS_PER_PROJECT) {
    return baasJson(
      { error: `Project record quota (${MAX_RECORDS_PER_PROJECT}) reached` },
      429
    );
  }

  const [colExists] = await db
    .select({ id: appRecords.id })
    .from(appRecords)
    .where(
      sql`${appRecords.projectId} = ${projectId} AND ${appRecords.collection} = ${collection}`
    )
    .limit(1);

  if (!colExists && (counts?.collectionCount ?? 0) >= MAX_COLLECTIONS_PER_PROJECT) {
    return baasJson(
      { error: `Project collection quota (${MAX_COLLECTIONS_PER_PROJECT}) reached` },
      429
    );
  }

  return null;
}
