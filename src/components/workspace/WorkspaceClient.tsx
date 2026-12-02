'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import JSZip from 'jszip';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  AtSign,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Database,
  Download,
  ExternalLink,
  Eye,
  Layers,
  Loader2,
  Monitor,
  PanelLeft,
  Rocket,
  RotateCw,
  Send,
  Smartphone,
  Square,
  Tablet,
  Terminal,
  TerminalSquare,
  Users,
} from 'lucide-react';
import { AgentBadge } from '@/components/chat/AgentBadge';
import { IssueReportBar } from '@/components/chat/IssueReportBar';
import { prepareChatMarkdown } from '@/components/chat/markdown-utils';
import { MarkdownContent } from '@/components/chat/MarkdownContent';
import { insertMentionTrigger } from '@/components/chat/mention-utils';
import { MentionTextarea } from '@/components/chat/MentionTextarea';
import { PlanCard } from '@/components/chat/PlanCard';
import { Sidebar } from '@/components/sidebar/Sidebar';
import { CodePanel } from '@/components/workspace/CodePanel';
import {
  ConsoleDrawer,
  type ConsoleEntry,
} from '@/components/workspace/ConsoleDrawer';
import { DatabasePanel } from '@/components/workspace/DatabasePanel';
import { PublishModal } from '@/components/workspace/PublishModal';
import { TerminalPanel } from '@/components/workspace/TerminalPanel';
import {
  formatHandoffMessage,
  hasRunnableAppFiles,
} from '@/lib/agents/mentions';
import type {
  AgentMode,
  ChangedFile,
  ChatStreamEvent,
  ErrorContextPayload,
  PlanPayload,
  ToolStep,
  WorkflowMode,
} from '@/types/chat';

interface ProjectRecord {
  id: string;
  title: string;
  workflowMode: WorkflowMode;
  agentMode: AgentMode;
  generationStatus?: 'idle' | 'running';
  currentVersion: number;
  sandboxStatus: string;
  previewUrl: string | null;
  isPublished: boolean;
  publishedUrl: string | null;
  publishedVersion: number | null;
}

interface WorkspaceMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  agentName: string | null;
  content: string;
  planPayload?: PlanPayload | null;
  toolSteps?: ToolStep[] | null;
  relatedVersion?: number | null;
}

type RightTab = 'preview' | 'code' | 'database' | 'terminal';

function StepAccordion({ steps }: { steps: ToolStep[] }) {
  const [open, setOpen] = useState(true);
  if (steps.length === 0) return null;

  return (
    <div className="mt-2 rounded-xl border border-zinc-800 bg-zinc-900/70 overflow-hidden">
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
  const [files, setFiles] = useState<Record<string, string>>({});
  const [changedFiles, setChangedFiles] = useState<ChangedFile[]>([]);
  const [loadingProject, setLoadingProject] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [agentMode, setAgentMode] = useState<AgentMode>('team');
  const [selectedCodePath, setSelectedCodePath] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<RightTab>('preview');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [sandboxState, setSandboxState] = useState<
    'idle' | 'waking' | 'building' | 'ready' | 'error'
  >('idle');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [iframeKey, setIframeKey] = useState(0);
  const [routePath, setRoutePath] = useState('/');

  const [consoleOpen, setConsoleOpen] = useState(false);
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([]);
  const [terminalChunks, setTerminalChunks] = useState<string[]>([]);
  const [capturedIssue, setCapturedIssue] = useState<ErrorContextPayload | null>(
    null
  );

  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const scrollRafRef = useRef<number | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);
  const initializedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, []);

  const consoleErrorCount = useMemo(
    () => consoleEntries.filter((e) => e.level === 'error').length,
    [consoleEntries]
  );

  const hasAppCode = useMemo(() => hasRunnableAppFiles(files), [files]);

  const handleChatScroll = useCallback(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 80;
    shouldAutoScrollRef.current = nearBottom;
    setShowScrollToBottom(
      !nearBottom && el.scrollHeight > el.clientHeight + 120
    );
  }, []);

  const scrollChatToBottom = useCallback((force = false) => {
    if (force) {
      shouldAutoScrollRef.current = true;
      setShowScrollToBottom(false);
    } else if (!shouldAutoScrollRef.current) {
      return;
    }

    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const el = chatScrollRef.current;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  useEffect(() => {
    scrollChatToBottom(false);
  }, [messages, scrollChatToBottom]);

  // Listen to cross-origin atoms-inspector postMessages
  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      const msg = event.data as
        | { source?: string; type?: string; payload?: Record<string, unknown> }
        | undefined;
      if (!msg || msg.source !== 'atoms-inspector') return;

      if (previewUrl) {
        try {
          if (event.origin !== new URL(previewUrl).origin) return;
        } catch {
          return;
        }
      }

      if (msg.type === 'ATOMS_CONSOLE_LOG' && msg.payload) {
        const level = (msg.payload.level as ConsoleEntry['level']) || 'log';
        const args = Array.isArray(msg.payload.args)
          ? msg.payload.args.map(String).join(' ')
          : '';
        setConsoleEntries((prev) => [
          ...prev.slice(-199),
          {
            id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            level,
            text: args,
            timestamp: Number(msg.payload?.timestamp ?? Date.now()),
          },
        ]);
      } else if (msg.type === 'ATOMS_RUNTIME_ERROR' && msg.payload) {
        const errMessage = String(msg.payload.message || 'Unknown error');
        const errStack = msg.payload.stack ? String(msg.payload.stack) : undefined;
        const errSource =
          msg.payload.source === 'vite-compile' ? 'vite-compile' : 'runtime';
        setCapturedIssue({
          message: errMessage,
          stack: errStack,
          source: errSource,
        });
        setConsoleEntries((prev) => [
          ...prev.slice(-199),
          {
            id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            level: 'error',
            text: errMessage,
            timestamp: Date.now(),
          },
        ]);
      } else if (msg.type === 'ATOMS_ROUTE_CHANGE' && msg.payload) {
        const nextPath = String(msg.payload.path || '/');
        setRoutePath(nextPath);
      }
    }

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [previewUrl]);

  const syncProjectFromServer = useCallback(async () => {
    const res = await fetch(`/api/projects/${projectId}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      project?: ProjectRecord;
      messages?: WorkspaceMessage[];
      files?: Record<string, string>;
      changedFiles?: ChangedFile[];
    };
    if (!mountedRef.current) return null;
    if (data.project) setProject(data.project);
    if (data.messages) setMessages(data.messages);
    if (data.files) setFiles(data.files);
    if (data.changedFiles) setChangedFiles(data.changedFiles);
    return data;
  }, [projectId]);

  const syncFilesFromServer = useCallback(async () => {
    try {
      const res = await fetch(`/api/projects/${projectId}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        project?: ProjectRecord;
        files?: Record<string, string>;
        changedFiles?: ChangedFile[];
      };
      if (!mountedRef.current) return;
      if (data.files) setFiles(data.files);
      if (data.changedFiles) setChangedFiles(data.changedFiles);
      if (data.project) {
        setProject((prev) =>
          prev
            ? {
                ...prev,
                currentVersion: data.project!.currentVersion,
                title: data.project!.title,
                isPublished: data.project!.isPublished,
                publishedUrl: data.project!.publishedUrl,
                publishedVersion: data.project!.publishedVersion,
              }
            : data.project!
        );
      }
    } catch {
      // ignore transient refresh errors
    }
  }, [projectId]);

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
      if (!mountedRef.current) return;
      setPreviewUrl(data.previewUrl);
      setSandboxState('ready');
      setIframeKey((k) => k + 1);
    } catch (err) {
      if (!mountedRef.current) return;
      setSandboxState('error');
      setStreamError(
        err instanceof Error ? err.message : '沙箱唤醒失败，请重试'
      );
    }
  }, [projectId]);

  const consumeSseResponse = useCallback(
    async (
      res: Response,
      opts: {
        isInitialBuild: boolean;
        persistedMessageIds?: Set<string>;
        persistedHandoffContents?: Set<string>;
      }
    ) => {
      if (!res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let activeAssistantId: string | null = null;
      let isBuildingTurn = opts.isInitialBuild;

      const handleEvent = (ev: ChatStreamEvent) => {
        if (!mountedRef.current) return;

        if (ev.type === 'agent-start') {
          activeAssistantId = ev.messageId;
          if (opts.persistedMessageIds?.has(ev.messageId)) return;
          setMessages((prev) =>
            prev.some((m) => m.id === ev.messageId)
              ? prev
              : [
                  ...prev,
                  {
                    id: ev.messageId,
                    role: 'assistant',
                    agentName: ev.agent,
                    content: '',
                    toolSteps: [],
                    relatedVersion: null,
                  },
                ]
          );
        } else if (ev.type === 'handoff') {
          const handoffText = formatHandoffMessage(
            ev.from,
            ev.to,
            ev.reason
          );
          if (opts.persistedHandoffContents?.has(handoffText)) return;
          opts.persistedHandoffContents?.add(handoffText);
          setMessages((prev) => [
            ...prev,
            {
              id: `handoff-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              role: 'system',
              agentName: null,
              content: handoffText,
              relatedVersion: null,
            },
          ]);
        } else if (ev.type === 'text-delta') {
          if (opts.persistedMessageIds?.has(ev.messageId)) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === ev.messageId
                ? { ...m, content: m.content + ev.delta }
                : m
            )
          );
        } else if (ev.type === 'plan-card') {
          if (opts.persistedMessageIds?.has(ev.messageId)) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === ev.messageId
                ? { ...m, planPayload: { ...ev.plan, status: 'pending' } }
                : m
            )
          );
        } else if (ev.type === 'tool-step') {
          if (opts.persistedMessageIds?.has(ev.messageId)) return;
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
        } else if (ev.type === 'terminal-chunk') {
          setTerminalChunks((prev) => [...prev.slice(-199), ev.chunk]);
        } else if (ev.type === 'sandbox-waking') {
          isBuildingTurn = true;
          setSandboxState((prev) => (prev === 'ready' ? 'building' : 'waking'));
          setActiveTab('preview');
        } else if (ev.type === 'sandbox-ready') {
          setPreviewUrl(ev.previewUrl);
          setSandboxState('ready');
        } else if (ev.type === 'doc-created') {
          setSelectedCodePath(ev.path);
          setActiveTab('code');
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
                      ? ev.title
                      : prev.title,
                }
              : prev
          );
          setSidebarRefresh((n) => n + 1);
          void syncFilesFromServer();
        } else if (ev.type === 'version-created') {
          setCapturedIssue(null);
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
          void syncFilesFromServer();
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
            void syncFilesFromServer();
          }
        } else if (ev.type === 'error') {
          setStreamError(ev.message);
          if (isBuildingTurn) setSandboxState('error');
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

      if (mountedRef.current) {
        await syncProjectFromServer();
        setSidebarRefresh((n) => n + 1);
      }
    },
    [syncFilesFromServer, syncProjectFromServer]
  );

  const attachToActiveRun = useCallback(
    async (
      loadedMessages: WorkspaceMessage[],
      loadedFiles: Record<string, string>
    ) => {
      if (!mountedRef.current) return;
      setIsStreaming(true);

      const controller = new AbortController();
      abortRef.current = controller;

      const lastUserIdx = loadedMessages
        .map((m) => m.role)
        .lastIndexOf('user');
      const recentSlice =
        lastUserIdx >= 0 ? loadedMessages.slice(lastUserIdx + 1) : loadedMessages;
      const persistedMessageIds = new Set(recentSlice.map((m) => m.id));
      const persistedHandoffContents = new Set(
        recentSlice.filter((m) => m.role === 'system').map((m) => m.content)
      );

      try {
        const res = await fetch(`/api/chat/stream?projectId=${projectId}`, {
          cache: 'no-store',
          signal: controller.signal,
        });

        if (res.status === 200 && res.body) {
          await consumeSseResponse(res, {
            isInitialBuild: hasRunnableAppFiles(loadedFiles),
            persistedMessageIds,
            persistedHandoffContents,
          });
          return;
        }

        if (res.status === 204) {
          const finishPolling = async () => {
            if (pollTimerRef.current) {
              clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            const latest = await syncProjectFromServer();
            if (!mountedRef.current) return;
            setIsStreaming(false);
            setSidebarRefresh((n) => n + 1);
            if (latest?.files && hasRunnableAppFiles(latest.files)) {
              void wakeSandbox();
            }
          };

          await new Promise<void>((resolve) => {
            pollTimerRef.current = setInterval(async () => {
              if (!mountedRef.current || controller.signal.aborted) {
                if (pollTimerRef.current) {
                  clearInterval(pollTimerRef.current);
                  pollTimerRef.current = null;
                }
                resolve();
                return;
              }
              const latest = await syncProjectFromServer();
              if (latest?.project?.generationStatus !== 'running') {
                await finishPolling();
                resolve();
              }
            }, 2500);
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (mountedRef.current) {
          setStreamError(
            err instanceof Error ? err.message : '恢复生成流监听失败'
          );
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (mountedRef.current) {
          setIsStreaming(false);
          setSandboxState((prev) => (prev === 'building' ? 'ready' : prev));
        }
      }
    },
    [consumeSseResponse, projectId, syncProjectFromServer, wakeSandbox]
  );

  const sendPrompt = useCallback(
    async (
      promptText: string,
      opts?: {
        action?: 'chat' | 'plan_approve' | 'plan_revise' | 'resolve_error';
        workflowModeOverride?: WorkflowMode;
        agentModeOverride?: AgentMode;
        errorContext?: ErrorContextPayload;
      }
    ) => {
      const trimmed = promptText.trim();
      if (!trimmed || isStreaming) return;

      const activeAgentMode = opts?.agentModeOverride ?? agentMode;
      const action = opts?.action ?? 'chat';
      const isBuildingTurn =
        action === 'plan_approve' || action === 'resolve_error';

      setStreamError(null);
      setIsStreaming(true);
      setSidebarRefresh((n) => n + 1);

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
      scrollChatToBottom(true);

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId,
            prompt: trimmed,
            ...(opts?.workflowModeOverride
              ? { workflowMode: opts.workflowModeOverride }
              : {}),
            agentMode: activeAgentMode,
            action,
            ...(opts?.errorContext ? { errorContext: opts.errorContext } : {}),
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          const errJson = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(errJson.error || `Chat failed (${res.status})`);
        }

        await consumeSseResponse(res, { isInitialBuild: isBuildingTurn });
      } catch (err) {
        if (!mountedRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') {
          await syncProjectFromServer();
          setSidebarRefresh((n) => n + 1);
          setIframeKey((k) => k + 1);
        } else {
          setStreamError(
            err instanceof Error ? err.message : '生成过程发生异常'
          );
          if (isBuildingTurn) setSandboxState('error');
        }
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
        if (mountedRef.current) {
          setIsStreaming(false);
          setSandboxState((prev) => (prev === 'building' ? 'ready' : prev));
        }
      }
    },
    [
      agentMode,
      consumeSseResponse,
      isStreaming,
      projectId,
      scrollChatToBottom,
      syncProjectFromServer,
    ]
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
          files?: Record<string, string>;
          changedFiles?: ChangedFile[];
          error?: string;
        };
        if (!res.ok || !data.project) {
          throw new Error(data.error || '无法加载项目');
        }
        if (!mountedRef.current) return;
        const loadedFiles = data.files ?? {};
        const loadedMessages = data.messages ?? [];
        setProject(data.project);
        setAgentMode(data.project.agentMode);
        setMessages(loadedMessages);
        setFiles(loadedFiles);
        setChangedFiles(data.changedFiles ?? []);

        const pendingKey = `atoms_pending_prompt_${projectId}`;
        const rawPending = sessionStorage.getItem(pendingKey);
        if (rawPending) {
          sessionStorage.removeItem(pendingKey);
          setLoadingProject(false);
          let pendingPrompt = rawPending;
          let pendingAm = data.project.agentMode;
          try {
            const parsed = JSON.parse(rawPending) as {
              prompt?: string;
              agentMode?: AgentMode;
            };
            if (parsed.prompt) {
              pendingPrompt = parsed.prompt;
              if (parsed.agentMode) pendingAm = parsed.agentMode;
            }
          } catch {
            // plain string fallback
          }
          setAgentMode(pendingAm);
          void sendPrompt(pendingPrompt, {
            agentModeOverride: pendingAm,
          });
          return;
        }

        if (data.project.generationStatus === 'running') {
          void attachToActiveRun(loadedMessages, loadedFiles);
          return;
        }

        if (hasRunnableAppFiles(loadedFiles)) {
          void wakeSandbox();
        } else {
          const firstDoc = Object.keys(loadedFiles)
            .filter((p) => p.startsWith('docs/') && p.toLowerCase().endsWith('.md'))
            .sort()[0];
          if (firstDoc) {
            setSelectedCodePath(firstDoc);
            setActiveTab('code');
          }
        }
      } catch (err) {
        if (mountedRef.current) {
          setLoadError(err instanceof Error ? err.message : '加载项目失败');
        }
      } finally {
        if (mountedRef.current) {
          setLoadingProject(false);
        }
      }
    }

    void loadProject();
  }, [attachToActiveRun, projectId, sendPrompt, wakeSandbox]);

  async function handleExportZip() {
    if (exporting || Object.keys(files).length === 0) return;
    setExporting(true);
    try {
      const zip = new JSZip();
      for (const [filePath, content] of Object.entries(files)) {
        zip.file(filePath, content);
      }
      const blob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const slug = (project?.title || 'atoms-app')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'atoms-app';
      a.href = url;
      a.download = `${slug}-v${project?.currentVersion ?? 0}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  function postToPreview(type: string, payload?: unknown) {
    if (!previewUrl || !iframeRef.current?.contentWindow) return;
    try {
      const targetOrigin = new URL(previewUrl).origin;
      iframeRef.current.contentWindow.postMessage(
        { source: 'atoms-host', type, payload },
        targetOrigin
      );
    } catch {
      // ignore invalid URL
    }
  }

  function handleStop() {
    void fetch('/api/chat/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId }),
    }).catch(() => undefined);
  }

  function handleSubmitInput() {
    if (input.trim() && !isStreaming) {
      const next = input;
      setInput('');
      void sendPrompt(next);
    }
  }

  function handleMentionTrigger() {
    if (isStreaming) return;
    const el = composerRef.current;
    const cursor =
      el && document.activeElement === el
        ? (el.selectionStart ?? input.length)
        : input.length;
    const { nextValue, nextCursor } = insertMentionTrigger(input, cursor);
    setInput(nextValue);
    requestAnimationFrame(() => {
      const target = composerRef.current;
      if (!target) return;
      target.setSelectionRange(nextCursor, nextCursor);
      target.focus();
    });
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
          <div className="flex items-center gap-2 min-w-0">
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
                  ? 'Waking...'
                  : sandboxState === 'building'
                    ? 'Building...'
                    : sandboxState === 'error'
                      ? 'Error'
                      : 'Idle'}
            </span>
          </div>

          {/* Center Tabs */}
          <div className="hidden md:flex items-center rounded-lg border border-zinc-800 bg-[#1f1f23] p-0.5 text-xs">
            {(
              [
                { id: 'preview', label: 'Preview', Icon: Eye },
                { id: 'code', label: 'Code', Icon: Code2 },
                { id: 'database', label: 'Database', Icon: Database },
                { id: 'terminal', label: 'Terminal', Icon: Terminal },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveTab(id);
                  if (id === 'code') {
                    void syncFilesFromServer();
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md transition-colors ${
                  activeTab === id
                    ? 'bg-zinc-700 text-white font-medium'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          {/* Right Delivery Actions */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={exporting || Object.keys(files).length === 0}
              onClick={() => void handleExportZip()}
              title="导出离线可运行源码 ZIP"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-[#1f1f23] hover:bg-zinc-800 disabled:opacity-40 px-2.5 py-1.5 text-xs text-zinc-200 transition-colors"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">Export ZIP</span>
            </button>

            <button
              type="button"
              disabled={!hasAppCode && !project?.isPublished}
              onClick={() => setPublishModalOpen(true)}
              title={
                !hasAppCode && !project?.isPublished
                  ? '请先生成应用代码后再发布'
                  : '构建并发布静态应用'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                project?.isPublished
                  ? 'border border-emerald-500/40 bg-emerald-600/20 text-emerald-200 hover:bg-emerald-600/30'
                  : 'bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500 text-white'
              }`}
            >
              <Rocket className="w-3.5 h-3.5" />
              <span>{project?.isPublished ? 'Published' : 'Publish'}</span>
            </button>
          </div>
        </header>

        {/* Split-Pane Main Workspace */}
        <div className="flex-1 flex min-h-0">
          {/* Left Chat Stream Pane */}
          <section className="w-[40%] min-w-[330px] max-w-[540px] border-r border-zinc-800 flex flex-col bg-[#18181b]">
            <div className="relative flex-1 min-h-0 flex flex-col">
              <div
                ref={chatScrollRef}
                onScroll={handleChatScroll}
                style={{ overflowAnchor: 'none' }}
                className="flex-1 overflow-y-auto p-4 space-y-4"
              >
              {loadingProject ? (
                <div className="flex items-center justify-center py-12 text-xs text-zinc-500 gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  加载工作台...
                </div>
              ) : messages.length === 0 ? (
                <div className="rounded-xl border border-zinc-800 bg-[#1f1f23] p-5 text-xs text-zinc-400 space-y-2">
                  <div className="text-sm font-medium text-zinc-200">
                    Atoms Multi-Agent Team 已就绪
                  </div>
                  <p>
                    在下方输入需求（支持 <code className="text-zinc-200">Plan</code> 先出方案、<code className="text-zinc-200">Team SOP</code> 接力构建或 <code className="text-zinc-200">@Mike/@Emma/@Bob/@Alex</code> 点名协作）。
                  </p>
                </div>
              ) : (
                messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-blue-600/20 border border-blue-500/30 px-4 py-2.5 text-sm text-zinc-100 whitespace-pre-wrap">
                        {msg.content}
                      </div>
                    </div>
                  ) : msg.role === 'system' ? (
                    msg.content.startsWith('已将任务指派：') ? (
                      <div key={msg.id} className="flex justify-center py-1">
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1 text-[11px] text-zinc-400">
                          <ArrowRight className="w-3 h-3 text-emerald-400 shrink-0" />
                          <span>{msg.content}</span>
                        </div>
                      </div>
                    ) : (
                      <div
                        key={msg.id}
                        className="text-center text-[11px] text-zinc-500 py-1"
                      >
                        {msg.content}
                        {msg.relatedVersion ? ` (v${msg.relatedVersion})` : ''}
                      </div>
                    )
                  ) : (
                    (() => {
                      const markdownBody = msg.content
                        ? prepareChatMarkdown(msg.content, {
                            stripPlanJson: Boolean(msg.planPayload),
                          })
                        : '';
                      return (
                        <div key={msg.id} className="space-y-2">
                          <AgentBadge agent={msg.agentName} />

                          <div className="pl-8 space-y-2">
                            {msg.toolSteps && msg.toolSteps.length > 0 && (
                              <StepAccordion steps={msg.toolSteps} />
                            )}

                            {markdownBody ? (
                              <div className="rounded-xl border border-zinc-800 bg-[#1f1f23] px-3.5 py-2.5">
                                <MarkdownContent content={markdownBody} />
                              </div>
                            ) : (
                              !msg.planPayload &&
                              isStreaming && (
                                <div className="flex items-center gap-2 text-xs text-zinc-400 py-1">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" />
                                  正在思考与生成...
                                </div>
                              )
                            )}

                            {msg.planPayload && (
                              <PlanCard
                                plan={msg.planPayload}
                                disabled={isStreaming}
                                onApprove={() =>
                                  void sendPrompt('确认方案，开始构建应用。', {
                                    action: 'plan_approve',
                                  })
                                }
                                onRevise={(feedback) =>
                                  void sendPrompt(feedback, {
                                    action: 'plan_revise',
                                    workflowModeOverride: 'plan',
                                  })
                                }
                              />
                            )}

                            {msg.relatedVersion !== null &&
                              msg.relatedVersion !== undefined && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveTab('code');
                                    void syncFilesFromServer();
                                  }}
                                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-3 py-1.5 text-xs text-emerald-300 transition-colors"
                                >
                                  <Layers className="w-3.5 h-3.5" />
                                  <span>
                                    Version {msg.relatedVersion} 已保存至工作区（点击查看文件）
                                  </span>
                                </button>
                              )}
                          </div>
                        </div>
                      );
                    })()
                  )
                )
              )}

              {streamError && (
                <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 flex items-start gap-2 max-h-40 overflow-y-auto">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words min-w-0">{streamError}</span>
                </div>
              )}
              </div>

              {showScrollToBottom && (
                <button
                  type="button"
                  onClick={() => scrollChatToBottom(true)}
                  className="absolute bottom-3 right-4 inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900/95 hover:bg-zinc-800 px-3 py-1.5 text-[11px] text-zinc-200 shadow-lg backdrop-blur transition-colors"
                >
                  <ArrowDown className="w-3.5 h-3.5 text-blue-400" />
                  <span>回到底部</span>
                </button>
              )}
            </div>

            {capturedIssue && (
              <IssueReportBar
                issue={capturedIssue}
                disabled={isStreaming}
                onDismiss={() => setCapturedIssue(null)}
                onResolve={() => {
                  const issueCopy = capturedIssue;
                  setCapturedIssue(null);
                  void sendPrompt(
                    `请修复以下预览报错：${issueCopy.message}`,
                    {
                      action: 'resolve_error',
                      workflowModeOverride: 'build',
                      errorContext: issueCopy,
                    }
                  );
                }}
              />
            )}

            {/* Bottom Composer */}
            <div className="p-3 border-t border-zinc-800 bg-[#141417]">
              <div className="rounded-xl border border-zinc-800 bg-[#1f1f23] p-2.5 focus-within:border-blue-500/60 transition-colors">
                <MentionTextarea
                  textareaRef={composerRef}
                  value={input}
                  onChange={setInput}
                  onSubmit={handleSubmitInput}
                  popupPlacement="top"
                  rows={2}
                  disabled={isStreaming}
                  placeholder="直接对话、@Emma 写文档，或描述需求自动触发应用构建..."
                  className="w-full resize-none bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none disabled:opacity-60"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      disabled={isStreaming}
                      onClick={handleMentionTrigger}
                      title="点名 @ 团队成员"
                      className="inline-flex items-center gap-0.5 rounded-md border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 px-1.5 py-0.5 text-zinc-300 transition-colors"
                    >
                      <AtSign className="w-3 h-3 text-blue-400" />
                    </button>

                    <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-900 p-0.5">
                      <button
                        type="button"
                        onClick={() => setAgentMode('team')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                          agentMode === 'team'
                            ? 'bg-blue-600/25 text-blue-200'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Users className="w-3 h-3" />
                        Team
                      </button>
                      <button
                        type="button"
                        onClick={() => setAgentMode('engineer')}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                          agentMode === 'engineer'
                            ? 'bg-zinc-700 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Code2 className="w-3 h-3" />
                        Engineer
                      </button>
                    </div>
                  </div>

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

          {/* Right Inspector & Preview Pane */}
          <section className="flex-1 bg-[#111114] flex flex-col min-w-0">
            {activeTab === 'preview' && (
              <>
                <div className="h-9 shrink-0 border-b border-zinc-800/80 bg-[#18181b] px-3 flex items-center justify-between gap-2 text-xs text-zinc-400">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div className="flex items-center rounded-md border border-zinc-800 bg-[#1f1f23] p-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setViewport('desktop')}
                        title="桌面视图"
                        className={`p-1 rounded ${
                          viewport === 'desktop'
                            ? 'bg-zinc-700 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Monitor className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewport('tablet')}
                        title="平板视图 (768px)"
                        className={`p-1 rounded ${
                          viewport === 'tablet'
                            ? 'bg-zinc-700 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Tablet className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewport('mobile')}
                        title="手机视图 (390px)"
                        className={`p-1 rounded ${
                          viewport === 'mobile'
                            ? 'bg-zinc-700 text-white'
                            : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        <Smartphone className="w-3 h-3" />
                      </button>
                    </div>

                    <input
                      type="text"
                      value={routePath}
                      onChange={(e) => setRoutePath(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          postToPreview('ATOMS_NAVIGATE', { path: routePath });
                        }
                      }}
                      className="flex-1 max-w-xs rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {sandboxState === 'error' && (
                      <button
                        type="button"
                        onClick={() => void wakeSandbox()}
                        className="text-xs text-blue-400 hover:text-blue-300 mr-1"
                      >
                        重新唤醒沙箱
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        postToPreview('ATOMS_RELOAD');
                        setIframeKey((k) => k + 1);
                      }}
                      disabled={!previewUrl}
                      title="刷新预览"
                      className="p-1 rounded border border-zinc-800 bg-[#1f1f23] text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setConsoleOpen((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${
                        consoleOpen
                          ? 'border-blue-500/40 bg-blue-500/15 text-blue-200'
                          : 'border-zinc-800 bg-[#1f1f23] text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      <TerminalSquare className="w-3 h-3" />
                      Console
                      {consoleErrorCount > 0 && (
                        <span className="px-1 rounded-full bg-red-600 text-white text-[9px]">
                          {consoleErrorCount}
                        </span>
                      )}
                    </button>

                    {previewUrl && (
                      <a
                        href={previewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="在新标签页打开沙箱预览"
                        className="p-1 rounded border border-zinc-800 bg-[#1f1f23] text-zinc-300 hover:bg-zinc-800"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div className="flex-1 flex items-center justify-center p-3 overflow-auto min-h-0">
                  {previewUrl ? (
                    <div
                      className={
                        viewport === 'mobile'
                          ? 'w-[390px] h-[844px] max-h-full rounded-[28px] border-4 border-zinc-800 overflow-hidden shadow-2xl bg-zinc-950'
                          : viewport === 'tablet'
                            ? 'w-[768px] max-w-full h-full rounded-xl border border-zinc-800 overflow-hidden shadow-2xl bg-zinc-950'
                            : 'w-full h-full rounded-xl border border-zinc-800 overflow-hidden shadow-2xl bg-zinc-950'
                      }
                    >
                      <iframe
                        ref={iframeRef}
                        key={iframeKey}
                        src={previewUrl}
                        title="Atoms App Preview"
                        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
                        className="w-full h-full border-0 bg-zinc-950"
                      />
                    </div>
                  ) : (
                    <div className="text-center space-y-3 max-w-sm">
                      {sandboxState === 'waking' || sandboxState === 'building' ? (
                        <>
                          <Loader2 className="w-7 h-7 animate-spin text-blue-500 mx-auto" />
                          <div className="text-sm font-medium text-zinc-200">
                            {sandboxState === 'waking'
                              ? '正在拉起 Vercel Sandbox 并恢复工作区...'
                              : '智能体团队正在构建应用，完成后将立即渲染预览...'}
                          </div>
                          <p className="text-xs text-zinc-500">
                            应用将在隔离的 Node 22 MicroVM 中运行真实 Vite 服务
                          </p>
                        </>
                      ) : (
                        <>
                          <div className="w-10 h-10 rounded-full border border-zinc-800 bg-[#18181b] flex items-center justify-center mx-auto">
                            <Eye className="w-5 h-5 text-zinc-400" />
                          </div>
                          <div className="text-sm font-medium text-zinc-200">
                            按需预览 · 沙箱尚未启动
                          </div>
                          <p className="text-xs text-zinc-500 leading-relaxed">
                            日常提问、讨论或生成 <code className="text-zinc-300">docs/*.md</code> 文档不会触发沙箱。当你发出构建或修改应用的指令时，将自动启动实时预览；文档可在顶部 <code className="text-zinc-300">Code</code> 标签中查看。
                          </p>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {consoleOpen && (
                  <ConsoleDrawer
                    entries={consoleEntries}
                    onClear={() => setConsoleEntries([])}
                    onClose={() => setConsoleOpen(false)}
                  />
                )}
              </>
            )}

            {activeTab === 'code' && (
              <CodePanel
                projectId={projectId}
                files={files}
                changedFiles={changedFiles}
                selectedPathOverride={selectedCodePath}
                onSelectPath={setSelectedCodePath}
                onSaved={(res) => {
                  setFiles(res.files);
                  setChangedFiles(res.changedFiles);
                  setProject((prev) =>
                    prev ? { ...prev, currentVersion: res.versionNumber } : prev
                  );
                  setSidebarRefresh((n) => n + 1);
                  setIframeKey((k) => k + 1);
                }}
              />
            )}

            {activeTab === 'database' && <DatabasePanel projectId={projectId} />}

            {activeTab === 'terminal' && (
              <TerminalPanel
                projectId={projectId}
                liveChunks={terminalChunks}
                active={activeTab === 'terminal'}
              />
            )}
          </section>
        </div>
      </div>

      {publishModalOpen && project && (
        <PublishModal
          projectId={projectId}
          isPublished={project.isPublished}
          publishedUrl={project.publishedUrl}
          publishedVersion={project.publishedVersion}
          currentVersion={project.currentVersion}
          onClose={() => setPublishModalOpen(false)}
          onUpdated={(patch) =>
            setProject((prev) => (prev ? { ...prev, ...patch } : prev))
          }
        />
      )}
    </div>
  );
}
