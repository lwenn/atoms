import type { AgentName, PlanPayload } from '@/types/chat';

export interface MentionParseResult {
  targetAgent?: AgentName;
  cleanedPrompt: string;
}

const LEADING_MENTION_RE = /^\s*@(mike|emma|bob|alex)\b[\s,:：-]*(.*)$/is;

export function parseMentionTarget(prompt: string): MentionParseResult {
  const match = prompt.match(LEADING_MENTION_RE);
  if (!match) {
    return { cleanedPrompt: prompt.trim() };
  }
  const agent = match[1].toLowerCase() as AgentName;
  const remainder = (match[2] ?? '').trim();
  return {
    targetAgent: agent,
    cleanedPrompt: remainder || prompt.trim(),
  };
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
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : fallbackTitle,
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
    summary: rawText.replace(/```[\s\S]*?```/g, '').trim().slice(0, 200) || undefined,
    features: lines.length > 0 ? lines.slice(0, 6) : ['实现核心交互界面与完整功能模块', '接入本地/云端双模持久化存储'],
    routes: ['/'],
    collections: [],
  };
}
