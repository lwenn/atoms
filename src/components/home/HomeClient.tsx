'use client';

import { useState, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Code2, Loader2, Sparkles } from 'lucide-react';
import { Sidebar } from '@/components/sidebar/Sidebar';

const STARTER_CHIPS = [
  {
    label: '暗黑风番茄钟与待办清单',
    prompt:
      '做一个暗黑极简风番茄钟与待办清单应用，包含 25/5 分钟计时器、开始/暂停/重置按钮、任务列表新增与勾选完成统计。',
  },
  {
    label: '个人收支记账与统计看板',
    prompt:
      '做一个个人收支记账与统计看板，支持按分类记录收入与支出、月度汇总卡片以及柱状对比图表。',
  },
  {
    label: 'AI 产品 SaaS 落地页',
    prompt:
      '做一个现代暗黑风 AI 开发工具 SaaS 产品落地页，包含 Hero 区域、三栏核心能力卡片、定价对比表和交互式 FAQ 折叠面板。',
  },
];

export function HomeClient() {
  const router = useRouter();
  const [prompt, setPrompt] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleStart(textOverride?: string) {
    const finalPrompt = (textOverride ?? prompt).trim();
    if (!finalPrompt || submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const title =
        finalPrompt.length > 48
          ? `${finalPrompt.slice(0, 48)}...`
          : finalPrompt;

      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          workflowMode: 'build',
          agentMode: 'engineer',
        }),
      });

      const data = (await res.json()) as {
        project?: { id: string };
        error?: string;
      };

      if (!res.ok || !data.project?.id) {
        throw new Error(data.error || 'Failed to create project');
      }

      sessionStorage.setItem(
        `atoms_pending_prompt_${data.project.id}`,
        finalPrompt
      );
      router.push(`/project/${data.project.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建项目失败');
      setSubmitting(false);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleStart();
    }
  }

  return (
    <div className="flex min-h-screen bg-[#18181b] text-zinc-100">
      <Sidebar />

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-12 relative overflow-hidden">
        <div className="max-w-3xl w-full space-y-8">
          <div className="text-center space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-[#1f1f23] px-3 py-1 text-xs text-zinc-300">
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
              <span>AI Agent Runtime · Engineer Mode (M1)</span>
            </div>
            <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-white">
              Turn ideas into products that sell
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 max-w-xl mx-auto">
              用自然语言描述你想搭建的网页应用，Alex 工程师智能体将在 Vercel Sandbox 中实时编写并运行可交互应用。
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#1f1f23] p-4 shadow-2xl shadow-black/40 focus-within:border-blue-500/60 transition-colors">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={4}
              placeholder="描述你想创建的应用，例如：做一个暗黑风番茄钟与待办清单..."
              className="w-full resize-none bg-transparent text-sm sm:text-base text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              disabled={submitting}
            />

            <div className="mt-3 pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-zinc-800/80 px-2.5 py-1 text-zinc-300">
                  <Code2 className="w-3.5 h-3.5 text-blue-400" />
                  Alex · Engineer Mode
                </span>
                <span className="hidden sm:inline text-zinc-500">
                  Enter 发送 · Shift+Enter 换行
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleStart()}
                disabled={submitting || !prompt.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500 px-4 py-2 text-sm font-medium text-white transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    Start
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {STARTER_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={submitting}
                onClick={() => setPrompt(chip.prompt)}
                className="rounded-full border border-zinc-800 bg-[#1f1f23] hover:border-zinc-700 hover:bg-zinc-800 px-3.5 py-1.5 text-xs text-zinc-300 transition-colors"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
