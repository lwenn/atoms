import 'server-only';
import { generateText, tool } from 'ai';
import { z } from 'zod';
import { TRIAGE_SYSTEM_PROMPT } from '@/config/agents';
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
