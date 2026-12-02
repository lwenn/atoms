'use client';

import { AlertTriangle, Wrench, X } from 'lucide-react';
import type { ErrorContextPayload } from '@/types/chat';

interface IssueReportBarProps {
  issue: ErrorContextPayload;
  disabled?: boolean;
  onResolve: () => void;
  onDismiss: () => void;
}

export function IssueReportBar({
  issue,
  disabled = false,
  onResolve,
  onDismiss,
}: IssueReportBarProps) {
  return (
    <div className="mx-3 mb-2 rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 flex items-center justify-between gap-2 text-xs">
      <div className="flex items-start gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
        <div className="min-w-0">
          <div className="font-medium text-red-200">
            检测到{issue.source === 'vite-compile' ? '编译错误' : '运行时异常'}
          </div>
          <div className="text-[11px] text-red-300/90 truncate">
            {issue.message}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          disabled={disabled}
          onClick={onResolve}
          className="inline-flex items-center gap-1 rounded-lg bg-red-600 hover:bg-red-500 disabled:opacity-40 px-2.5 py-1 font-medium text-white transition-colors"
        >
          <Wrench className="w-3 h-3" />
          Resolve
        </button>
        <button
          type="button"
          onClick={onDismiss}
          title="忽略"
          className="p-1 rounded-md text-red-300 hover:text-white hover:bg-red-900/40"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
