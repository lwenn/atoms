'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Layers,
  Loader2,
  Monitor,
  PanelLeft,
  RotateCw,
  Send,
  Smartphone,
  Square,
  TerminalSquare,
} from 'lucide-react';
import { Sidebar } from '@/components/sidebar/Sidebar';
import type { ChatStreamEvent, ToolStep } from '@/types/chat';

interface ProjectRecord {
  id: string;
  title: string;
  currentVersion: number;
  sandboxStatus: string;
  previewUrl: string | null;
}

interface WorkspaceMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  agentName: string | null;
  content: string;
  toolSteps?: ToolStep[] | null;
  relatedVersion?: number | null;
}

function StepAccordion({ steps }: { steps: ToolStep[] }) {
  const [open, setOpen] = useState(true);
  if (steps.length === 0) return null;

  return (
    <div className="mt-2.5 rounded-xl border border-zinc-800 bg-zinc-900/70 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800/60 transition-colors"
      >
        <span className="flex items-center gap-2 font-medium">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-400" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
          )}
          Processed {steps.length} {steps.length === 1 ? 'step' : 'steps'}
        </span>
        <span className="text-[11px] text-zinc-500">
          {steps.filter((s) => s.status === 'done').length}/{steps.length} done
        </span>
      </button>

      {open && (
        <div className="border-t border-zinc-800/80 divide-y divide-zinc-800/50">
          {steps.map((step) => (
            <div
              key={step.id}
              className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                {step.status === 'running' ? (
                  <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin shrink-0" />
                ) : step.status === 'done' ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                )}
                <span className="truncate text-zinc-300">{step.label}</span>
              </div>
              {step.durationMs !== undefined && (
                <span className="text-[10px] text-zinc-500 shrink-0">
                  {(step.durationMs / 1000).toFixed(1)}s
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function WorkspaceClient({ projectId }: { projectId: string }) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarRefresh, setSidebarRefresh] = useState(0);

  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [messages, setMessages] = useState<WorkspaceMessage[]>([]);
  const [loadingProject, setLoadingProject] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sandboxState, setSandboxState] = useState<
    'idle' | 'waking' | 'building' | 'ready' | 'error'
  >('idle');
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [iframeKey, setIframeKey] = useState(0);

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const initializedRef = useRef(false);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(() => {
    scrollToBottom();
  }, [messages, scrollToBottom]);

  const wakeSandbox = useCallback(async () => {
    setSandboxState('waking');
    try {
      const res = await fetch(`/api/projects/${projectId}/sandbox/wake`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        previewUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.previewUrl) {
        throw new Error(data.error || 'Failed to wake sandbox');
      }
      setPreviewUrl(data.previewUrl);
      setSandboxState('ready');
      setIframeKey((k) => k + 1);
    } catch (err) {
      setSandboxState('error');
      setStreamError(
        err instanceof Error ? err.message : '沙箱唤醒失败，请重试'
      );
    }
  }, [projectId]);

  const sendPrompt = useCallback(
    async (promptText: string) => {
      const trimmed = promptText.trim();
      if (!trimmed || isStreaming) return;

      setStreamError(null);
      setIsStreaming(true);
      setSandboxState((prev) => (prev === 'ready' ? 'building' : 'waking'));

      const userMsgId = `local_user_${Date.now()}`;
      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: 'user',
          agentName: null,
          content: trimmed,
        },
      ]);

      const controller = new AbortController();
      abortRef.current = controller;

      let activeAssistantId: string | null = null;

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId,
            prompt: trimmed,
            workflowMode: 'build',
            agentMode: 'engineer',
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const errJson = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errJson.error || `Chat failed (${res.status})`);
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const handleEvent = (ev: ChatStreamEvent) => {
          if (ev.type === 'agent-start') {
            activeAssistantId = ev.messageId;
            setMessages((prev) => [
              ...prev,
              {
                id: ev.messageId,
                role: 'assistant',
                agentName: ev.agent,
                content: '',
                toolSteps: [],
                relatedVersion: null,
              },
            ]);
          } else if (ev.type === 'text-delta') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === ev.messageId
                  ? { ...m, content: m.content + ev.delta }
                  : m
              )
            );
          } else if (ev.type === 'tool-step') {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== ev.messageId) return m;
                const steps = m.toolSteps ? [...m.toolSteps] : [];
                const idx = steps.findIndex((s) => s.id === ev.step.id);
                if (idx >= 0) steps[idx] = ev.step;
                else steps.push(ev.step);
                return { ...m, toolSteps: steps };
              })
            );
          } else if (ev.type === 'sandbox-ready') {
            setPreviewUrl(ev.previewUrl);
            setSandboxState('ready');
          } else if (ev.type === 'version-created') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === activeAssistantId
                  ? { ...m, relatedVersion: ev.versionNumber }
                  : m
              )
            );
            setProject((prev) =>
              prev
                ? {
                    ...prev,
                    currentVersion: ev.versionNumber,
                    title:
                      prev.title === 'Untitled Project'
                        ? ev.summary
                        : prev.title,
                  }
                : prev
            );
            setIframeKey((k) => k + 1);
            setSidebarRefresh((n) => n + 1);
          } else if (ev.type === 'stopped') {
            if (ev.savedPartialVersion !== undefined) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === activeAssistantId
                    ? { ...m, relatedVersion: ev.savedPartialVersion }
                    : m
                )
              );
              setProject((prev) =>
                prev
                  ? { ...prev, currentVersion: ev.savedPartialVersion! }
                  : prev
              );
              setIframeKey((k) => k + 1);
              setSidebarRefresh((n) => n + 1);
            }
          } else if (ev.type === 'error') {
            setStreamError(ev.message);
            setSandboxState('error');
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const line of lines) {
            const trimmedLine = line.trim();
            if (!trimmedLine || trimmedLine.startsWith(':')) continue;
            if (trimmedLine.startsWith('data: ')) {
              try {
                const parsed = JSON.parse(
                  trimmedLine.slice(6)
                ) as ChatStreamEvent;
                handleEvent(parsed);
              } catch {
                // ignore malformed SSE line
              }
            }
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          // Stopped by user — refresh project state from DB to sync partial snapshot
          const syncRes = await fetch(`/api/projects/${projectId}`, {
            cache: 'no-store',
          }).catch(() => null);
          if (syncRes?.ok) {
            const syncData = (await syncRes.json()) as {
              project?: ProjectRecord;
              messages?: WorkspaceMessage[];
            };
            if (syncData.project) setProject(syncData.project);
            if (syncData.messages) setMessages(syncData.messages);
            setSidebarRefresh((n) => n + 1);
            setIframeKey((k) => k + 1);
          }
        } else {
          setStreamError(
            err instanceof Error ? err.message : '生成过程发生异常'
          );
          setSandboxState('error');
        }
      } finally {
        abortRef.current = null;
        setIsStreaming(false);
        setSandboxState((prev) => (prev === 'building' ? 'ready' : prev));
      }
    },
    [isStreaming, projectId]
  );

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    async function loadProject() {
      setLoadingProject(true);
      try {
        const res = await fetch(`/api/projects/${projectId}`, {
          cache: 'no-store',
        });
        const data = (await res.json()) as {
          project?: ProjectRecord;
          messages?: WorkspaceMessage[];
          error?: string;
        };
        if (!res.ok || !data.project) {
          throw new Error(data.error || '无法加载项目');
        }
        setProject(data.project);
        setMessages(data.messages ?? []);

        const pendingKey = `atoms_pending_prompt_${projectId}`;
        const pendingPrompt = sessionStorage.getItem(pendingKey);
        if (pendingPrompt) {
          sessionStorage.removeItem(pendingKey);
          setLoadingProject(false);
          void sendPrompt(pendingPrompt);
          return;
        }

        if (data.project.currentVersion > 0 || data.messages?.length) {
          void wakeSandbox();
        }
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : '加载项目失败');
      } finally {
        setLoadingProject(false);
      }
    }

    void loadProject();
  }, [projectId, sendPrompt, wakeSandbox]);

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (input.trim() && !isStreaming) {
        const next = input;
        setInput('');
        void sendPrompt(next);
      }
    }
  }

  if (loadError) {
    return (
      <div className="flex h-screen bg-[#18181b] text-zinc-100">
        <Sidebar activeProjectId={projectId} refreshTrigger={sidebarRefresh} />
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 max-w-md text-center space-y-2">
            <AlertCircle className="w-6 h-6 text-red-400 mx-auto" />
            <div className="text-sm font-medium text-red-200">{loadError}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-[#18181b] text-zinc-100 overflow-hidden">
      <Sidebar
        activeProjectId={projectId}
        refreshTrigger={sidebarRefresh}
        collapsed={sidebarCollapsed}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Workspace Toolbar */}
        <header className="h-12 shrink-0 border-b border-zinc-800 bg-[#141417] px-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              title="切换侧边栏"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium truncate text-zinc-100">
              {project?.title || 'Loading...'}
            </span>
            {project && (
              <span className="shrink-0 text-[11px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700/60">
                v{project.currentVersion}
              </span>
            )}
            <span
              className={`shrink-0 inline-flex items-center gap-1.5 text-[11px] px-2 py-0.5 rounded-full border ${
                sandboxState === 'ready'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : sandboxState === 'waking' || sandboxState === 'building'
                    ? 'border-blue-500/30 bg-blue-500/10 text-blue-400'
                    : sandboxState === 'error'
                      ? 'border-red-500/30 bg-red-500/10 text-red-400'
                      : 'border-zinc-700 bg-zinc-800 text-zinc-400'
              }`}
            >
              {(sandboxState === 'waking' || sandboxState === 'building') && (
                <Loader2 className="w-3 h-3 animate-spin" />
              )}
              {sandboxState === 'ready'
                ? 'Ready'
                : sandboxState === 'waking'
                  ? 'Waking Sandbox...'
                  : sandboxState === 'building'
                    ? 'Building...'
                    : sandboxState === 'error'
                      ? 'Error'
                      : 'Idle'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center rounded-lg border border-zinc-800 bg-[#1f1f23] p-0.5">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                title="桌面视图"
                className={`p-1.5 rounded-md transition-colors ${
                  viewport === 'desktop'
                    ? 'bg-zinc-700 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                title="手机视图"
                className={`p-1.5 rounded-md transition-colors ${
                  viewport === 'mobile'
                    ? 'bg-zinc-700 text-white'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIframeKey((k) => k + 1)}
              disabled={!previewUrl}
              title="刷新预览"
              className="p-1.5 rounded-lg border border-zinc-800 bg-[#1f1f23] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 transition-colors"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>

            {previewUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="在新标签页打开"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#1f1f23] hover:bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Open</span>
              </a>
            )}
          </div>
        </header>

        {/* Split-Pane Main Workspace */}
        <div className="flex-1 flex min-h-0">
          {/* Left Chat Stream Pane */}
          <section className="w-[42%] min-w-[340px] max-w-[560px] border-r border-zinc-800 flex flex-col bg-[#18181b]">
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {loadingProject ? (
                <div className="flex items-center justify-center py-12 text-xs text-zinc-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  加载工作台...
                </div>
              ) : messages.length === 0 ? (
                <div className="rounded-xl border border-zinc-800 bg-[#1f1f23] p-5 text-xs text-zinc-400 space-y-2">
                  <div className="text-sm font-medium text-zinc-200">
                    Alex · Engineer 已就绪
                  </div>
                  <p>在下方输入你想开发的应用需求或修改指令，右侧将实时渲染运行结果。</p>
                </div>
              ) : (
                messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-blue-600/20 border border-blue-500/30 px-4 py-2.5 text-sm text-zinc-100 whitespace-pre-wrap">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <div key={msg.id} className="space-y-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-full bg-blue-600 text-[10px] font-bold text-white flex items-center justify-center">
                          AL
                        </div>
                        <span className="text-xs font-medium text-zinc-200">
                          Alex
                        </span>
                        <span className="text-[11px] text-zinc-500">
                          Engineer
                        </span>
                      </div>

                      <div className="pl-8 space-y-2">
                        {msg.toolSteps && msg.toolSteps.length > 0 && (
                          <StepAccordion steps={msg.toolSteps} />
                        )}

                        {msg.content ? (
                          <div className="rounded-xl border border-zinc-800 bg-[#1f1f23] px-3.5 py-2.5 text-sm text-zinc-200 whitespace-pre-wrap leading-relaxed">
                            {msg.content}
                          </div>
                        ) : (
                          isStreaming && (
                            <div className="flex items-center gap-2 text-xs text-zinc-400 py-1">
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                              Alex 正在分析并编写代码...
                            </div>
                          )
                        )}

                        {msg.relatedVersion !== null &&
                          msg.relatedVersion !== undefined && (
                            <div className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
                              <Layers className="w-3.5 h-3.5" />
                              <span>
                                Version {msg.relatedVersion} 已保存至云端快照
                              </span>
                            </div>
                          )}
                      </div>
                    </div>
                  )
                )
              )}

              {streamError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{streamError}</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Composer */}
            <div className="p-3 border-t border-zinc-800 bg-[#141417]">
              <div className="rounded-xl border border-zinc-800 bg-[#1f1f23] p-2.5 focus-within:border-blue-500/60 transition-colors">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  rows={2}
                  disabled={isStreaming}
                  placeholder="继续对话修改界面或新增功能..."
                  className="w-full resize-none bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-60"
                />
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11px] text-zinc-500">
                    Enter 发送 · Shift+Enter 换行
                  </span>
                  {isStreaming ? (
                    <button
                      type="button"
                      onClick={handleStop}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 px-3 py-1.5 text-xs font-medium text-white transition-colors"
                    >
                      <Square className="w-3 h-3 fill-current" />
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!input.trim()}
                      onClick={() => {
                        const next = input;
                        setInput('');
                        void sendPrompt(next);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500 px-3 py-1.5 text-xs font-medium text-white transition-colors"
                    >
                      <Send className="w-3 h-3" />
                      Send
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Right Preview Pane */}
          <section className="flex-1 bg-[#111114] flex flex-col min-w-0">
            <div className="h-9 shrink-0 border-b border-zinc-800/80 bg-[#18181b] px-3 flex items-center justify-between text-xs text-zinc-400">
              <div className="flex items-center gap-2 truncate">
                <TerminalSquare className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                <span className="font-medium text-zinc-200">Preview</span>
                <span className="text-zinc-600">|</span>
                <span className="truncate font-mono text-[11px] text-zinc-500">
                  {previewUrl ?? '等待沙箱就绪...'}
                </span>
              </div>
              {sandboxState === 'error' && (
                <button
                  type="button"
                  onClick={() => void wakeSandbox()}
                  className="text-xs text-blue-400 hover:text-blue-300"
                >
                  重新唤醒沙箱
                </button>
              )}
            </div>

            <div className="flex-1 flex items-center justify-center p-3 overflow-auto">
              {previewUrl ? (
                <div
                  className={
                    viewport === 'mobile'
                      ? 'w-[390px] h-[844px] max-h-full rounded-[28px] border-4 border-zinc-800 overflow-hidden shadow-2xl bg-zinc-950'
                      : 'w-full h-full rounded-xl border border-zinc-800 overflow-hidden shadow-2xl bg-zinc-950'
                  }
                >
                  <iframe
                    key={iframeKey}
                    src={previewUrl}
                    title="Atoms App Preview"
                    className="w-full h-full border-0 bg-zinc-950"
                  />
                </div>
              ) : (
                <div className="text-center space-y-3 max-w-sm">
                  <Loader2 className="w-7 h-7 animate-spin text-blue-500 mx-auto" />
                  <div className="text-sm font-medium text-zinc-200">
                    {sandboxState === 'waking'
                      ? '正在拉起 Vercel Sandbox 并恢复代码快照...'
                      : isStreaming
                        ? 'Alex 正在编写应用，完成后将立即渲染预览...'
                        : '沙箱尚未启动'}
                  </div>
                  <p className="text-xs text-zinc-500">
                    应用将在隔离的 Node 22 MicroVM 中运行真实 Vite 服务
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
