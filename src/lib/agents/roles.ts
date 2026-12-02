import 'server-only';
import { streamText, type CoreMessage } from 'ai';
import { parseMentionTarget, parsePlanPayloadFromText } from '@/lib/agents/mentions';
import { getAgentModel } from '@/lib/agents/model';
import type { ChatStreamEvent, PlanPayload } from '@/types/chat';

export { parseMentionTarget, parsePlanPayloadFromText };

export type PlanningRole = 'mike' | 'emma' | 'bob';

const ROLE_PROMPTS: Record<PlanningRole, string> = {
  mike: `You are Mike, the Team Leader at Atoms.
Provide a crisp, executive sprint breakdown in 100-180 words (using the user's language).
Highlight the product goal, key acceptance criteria, and clear handoff instructions for Emma (PM), Bob (Architect), and Alex (Engineer).
Do not output large code blocks.`,

  emma: `You are Emma, the Product Manager at Atoms.
In 120-200 words (using the user's language), define:
1. Core user stories & primary user flows
2. UI layout modules, empty states, and interactive feedback rules
3. Visual polish priorities (dark/clean modern layout, responsive layout).
Do not write code.`,

  bob: `You are Bob, the System Architect at Atoms.
In 140-220 words (using the user's language), specify the concrete implementation blueprint for Alex:
1. Recommended file tree under \`src/\` (e.g. \`src/App.tsx\`, \`src/components/...\`, \`src/types/...\`)
2. Data persistence via \`atomsDB.collection('...')\` (list collections & field schemas if the app stores records; local/cloud dual-mode works automatically)
3. Navigation rule: use React state tabs or hash routing (\`window.location.hash\`) rather than root-relative History API paths so static relative builds work cleanly everywhere
4. Semantic Tailwind tokens (\`bg-background\`, \`text-foreground\`, \`bg-card\`, \`bg-primary\`, \`text-primary-foreground\`, \`border-border\`, \`rounded-lg\`).`,
};

const MIKE_PLAN_SYSTEM_PROMPT = `You are Mike, the Team Leader at Atoms, running in Plan Mode.
Your job is to propose (or revise) a clear, actionable product & architecture plan before Alex writes code.

Output format (strictly follow):
1. A brief 2-3 sentence overview in the same language as the user's request.
2. Exactly ONE fenced \`\`\`json block matching this structure:
\`\`\`json
{
  "title": "Short app title",
  "summary": "One sentence summary of scope",
  "features": ["Feature 1", "Feature 2", "Feature 3", "Feature 4"],
  "routes": ["/", "#/analytics"],
  "collections": ["todos"]
}
\`\`\`
Keep \`features\` concise (3-6 items). Only include \`collections\` if the app benefits from persistent CRUD data. Do NOT write React code.`;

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

  const result = streamText({
    model: getAgentModel(),
    system: MIKE_PLAN_SYSTEM_PROMPT,
    messages,
    abortSignal,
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
      const plan = parsePlanPayloadFromText(fullText);
      return { text: fullText, plan, aborted: true };
    }
    throw err;
  }

  const plan = parsePlanPayloadFromText(fullText);
  if (!abortSignal.aborted) {
    emit({ type: 'plan-card', messageId, plan });
  }

  return {
    text: fullText,
    plan,
    aborted: abortSignal.aborted,
  };
}

export interface RunRoleStreamParams {
  agent: PlanningRole;
  messageId: string;
  prompt: string;
  context?: string;
  history: CoreMessage[];
  abortSignal: AbortSignal;
  emit: (event: ChatStreamEvent) => void;
}

export async function runRoleStreamTurn(
  params: RunRoleStreamParams
): Promise<{ text: string; aborted: boolean }> {
  const { agent, messageId, prompt, context, history, abortSignal, emit } =
    params;

  const userContent = context
    ? `User goal:\n${prompt}\n\nPrior team context:\n${context}`
    : prompt;

  const result = streamText({
    model: getAgentModel(),
    system: ROLE_PROMPTS[agent],
    messages: [...history, { role: 'user', content: userContent }],
    abortSignal,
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
      return { text: fullText, aborted: true };
    }
    throw err;
  }

  return {
    text: fullText,
    aborted: abortSignal.aborted,
  };
}
