import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { projects } from '@/lib/db/schema';
import { readSandboxTerminalLogs } from '@/lib/sandbox/manager';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const uuidSchema = z.string().uuid();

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
      .select({
        id: projects.id,
        clientId: projects.clientId,
        activeSandboxId: projects.activeSandboxId,
      })
      .from(projects)
      .where(eq(projects.id, id))
      .limit(1);

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }
    if (project.clientId !== clientId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const url = new URL(req.url);
    const rawCursor = Number(url.searchParams.get('cursor') ?? '0');
    const cursor = Number.isFinite(rawCursor) && rawCursor >= 0 ? rawCursor : 0;

    if (!project.activeSandboxId) {
      return NextResponse.json({
        content: '',
        nextCursor: 0,
        running: false,
      });
    }

    const logs = await readSandboxTerminalLogs(project.activeSandboxId, cursor);
    return NextResponse.json(logs);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[GET /api/projects/[id]/sandbox/logs]', err);
    return NextResponse.json(
      { error: 'Failed to read terminal logs' },
      { status: 500 }
    );
  }
}
