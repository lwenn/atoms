import { desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { messages, projects, snapshots } from '@/lib/db/schema';
import { Sandbox } from '@vercel/sandbox';
import {
  computeChangedFiles,
  resolveSandboxAuth,
} from '@/lib/sandbox/manager';
import { BASE_TEMPLATE_FILES } from '@/lib/sandbox/template-files';
import { applyWriteGuard } from '@/lib/sandbox/write-guard';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const uuidSchema = z.string().uuid();

const putFilesSchema = z.object({
  files: z
    .array(
      z.object({
        path: z.string().min(1),
        content: z.string(),
      })
    )
    .min(1),
  summary: z.string().trim().max(300).optional(),
});

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!uuidSchema.safeParse(id).success) {
      return NextResponse.json({ error: 'Invalid project id' }, { status: 400 });
    }

    const clientId = await getRequestClientId(req);
    const body = await req.json().catch(() => null);
    const parsed = putFilesSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid files payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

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

    const guarded = applyWriteGuard(parsed.data.files);
    if (guarded.files.length === 0) {
      return NextResponse.json(
        { error: 'All provided paths were blocked by write guard', blocked: guarded.blocked },
        { status: 400 }
      );
    }

    const [latestSnap] = await db
      .select()
      .from(snapshots)
      .where(eq(snapshots.projectId, id))
      .orderBy(desc(snapshots.versionNumber))
      .limit(1);

    const prevFiles = latestSnap?.files ?? { ...BASE_TEMPLATE_FILES };
    const nextFiles: Record<string, string> = { ...prevFiles };
    for (const file of guarded.files) {
      nextFiles[file.path] = file.content;
    }

    // Sync to active sandbox if currently running (triggers Vite HMR)
    let syncedToSandbox = false;
    if (project.activeSandboxId) {
      try {
        const sbx = await Sandbox.get({
          sandboxId: project.activeSandboxId,
          ...resolveSandboxAuth(),
        });
        if (sbx.status === 'running') {
          await sbx.writeFiles(
            guarded.files.map((f) => ({ path: f.path, content: f.content }))
          );
          syncedToSandbox = true;
        }
      } catch {
        // Sandbox may have expired; snapshot still persists safely
      }
    }

    const changedFiles = computeChangedFiles(prevFiles, nextFiles);
    const nextVersion = project.currentVersion + 1;
    const summary =
      parsed.data.summary ||
      `手动保存 ${guarded.files.map((f) => f.path).slice(0, 2).join(', ')}`;

    await db.transaction(async (tx) => {
      await tx.insert(snapshots).values({
        projectId: id,
        versionNumber: nextVersion,
        summary,
        changedFiles,
        files: nextFiles,
      });

      await tx
        .update(projects)
        .set({
          currentVersion: nextVersion,
          updatedAt: new Date(),
        })
        .where(eq(projects.id, id));

      await tx.insert(messages).values({
        projectId: id,
        role: 'system',
        agentName: null,
        content: summary,
        relatedVersion: nextVersion,
      });
    });

    return NextResponse.json({
      versionNumber: nextVersion,
      changedFiles,
      files: nextFiles,
      patched: guarded.patched,
      blocked: guarded.blocked,
      syncedToSandbox,
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[PUT /api/projects/[id]/files]', err);
    return NextResponse.json(
      { error: 'Failed to save files' },
      { status: 500 }
    );
  }
}
