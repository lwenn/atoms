import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { projects } from '@/lib/db/schema';
import { ensureProjectSandbox } from '@/lib/sandbox/manager';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const maxDuration = 120;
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

    const appOrigin = new URL(req.url).origin;
    const { sandboxId, previewUrl } = await ensureProjectSandbox(id, { appOrigin });
    return NextResponse.json({
      sandboxId,
      previewUrl,
      status: 'ready',
    });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[POST /api/projects/[id]/sandbox/wake]', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : 'Failed to wake project sandbox',
      },
      { status: 500 }
    );
  }
}
