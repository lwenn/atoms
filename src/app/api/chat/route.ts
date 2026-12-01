import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import type { CoreMessage } from 'ai';
import { and, desc, eq, lt, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { runEngineerTurn } from '@/lib/agents/engineer';
import { getDb } from '@/lib/db';
import { messages, projects, snapshots } from '@/lib/db/schema';
import {
  collectProjectFiles,
  computeChangedFiles,
  ensureProjectSandbox,
} from '@/lib/sandbox/manager';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';
import type { ChatStreamEvent } from '@/types/chat';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const chatRequestSchema = z.object({
  projectId: z.string().uuid(),
  prompt: z.string().trim().min(1).max(16_000),
  workflowMode: z.enum(['build', 'plan']).optional().default('build'),
  agentMode: z.enum(['team', 'engineer']).optional().default('engineer'),
});

function summarizeTitleFromPrompt(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}...` : cleaned;
}

export async function POST(req: Request) {
  let lockedProjectId: string | null = null;

  try {
    const clientId = await getRequestClientId(req);
    const body = await req.json().catch(() => ({}));
    const parsed = chatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid chat payload', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { projectId, prompt } = parsed.data;
    const db = getDb();

    const [project] = await db
      .select()
      .from(projects)
      .where(eq(projects.id, projectId))
      .limit(1);

    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }
    if (project.clientId !== clientId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Acquire atomic generation lock (stale after 5 minutes)
    const staleBefore = new Date(Date.now() - 300_000);
    const [locked] = await db
      .update(projects)
      .set({
        generationStatus: 'running',
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(projects.id, projectId),
          or(
            ne(projects.generationStatus, 'running'),
            lt(projects.updatedAt, staleBefore)
          )
        )
      )
      .returning();

    if (!locked) {
      return NextResponse.json(
        { error: 'Generation already in progress for this project' },
        { status: 409 }
      );
    }
    lockedProjectId = projectId;

    // Persist user message immediately
    await db.insert(messages).values({
      projectId,
      role: 'user',
      agentName: null,
      content: prompt,
    });

    // Load recent conversation history & latest snapshot for context
    const recentRows = await db
      .select({
        role: messages.role,
        content: messages.content,
      })
      .from(messages)
      .where(eq(messages.projectId, projectId))
      .orderBy(desc(messages.createdAt))
      .limit(11);

    // Exclude the newly inserted user message (first element in desc order)
    const history: CoreMessage[] = recentRows
      .slice(1)
      .reverse()
      .filter((r) => (r.role === 'user' || r.role === 'assistant') && r.content)
      .map((r) => ({
        role: r.role as 'user' | 'assistant',
        content: r.content,
      }));

    const [latestSnapshot] = await db
      .select()
      .from(snapshots)
      .where(eq(snapshots.projectId, projectId))
      .orderBy(desc(snapshots.versionNumber))
      .limit(1);

    const prevFiles = latestSnapshot?.files ?? {};
    const existingFilePaths = Object.keys(prevFiles).sort();

    const encoder = new TextEncoder();
    const assistantMessageId = crypto.randomUUID();
    const combinedSignal = AbortSignal.any([
      req.signal,
      AbortSignal.timeout(260_000),
    ]);

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let closed = false;
        let sandboxEmitted = false;

        const safeEnqueue = (chunk: string) => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(chunk));
          } catch {
            closed = true;
          }
        };

        const emit = (event: ChatStreamEvent) => {
          safeEnqueue(`data: ${JSON.stringify(event)}\n\n`);
        };

        const heartbeatTimer = setInterval(() => {
          safeEnqueue(': heartbeat\n\n');
        }, 15_000);

        try {
          // Emit immediate agent-start (< 200ms)
          emit({
            type: 'agent-start',
            messageId: assistantMessageId,
            agent: 'alex',
          });

          // Start sandbox preparation in parallel with LLM planning/first tokens
          const sandboxPromise = ensureProjectSandbox(projectId);
          sandboxPromise
            .then(({ sandboxId, previewUrl }) => {
              if (!sandboxEmitted) {
                sandboxEmitted = true;
                emit({ type: 'sandbox-ready', sandboxId, previewUrl });
              }
            })
            .catch(() => {
              // Handled when awaited by engineer tools or completion path
            });

          const turnResult = await runEngineerTurn({
            messageId: assistantMessageId,
            prompt,
            history,
            existingFilePaths,
            sandboxPromise,
            abortSignal: combinedSignal,
            emit,
          });

          let savedVersionNumber: number | undefined;
          const finalText =
            turnResult.text.trim() ||
            (turnResult.hasWrittenFiles
              ? turnResult.aborted
                ? '已停止生成，并保存当前已完成的代码进度。'
                : '已完成代码编写并在沙箱验证通过。'
              : turnResult.aborted
                ? '已停止本次生成。'
                : '');

          if (turnResult.hasWrittenFiles) {
            const { sandbox, sandboxId, previewUrl } = await sandboxPromise;
            if (!sandboxEmitted) {
              sandboxEmitted = true;
              emit({ type: 'sandbox-ready', sandboxId, previewUrl });
            }

            const nextFiles = await collectProjectFiles(sandbox);
            const changedFiles = computeChangedFiles(prevFiles, nextFiles);
            const summary = summarizeTitleFromPrompt(prompt);
            const nextVersion = project.currentVersion + 1;

            await db.transaction(async (tx) => {
              await tx.insert(snapshots).values({
                projectId,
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
                  ...(project.title === 'Untitled Project'
                    ? { title: summary }
                    : {}),
                })
                .where(eq(projects.id, projectId));

              await tx.insert(messages).values({
                id: assistantMessageId,
                projectId,
                role: 'assistant',
                agentName: 'alex',
                content: finalText,
                toolSteps: turnResult.toolSteps,
                relatedVersion: nextVersion,
              });
            });

            savedVersionNumber = nextVersion;

            if (!turnResult.aborted) {
              emit({
                type: 'version-created',
                versionNumber: nextVersion,
                summary,
                changedFilesCount: changedFiles.length,
              });
            }
          } else if (finalText || turnResult.toolSteps.length > 0) {
            await db.insert(messages).values({
              id: assistantMessageId,
              projectId,
              role: 'assistant',
              agentName: 'alex',
              content: finalText,
              toolSteps:
                turnResult.toolSteps.length > 0 ? turnResult.toolSteps : null,
              relatedVersion: null,
            });
          }

          if (turnResult.aborted) {
            emit({
              type: 'stopped',
              ...(savedVersionNumber !== undefined
                ? { savedPartialVersion: savedVersionNumber }
                : {}),
            });
          }
        } catch (err) {
          console.error('[POST /api/chat stream]', err);
          emit({
            type: 'error',
            code: 'CHAT_STREAM_ERROR',
            message:
              err instanceof Error ? err.message : 'Unexpected generation error',
          });
        } finally {
          clearInterval(heartbeatTimer);
          await db
            .update(projects)
            .set({
              generationStatus: 'idle',
              updatedAt: new Date(),
            })
            .where(eq(projects.id, projectId))
            .catch(() => undefined);

          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore
            }
          }
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      },
    });
  } catch (err) {
    if (lockedProjectId) {
      await getDb()
        .update(projects)
        .set({ generationStatus: 'idle', updatedAt: new Date() })
        .where(eq(projects.id, lockedProjectId))
        .catch(() => undefined);
    }

    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: err.message }, { status: 401 });
    }
    console.error('[POST /api/chat]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to start chat' },
      { status: 500 }
    );
  }
}
