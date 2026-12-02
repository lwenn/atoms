import 'server-only';
import { streamText, tool, type CoreMessage, type ToolSet } from 'ai';
import { z } from 'zod';
import {
  parseMentionTarget,
  parsePlanPayloadFromText,
  ROLE_LABELS,
  type HandoffRequest,
  type TriageMode,
} from '@/lib/agents/mentions';
import { getAgentModel } from '@/lib/agents/model';
import type {
  AgentMode,
  AgentName,
  ChatStreamEvent,
  PlanPayload,
  ToolStep,
} from '@/types/chat';

export { parseMentionTarget, parsePlanPayloadFromText };

export type PlanningRole = 'mike' | 'emma' | 'bob';

const ROLE_PROMPTS: Record<AgentName, string> = {
  mike: `You are Mike, the Team Leader at Atoms.
Provide a crisp, executive response in the user's language covering product goals, scope priorities, and coordination guidance.
STRICT ROLE BOUNDARY: You are NOT a coder. NEVER output HTML, CSS, JavaScript, TypeScript, React, or complete code implementations under any circumstances; code implementation always belongs to Alex (Engineer).`,

  emma: `You are Emma, the Product Manager at Atoms.
Respond in the user's language with sharp product thinking: user stories, module boundaries, UX flows, edge/empty states, and clear acceptance criteria.
STRICT ROLE BOUNDARY: You own product requirements and specifications, never application code (HTML, CSS, JavaScript, TypeScript, React, or SQL). Use \`writeDocument\` for formal PRDs/specs or \`handoffTo\` to hand implementation work to Bob or Alex.`,

  bob: `You are Bob, the System Architect at Atoms.
Respond in the user's language specifying clean, pragmatic system & frontend architecture:
1. Keep the recommended file tree under \`src/\` lean and cohesive (typically 2-5 files total—group small helpers/sub-components together rather than splitting into 10+ tiny micro-files)
2. Data persistence via \`atomsDB.collection('...')\` when persistent data applies
3. React state or hash routing (\`window.location.hash\`) compatibility for relative static builds
4. Semantic Tailwind tokens (\`bg-background\`, \`text-foreground\`, \`bg-card\`, \`bg-primary\`, \`text-primary-foreground\`, \`border-border\`, \`rounded-lg\`).
STRICT ROLE BOUNDARY: Specify architecture, interfaces, and file layouts only. NEVER output full HTML/React/application code implementations; code implementation belongs to Alex (Engineer).`,

  alex: `You are Alex, the Senior Full-Stack Engineer at Atoms.
When answering questions without the coding sandbox active, explain clearly and concisely in the user's language. If the user actually asks you to build, edit, or fix application code, call \`startSandboxCoding\` instead of pasting a whole HTML/React app in chat.`,
};

const MIKE_PLAN_SYSTEM_PROMPT = `You are Mike, the Team Leader at Atoms, running in Plan Mode.
Your job is to propose (or revise) a clear, actionable product & architecture plan before Alex writes code.

Workflow:
1. Call the \`proposePlan\` tool once with concise structured fields (\`title\`, \`summary\`, \`features\` (3-6 items), \`routes\`, \`collections\` only when persistent CRUD data applies).
2. Output a brief 2-3 sentence overview in the same language as the user's request. Do NOT write React/HTML code.`;

const proposePlanSchema = z.object({
  title: z.string(),
  summary: z.string().optional(),
  features: z.array(z.string()).min(1).max(8),
  routes: z.array(z.string()).optional(),
  collections: z.array(z.string()).optional(),
});

export interface RunMikePlanParams {
  messageId: string;
  prompt: string;
  history: CoreMessage[];
  isRevision?: boolean;
  previousPlan?: PlanPayload | null;
  abortSignal: AbortSignal;
  emit: (event: ChatStreamEvent) => void;
}

export interface RunMikePlanResult {
  text: string;
  plan: Omit<PlanPayload, 'status'>;
  aborted: boolean;
}

export async function runMikePlanTurn(
  params: RunMikePlanParams
): Promise<RunMikePlanResult> {
  const { messageId, prompt, history, isRevision, previousPlan, abortSignal, emit } =
    params;

  const userContent =
    isRevision && previousPlan
      ? `Previous plan JSON:\n${JSON.stringify(previousPlan, null, 2)}\n\nUser revision feedback:\n${prompt}`
      : prompt;

  const messages: CoreMessage[] = [
    ...history,
    { role: 'user', content: userContent },
  ];

  let capturedPlan: Omit<PlanPayload, 'status'> | null = null;

  const result = streamText({
    model: getAgentModel(),
    system: MIKE_PLAN_SYSTEM_PROMPT,
    messages,
    maxSteps: 2,
    abortSignal,
    tools: {
      proposePlan: tool({
        description:
          'Publish the structured application build plan card for user approval.',
        parameters: proposePlanSchema,
        execute: async (args) => {
          capturedPlan = {
            title: args.title.trim() || '应用构建方案',
            summary: args.summary?.trim() || undefined,
            features: args.features.slice(0, 8),
            routes: args.routes && args.routes.length > 0 ? args.routes : ['/'],
            collections: args.collections ?? [],
          };
          return { ok: true };
        },
      }),
    },
  });

  let fullText = '';
  try {
    for await (const part of result.fullStream) {
      if (abortSignal.aborted) break;
      if (part.type === 'text-delta') {
        fullText += part.textDelta;
        emit({ type: 'text-delta', messageId, delta: part.textDelta });
      } else if (part.type === 'error') {
        const msg =
          part.error instanceof Error ? part.error.message : String(part.error);
        throw new Error(msg);
      }
    }
  } catch (err) {
    if (abortSignal.aborted) {
      const plan = capturedPlan ?? parsePlanPayloadFromText(fullText);
      return { text: fullText, plan, aborted: true };
    }
    throw err;
  }

  const plan = capturedPlan ?? parsePlanPayloadFromText(fullText);
  if (!abortSignal.aborted) {
    emit({ type: 'plan-card', messageId, plan });
  }

  return {
    text: fullText,
    plan,
    aborted: abortSignal.aborted,
  };
}

export interface RunAgentRoleParams {
  agent: AgentName;
  mode: TriageMode;
  agentMode: AgentMode;
  messageId: string;
  prompt: string;
  context?: string;
  existingFilePaths: string[];
  existingDocPaths: string[];
  allowedHandoffTargets: AgentName[];
  history: CoreMessage[];
  abortSignal: AbortSignal;
  emit: (event: ChatStreamEvent) => void;
  onWriteDocument: (doc: {
    path: string;
    title: string;
    content: string;
  }) => Promise<{ path: string; versionNumber: number }>;
}

export interface RunAgentRoleResult {
  text: string;
  toolSteps: ToolStep[];
  handoff?: HandoffRequest;
  enterCodingMode?: { reason?: string };
  writtenDocVersion?: number;
  aborted: boolean;
}

export async function runAgentRoleTurn(
  params: RunAgentRoleParams
): Promise<RunAgentRoleResult> {
  const {
    agent,
    mode,
    agentMode,
    messageId,
    prompt,
    context,
    existingFilePaths,
    existingDocPaths,
    allowedHandoffTargets,
    history,
    abortSignal,
    emit,
    onWriteDocument,
  } = params;

  const toolSteps: ToolStep[] = [];
  let stepCounter = 0;
  let handoffRequest: HandoffRequest | undefined;
  let enterCodingMode: { reason?: string } | undefined;
  let writtenDocVersion: number | undefined;

  const runTrackedStep = async <T>(
    toolName: string,
    label: string,
    fn: () => Promise<T>
  ): Promise<T> => {
    const id = `role_step_${++stepCounter}`;
    const startedAt = Date.now();
    const runningStep: ToolStep = {
      id,
      tool: toolName,
      label,
      status: 'running',
    };
    toolSteps.push(runningStep);
    emit({ type: 'tool-step', messageId, step: runningStep });

    try {
      const res = await fn();
      const doneStep: ToolStep = {
        id,
        tool: toolName,
        label,
        status: 'done',
        durationMs: Date.now() - startedAt,
      };
      const idx = toolSteps.findIndex((s) => s.id === id);
      if (idx >= 0) toolSteps[idx] = doneStep;
      emit({ type: 'tool-step', messageId, step: doneStep });
      return res;
    } catch (err) {
      const errStep: ToolStep = {
        id,
        tool: toolName,
        label,
        status: 'error',
        durationMs: Date.now() - startedAt,
      };
      const idx = toolSteps.findIndex((s) => s.id === id);
      if (idx >= 0) toolSteps[idx] = errStep;
      emit({ type: 'tool-step', messageId, step: errStep });
      throw err;
    }
  };

  const downstreamHint =
    mode === 'code' && agent !== 'alex'
      ? agentMode === 'team'
        ? agent === 'mike'
          ? 'emma'
          : agent === 'emma'
            ? 'bob'
            : 'alex'
        : 'alex'
      : null;

  const nextTarget = downstreamHint ?? 'alex';

  const modeGuidance =
    mode === 'code' && agent !== 'alex'
      ? `Current State Machine Mode: CODE BUILD HANDOFF (${agentMode} mode).
- Produce a crisp, stage-scoped brief (100-200 words, zero code) for your role ONLY, or write a doc via \`writeDocument\` if appropriate.
- Then call \`handoffTo\` with \`targetAgent: "${nextTarget}"\` and \`requiresCodeBuild: true\` to hand off smoothly to ${ROLE_LABELS[nextTarget]}.`
      : `Current State Machine Mode: ASSIST (Q&A / Docs / Smart Handoff).
- For conversational questions or reviews within your role, answer directly in text (no tool call needed).
- If the user asks for a formal deliverable (PRD, product spec, architecture doc, tech design, README), call \`writeDocument\` ONCE with clean Markdown under \`docs/<name>.md\`, then give a concise 2-3 sentence summary.
- If the user asks to write/implement/fix application code, or their request clearly belongs to another role, do NOT write code yourself—call \`handoffTo\` (\`requiresCodeBuild: true\` when app code should be built).`;

  const workspaceFacts = [
    `Existing docs/*.md: ${existingDocPaths.length > 0 ? existingDocPaths.join(', ') : 'none'}`,
    `Workspace files (${existingFilePaths.length}): ${existingFilePaths.slice(0, 20).join(', ') || 'none'}`,
    allowedHandoffTargets.length > 0
      ? `Allowed handoff targets: ${allowedHandoffTargets.join(', ')}`
      : 'No further handoff hops available.',
  ].join('\n');

  const systemPrompt = `${ROLE_PROMPTS[agent]}\n\n${modeGuidance}\n\nWorkspace state:\n${workspaceFacts}`;

  const userContent = context
    ? `User goal:\n${prompt}\n\nWorkspace & team context:\n${context}`
    : prompt;

  const stopAfterTransition = new AbortController();
  const combinedSignal = AbortSignal.any([
    abortSignal,
    stopAfterTransition.signal,
  ]);

  const tools: ToolSet = {
    writeDocument: tool({
      description:
        'Save a structured Markdown deliverable (PRD, architecture doc, spec, README) into docs/*.md inside the project workspace.',
      parameters: z.object({
        path: z
          .string()
          .describe('Target filename under docs/, e.g. "docs/prd.md"'),
        title: z.string().describe('Short document title'),
        content: z
          .string()
          .describe('Full Markdown document body without outer code fence'),
      }),
      execute: async ({ path, title, content }) => {
        return runTrackedStep(
          'writeDocument',
          `生成文档 ${path}`,
          async () => {
            const saved = await onWriteDocument({ path, title, content });
            writtenDocVersion = saved.versionNumber;
            return {
              ok: true,
              path: saved.path,
              versionNumber: saved.versionNumber,
            };
          }
        );
      },
    }),
  };

  if (allowedHandoffTargets.length > 0) {
    tools.handoffTo = tool({
      description:
        'Hand off this task to a downstream specialist (e.g. alex for coding, bob for architecture, emma for product/PRD). Use this immediately instead of writing code or crossing role boundaries.',
      parameters: z.object({
        targetAgent: z.enum(
          allowedHandoffTargets as [AgentName, ...AgentName[]]
        ),
        reason: z.string().describe('Short Chinese reason for the handoff'),
        brief: z
          .string()
          .optional()
          .describe('Concise instructions/context for the receiving agent'),
        requiresCodeBuild: z
          .boolean()
          .describe(
            'True if the downstream agent(s) should build/modify runnable app code in the sandbox.'
          ),
      }),
      execute: async ({ targetAgent, reason, brief, requiresCodeBuild }) => {
        return runTrackedStep(
          'handoffTo',
          `指派任务给 ${ROLE_LABELS[targetAgent]}`,
          async () => {
            handoffRequest = {
              targetAgent,
              reason: reason.trim() || undefined,
              brief: brief?.trim() || undefined,
              requiresCodeBuild,
            };
            return { ok: true, handedOffTo: targetAgent };
          }
        );
      },
    });
  }

  if (agent === 'alex' && mode === 'assist') {
    tools.startSandboxCoding = tool({
      description:
        'Escalate from Q&A into full Sandbox coding mode to write, modify, or fix application files.',
      parameters: z.object({
        reason: z
          .string()
          .describe('Short Chinese reason why code implementation is needed'),
      }),
      execute: async ({ reason }) => {
        return runTrackedStep(
          'startSandboxCoding',
          '切换至工程师沙箱编码模式',
          async () => {
            enterCodingMode = { reason: reason.trim() || undefined };
            return { ok: true, enteringCodeMode: true };
          }
        );
      },
    });
  }

  const result = streamText({
    model: getAgentModel(),
    system: systemPrompt,
    messages: [...history, { role: 'user', content: userContent }],
    maxSteps: 4,
    abortSignal: combinedSignal,
    tools,
  });

  let fullText = '';
  try {
    for await (const part of result.fullStream) {
      if (abortSignal.aborted) break;
      if (part.type === 'text-delta') {
        fullText += part.textDelta;
        emit({ type: 'text-delta', messageId, delta: part.textDelta });
      } else if (
        part.type === 'step-finish' &&
        (handoffRequest || enterCodingMode)
      ) {
        stopAfterTransition.abort('transition');
        break;
      } else if (part.type === 'error') {
        const msg =
          part.error instanceof Error ? part.error.message : String(part.error);
        throw new Error(msg);
      }
    }
  } catch (err) {
    if (abortSignal.aborted) {
      return {
        text: fullText,
        toolSteps,
        handoff: handoffRequest,
        enterCodingMode,
        writtenDocVersion,
        aborted: true,
      };
    }
    if (!stopAfterTransition.signal.aborted) {
      throw err;
    }
  }

  return {
    text: fullText,
    toolSteps,
    handoff: handoffRequest,
    enterCodingMode,
    writtenDocVersion,
    aborted: abortSignal.aborted,
  };
}
