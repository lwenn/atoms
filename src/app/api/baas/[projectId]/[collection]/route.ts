import { and, asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { appRecords } from '@/lib/db/schema';
import {
  BAAS_CORS_HEADERS,
  baasJson,
  enforceBaasWriteGuards,
  flattenAppRecord,
  verifyBaasRequest,
} from '@/lib/security/baas-auth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const recordBodySchema = z.object({
  data: z.record(z.unknown()),
});

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: BAAS_CORS_HEADERS,
  });
}

export async function GET(
  req: Request,
  context: { params: Promise<{ projectId: string; collection: string }> }
) {
  try {
    const { projectId, collection } = await context.params;
    const auth = await verifyBaasRequest(req, projectId, collection);
    if (!auth.ok) return auth.response;

    const db = getDb();
    const rows = await db
      .select()
      .from(appRecords)
      .where(
        and(
          eq(appRecords.projectId, projectId),
          eq(appRecords.collection, collection)
        )
      )
      .orderBy(asc(appRecords.createdAt));

    return baasJson({ records: rows.map(flattenAppRecord) });
  } catch (err) {
    console.error('[GET /api/baas/[projectId]/[collection]]', err);
    return baasJson({ error: 'Failed to list collection records' }, 500);
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ projectId: string; collection: string }> }
) {
  try {
    const { projectId, collection } = await context.params;
    const auth = await verifyBaasRequest(req, projectId, collection);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json().catch(() => null);
    const parsed = recordBodySchema.safeParse(rawBody);
    const dataPayload = parsed.success
      ? parsed.data.data
      : rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
        ? (rawBody as Record<string, unknown>)
        : null;

    if (!dataPayload) {
      return baasJson({ error: 'Invalid record JSON object' }, 400);
    }

    const guardRes = await enforceBaasWriteGuards(
      req,
      projectId,
      collection,
      dataPayload,
      true
    );
    if (guardRes) return guardRes;

    const db = getDb();
    const [created] = await db
      .insert(appRecords)
      .values({
        projectId,
        collection,
        data: dataPayload,
      })
      .returning();

    return baasJson({ record: flattenAppRecord(created) }, 201);
  } catch (err) {
    console.error('[POST /api/baas/[projectId]/[collection]]', err);
    return baasJson({ error: 'Failed to create record' }, 500);
  }
}
