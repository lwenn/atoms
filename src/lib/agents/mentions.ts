import { AGENT_ROLE_LIST, AGENT_ROLES } from '@/config/agents';
import type { AgentMode, AgentName, PlanPayload } from '@/types/chat';

export const ALL_AGENTS: readonly AgentName[] = AGENT_ROLE_LIST.map(
  (r) => r.id
);

export type TriageMode = 'assist' | 'code' | 'plan';

export interface MentionParseResult {
  targetAgent?: AgentName;
  cleanedPrompt: string;
}

export interface TriageDecision {
  entryAgent: AgentName;
  mode: TriageMode;
  reason?: string;
}

export interface HandoffRequest {
  targetAgent: AgentName;
  reason?: string;
  brief?: string;
  requiresCodeBuild?: boolean;
}

export interface AgentMachineState {
  currentAgent: AgentName;
  mode: TriageMode;
  visited: AgentName[];
  hops: number;
  maxHops: number;
}

export const ROLE_LABELS: Record<AgentName, string> = {
  mike: AGENT_ROLES.mike.displayName,
  emma: AGENT_ROLES.emma.displayName,
  bob: AGENT_ROLES.bob.displayName,
  alex: AGENT_ROLES.alex.displayName,
};

export function formatHandoffMessage(
  from: AgentName,
  to: AgentName,
  reason?: string
): string {
  return `已将任务指派：${ROLE_LABELS[from]} → ${ROLE_LABELS[to]}${reason ? `（${reason}）` : ''}`;
}

const LEADING_MENTION_RE = /^\s*@(mike|emma|bob|alex)\b[\s,:：-]*(.*)$/is;
const ANY_MENTION_RE = /(?:^|[\s,，:：(（])@(mike|emma|bob|alex)\b/i;

export function parseMentionTarget(prompt: string): MentionParseResult {
  const leading = prompt.match(LEADING_MENTION_RE);
  if (leading) {
    const agent = leading[1].toLowerCase() as AgentName;
    const remainder = (leading[2] ?? '').trim();
    return {
      targetAgent: agent,
      cleanedPrompt: remainder || prompt.trim(),
    };
  }

  const inlineMatch = prompt.match(ANY_MENTION_RE);
  if (inlineMatch) {
    const agent = inlineMatch[1].toLowerCase() as AgentName;
    return {
      targetAgent: agent,
      cleanedPrompt: prompt.trim(),
    };
  }

  return { cleanedPrompt: prompt.trim() };
}

export function hasRunnableAppFiles(files: Record<string, string>): boolean {
  return Object.keys(files).some(
    (p) =>
      p.startsWith('src/') ||
      p === 'package.json' ||
      p === 'index.html'
  );
}

export function sanitizeDocPath(
  rawPath?: string,
  fallbackName = 'document.md'
): string {
  const candidate = (rawPath || fallbackName)
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '');

  const withoutPrefix = candidate.startsWith('docs/')
    ? candidate.slice('docs/'.length)
    : candidate;

  const baseName = withoutPrefix
    .split('/')
    .pop()
    ?.replace(/\.\./g, '')
    .replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  const validName = baseName || 'document.md';
  const withExt = validName.toLowerCase().endsWith('.md')
    ? validName
    : `${validName}.md`;
  return `docs/${withExt}`;
}

export function parsePlanPayloadFromText(
  rawText: string,
  fallbackTitle = '应用构建方案'
): Omit<PlanPayload, 'status'> {
  const jsonBlockMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (jsonBlockMatch) {
    try {
      const parsed = JSON.parse(jsonBlockMatch[1].trim()) as Partial<PlanPayload>;
      const features = Array.isArray(parsed.features)
        ? parsed.features.map(String).filter(Boolean).slice(0, 8)
        : [];
      const routes = Array.isArray(parsed.routes)
        ? parsed.routes.map(String).filter(Boolean).slice(0, 6)
        : ['/'];
      const collections = Array.isArray(parsed.collections)
        ? parsed.collections.map(String).filter(Boolean).slice(0, 6)
        : [];
      if (features.length > 0) {
        return {
          title:
            typeof parsed.title === 'string' && parsed.title.trim()
              ? parsed.title.trim()
              : fallbackTitle,
          summary:
            typeof parsed.summary === 'string' && parsed.summary.trim()
              ? parsed.summary.trim()
              : undefined,
          features,
          routes: routes.length > 0 ? routes : ['/'],
          collections,
        };
      }
    } catch {
      // Fall through to bullet extraction
    }
  }

  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[-*•\d.]+\s+/.test(l))
    .map((l) => l.replace(/^[-*•\d.]+\s+/, '').trim())
    .filter(Boolean);

  return {
    title: fallbackTitle,
    summary:
      rawText.replace(/```[\s\S]*?```/g, '').trim().slice(0, 200) || undefined,
    features:
      lines.length > 0
        ? lines.slice(0, 6)
        : ['实现核心交互界面与完整功能模块', '接入本地/云端双模持久化存储'],
    routes: ['/'],
    collections: [],
  };
}

function isValidAgentName(value: unknown): value is AgentName {
  return (
    value === 'mike' ||
    value === 'emma' ||
    value === 'bob' ||
    value === 'alex'
  );
}

function isValidTriageMode(value: unknown): value is TriageMode {
  return value === 'assist' || value === 'code' || value === 'plan';
}

export function normalizeTriageDecision(
  raw: Partial<TriageDecision> | null | undefined,
  fallback: { entryAgent: AgentName; mode: TriageMode; reason?: string }
): TriageDecision {
  const entryAgent = isValidAgentName(raw?.entryAgent)
    ? raw.entryAgent
    : fallback.entryAgent;
  const mode = isValidTriageMode(raw?.mode) ? raw.mode : fallback.mode;
  const trimmedReason =
    typeof raw?.reason === 'string' && raw.reason.trim()
      ? raw.reason.trim()
      : fallback.reason;

  return {
    entryAgent,
    mode,
    ...(trimmedReason ? { reason: trimmedReason } : {}),
  };
}

export function createInitialMachineState(params: {
  triage: TriageDecision;
  explicitTarget?: AgentName;
  agentMode?: AgentMode;
  hasAppCode?: boolean;
  hasExistingDocs?: boolean;
  action?: 'chat' | 'plan_approve' | 'plan_revise' | 'resolve_error';
  maxHops?: number;
}): {
  state: AgentMachineState;
  initialHandoff?: { from: AgentName; to: AgentName; reason?: string };
} {
  const {
    triage,
    explicitTarget,
    agentMode,
    hasAppCode = false,
    hasExistingDocs = false,
    action,
    maxHops = 4,
  } = params;

  let entryAgent = triage.entryAgent;
  const isNormalPrompt = !action || action === 'chat';

  if (
    agentMode === 'team' &&
    !explicitTarget &&
    isNormalPrompt &&
    triage.mode === 'code' &&
    entryAgent === 'alex' &&
    !hasAppCode &&
    !hasExistingDocs
  ) {
    entryAgent = 'mike';
  } else if (
    agentMode === 'engineer' &&
    !explicitTarget &&
    isNormalPrompt &&
    triage.mode === 'code' &&
    entryAgent !== 'alex'
  ) {
    entryAgent = 'alex';
  }

  const state: AgentMachineState = {
    currentAgent: entryAgent,
    mode: triage.mode,
    visited: [entryAgent],
    hops: 0,
    maxHops,
  };

  const initialHandoff =
    explicitTarget && explicitTarget !== entryAgent
      ? {
          from: explicitTarget,
          to: entryAgent,
          reason: triage.reason,
        }
      : undefined;

  return { state, initialHandoff };
}

export function getAllowedHandoffTargets(
  state: AgentMachineState
): AgentName[] {
  if (state.hops + 1 >= state.maxHops) {
    return [];
  }
  return ALL_AGENTS.filter((agent) => !state.visited.includes(agent));
}

export function validateHandoffTransition(
  state: AgentMachineState,
  handoff: HandoffRequest
):
  | { allowed: true; nextState: AgentMachineState }
  | { allowed: false; reason: string } {
  if (handoff.targetAgent === state.currentAgent) {
    return { allowed: false, reason: 'Cannot hand off to self' };
  }
  if (state.visited.includes(handoff.targetAgent)) {
    return {
      allowed: false,
      reason: `Agent ${handoff.targetAgent} already visited in this turn`,
    };
  }
  if (state.hops + 1 >= state.maxHops) {
    return { allowed: false, reason: 'Maximum agent handoff hops reached' };
  }

  let nextMode: TriageMode = state.mode;
  if (handoff.requiresCodeBuild === true) {
    nextMode = 'code';
  } else if (
    handoff.targetAgent === 'alex' &&
    handoff.requiresCodeBuild === false
  ) {
    nextMode = 'assist';
  } else if (handoff.targetAgent === 'alex') {
    nextMode = 'code';
  }

  return {
    allowed: true,
    nextState: {
      currentAgent: handoff.targetAgent,
      mode: nextMode,
      visited: [...state.visited, handoff.targetAgent],
      hops: state.hops + 1,
      maxHops: state.maxHops,
    },
  };
}

export function getNextCodeModeAgent(
  currentAgent: AgentName,
  agentMode: AgentMode
): AgentName | null {
  if (currentAgent === 'mike') {
    return agentMode === 'team' ? 'emma' : 'alex';
  }
  if (currentAgent === 'emma') {
    return agentMode === 'team' ? 'bob' : 'alex';
  }
  if (currentAgent === 'bob') {
    return 'alex';
  }
  return null;
}

export interface BoundedHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export function buildBoundedHistory(
  rows: BoundedHistoryItem[],
  opts?: {
    maxMessages?: number;
    maxCharsPerMessage?: number;
    maxTotalChars?: number;
  }
): BoundedHistoryItem[] {
  const maxMessages = opts?.maxMessages ?? 8;
  const maxCharsPerMessage = opts?.maxCharsPerMessage ?? 2_500;
  const maxTotalChars = opts?.maxTotalChars ?? 10_000;

  if (rows.length === 0) return [];

  const recent = rows.slice(-maxMessages).map((item) => ({
    role: item.role,
    content:
      item.content.length > maxCharsPerMessage
        ? `${item.content.slice(0, maxCharsPerMessage)}\n...[earlier long output truncated]`
        : item.content,
  }));

  const kept: BoundedHistoryItem[] = [];
  let totalChars = 0;

  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const item = recent[i];
    const len = item.content.length;
    if (kept.length > 0 && totalChars + len > maxTotalChars) {
      break;
    }
    kept.push(item);
    totalChars += len;
  }

  return kept.reverse();
}

export interface WriteFileEntry {
  path: string;
  content: string;
}

function extractFileEntry(raw: unknown): WriteFileEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawPath = obj.path ?? obj.filePath ?? obj.filename;
  const rawContent = obj.content ?? obj.code;
  if (typeof rawPath !== 'string' || !rawPath.trim()) return null;
  if (typeof rawContent !== 'string') return null;
  return {
    path: rawPath.trim(),
    content: rawContent,
  };
}

export function normalizeWriteFilesArgs(raw: unknown): WriteFileEntry[] {
  if (typeof raw === 'string') {
    try {
      return normalizeWriteFilesArgs(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  if (Array.isArray(raw)) {
    return raw
      .map(extractFileEntry)
      .filter((entry): entry is WriteFileEntry => entry !== null);
  }

  if (!raw || typeof raw !== 'object') return [];
  const obj = raw as Record<string, unknown>;

  if (obj.files !== undefined) {
    if (typeof obj.files === 'string') {
      const parsedFiles = normalizeWriteFilesArgs(obj.files);
      if (parsedFiles.length > 0) return parsedFiles;
    } else if (Array.isArray(obj.files)) {
      const entries = obj.files
        .map(extractFileEntry)
        .filter((entry): entry is WriteFileEntry => entry !== null);
      if (entries.length > 0) return entries;
    } else {
      const single = extractFileEntry(obj.files);
      if (single) return [single];
    }
  }

  if (obj.file !== undefined) {
    const single = extractFileEntry(obj.file);
    if (single) return [single];
  }

  const flat = extractFileEntry(obj);
  return flat ? [flat] : [];
}

export function repairEngineerToolCallArgs(
  toolName: string,
  rawArgs: string
): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    return null;
  }

  if (toolName === 'writeFiles') {
    const entries = normalizeWriteFilesArgs(parsed);
    if (entries.length > 0) {
      return JSON.stringify({ files: entries });
    }
    return null;
  }

  if (
    (toolName === 'readFile' || toolName === 'deleteFile') &&
    parsed &&
    typeof parsed === 'object'
  ) {
    const obj = parsed as Record<string, unknown>;
    const candidate = obj.path ?? obj.filePath ?? obj.filename ?? obj.file;
    if (typeof candidate === 'string' && candidate.trim()) {
      return JSON.stringify({ path: candidate.trim() });
    }
  }

  return null;
}
