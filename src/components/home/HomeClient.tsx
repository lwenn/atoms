'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  AtSign,
  Code2,
  FileCheck2,
  Loader2,
  Sparkles,
  Users,
} from 'lucide-react';
import { insertMentionTrigger } from '@/components/chat/mention-utils';
import { MentionTextarea } from '@/components/chat/MentionTextarea';
import { Sidebar } from '@/components/sidebar/Sidebar';
import { STARTER_TEMPLATES } from '@/lib/templates/starter-templates';
import type { AgentMode, WorkflowMode } from '@/types/chat';

export function HomeClient() {
  const router = useRouter();
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const [prompt, setPrompt] = useState('');
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>('build');
  const [agentMode, setAgentMode] = useState<AgentMode>('team');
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
          workflowMode,
          agentMode,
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
        JSON.stringify({
          prompt: finalPrompt,
          workflowMode,
          agentMode,
        })
      );
      router.push(`/project/${data.project.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建项目失败');
      setSubmitting(false);
    }
  }

  function handleMentionTrigger() {
    const el = composerRef.current;
    const cursor =
      el && document.activeElement === el
        ? (el.selectionStart ?? prompt.length)
        : prompt.length;
    const { nextValue, nextCursor } = insertMentionTrigger(prompt, cursor);
    setPrompt(nextValue);
    requestAnimationFrame(() => {
      const target = composerRef.current;
      if (!target) return;
      target.setSelectionRange(nextCursor, nextCursor);
      target.focus();
    });
  }

  return (
    <div className="flex min-h-screen bg-[#18181b] text-zinc-100">
      <Sidebar />

      <main className="flex-1 flex flex-col items-center justify-center px-6 py-10 overflow-y-auto">
        <div className="max-w-4xl w-full space-y-8">
          <div className="text-center space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-[#1f1f23] px-3 py-1 text-xs text-zinc-300">
              <Sparkles className="w-3.5 h-3.5 text-blue-400" />
              <span>Multi-Agent SOP · Vercel Sandbox · Cloud BaaS</span>
            </div>
            <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-white">
              Turn ideas into products that sell
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 max-w-2xl mx-auto">
              描述你的应用想法，Mike / Emma / Bob / Alex 多智能体团队将在隔离沙箱中协作规划、编写并发布带云端持久化的可交互网页应用。
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-[#1f1f23] p-4 shadow-2xl shadow-black/40 focus-within:border-blue-500/60 transition-colors">
            <MentionTextarea
              textareaRef={composerRef}
              value={prompt}
              onChange={setPrompt}
              onSubmit={() => void handleStart()}
              popupPlacement="bottom"
              rows={4}
              placeholder="描述你想创建的应用（输入 @ 可呼出 Mike / Emma / Bob / Alex 点名列表）..."
              className="w-full resize-none bg-transparent text-sm sm:text-base text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              disabled={submitting}
            />

            <div className="mt-3 pt-3 border-t border-zinc-800/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleMentionTrigger}
                  title="点名 @ 团队成员"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-2 py-1 text-zinc-300 transition-colors"
                >
                  <AtSign className="w-3.5 h-3.5 text-blue-400" />
                  <span>@角色</span>
                </button>
                {/* Build / Plan Switch */}
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setWorkflowMode('build')}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      workflowMode === 'build'
                        ? 'bg-zinc-700 text-white font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Build
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkflowMode('plan')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                      workflowMode === 'plan'
                        ? 'bg-amber-600/30 text-amber-200 font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <FileCheck2 className="w-3 h-3" />
                    Plan
                  </button>
                </div>

                {/* Team / Engineer Switch */}
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5">
                  <button
                    type="button"
                    onClick={() => setAgentMode('team')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                      agentMode === 'team'
                        ? 'bg-blue-600/25 text-blue-200 font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Users className="w-3 h-3" />
                    Team SOP
                  </button>
                  <button
                    type="button"
                    onClick={() => setAgentMode('engineer')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                      agentMode === 'engineer'
                        ? 'bg-zinc-700 text-white font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Code2 className="w-3 h-3" />
                    Engineer
                  </button>
                </div>

                <span className="hidden md:inline text-zinc-500">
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
                    {workflowMode === 'plan' ? 'Generate Plan' : 'Start Build'}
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

          {/* Starter Templates Grid */}
          <div className="space-y-3">
            <div className="text-xs font-medium text-zinc-400 text-center">
              精选全栈启动模板（点击一键填充需求）
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => setPrompt(tpl.prompt)}
                  className="text-left rounded-xl border border-zinc-800 bg-[#1f1f23] hover:border-blue-500/40 hover:bg-zinc-800/70 p-3.5 space-y-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-100">
                      {tpl.title}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                      {tpl.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400 leading-relaxed line-clamp-2">
                    {tpl.summary}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
