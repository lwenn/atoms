'use client';

import { useState } from 'react';
import { CheckCircle2, Database, FileCheck2, Play, Route, Sparkles } from 'lucide-react';
import type { PlanPayload } from '@/types/chat';

interface PlanCardProps {
  plan: PlanPayload;
  disabled?: boolean;
  onApprove: () => void;
  onRevise: (feedback: string) => void;
}

export function PlanCard({
  plan,
  disabled = false,
  onApprove,
  onRevise,
}: PlanCardProps) {
  const [showRevise, setShowRevise] = useState(false);
  const [feedback, setFeedback] = useState('');

  const isPending = plan.status === 'pending';

  return (
    <div className="mt-2 rounded-xl border border-amber-500/30 bg-[#1c1b20] p-3.5 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-medium text-amber-200">
          <FileCheck2 className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{plan.title || '产品与技术方案确认卡'}</span>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] border ${
            plan.status === 'approved'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : plan.status === 'revised'
                ? 'border-zinc-700 bg-zinc-800 text-zinc-400'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
          }`}
        >
          {plan.status === 'approved'
            ? '已确认构建'
            : plan.status === 'revised'
              ? '已修订'
              : '待确认'}
        </span>
      </div>

      {plan.summary && (
        <p className="text-zinc-300 leading-relaxed">{plan.summary}</p>
      )}

      {plan.features.length > 0 && (
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
            <Sparkles className="w-3 h-3 text-blue-400" />
            功能范围
          </div>
          <ul className="space-y-1 pl-4 list-disc text-zinc-200">
            {plan.features.map((feat, i) => (
              <li key={i}>{feat}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-3 pt-1">
        {plan.routes.length > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <Route className="w-3 h-3 text-zinc-500" />
            <span>视图:</span>
            <span className="font-mono text-zinc-300">
              {plan.routes.join(', ')}
            </span>
          </div>
        )}
        {plan.collections.length > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <Database className="w-3 h-3 text-emerald-400" />
            <span>数据集合:</span>
            <span className="font-mono text-emerald-300">
              {plan.collections.join(', ')}
            </span>
          </div>
        )}
      </div>

      {isPending && (
        <div className="pt-2 border-t border-zinc-800 space-y-2">
          {showRevise ? (
            <div className="space-y-2">
              <textarea
                rows={2}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="输入修改意见，例如：增加深色统计图表并支持导出 CSV..."
                className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRevise(false)}
                  className="px-2.5 py-1 rounded-md text-zinc-400 hover:text-zinc-200"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={disabled || !feedback.trim()}
                  onClick={() => {
                    onRevise(feedback.trim());
                    setFeedback('');
                    setShowRevise(false);
                  }}
                  className="px-3 py-1 rounded-md bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white font-medium"
                >
                  提交修订意见
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={disabled}
                onClick={onApprove}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3 py-1.5 font-medium text-white transition-colors"
              >
                <Play className="w-3 h-3 fill-current" />
                确认并开始构建
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowRevise(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800/80 hover:bg-zinc-800 disabled:opacity-40 px-3 py-1.5 text-zinc-200 transition-colors"
              >
                <CheckCircle2 className="w-3 h-3" />
                提意见修订
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
