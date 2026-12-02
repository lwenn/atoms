'use client';

import { useState } from 'react';
import { Trash2, X } from 'lucide-react';

export interface ConsoleEntry {
  id: string;
  level: 'log' | 'info' | 'warn' | 'error';
  text: string;
  timestamp: number;
}

interface ConsoleDrawerProps {
  entries: ConsoleEntry[];
  onClear: () => void;
  onClose: () => void;
}

export function ConsoleDrawer({
  entries,
  onClear,
  onClose,
}: ConsoleDrawerProps) {
  const [filter, setFilter] = useState<'all' | 'log' | 'warn' | 'error'>('all');

  const visible =
    filter === 'all'
      ? entries
      : entries.filter((e) =>
          filter === 'log' ? e.level === 'log' || e.level === 'info' : e.level === filter
        );

  return (
    <div className="h-44 shrink-0 border-t border-zinc-800 bg-[#0d0d10] flex flex-col">
      <div className="h-8 px-3 border-b border-zinc-800/80 bg-[#18181b] flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-2">
          <span className="font-medium text-zinc-200">Browser Console</span>
          {(['all', 'log', 'warn', 'error'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setFilter(lvl)}
              className={`px-1.5 py-0.5 rounded capitalize ${
                filter === lvl
                  ? 'bg-zinc-700 text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {lvl}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onClear}
            title="清空控制台"
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <Trash2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="收起控制台"
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-1.5 font-mono text-[11px] space-y-1">
        {visible.length === 0 ? (
          <div className="text-zinc-600 py-2">暂无浏览器控制台输出...</div>
        ) : (
          visible.map((entry) => (
            <div
              key={entry.id}
              className={`flex items-start gap-2 border-b border-zinc-900 pb-0.5 ${
                entry.level === 'error'
                  ? 'text-red-400'
                  : entry.level === 'warn'
                    ? 'text-amber-300'
                    : 'text-zinc-300'
              }`}
            >
              <span className="uppercase text-[9px] opacity-60 w-10 shrink-0 pt-0.5">
                {entry.level}
              </span>
              <span className="whitespace-pre-wrap break-all">{entry.text}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
