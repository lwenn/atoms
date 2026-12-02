import { and, eq } from 'drizzle-orm';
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

const uuidSchema = z.string().uuid();
const patchBodySchema = z.object({
  data: z.record(z.unknown()),
});

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: BAAS_CORS_HEADERS,
  });
}

export async function PATCH(
  req: Request,
  context: {
    params: Promise<{ projectId: string; collection: string; recordId: string }>;
  }
) {
  try {
    const { projectId, collection, recordId } = await context.params;
    if (!uuidSchema.safeParse(recordId).success) {
      return baasJson({ error: 'Invalid recordId' }, 400);
    }

    const auth = await verifyBaasRequest(req, projectId, collection);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json().catch(() => null);
    const parsed = patchBodySchema.safeParse(rawBody);
    const patchData = parsed.success
      ? parsed.data.data
      : rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
        ? (rawBody as Record<string, unknown>)
        : null;

    if (!patchData) {
      return baasJson({ error: 'Invalid patch object' }, 400);
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(appRecords)
      .where(
        and(
          eq(appRecords.id, recordId),
          eq(appRecords.projectId, projectId),
          eq(appRecords.collection, collection)
        )
      )
      .limit(1);

    if (!existing) {
      return baasJson({ error: 'Record not found' }, 404);
    }

    const merged = { ...existing.data, ...patchData };
    const guardRes = await enforceBaasWriteGuards(
      req,
      projectId,
      collection,
      merged,
      false
    );
    if (guardRes) return guardRes;

    const [updated] = await db
      .update(appRecords)
      .set({
        data: merged,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(appRecords.id, recordId),
          eq(appRecords.projectId, projectId),
          eq(appRecords.collection, collection)
        )
      )
      .returning();

    return baasJson({ record: flattenAppRecord(updated) });
  } catch (err) {
    console.error('[PATCH /api/baas/[projectId]/[collection]/[recordId]]', err);
    return baasJson({ error: 'Failed to update record' }, 500);
  }
}

export async function DELETE(
  req: Request,
  context: {
    params: Promise<{ projectId: string; collection: string; recordId: string }>;
  }
) {
  try {
    const { projectId, collection, recordId } = await context.params;
    if (!uuidSchema.safeParse(recordId).success) {
      return baasJson({ error: 'Invalid recordId' }, 400);
    }

    const auth = await verifyBaasRequest(req, projectId, collection);
    if (!auth.ok) return auth.response;

    const db = getDb();
    const deleted = await db
      .delete(appRecords)
      .where(
        and(
          eq(appRecords.id, recordId),
          eq(appRecords.projectId, projectId),
          eq(appRecords.collection, collection)
        )
      )
      .returning({ id: appRecords.id });

    if (deleted.length === 0) {
      return baasJson({ error: 'Record not found' }, 404);
    }

    return baasJson({ deleted: true, id: recordId });
  } catch (err) {
    console.error('[DELETE /api/baas/[projectId]/[collection]/[recordId]]', err);
    return baasJson({ error: 'Failed to delete record' }, 500);
  }
}
