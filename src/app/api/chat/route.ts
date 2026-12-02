import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import type { CoreMessage } from 'ai';
import { and, desc, eq, isNotNull, lt, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { runEngineerTurn } from '@/lib/agents/engineer';
import {
  parseMentionTarget,
  runMikePlanTurn,
  runRoleStreamTurn,
  type PlanningRole,
} from '@/lib/agents/roles';
import { getDb } from '@/lib/db';
import { messages, projects, snapshots } from '@/lib/db/schema';
import {
  collectProjectFiles,
  computeChangedFiles,
  ensureProjectSandbox,
} from '@/lib/sandbox/manager';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';
import type { ChatStreamEvent, PlanPayload } from '@/types/chat';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const chatRequestSchema = z.object({
  projectId: z.string().uuid(),
  prompt: z.string().trim().min(1).max(16_000),
  workflowMode: z.enum(['build', 'plan']).optional().default('build'),
  agentMode: z.enum(['team', 'engineer']).optional().default('team'),
  action: z
    .enum(['chat', 'plan_approve', 'plan_revise', 'resolve_error'])
    .optional()
    .default('chat'),
  targetAgent: z.enum(['mike', 'emma', 'bob', 'alex']).optional(),
  selectedElement: z
    .object({
      tagName: z.string(),
      textSnippet: z.string(),
      className: z.string(),
      domPath: z.string(),
      sourceFile: z.string().optional(),
      sourceLine: z.number().int().optional(),
    })
    .optional(),
  errorContext: z
    .object({
      message: z.string(),
      stack: z.string().optional(),
      source: z.enum(['vite-compile', 'runtime']).optional(),
    })
    .optional(),
});

function summarizeTitleFromPrompt(prompt: string): string {
  const cleaned = prompt.replace(/\s+/g, ' ').trim();
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}...` : cleaned;
}

function isPlanningRole(agent?: string): agent is PlanningRole {
  return agent === 'mike' || agent === 'emma' || agent === 'bob';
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

    const {
      projectId,
      prompt,
      workflowMode,
      agentMode,
      action,
      targetAgent,
      selectedElement,
      errorContext,
    } = parsed.data;
    const appOrigin = new URL(req.url).origin;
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
        workflowMode,
        agentMode,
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
        id: messages.id,
        role: messages.role,
        content: messages.content,
        planPayload: messages.planPayload,
      })
      .from(messages)
      .where(eq(messages.projectId, projectId))
      .orderBy(desc(messages.createdAt))
      .limit(15);

    // Exclude the newly inserted user message (first element in desc order)
    const priorRows = recentRows.slice(1).reverse();
    const history: CoreMessage[] = priorRows
      .filter((r) => (r.role === 'user' || r.role === 'assistant') && r.content)
      .map((r) => ({
        role: r.role as 'user' | 'assistant',
        content: r.content,
      }));

    // Locate latest plan message if any (for plan_revise / plan_approve)
    const planRows = await db
      .select({
        id: messages.id,
        planPayload: messages.planPayload,
      })
      .from(messages)
      .where(and(eq(messages.projectId, projectId), isNotNull(messages.planPayload)))
      .orderBy(desc(messages.createdAt))
      .limit(5);

    const latestPendingPlan = planRows.find(
      (r) => r.planPayload?.status === 'pending'
    );

    const [latestSnapshot] = await db
      .select()
      .from(snapshots)
      .where(eq(snapshots.projectId, projectId))
      .orderBy(desc(snapshots.versionNumber))
      .limit(1);

    const prevFiles = latestSnapshot?.files ?? {};
    const existingFilePaths = Object.keys(prevFiles).sort();

    const mention = parseMentionTarget(prompt);
    const effectiveTarget = targetAgent ?? mention.targetAgent;
    const effectivePrompt = mention.targetAgent ? mention.cleanedPrompt : prompt;

    const encoder = new TextEncoder();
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
          // 1) Plan Mode (create or revise plan card, do not wake sandbox)
          if (
            workflowMode === 'plan' &&
            action !== 'plan_approve' &&
            action !== 'resolve_error' &&
            !effectiveTarget
          ) {
            const mikeId = crypto.randomUUID();
            emit({ type: 'agent-start', messageId: mikeId, agent: 'mike' });

            const planRes = await runMikePlanTurn({
              messageId: mikeId,
              prompt: effectivePrompt,
              history,
              isRevision: action === 'plan_revise' || Boolean(latestPendingPlan),
              previousPlan: latestPendingPlan?.planPayload ?? planRows[0]?.planPayload,
              abortSignal: combinedSignal,
              emit,
            });

            if (latestPendingPlan?.planPayload && !planRes.aborted) {
              const revisedPayload: PlanPayload = {
                ...latestPendingPlan.planPayload,
                status: 'revised',
              };
              await db
                .update(messages)
                .set({ planPayload: revisedPayload })
                .where(eq(messages.id, latestPendingPlan.id));
            }

            const newPlanPayload: PlanPayload = {
              ...planRes.plan,
              status: 'pending',
            };

            if (planRes.text.trim() || !planRes.aborted) {
              await db.insert(messages).values({
                id: mikeId,
                projectId,
                role: 'assistant',
                agentName: 'mike',
                content: planRes.text.trim() || '已为您整理实现方案：',
                planPayload: planRes.aborted ? null : newPlanPayload,
              });
            }

            if (planRes.aborted) {
              emit({ type: 'stopped' });
            }
            return;
          }

          // 2) Targeted non-Alex specialist (@Mike, @Emma, @Bob)
          if (action !== 'resolve_error' && isPlanningRole(effectiveTarget)) {
            const roleId = crypto.randomUUID();
            emit({
              type: 'agent-start',
              messageId: roleId,
              agent: effectiveTarget,
            });

            const roleRes = await runRoleStreamTurn({
              agent: effectiveTarget,
              messageId: roleId,
              prompt: effectivePrompt,
              history,
              abortSignal: combinedSignal,
              emit,
            });

            if (roleRes.text.trim()) {
              await db.insert(messages).values({
                id: roleId,
                projectId,
                role: 'assistant',
                agentName: effectiveTarget,
                content: roleRes.text.trim(),
              });
            }

            if (roleRes.aborted) {
              emit({ type: 'stopped' });
            }
            return;
          }

          // 3) Build path (plan_approve / resolve_error / Team SOP / Engineer / @Alex)
          let approvedPlanNote = '';
          if (action === 'plan_approve' && latestPendingPlan?.planPayload) {
            const approvedPayload: PlanPayload = {
              ...latestPendingPlan.planPayload,
              status: 'approved',
            };
            await db
              .update(messages)
              .set({ planPayload: approvedPayload })
              .where(eq(messages.id, latestPendingPlan.id));
            approvedPlanNote = `\nApproved Plan:\n${JSON.stringify(approvedPayload, null, 2)}`;
          }

          // Wake/reuse sandbox in parallel with planning or first tokens
          const sandboxPromise = ensureProjectSandbox(projectId, { appOrigin });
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

          const shouldRunTeamSop =
            agentMode === 'team' &&
            action !== 'resolve_error' &&
            effectiveTarget !== 'alex';

          let architectContext = approvedPlanNote ? approvedPlanNote.trim() : '';

          if (shouldRunTeamSop) {
            const teamGoal = `${effectivePrompt}${approvedPlanNote}`;
            const sopContextParts: string[] = [];
            if (approvedPlanNote) sopContextParts.push(approvedPlanNote);

            const rolesOrder: PlanningRole[] = ['mike', 'emma', 'bob'];
            for (const role of rolesOrder) {
              if (combinedSignal.aborted) {
                emit({ type: 'stopped' });
                return;
              }
              const roleMsgId = crypto.randomUUID();
              emit({ type: 'agent-start', messageId: roleMsgId, agent: role });

              const roleRes = await runRoleStreamTurn({
                agent: role,
                messageId: roleMsgId,
                prompt: teamGoal,
                context: sopContextParts.join('\n\n') || undefined,
                history,
                abortSignal: combinedSignal,
                emit,
              });

              const trimmedRoleText = roleRes.text.trim();
              if (trimmedRoleText) {
                await db.insert(messages).values({
                  id: roleMsgId,
                  projectId,
                  role: 'assistant',
                  agentName: role,
                  content: trimmedRoleText,
                });
                sopContextParts.push(`[${role.toUpperCase()}]:\n${trimmedRoleText}`);
              }

              if (roleRes.aborted) {
                emit({ type: 'stopped' });
                return;
              }
            }

            architectContext = sopContextParts.join('\n\n');
          }

          // Run Alex Engineer coding turn
          const alexMessageId = crypto.randomUUID();
          emit({ type: 'agent-start', messageId: alexMessageId, agent: 'alex' });

          const engineerPrompt =
            action === 'resolve_error'
              ? `Please diagnose and fix the captured error:\n${effectivePrompt}`
              : `${effectivePrompt}${approvedPlanNote}`;

          const turnResult = await runEngineerTurn({
            messageId: alexMessageId,
            prompt: engineerPrompt,
            history,
            existingFilePaths,
            architectContext: architectContext || undefined,
            selectedElement,
            errorContext,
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
            const summary = summarizeTitleFromPrompt(effectivePrompt);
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
                id: alexMessageId,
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
              id: alexMessageId,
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
