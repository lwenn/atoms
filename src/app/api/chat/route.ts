import crypto from 'node:crypto';
import { after, NextResponse } from 'next/server';
import { Sandbox } from '@vercel/sandbox';
import type { CoreMessage } from 'ai';
import { and, desc, eq, isNotNull, lt, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { runEngineerTurn } from '@/lib/agents/engineer';
import {
  buildBoundedHistory,
  createInitialMachineState,
  formatHandoffMessage,
  getAllowedHandoffTargets,
  getNextCodeModeAgent,
  hasRunnableAppFiles,
  parseMentionTarget,
  ROLE_LABELS,
  sanitizeDocPath,
  validateHandoffTransition,
  type HandoffRequest,
} from '@/lib/agents/mentions';
import { runAgentRoleTurn, runMikePlanTurn } from '@/lib/agents/roles';
import {
  completeActiveRun,
  createActiveRun,
  createRunSseResponse,
  pushRunEvent,
  SSE_RESPONSE_HEADERS,
} from '@/lib/agents/run-registry';
import {
  triageUserRequest,
  type TriageHistoryItem,
} from '@/lib/agents/router';
import { getDb } from '@/lib/db';
import { messages, projects, snapshots } from '@/lib/db/schema';
import {
  collectProjectFiles,
  computeChangedFiles,
  ensureProjectSandbox,
  resolveSandboxAuth,
} from '@/lib/sandbox/manager';
import { getRequestClientId, UnauthorizedError } from '@/lib/security/session';
import type { AgentName, ChatStreamEvent, PlanPayload } from '@/types/chat';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const chatRequestSchema = z.object({
  projectId: z.string().uuid(),
  prompt: z.string().trim().min(1).max(16_000),
  workflowMode: z.enum(['build', 'plan']).optional(),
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

function collectDocsContext(
  files: Record<string, string>,
  maxChars = 12_000
): string {
  const docPaths = Object.keys(files)
    .filter((p) => p.startsWith('docs/') && p.toLowerCase().endsWith('.md'))
    .sort();
  if (docPaths.length === 0) return '';

  let out = '';
  for (const docPath of docPaths) {
    const block = `\n--- ${docPath} ---\n${files[docPath]}\n`;
    if (out.length + block.length > maxChars) {
      out += block.slice(0, Math.max(0, maxChars - out.length));
      break;
    }
    out += block;
  }
  return out.trim();
}

function stripOuterMarkdownFence(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i);
  return match ? match[1].trim() : trimmed;
}

export async function POST(req: Request) {
  let lockedProjectId: string | null = null;
  let detachedRunStarted = false;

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
        ...(workflowMode ? { workflowMode } : {}),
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
        agentName: messages.agentName,
        content: messages.content,
        planPayload: messages.planPayload,
      })
      .from(messages)
      .where(eq(messages.projectId, projectId))
      .orderBy(desc(messages.createdAt))
      .limit(15);

    const priorRows = recentRows.slice(1).reverse();
    const conversationRows = priorRows.filter(
      (r) => (r.role === 'user' || r.role === 'assistant') && r.content
    );

    const history: CoreMessage[] = buildBoundedHistory(
      conversationRows.map((r) => ({
        role: r.role as 'user' | 'assistant',
        content: r.content,
      }))
    );

    const triageHistory: TriageHistoryItem[] = conversationRows.map((r) => ({
      role: r.role as 'user' | 'assistant',
      agentName: (r.agentName as AgentName | null) ?? null,
      content: r.content,
    }));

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
    const hasAppCode = hasRunnableAppFiles(prevFiles);

    const mention = parseMentionTarget(prompt);
    const explicitTarget = targetAgent ?? mention.targetAgent;
    const effectivePrompt = mention.targetAgent ? mention.cleanedPrompt : prompt;

    const run = createActiveRun(projectId);
    const combinedSignal = AbortSignal.any([
      run.abortController.signal,
      AbortSignal.timeout(260_000),
    ]);

    let sandboxEmitted = false;
    let sandboxPromiseMemo: ReturnType<typeof ensureProjectSandbox> | null = null;

    const emit = (event: ChatStreamEvent) => {
      pushRunEvent(projectId, event);
    };

    const runPromise = (async () => {
      let currentFiles: Record<string, string> = { ...prevFiles };
      let currentVersion = project.currentVersion;
      let currentTitle = project.title;
      const docsWrittenThisTurn: Record<string, string> = {};

      const getCurrentFilePaths = () => Object.keys(currentFiles).sort();
      const getCurrentDocPaths = () =>
        getCurrentFilePaths().filter(
          (p) => p.startsWith('docs/') && p.toLowerCase().endsWith('.md')
        );

      const getOrStartSandbox = () => {
        if (sandboxPromiseMemo) return sandboxPromiseMemo;
        emit({ type: 'sandbox-waking' });
        sandboxPromiseMemo = ensureProjectSandbox(projectId, { appOrigin });
        sandboxPromiseMemo
          .then(({ sandboxId, previewUrl }) => {
            if (!sandboxEmitted) {
              sandboxEmitted = true;
              emit({ type: 'sandbox-ready', sandboxId, previewUrl });
            }
          })
          .catch(() => {
            // Handled when awaited by engineer tools or completion path
          });
        return sandboxPromiseMemo;
      };

      const emitAndSaveHandoff = async (
        from: AgentName,
        to: AgentName,
        reason?: string
      ) => {
        emit({ type: 'handoff', from, to, reason });
        await db.insert(messages).values({
          projectId,
          role: 'system',
          agentName: null,
          content: formatHandoffMessage(from, to, reason),
        });
      };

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

      const initialDocsContext = collectDocsContext(currentFiles);
      const contextParts: string[] = [];
      if (initialDocsContext) {
        contextParts.push(`Project Docs:\n${initialDocsContext}`);
      }
      if (approvedPlanNote) {
        contextParts.push(approvedPlanNote.trim());
      }

      const persistDocument = async (doc: {
        path: string;
        title: string;
        content: string;
      }): Promise<{ path: string; versionNumber: number }> => {
        const safePath = sanitizeDocPath(doc.path, 'document.md');
        const cleanContent = stripOuterMarkdownFence(doc.content);
        const nextFiles = { ...currentFiles, [safePath]: cleanContent };
        const changedFiles = computeChangedFiles(currentFiles, nextFiles);
        const nextVersion = currentVersion + 1;
        const summary = `文档 ${doc.title || safePath} (${safePath})`;
        const nextTitle =
          currentTitle === 'Untitled Project'
            ? summarizeTitleFromPrompt(doc.title || safePath)
            : currentTitle;

        await db.transaction(async (tx) => {
          await tx.insert(snapshots).values({
            projectId,
            versionNumber: nextVersion,
            summary: summary.slice(0, 290),
            changedFiles,
            files: nextFiles,
          });

          await tx
            .update(projects)
            .set({
              currentVersion: nextVersion,
              updatedAt: new Date(),
              ...(nextTitle !== currentTitle ? { title: nextTitle } : {}),
            })
            .where(eq(projects.id, projectId));
        });

        currentFiles = nextFiles;
        currentVersion = nextVersion;
        currentTitle = nextTitle;
        docsWrittenThisTurn[safePath] = cleanContent;
        contextParts.push(
          `[Updated Document ${safePath}]:\n${cleanContent.slice(0, 4_000)}`
        );

        // Sync into already-running sandbox if present (never wake a stopped sandbox)
        if (project.activeSandboxId) {
          try {
            const sbx = await Sandbox.get({
              sandboxId: project.activeSandboxId,
              ...resolveSandboxAuth(),
            });
            if (sbx.status === 'running') {
              await sbx.writeFiles([{ path: safePath, content: cleanContent }]);
            }
          } catch {
            // ignore if sandbox expired
          }
        }

        emit({
          type: 'doc-created',
          path: safePath,
          title: doc.title || safePath,
          versionNumber: nextVersion,
        });

        return { path: safePath, versionNumber: nextVersion };
      };

      try {
          const triage = await triageUserRequest({
            prompt: effectivePrompt,
            action,
            workflowMode,
            targetAgent: explicitTarget,
            agentMode,
            hasAppCode,
            existingDocPaths: getCurrentDocPaths(),
            history: triageHistory,
            abortSignal: combinedSignal,
          });

          const init = createInitialMachineState({
            triage,
            explicitTarget,
            agentMode,
            hasAppCode,
            hasExistingDocs: getCurrentDocPaths().length > 0,
            action,
            maxHops: 4,
          });
          let state = init.state;

          if (init.initialHandoff) {
            await emitAndSaveHandoff(
              init.initialHandoff.from,
              init.initialHandoff.to,
              init.initialHandoff.reason
            );
          }

          while (!combinedSignal.aborted) {
            if (state.mode === 'code') {
              getOrStartSandbox();
            }

            // STATE A: Mike Plan Card Turn
            if (state.currentAgent === 'mike' && state.mode === 'plan') {
              const mikeId = crypto.randomUUID();
              emit({ type: 'agent-start', messageId: mikeId, agent: 'mike' });

              const planRes = await runMikePlanTurn({
                messageId: mikeId,
                prompt: effectivePrompt,
                history,
                isRevision:
                  action === 'plan_revise' || Boolean(latestPendingPlan),
                previousPlan:
                  latestPendingPlan?.planPayload ?? planRows[0]?.planPayload,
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
              break;
            }

            // STATE B: Alex Engineer Sandbox Coding Turn
            if (state.currentAgent === 'alex' && state.mode === 'code') {
              const sandboxPromise = getOrStartSandbox();
              const alexMessageId = crypto.randomUUID();
              emit({
                type: 'agent-start',
                messageId: alexMessageId,
                agent: 'alex',
              });

              const architectContext = contextParts.join('\n\n');
              const engineerPrompt =
                action === 'resolve_error'
                  ? `Please diagnose and fix the captured error:\n${effectivePrompt}`
                  : `${effectivePrompt}${approvedPlanNote}`;

              const turnResult = await runEngineerTurn({
                messageId: alexMessageId,
                prompt: engineerPrompt,
                history,
                existingFilePaths: getCurrentFilePaths(),
                architectContext: architectContext || undefined,
                selectedElement,
                errorContext,
                sandboxPromise,
                abortSignal: combinedSignal,
                emit,
              });

              let savedVersionNumber: number | undefined;
              const trimmedTurnText = turnResult.text.trim();
              let finalText = trimmedTurnText;
              if (!finalText) {
                if (turnResult.hasWrittenFiles) {
                  finalText = turnResult.aborted
                    ? '已停止生成，并保存当前已完成的代码进度。'
                    : '已完成代码编写并在沙箱验证通过。';
                } else if (turnResult.aborted) {
                  finalText = '已停止本次生成。';
                } else {
                  finalText =
                    turnResult.finishReason === 'length'
                      ? '本次生成内容超出单次输出上限，未能完成文件写入，请重试或拆小单次需求范围。'
                      : '本次未能写入应用文件，请重试或补充更具体的实现要求。';
                }
              }

              if (
                !trimmedTurnText &&
                !turnResult.hasWrittenFiles &&
                !turnResult.aborted &&
                finalText
              ) {
                emit({
                  type: 'text-delta',
                  messageId: alexMessageId,
                  delta: finalText,
                });
              }

              if (turnResult.hasWrittenFiles) {
                const { sandbox, sandboxId, previewUrl } = await sandboxPromise;
                if (!sandboxEmitted) {
                  sandboxEmitted = true;
                  emit({ type: 'sandbox-ready', sandboxId, previewUrl });
                }

                // Preserve any docs written earlier in this turn before Sandbox booted
                const docsEntries = Object.entries(docsWrittenThisTurn);
                if (docsEntries.length > 0) {
                  await sandbox
                    .writeFiles(
                      docsEntries.map(([path, content]) => ({ path, content }))
                    )
                    .catch(() => undefined);
                }

                const collectedFiles = await collectProjectFiles(sandbox);
                const nextFiles = {
                  ...docsWrittenThisTurn,
                  ...collectedFiles,
                };
                const changedFiles = computeChangedFiles(
                  currentFiles,
                  nextFiles
                );
                const summary = summarizeTitleFromPrompt(effectivePrompt);
                const nextVersion = currentVersion + 1;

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
                      ...(currentTitle === 'Untitled Project'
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

                currentFiles = nextFiles;
                currentVersion = nextVersion;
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
                    turnResult.toolSteps.length > 0
                      ? turnResult.toolSteps
                      : null,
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
              break;
            }

            // STATE C: Specialist Role Turn (Mike/Emma/Bob, or Alex in assist mode)
            const roleMsgId = crypto.randomUUID();
            emit({
              type: 'agent-start',
              messageId: roleMsgId,
              agent: state.currentAgent,
            });

            const roleRes = await runAgentRoleTurn({
              agent: state.currentAgent,
              mode: state.mode,
              agentMode,
              messageId: roleMsgId,
              prompt: effectivePrompt,
              context: contextParts.join('\n\n') || undefined,
              existingFilePaths: getCurrentFilePaths(),
              existingDocPaths: getCurrentDocPaths(),
              allowedHandoffTargets: getAllowedHandoffTargets(state),
              history,
              abortSignal: combinedSignal,
              emit,
              onWriteDocument: persistDocument,
            });

            const trimmedRoleText = roleRes.text.trim();
            const fallbackRoleText = roleRes.handoff
              ? `已将任务交由 ${ROLE_LABELS[roleRes.handoff.targetAgent]} 继续处理。`
              : roleRes.writtenDocVersion
                ? '文档已生成并保存至工作区。'
                : '';
            const persistedRoleText = trimmedRoleText || fallbackRoleText;

            if (!trimmedRoleText && fallbackRoleText && !roleRes.aborted) {
              emit({
                type: 'text-delta',
                messageId: roleMsgId,
                delta: fallbackRoleText,
              });
            }

            if (persistedRoleText || roleRes.toolSteps.length > 0) {
              await db.insert(messages).values({
                id: roleMsgId,
                projectId,
                role: 'assistant',
                agentName: state.currentAgent,
                content: persistedRoleText,
                toolSteps:
                  roleRes.toolSteps.length > 0 ? roleRes.toolSteps : null,
                relatedVersion: roleRes.writtenDocVersion ?? null,
              });
            }

            if (roleRes.aborted) {
              emit({ type: 'stopped' });
              break;
            }

            if (roleRes.enterCodingMode && state.currentAgent === 'alex') {
              state = { ...state, mode: 'code' };
              continue;
            }

            let pendingHandoff: HandoffRequest | undefined = roleRes.handoff;
            if (
              !pendingHandoff &&
              state.mode === 'code' &&
              state.currentAgent !== 'alex'
            ) {
              const fallbackTarget = getNextCodeModeAgent(
                state.currentAgent,
                agentMode
              );
              if (fallbackTarget) {
                pendingHandoff = {
                  targetAgent: fallbackTarget,
                  reason: '进入下一阶段接力',
                  requiresCodeBuild: true,
                };
              }
            }

            if (!pendingHandoff) {
              break;
            }

            const transition = validateHandoffTransition(state, pendingHandoff);
            if (!transition.allowed) {
              break;
            }

            if (persistedRoleText || pendingHandoff.brief) {
              contextParts.push(
                `[${state.currentAgent.toUpperCase()}]:\n${[
                  persistedRoleText,
                  pendingHandoff.brief ? `Handoff Brief: ${pendingHandoff.brief}` : '',
                ]
                  .filter(Boolean)
                  .join('\n')}`
              );
            }

            await emitAndSaveHandoff(
              state.currentAgent,
              pendingHandoff.targetAgent,
              pendingHandoff.reason
            );

            state = transition.nextState;
          }
      } catch (err) {
        console.error('[POST /api/chat run]', err);
        emit({
          type: 'error',
          code: 'CHAT_STREAM_ERROR',
          message:
            err instanceof Error ? err.message : 'Unexpected generation error',
        });
      } finally {
        await db
          .update(projects)
          .set({
            generationStatus: 'idle',
            updatedAt: new Date(),
          })
          .where(eq(projects.id, projectId))
          .catch(() => undefined);
        completeActiveRun(projectId);
      }
    })();

    detachedRunStarted = true;
    try {
      after(() => runPromise);
    } catch {
      // noop outside Next request scope
    }

    const sseResponse = createRunSseResponse(projectId, req.signal);
    if (sseResponse) {
      return sseResponse;
    }

    return new Response('', {
      headers: SSE_RESPONSE_HEADERS,
    });
  } catch (err) {
    if (lockedProjectId && !detachedRunStarted) {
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
