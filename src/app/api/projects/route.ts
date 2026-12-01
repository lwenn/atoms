import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/lib/db';
import { projects } from '@/lib/db/schema';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';

export const dynamic = 'force-dynamic';

const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  workflowMode: z.enum(['build', 'plan']).optional().default('build'),
  agentMode: z.enum(['team', 'engineer']).optional().default('engineer'),
});

export async function GET(req: Request) {
  try {
    const clientId = await getRequestClientId(req);
    const db = getDb();

    const rows = await db
      .select({
        id: projects.id,
        title: projects.title,
        description: projects.description,
        workflowMode: projects.workflowMode,
        agentMode: projects.agentMode,
        themeConfig: projects.themeConfig,
        sandboxStatus: projects.sandboxStatus,
        generationStatus: projects.generationStatus,
        currentVersion: projects.currentVersion,
        isPublished: projects.isPublished,
        createdAt: projects.createdAt,
        updatedAt: projects.updatedAt,
      })
      .from(projects)
      .where(eq(projects.clientId, clientId))
      .orderBy(desc(projects.updatedAt));

    return NextResponse.json({ projects: rows });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[GET /api/projects]', err);
    return NextResponse.json(
      { error: 'Failed to load projects' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const clientId = await getRequestClientId(req);
    const body = await req.json().catch(() => ({}));
    const parsed = createProjectSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid project payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const db = getDb();
    const [created] = await db
      .insert(projects)
      .values({
        clientId,
        title: parsed.data.title || 'Untitled Project',
        description: parsed.data.description || '',
        workflowMode: parsed.data.workflowMode,
        agentMode: parsed.data.agentMode,
      })
      .returning();

    return NextResponse.json({ project: created }, { status: 201 });
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[POST /api/projects]', err);
    return NextResponse.json(
      { error: 'Failed to create project' },
      { status: 500 }
    );
  }
}
