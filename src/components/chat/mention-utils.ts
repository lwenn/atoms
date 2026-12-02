import { AGENT_ROLE_LIST } from '@/config/agents';
import type { AgentName } from '@/types/chat';

export interface AgentMentionOption {
  id: AgentName;
  label: string;
  roleTitle: string;
  initials: string;
  badgeClass: string;
  description: string;
}

export const AGENT_MENTION_OPTIONS: AgentMentionOption[] = AGENT_ROLE_LIST.map(
  ({ id, label, roleTitle, initials, badgeClass, description }) => ({
    id,
    label,
    roleTitle,
    initials,
    badgeClass,
    description,
  })
);

export interface ActiveMentionMatch {
  start: number;
  query: string;
}

/**
 * Detects an active `@query` token immediately before `cursorPos`.
 * Matches only at string start or after whitespace so emails (foo@bar) are ignored.
 */
export function detectActiveMention(
  value: string,
  cursorPos: number
): ActiveMentionMatch | null {
  const safeCursor = Math.max(0, Math.min(cursorPos, value.length));
  const before = value.slice(0, safeCursor);
  const match = before.match(/(^|\s)@([a-zA-Z]*)$/);
  if (!match) return null;

  const leadingSpaceLen = match[1]?.length ?? 0;
  const start = before.length - match[0].length + leadingSpaceLen;
  return {
    start,
    query: match[2] ?? '',
  };
}

export function filterMentionAgents(query: string): AgentMentionOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return AGENT_MENTION_OPTIONS;
  return AGENT_MENTION_OPTIONS.filter(
    (opt) =>
      opt.id.toLowerCase().includes(q) ||
      opt.label.toLowerCase().includes(q) ||
      opt.roleTitle.toLowerCase().includes(q)
  );
}

export function applyMentionSelection(
  value: string,
  start: number,
  cursorPos: number,
  label: string
): { nextValue: string; nextCursor: number } {
  const inserted = `@${label} `;
  const prefix = value.slice(0, start);
  const suffix = value.slice(cursorPos).replace(/^\s+/, '');
  const nextValue = `${prefix}${inserted}${suffix}`;
  const nextCursor = prefix.length + inserted.length;
  return { nextValue, nextCursor };
}

export function insertMentionTrigger(
  value: string,
  cursorPos: number
): { nextValue: string; nextCursor: number } {
  const safeCursor = Math.max(0, Math.min(cursorPos, value.length));
  const before = value.slice(0, safeCursor);
  const after = value.slice(safeCursor);
  const token = before.length > 0 && !/\s$/.test(before) ? ' @' : '@';
  return {
    nextValue: `${before}${token}${after}`,
    nextCursor: safeCursor + token.length,
  };
}
