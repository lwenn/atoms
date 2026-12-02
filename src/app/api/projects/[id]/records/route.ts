import { and, asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { appRecords, projects } from '@/lib/db/schema';
import {
  collectionNameSchema,
  flattenAppRecord,
} from '@/lib/security/baas-auth';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const uuidSchema = z.string().uuid();

const createRecordSchema = z.object({
  collection: collectionNameSchema,
  data: z.record(z.unknown()),
});

const patchRecordSchema = z.object({
  recordId: z.string().uuid(),
  data: z.record(z.unknown()),
});

async function requireOwnedProject(projectId: string, req: Request) {
  const clientId = await getRequestClientId(req);
  const db = getDb();
  const [project] = await db
    .select({ id: projects.id, clientId: projects.clientId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  if (!project) return { error: NextResponse.json({ error: 'Project not found' }, { status: 404 }) };
  if (project.clientId !== clientId) {
    return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return { db };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid project id' }, { status: 400 });
    }

    const owned = await requireOwnedProject(id, req);
    if ('error' in owned) return owned.error;

    const url = new URL(req.url);
    const filterCollection = url.searchParams.get('collection')?.trim();

    const rows = await owned.db
      .select()
      .from(appRecords)
      .where(
        filterCollection
          ? and(
              eq(appRecords.projectId, id),
              eq(appRecords.collection, filterCollection)
            )
          : eq(appRecords.projectId, id)
      )
      .orderBy(asc(appRecords.createdAt));

    const collectionsMap: Record<string, Array<Record<string, unknown>>> = {};
    for (const row of rows) {
      if (!collectionsMap[row.collection]) {
        collectionsMap[row.collection] = [];
      }
      collectionsMap[row.collection].push(flattenAppRecord(row));
    }

    return NextResponse.json({
      collections: Object.keys(collectionsMap).sort(),
      recordsByCollection: collectionsMap,
      totalCount: rows.length,
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[GET /api/projects/[id]/records]', err);
    return NextResponse.json({ error: 'Failed to load records' }, { status: 500 });
  }
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid project id' }, { status: 400 });
    }

    const owned = await requireOwnedProject(id, req);
    if ('error' in owned) return owned.error;

    const body = await req.json().catch(() => null);
    const parsed = createRecordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid record payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const [created] = await owned.db
      .insert(appRecords)
      .values({
        projectId: id,
        collection: parsed.data.collection,
        data: parsed.data.data,
      })
      .returning();

    return NextResponse.json(
      { collection: created.collection, record: flattenAppRecord(created) },
      { status: 201 }
    );
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[POST /api/projects/[id]/records]', err);
    return NextResponse.json({ error: 'Failed to create record' }, { status: 500 });
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid project id' }, { status: 400 });
    }

    const owned = await requireOwnedProject(id, req);
    if ('error' in owned) return owned.error;

    const body = await req.json().catch(() => null);
    const parsed = patchRecordSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid patch payload' }, { status: 400 });
    }

    const [existing] = await owned.db
      .select()
      .from(appRecords)
      .where(
        and(eq(appRecords.id, parsed.data.recordId), eq(appRecords.projectId, id))
      )
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: 'Record not found' }, { status: 404 });
    }

    const [updated] = await owned.db
      .update(appRecords)
      .set({
        data: { ...existing.data, ...parsed.data.data },
        updatedAt: new Date(),
      })
      .where(
        and(eq(appRecords.id, parsed.data.recordId), eq(appRecords.projectId, id))
      )
      .returning();

    return NextResponse.json({ record: flattenAppRecord(updated) });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[PATCH /api/projects/[id]/records]', err);
    return NextResponse.json({ error: 'Failed to update record' }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid project id' }, { status: 400 });
    }

    const owned = await requireOwnedProject(id, req);
    if ('error' in owned) return owned.error;

    const url = new URL(req.url);
    const recordId = url.searchParams.get('recordId')?.trim();
    const collection = url.searchParams.get('collection')?.trim();

    if (recordId) {
      if (!uuidSchema.safeParse(recordId).success) {
        return NextResponse.json({ error: 'Invalid recordId' }, { status: 400 });
      }
      await owned.db
        .delete(appRecords)
        .where(and(eq(appRecords.id, recordId), eq(appRecords.projectId, id)));
      return NextResponse.json({ deleted: true, recordId });
    }

    if (collection) {
      await owned.db
        .delete(appRecords)
        .where(and(eq(appRecords.projectId, id), eq(appRecords.collection, collection)));
      return NextResponse.json({ deleted: true, collection });
    }

    return NextResponse.json(
      { error: 'Specify recordId or collection to delete' },
      { status: 400 }
    );
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[DELETE /api/projects/[id]/records]', err);
    return NextResponse.json({ error: 'Failed to delete record' }, { status: 500 });
  }
}
