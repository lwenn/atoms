import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createRunSseResponse } from '@/lib/agents/run-registry';
import { getDb } from '@/lib/db';
import { projects } from '@/lib/db/schema';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const uuidSchema = z.string().uuid();

export async function GET(req: Request) {
  try {
    const clientId = await getRequestClientId(req);
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId') ?? '';
    if (!uuidSchema.safeParse(projectId).success) {
      return NextResponse.json({ error: 'Invalid projectId' }, { status: 400 });
    }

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

    const sseResponse = createRunSseResponse(projectId, req.signal);
    if (!sseResponse) {
      return new Response(null, { status: 204 });
    }
    return sseResponse;
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[GET /api/chat/stream]', err);
    return NextResponse.json(
      { error: 'Failed to attach to stream' },
      { status: 500 }
    );
  }
}
