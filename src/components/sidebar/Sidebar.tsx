'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  FolderKanban,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';

export interface SidebarProject {
  id: string;
  title: string;
  currentVersion: number;
  sandboxStatus: string;
  generationStatus?: 'idle' | 'running';
  updatedAt: string;
}

interface SidebarProps {
  activeProjectId?: string;
  refreshTrigger?: number;
  collapsed?: boolean;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins}m 前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h 前`;
  const days = Math.floor(hours / 24);
  return `${days}d 前`;
}

export function Sidebar({
  activeProjectId,
  refreshTrigger = 0,
  collapsed = false,
}: SidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [projects, setProjects] = useState<SidebarProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const hasRunningProject = projects.some(
    (p) => p.generationStatus === 'running'
  );

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch('/api/projects', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { projects?: SidebarProject[] };
        if (!cancelled) {
          setProjects(data.projects ?? []);
        }
      } catch {
        // ignore transient fetch errors
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [refreshTrigger, pathname]);

  useEffect(() => {
    if (!hasRunningProject) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch('/api/projects', { cache: 'no-store' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { projects?: SidebarProject[] };
        if (!cancelled && data.projects) {
          setProjects(data.projects);
        }
      } catch {
        // ignore transient polling errors
      }
    }, 4000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasRunningProject]);

  async function handleDelete(projectId: string) {
    if (confirmDeleteId !== projectId) {
      setConfirmDeleteId(projectId);
      return;
    }
    setDeletingId(projectId);
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setProjects((prev) => prev.filter((p) => p.id !== projectId));
        setConfirmDeleteId(null);
        if (activeProjectId === projectId) {
          router.push('/');
        }
      }
    } finally {
      setDeletingId(null);
    }
  }

  if (collapsed) {
    return null;
  }

  return (
    <aside className="w-64 shrink-0 border-r border-zinc-800 bg-[#141417] flex flex-col h-screen select-none">
      <div className="p-4 border-b border-zinc-800/80 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2 group">
          <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center shadow-sm shadow-blue-600/30">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-zinc-100 group-hover:text-white">
            Atoms Demo
          </span>
        </Link>
        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
          M1
        </span>
      </div>

      <div className="p-3">
        <Link
          href="/"
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium py-2 px-3 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          New Project
        </Link>
      </div>

      <div className="px-3 pb-2 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
        <FolderKanban className="w-3.5 h-3.5" />
        Projects
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4 space-y-1">
        {loading ? (
          <div className="flex items-center justify-center py-8 text-zinc-500 text-xs gap-2">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            加载项目...
          </div>
        ) : projects.length === 0 ? (
          <div className="px-3 py-6 text-xs text-zinc-500 text-center">
            暂无历史项目，在右侧输入想法即可创建。
          </div>
        ) : (
          projects.map((p) => {
            const isActive = p.id === activeProjectId;
            const isConfirming = confirmDeleteId === p.id;
            return (
              <div
                key={p.id}
                className={`group flex items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  isActive
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                }`}
              >
                <Link
                  href={`/project/${p.id}`}
                  className="flex-1 min-w-0 pr-2"
                  onClick={() => setConfirmDeleteId(null)}
                >
                  <div className="truncate font-medium">{p.title}</div>
                  <div className="flex items-center gap-2 mt-0.5 text-[10px] text-zinc-500">
                    <span>v{p.currentVersion}</span>
                    <span>·</span>
                    <span>{formatRelativeTime(p.updatedAt)}</span>
                    {p.generationStatus === 'running' && (
                      <span className="inline-flex items-center gap-1 text-blue-400">
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        生成中
                      </span>
                    )}
                  </div>
                </Link>

                <button
                  type="button"
                  onClick={() => handleDelete(p.id)}
                  disabled={deletingId === p.id}
                  title={isConfirming ? '再次点击确认删除' : '删除项目'}
                  className={`shrink-0 rounded p-1 transition-all ${
                    isConfirming
                      ? 'bg-red-500/20 text-red-400 opacity-100'
                      : 'opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-red-400 hover:bg-zinc-700/60'
                  }`}
                >
                  {deletingId === p.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
