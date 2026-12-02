'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, TerminalSquare } from 'lucide-react';

interface TerminalPanelProps {
  projectId: string;
  liveChunks: string[];
  active: boolean;
}

export function TerminalPanel({
  projectId,
  liveChunks,
  active,
}: TerminalPanelProps) {
  const [sandboxLog, setSandboxLog] = useState('');
  const [running, setRunning] = useState(false);
  const cursorRef = useRef(0);
  const scrollContainerRef = useRef<HTMLPreElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const scrollRafRef = useRef<number | null>(null);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldAutoScrollRef.current = distanceFromBottom <= 60;
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    async function pollLogs() {
      try {
        const res = await fetch(
          `/api/projects/${projectId}/sandbox/logs?cursor=${cursorRef.current}`,
          { cache: 'no-store' }
        );
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          content?: string;
          nextCursor?: number;
          running?: boolean;
        };
        if (cancelled) return;
        setRunning(Boolean(data.running));
        if (data.content) {
          setSandboxLog((prev) => prev + data.content);
        }
        if (typeof data.nextCursor === 'number') {
          cursorRef.current = data.nextCursor;
        }
      } catch {
        // ignore transient poll errors
      }
    }

    void pollLogs();
    const timer = setInterval(() => void pollLogs(), 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active, projectId]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!active || !shouldAutoScrollRef.current) return;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = scrollContainerRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    });
  }, [sandboxLog, liveChunks, active]);

  const combined =
    sandboxLog + (liveChunks.length > 0 ? `\n${liveChunks.join('')}` : '');

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0d0d10]">
      <div className="h-9 shrink-0 border-b border-zinc-800 bg-[#18181b] px-3 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 text-zinc-200">
          <TerminalSquare className="w-3.5 h-3.5 text-blue-400" />
          <span className="font-medium">Sandbox Terminal</span>
          <span
            className={`text-[10px] px-1.5 py-0.5 rounded-full ${
              running
                ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            {running ? 'Running' : 'Idle / Snapshot'}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            cursorRef.current = 0;
            setSandboxLog('');
          }}
          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
        >
          <RefreshCw className="w-3 h-3" />
          重置游标
        </button>
      </div>

      <pre
        ref={scrollContainerRef}
        onScroll={handleScroll}
        style={{ overflowAnchor: 'none' }}
        className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-relaxed text-zinc-300 whitespace-pre-wrap"
      >
        {combined.trim()
          ? combined
          : '等待沙箱输出日志 (/tmp/atoms-terminal.log)...'}
      </pre>
    </div>
  );
}
