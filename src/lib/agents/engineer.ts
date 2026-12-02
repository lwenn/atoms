import 'server-only';
import { streamText, tool, type CoreMessage } from 'ai';
import { z } from 'zod';
import { ALEX_ENGINEER_SYSTEM_PROMPT } from '@/config/agents';
import {
  normalizeWriteFilesArgs,
  repairEngineerToolCallArgs,
} from '@/lib/agents/mentions';
import { getAgentModel } from '@/lib/agents/model';
import { getServerEnv } from '@/lib/env.server';
import type { SandboxInstance } from '@/lib/infra/sandbox';
import { ensureViteRunning } from '@/lib/sandbox/manager';
import {
  applyWriteGuard,
  assertDeletablePath,
  normalizeSandboxPath,
} from '@/lib/sandbox/write-guard';
import type {
  ChatStreamEvent,
  ErrorContextPayload,
  SelectedElementContext,
  ToolStep,
} from '@/types/chat';

export interface RunEngineerParams {
  messageId: string;
  prompt: string;
  history: CoreMessage[];
  existingFilePaths: string[];
  architectContext?: string;
  selectedElement?: SelectedElementContext;
  errorContext?: ErrorContextPayload;
  sandboxPromise: Promise<{
    sandbox: SandboxInstance;
    sandboxId: string;
    previewUrl: string;
  }>;
  abortSignal: AbortSignal;
  emit: (event: ChatStreamEvent) => void;
}

export interface RunEngineerResult {
  text: string;
  toolSteps: ToolStep[];
  hasWrittenFiles: boolean;
  aborted: boolean;
  finishReason?: string;
}

export async function runEngineerTurn(
  params: RunEngineerParams
): Promise<RunEngineerResult> {
  const {
    messageId,
    prompt,
    history,
    existingFilePaths,
    architectContext,
    selectedElement,
    errorContext,
    sandboxPromise,
    abortSignal,
    emit,
  } = params;

  const toolSteps: ToolStep[] = [];
  let stepCounter = 0;
  let hasWrittenFiles = false;
  let hasVerifiedBuild = false;
  const writtenPaths = new Set<string>();
  let fullText = '';
  let lastFinishReason: string | undefined;

  const updateStep = (updated: ToolStep) => {
    const idx = toolSteps.findIndex((s) => s.id === updated.id);
    if (idx >= 0) toolSteps[idx] = updated;
    else toolSteps.push(updated);
    emit({ type: 'tool-step', messageId, step: updated });
  };

  const runTrackedStep = async <T>(
    toolName: string,
    label: string,
    fn: () => Promise<T>
  ): Promise<T> => {
    const id = `step_${++stepCounter}`;
    const startedAt = Date.now();
    const runningStep: ToolStep = {
      id,
      tool: toolName,
      label,
      status: 'running',
    };
    updateStep(runningStep);

    try {
      const result = await fn();
      updateStep({
        id,
        tool: toolName,
        label,
        status: 'done',
        durationMs: Date.now() - startedAt,
      });
      return result;
    } catch (err) {
      updateStep({
        id,
        tool: toolName,
        label,
        status: 'error',
        durationMs: Date.now() - startedAt,
      });
      throw err;
    }
  };

  const fileListNote =
    existingFilePaths.length > 0
      ? `\n\nCurrent workspace files:\n${existingFilePaths.map((p) => `- ${p}`).join('\n')}`
      : '';

  const contextSections: string[] = [prompt];
  if (architectContext) {
    contextSections.push(`\n\nTeam & Architecture Blueprint:\n${architectContext}`);
  }
  if (selectedElement) {
    contextSections.push(
      `\n\nSelected UI Element Target:\n${JSON.stringify(selectedElement, null, 2)}`
    );
  }
  if (errorContext) {
    contextSections.push(
      `\n\nCaptured ${errorContext.source || 'runtime'} Error to Fix:\nMessage: ${errorContext.message}${errorContext.stack ? `\nStack:\n${errorContext.stack.slice(0, 3000)}` : ''}`
    );
  }
  if (fileListNote) {
    contextSections.push(fileListNote);
  }

  const baseMessages: CoreMessage[] = [
    ...history,
    {
      role: 'user',
      content: contextSections.join(''),
    },
  ];

  const executeStreamPass = async (
    passMessages: CoreMessage[],
    passMaxSteps = 24
  ): Promise<void> => {
    let activeStreamingStepId: string | null = null;
    let streamingStepStartedAt = 0;

    const closeStreamingStep = (
      status: 'done' | 'error',
      label = '正在生成代码文件...'
    ) => {
      if (!activeStreamingStepId) return;
      updateStep({
        id: activeStreamingStepId,
        tool: 'writeFiles',
        label,
        status,
        durationMs: Date.now() - streamingStepStartedAt,
      });
      activeStreamingStepId = null;
    };

    const result = streamText({
      model: getAgentModel(),
      system: ALEX_ENGINEER_SYSTEM_PROMPT,
      messages: passMessages,
      maxSteps: passMaxSteps,
      maxTokens: getServerEnv().LLM_MAX_TOKENS,
      abortSignal,
      experimental_repairToolCall: async ({ toolCall }) => {
        const repaired = repairEngineerToolCallArgs(
          toolCall.toolName,
          toolCall.args
        );
        if (!repaired) return null;
        return { ...toolCall, args: repaired };
      },
      tools: {
        writeFiles: tool({
          description:
            'Write or overwrite multiple source files in the sandbox workspace in a single batch.',
          parameters: z.object({
            files: z
              .array(
                z.object({
                  path: z.string().describe('Relative path like src/App.tsx'),
                  content: z.string().describe('Full file content'),
                })
              )
              .min(1)
              .optional()
              .describe('Batch array of files to write: [{ path, content }]'),
            path: z
              .string()
              .optional()
              .describe('Single-file shorthand relative path like src/App.tsx'),
            content: z
              .string()
              .optional()
              .describe('Single-file shorthand full file content'),
          }),
          execute: async (args) => {
            closeStreamingStep('done');
            const files = normalizeWriteFilesArgs(args);
            if (files.length === 0) {
              return {
                ok: false,
                error:
                  'Missing file entries. Provide { files: [{ path, content }] } or { path, content }.',
              };
            }
            const pathsPreview = files
              .slice(0, 3)
              .map((f) => f.path)
              .join(', ');
            const extra = files.length > 3 ? ` +${files.length - 3}` : '';
            return runTrackedStep(
              'writeFiles',
              `写入 ${files.length} 个文件 (${pathsPreview}${extra})`,
              async () => {
                const { sandbox } = await sandboxPromise;
                const guarded = applyWriteGuard(files);
                if (guarded.files.length > 0) {
                  await sandbox.writeFiles(
                    guarded.files.map((f) => ({
                      path: f.path,
                      content: f.content,
                    }))
                  );
                  hasWrittenFiles = true;
                  for (const f of guarded.files) {
                    writtenPaths.add(f.path);
                  }
                }
                return {
                  written: guarded.files.map((f) => f.path),
                  patched: guarded.patched,
                  blocked: guarded.blocked,
                };
              }
            );
          },
        }),

        readFile: tool({
          description: 'Read a file from the sandbox workspace.',
          parameters: z.object({
            path: z.string().describe('Relative path like src/App.tsx'),
          }),
          execute: async ({ path: rawPath }) => {
            return runTrackedStep('readFile', `读取 ${rawPath}`, async () => {
              const safePath = normalizeSandboxPath(rawPath);
              const { sandbox } = await sandboxPromise;
              const buf = await sandbox.readFileToBuffer({ path: safePath });
              if (!buf) {
                return { exists: false, path: safePath, content: null };
              }
              return {
                exists: true,
                path: safePath,
                content: buf.toString('utf8').slice(0, 20_000),
              };
            });
          },
        }),

        deleteFile: tool({
          description: 'Delete an unused source file in the sandbox.',
          parameters: z.object({
            path: z.string(),
          }),
          execute: async ({ path: rawPath }) => {
            return runTrackedStep('deleteFile', `删除 ${rawPath}`, async () => {
              const safePath = assertDeletablePath(rawPath);
              const { sandbox } = await sandboxPromise;
              const res = await sandbox.runCommand('rm', ['-f', safePath]);
              if (res.exitCode !== 0) {
                throw new Error(await res.stderr());
              }
              hasWrittenFiles = true;
              return { deleted: safePath };
            });
          },
        }),

        runCommand: tool({
          description:
            'Run a shell command in the sandbox (only install packages if not already available).',
          parameters: z.object({
            command: z.string(),
          }),
          execute: async ({ command }) => {
            const shortCmd =
              command.length > 48 ? `${command.slice(0, 48)}...` : command;
            return runTrackedStep('runCommand', `执行 ${shortCmd}`, async () => {
              const { sandbox } = await sandboxPromise;
              const res = await sandbox.runCommand('sh', [
                '-c',
                `${command} 2>&1 | tee -a /tmp/atoms-terminal.log`,
              ]);
              const output = (await res.stdout()).slice(0, 8000);
              if (output) {
                emit({ type: 'terminal-chunk', chunk: output });
              }
              return {
                exitCode: res.exitCode,
                output,
              };
            });
          },
        }),

        verifyBuild: tool({
          description:
            'Run TypeScript typecheck (tsc --noEmit) and ensure Vite dev server is live.',
          parameters: z.object({}),
          execute: async () => {
            return runTrackedStep(
              'verifyBuild',
              '校验 TypeScript 编译与 Vite 服务',
              async () => {
                const { sandbox } = await sandboxPromise;
                const tscRes = await sandbox.runCommand('sh', [
                  '-c',
                  'npx tsc --noEmit 2>&1 | tee -a /tmp/atoms-terminal.log',
                ]);
                const tscOut = (await tscRes.stdout()).trim();
                if (tscRes.exitCode !== 0) {
                  if (tscOut) {
                    emit({ type: 'terminal-chunk', chunk: tscOut });
                  }
                  return {
                    ok: false,
                    output: tscOut.slice(0, 6000) || 'TypeScript check failed',
                  };
                }
                const previewUrl = await ensureViteRunning(sandbox);
                hasVerifiedBuild = true;
                return {
                  ok: true,
                  previewUrl,
                  output: 'TypeScript check passed and Vite dev server is running.',
                };
              }
            );
          },
        }),
      },
    });

    try {
      for await (const part of result.fullStream) {
        if (abortSignal.aborted) {
          closeStreamingStep('error', '生成已停止');
          break;
        }
        if (part.type === 'text-delta') {
          fullText += part.textDelta;
          emit({ type: 'text-delta', messageId, delta: part.textDelta });
        } else if (
          part.type === 'tool-call-streaming-start' &&
          part.toolName === 'writeFiles' &&
          !activeStreamingStepId
        ) {
          const id = `step_${++stepCounter}`;
          activeStreamingStepId = id;
          streamingStepStartedAt = Date.now();
          updateStep({
            id,
            tool: 'writeFiles',
            label: '正在生成代码文件...',
            status: 'running',
          });
        } else if (part.type === 'step-finish' || part.type === 'finish') {
          lastFinishReason = part.finishReason;
          if (activeStreamingStepId) {
            if (part.finishReason === 'length') {
              closeStreamingStep(
                'error',
                '单次代码输出达到长度上限，准备拆分重试'
              );
            } else if (part.finishReason !== 'tool-calls') {
              closeStreamingStep('done');
            }
          }
        } else if (part.type === 'error') {
          closeStreamingStep('error', '代码生成出错');
          const msg =
            part.error instanceof Error ? part.error.message : String(part.error);
          throw new Error(msg);
        }
      }
    } finally {
      if (activeStreamingStepId) {
        closeStreamingStep(abortSignal.aborted ? 'error' : 'done');
      }
    }
  };

  try {
    await executeStreamPass(baseMessages);

    if (
      !hasWrittenFiles &&
      !abortSignal.aborted &&
      (lastFinishReason === 'length' ||
        (!fullText.trim() && toolSteps.length > 0))
    ) {
      console.warn(
        '[engineer] Recovering after incomplete pass without file writes:',
        { lastFinishReason, steps: toolSteps.length }
      );
      await executeStreamPass([
        ...baseMessages,
        {
          role: 'user',
          content:
            'The previous turn hit the single-turn output token limit before writing any files. Keep reasoning brief and write ONLY 1 compact file per writeFiles call (<=120 lines per file). Start by writing a clean working core/entry file first, then add remaining components in separate single-file calls, wire src/App.tsx, and finally call verifyBuild.',
        },
      ]);
    } else if (
      hasWrittenFiles &&
      !abortSignal.aborted &&
      (!writtenPaths.has('src/App.tsx') || !hasVerifiedBuild)
    ) {
      const missingParts = [
        !writtenPaths.has('src/App.tsx')
          ? 'update src/App.tsx to render the complete app (replacing the starter placeholder)'
          : null,
        !hasVerifiedBuild ? 'call verifyBuild until ok: true' : null,
      ]
        .filter(Boolean)
        .join(' and ');

      console.warn(
        '[engineer] Running wrap-up pass to complete entry wiring/build:',
        { written: [...writtenPaths], hasVerifiedBuild }
      );
      await executeStreamPass(
        [
          ...baseMessages,
          {
            role: 'user',
            content: `You already wrote these files: ${[...writtenPaths].join(', ')}. Now finish by doing the remaining step(s): ${missingParts}.`,
          },
        ],
        8
      );
    }
  } catch (err) {
    if (abortSignal.aborted) {
      return {
        text: fullText,
        toolSteps,
        hasWrittenFiles,
        aborted: true,
        finishReason: lastFinishReason,
      };
    }
    throw err;
  }

  return {
    text: fullText,
    toolSteps,
    hasWrittenFiles,
    aborted: abortSignal.aborted,
    finishReason: lastFinishReason,
  };
}
