'use client';

import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  Rocket,
  Trash2,
  X,
} from 'lucide-react';

interface PublishModalProps {
  projectId: string;
  isPublished: boolean;
  publishedUrl: string | null;
  publishedVersion: number | null;
  currentVersion: number;
  onClose: () => void;
  onUpdated: (patch: {
    isPublished: boolean;
    publishedUrl: string | null;
    publishedVersion: number | null;
  }) => void;
}

export function PublishModal({
  projectId,
  isPublished,
  publishedUrl,
  publishedVersion,
  currentVersion,
  onClose,
  onUpdated,
}: PublishModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const sharePath = `/p/${projectId}`;
  const fullShareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${sharePath}`
      : sharePath;

  async function handlePublish() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/publish`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        publishedUrl?: string;
        publishedVersion?: number;
        error?: string;
      };
      if (!res.ok || !data.publishedUrl) {
        throw new Error(data.error || '发布失败');
      }
      onUpdated({
        isPublished: true,
        publishedUrl: data.publishedUrl,
        publishedVersion: data.publishedVersion ?? currentVersion,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '发布失败');
    } finally {
      setLoading(false);
    }
  }

  async function handleUnpublish() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/publish`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || '取消发布失败');
      }
      onUpdated({
        isPublished: false,
        publishedUrl: null,
        publishedVersion: null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '取消发布失败');
    } finally {
      setLoading(false);
    }
  }

  async function copyUrl() {
    await navigator.clipboard.writeText(fullShareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#18181b] p-5 space-y-4 text-xs shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Rocket className="w-4 h-4 text-blue-400" />
            <span>发布静态应用（脱离沙箱永久在线）</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-zinc-400 leading-relaxed">
          将在沙箱内执行真实生产打包（<code className="text-zinc-200">vite build</code>），并将静态产物托管至 Vercel Blob CDN。访客打开分享链接免唤醒秒开，不消耗 Sandbox 配额，且业务数据继续直连云端 BaaS 持久化。
        </p>

        {isPublished && publishedUrl && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-2">
            <div className="flex items-center justify-between text-emerald-300 font-medium">
              <span className="flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5" />
                已上线 · v{publishedVersion ?? currentVersion}
              </span>
              <a
                href={sharePath}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline hover:text-emerald-200"
              >
                打开 /p/[id]
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={fullShareUrl}
                className="flex-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-200"
              />
              <button
                type="button"
                onClick={() => void copyUrl()}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 px-2 py-1 text-zinc-200"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copied ? '已复制' : '复制'}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-300 leading-relaxed">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-zinc-800">
          {isPublished ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleUnpublish()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-40 px-3 py-1.5 text-red-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
              下线应用
            </button>
          ) : (
            <span className="text-[11px] text-zinc-500">
              当前代码版本：v{currentVersion}
            </span>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => void handlePublish()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-4 py-1.5 font-medium text-white"
          >
            {loading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                正在构建并上传...
              </>
            ) : isPublished ? (
              <>
                <Rocket className="w-3.5 h-3.5" />
                发布最新版 (v{currentVersion})
              </>
            ) : (
              <>
                <Rocket className="w-3.5 h-3.5" />
                立即构建并发布
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
