import 'server-only';
import { generateText, tool } from 'ai';
import { z } from 'zod';
import {
  normalizeTriageDecision,
  type TriageDecision,
} from '@/lib/agents/mentions';
import { getAgentModel } from '@/lib/agents/model';
import type { AgentMode, AgentName, WorkflowMode } from '@/types/chat';

export interface TriageHistoryItem {
  role: 'user' | 'assistant';
  agentName?: AgentName | null;
  content: string;
}

export interface TriageRequestParams {
  prompt: string;
  action?: 'chat' | 'plan_approve' | 'plan_revise' | 'resolve_error';
  workflowMode?: WorkflowMode;
  targetAgent?: AgentName;
  agentMode: AgentMode;
  hasAppCode: boolean;
  existingDocPaths: string[];
  history: TriageHistoryItem[];
  abortSignal: AbortSignal;
}

const routeTaskSchema = z.object({
  entryAgent: z
    .enum(['mike', 'emma', 'bob', 'alex'])
    .describe('The single starting role responsible for handling this turn.'),
  mode: z
    .enum(['assist', 'code', 'plan'])
    .describe(
      '"assist" for Q&A or standalone docs/*.md writing; "code" for building/editing runnable web app code; "plan" for generating an approval plan card.'
    ),
  reason: z
    .string()
    .describe(
      'Short Chinese explanation (5-15 words) of why this role and mode were chosen, especially when reassigning a mismatched @mention.'
    ),
});

const TRIAGE_SYSTEM_PROMPT = `You are Mike (Team Leader), acting as the entry triage dispatcher for the Atoms multi-agent state machine.
Your ONLY job is to call \`routeTask\` once to select the starting role (\`entryAgent\`) and execution mode (\`mode\`). Downstream handoffs between roles are handled by the state machine via \`handoffTo\`.

Role ownership:
- "mike": Team coordination, project scoping, build plan cards (non-coding)
- "emma": Product requirements, PRDs, user stories, UX flows (non-coding)
- "bob": System architecture, technical design, data models, API design (non-coding)
- "alex": Application coding, UI/CSS implementation, bug fixing, technical code explanations

Execution modes:
- "code": Requests that require building, modifying, or fixing runnable web application code.
- "assist": Conversational Q&A, feedback, or standalone Markdown deliverables saved under \`docs/*.md\`.
- "plan": Requests explicitly asking for a structured build plan card to review before coding.

Agent mode semantics:
- Agent mode "team": Multi-agent SOP collaboration (\`mike -> emma -> bob -> alex\`). For unmentioned \`"code"\` requests, start at the earliest team stage still needed (\`mike\` when building a new app from scratch without specs; \`bob\` when product specs already exist and architecture has not been defined; \`alex\` only for focused fixes/tweaks on an existing app).
- Agent mode "engineer": Fast single-engineer mode. For unmentioned \`"code"\` requests, start directly at \`"alex"\`.

Triage principles:
1. Pick the role whose core ownership matches the immediate next step given \`Agent mode\`, existing workspace docs, code state, and recent conversation.
2. Respect an explicit \`@mention\` when that role meaningfully contributes to the immediate step; otherwise assign directly to the role that owns the work with a concise Chinese \`reason\`.`;

export async function triageUserRequest(
  params: TriageRequestParams
): Promise<TriageDecision> {
  const {
    prompt,
    action,
    workflowMode,
    targetAgent,
    agentMode,
    hasAppCode,
    existingDocPaths,
    history,
    abortSignal,
  } = params;

  // Deterministic UI-action fast-paths (zero LLM round-trip)
  if (action === 'plan_approve') {
    return {
      entryAgent: 'alex',
      mode: 'code',
      reason: '方案已确认，交由工程师实现',
    };
  }
  if (action === 'plan_revise') {
    return {
      entryAgent: 'mike',
      mode: 'plan',
      reason: '根据反馈调整实现方案',
    };
  }
  if (action === 'resolve_error') {
    return {
      entryAgent: 'alex',
      mode: 'code',
      reason: '修复预览运行时错误',
    };
  }
  if (workflowMode === 'plan' && !targetAgent) {
    return {
      entryAgent: 'mike',
      mode: 'plan',
      reason: '进入方案规划模式',
    };
  }

  const fallback: { entryAgent: AgentName; mode: TriageDecision['mode'] } = {
    entryAgent: targetAgent ?? (agentMode === 'team' ? 'mike' : 'alex'),
    mode: targetAgent && targetAgent !== 'alex' ? 'assist' : 'code',
  };

  const recentSummary = history
    .slice(-6)
    .map((m) => {
      const speaker =
        m.role === 'assistant'
          ? `assistant/${m.agentName ?? 'team'}`
          : 'user';
      return `[${speaker}]: ${m.content.slice(0, 500)}`;
    })
    .join('\n');

  const triageInput = [
    `Explicit @targetAgent: ${targetAgent ?? 'none'}`,
    `Agent mode: ${agentMode}`,
    `Workspace currently has runnable app code: ${hasAppCode}`,
    `Existing workspace docs: ${existingDocPaths.length > 0 ? existingDocPaths.join(', ') : 'none'}`,
    recentSummary ? `Recent conversation:\n${recentSummary}` : '',
    `Current user message:\n${prompt}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const res = await generateText({
      model: getAgentModel(),
      system: TRIAGE_SYSTEM_PROMPT,
      prompt: triageInput,
      tools: {
        routeTask: tool({
          description:
            'Select the starting agent and execution mode for this request.',
          parameters: routeTaskSchema,
        }),
      },
      toolChoice: { type: 'tool', toolName: 'routeTask' },
      maxTokens: 512,
      temperature: 0,
      abortSignal,
    });

    const toolCall = res.toolCalls?.find((c) => c.toolName === 'routeTask');
    if (toolCall?.args) {
      return normalizeTriageDecision(
        toolCall.args as Partial<TriageDecision>,
        fallback
      );
    }

    // Secondary fallback if a compatible provider ignores toolChoice and outputs JSON text
    const jsonMatch = res.text.match(/\{[\s\S]*\}/)?.[0];
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch) as Partial<TriageDecision>;
        return normalizeTriageDecision(parsed, fallback);
      } catch {
        // fall through to default fallback
      }
    }

    return fallback;
  } catch (err) {
    if (abortSignal.aborted) {
      throw err;
    }
    console.warn(
      '[router] triageUserRequest fallback:',
      err instanceof Error ? err.message : err
    );
    return fallback;
  }
}
