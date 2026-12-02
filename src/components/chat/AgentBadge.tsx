'use client';

import type { AgentName } from '@/types/chat';

const AGENT_META: Record<
  AgentName,
  { label: string; roleTitle: string; initials: string; badgeClass: string }
> = {
  mike: {
    label: 'Mike',
    roleTitle: 'Team Leader',
    initials: 'MK',
    badgeClass: 'bg-amber-600 text-white',
  },
  emma: {
    label: 'Emma',
    roleTitle: 'Product Manager',
    initials: 'EM',
    badgeClass: 'bg-purple-600 text-white',
  },
  bob: {
    label: 'Bob',
    roleTitle: 'Architect',
    initials: 'BB',
    badgeClass: 'bg-emerald-600 text-white',
  },
  alex: {
    label: 'Alex',
    roleTitle: 'Engineer',
    initials: 'AL',
    badgeClass: 'bg-blue-600 text-white',
  },
};

export function AgentBadge({ agent }: { agent?: string | null }) {
  const key = (agent?.toLowerCase() as AgentName) || 'alex';
  const meta = AGENT_META[key] ?? AGENT_META.alex;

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
