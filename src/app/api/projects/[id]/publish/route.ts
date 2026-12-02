import { desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { hasRunnableAppFiles } from '@/lib/agents/mentions';
import { getDb } from '@/lib/db';
import { projects, snapshots } from '@/lib/db/schema';
import {
  BlobNotConfiguredError,
  deletePublishedBlobsBestEffort,
  publishProjectToBlob,
} from '@/lib/publish/blob-publisher';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const maxDuration = 180;
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const uuidSchema = z.string().uuid();

export async function POST(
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
    if (project.clientId !== clientId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const [latestSnap] = await db
      .select({ files: snapshots.files })
      .from(snapshots)
      .where(eq(snapshots.projectId, id))
      .orderBy(desc(snapshots.versionNumber))
      .limit(1);

    if (!hasRunnableAppFiles(latestSnap?.files ?? {})) {
      return NextResponse.json(
        { error: '当前项目尚未生成可运行的应用代码，无法发布' },
        { status: 400 }
      );
    }

    const appOrigin = new URL(req.url).origin;
    const versionToPublish = Math.max(1, project.currentVersion);

    const { publishedUrl, fileCount, totalBytes } = await publishProjectToBlob({
      projectId: id,
      versionNumber: versionToPublish,
      appOrigin,
    });

    const publishedAt = new Date();
    const [updated] = await db
      .update(projects)
      .set({
        isPublished: true,
        publishedUrl,
        publishedVersion: versionToPublish,
        publishedAt,
        updatedAt: publishedAt,
      })
      .where(eq(projects.id, id))
      .returning();

    return NextResponse.json({
      project: updated,
      publishedUrl,
      publishedVersion: versionToPublish,
      fileCount,
      totalBytes,
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    if (err instanceof BlobNotConfiguredError) {
      return NextResponse.json({ error: err.message, code: 'BLOB_NOT_CONFIGURED' }, { status: 503 });
    }
    console.error('[POST /api/projects/[id]/publish]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to publish project' },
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
    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, id))
      .limit(1);

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }
    if (project.clientId !== clientId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await deletePublishedBlobsBestEffort(id);

    const [updated] = await db
      .update(projects)
      .set({
        isPublished: false,
        publishedUrl: null,
        publishedVersion: null,
        publishedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, id))
      .returning();

    return NextResponse.json({ unpublished: true, project: updated });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[DELETE /api/projects/[id]/publish]', err);
    return NextResponse.json(
      { error: 'Failed to unpublish project' },
      { status: 500 }
    );
  }
}
