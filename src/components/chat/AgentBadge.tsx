'use client';

import { AGENT_ROLES } from '@/config/agents';
import type { AgentName } from '@/types/chat';

export function AgentBadge({ agent }: { agent?: string | null }) {
  const key = (agent?.toLowerCase() as AgentName) || 'alex';
  const meta = AGENT_ROLES[key] ?? AGENT_ROLES.alex;

  return (
    <div className="flex items-center gap-2">
      <div
        className={`w-6 h-6 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${meta.badgeClass}`}
      >
        {meta.initials}
      </div>
      <span className="text-xs font-medium text-zinc-200">{meta.label}</span>
      <span className="text-[11px] text-zinc-500">{meta.roleTitle}</span>
    </div>
  );
}
