import { NextResponse } from 'next/server';
import { asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { messages, projects, snapshots } from '@/lib/db/schema';
import { deletePublishedBlobsBestEffort } from '@/lib/publish/blob-publisher';
import { stopSandboxBestEffort } from '@/lib/sandbox/manager';
import { BASE_TEMPLATE_FILES } from '@/lib/sandbox/template-files';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const dynamic = 'force-dynamic';

const uuidSchema = z.string().uuid();

const patchProjectSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
});

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid project id' }, { status: 400 });
    }

    const clientId = await getRequestClientId(req);
    const db = getDb();

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, id))
      .limit(1);

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    if (project.clientId !== clientId && !project.isPublished) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const projectMessages = await db
      .select()
      .from(messages)
      .where(eq(messages.projectId, id))
      .orderBy(asc(messages.createdAt));

    const [latestSnap] = await db
      .select({
        id: snapshots.id,
        versionNumber: snapshots.versionNumber,
        summary: snapshots.summary,
        changedFiles: snapshots.changedFiles,
        files: snapshots.files,
        createdAt: snapshots.createdAt,
      })
      .from(snapshots)
      .where(eq(snapshots.projectId, id))
      .orderBy(desc(snapshots.versionNumber))
      .limit(1);

    return NextResponse.json({
      project,
      messages: projectMessages,
      files: latestSnap?.files ?? BASE_TEMPLATE_FILES,
      changedFiles: latestSnap?.changedFiles ?? [],
      latestSnapshot: latestSnap
        ? {
            id: latestSnap.id,
            versionNumber: latestSnap.versionNumber,
            summary: latestSnap.summary,
            changedFiles: latestSnap.changedFiles,
            fileCount: Object.keys(latestSnap.files ?? {}).length,
            createdAt: latestSnap.createdAt,
          }
        : null,
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[GET /api/projects/[id]]', err);
    return NextResponse.json(
      { error: 'Failed to load project' },
      { status: 500 }
    );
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

    const clientId = await getRequestClientId(req);
    const body = await req.json().catch(() => ({}));
    const parsed = patchProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid update payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const db = getDb();
    const [existing] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, id))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }
    if (existing.clientId !== clientId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [updated] = await db
      .update(projects)
      .set({
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.description !== undefined
          ? { description: parsed.data.description }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(projects.id, id))
      .returning();

    return NextResponse.json({ project: updated });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[PATCH /api/projects/[id]]', err);
    return NextResponse.json(
      { error: 'Failed to update project' },
      { status: 500 }
    );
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

    const clientId = await getRequestClientId(req);
    const db = getDb();
    const [existing] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, id))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }
    if (existing.clientId !== clientId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await db.delete(projects).where(eq(projects.id, id));
    await Promise.all([
      stopSandboxBestEffort(existing.activeSandboxId),
      deletePublishedBlobsBestEffort(id),
    ]);

    return NextResponse.json({ deleted: true, id });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[DELETE /api/projects/[id]]', err);
    return NextResponse.json(
      { error: 'Failed to delete project' },
      { status: 500 }
    );
  }
}
