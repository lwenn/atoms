import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { abortActiveRun } from '@/lib/agents/run-registry';
import { getDb } from '@/lib/db';
import { projects } from '@/lib/db/schema';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const stopSchema = z.object({
  projectId: z.string().uuid(),
});

export async function POST(req: Request) {
  try {
    const clientId = await getRequestClientId(req);
    const body = await req.json().catch(() => ({}));
    const parsed = stopSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid projectId' },
        { status: 400 }
      );
    }

    const { projectId } = parsed.data;
    const db = getDb();
    const [project] = await db
      .select({ id: projects.id, clientId: projects.clientId })
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }
    if (project.clientId !== clientId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const aborted = abortActiveRun(projectId);
    if (!aborted) {
      await db
        .update(projects)
        .set({ generationStatus: 'idle', updatedAt: new Date() })
        .where(eq(projects.id, projectId));
    }

    return NextResponse.json({ ok: true, aborted });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[POST /api/chat/stop]', err);
    return NextResponse.json(
      { error: 'Failed to stop generation' },
      { status: 500 }
    );
  }
}
