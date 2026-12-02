'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import type { Monaco } from '@monaco-editor/react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  Loader2,
  Save,
  Search,
} from 'lucide-react';
import { MarkdownContent } from '@/components/chat/MarkdownContent';
import {
  buildFileTree,
  collectFolderPaths,
  folderHasChanges,
  type FileTreeNode,
} from '@/components/workspace/file-tree-utils';
import {
  configureMonacoWorkspace,
  syncMonacoExtraLibs,
} from '@/components/workspace/monaco-config';
import type { ChangedFile } from '@/types/chat';

const MonacoEditor = dynamic(() => import('@monaco-editor/react'), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center text-xs text-zinc-500">
      <Loader2 className="w-4 h-4 animate-spin mr-2" />
      加载代码编辑器...
    </div>
  ),
});

interface CodePanelProps {
  projectId: string;
  files: Record<string, string>;
  changedFiles: ChangedFile[];
  selectedPathOverride?: string | null;
  onSelectPath?: (path: string) => void;
  onSaved: (result: {
    versionNumber: number;
    files: Record<string, string>;
    changedFiles: ChangedFile[];
  }) => void;
}

function detectLanguage(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx') || lower.endsWith('.ts')) return 'typescript';
  if (lower.endsWith('.jsx') || lower.endsWith('.js') || lower.endsWith('.mjs')) {
    return 'javascript';
  }
  if (lower.endsWith('.css')) return 'css';
  if (lower.endsWith('.html')) return 'html';
  if (lower.endsWith('.json')) return 'json';
  return 'plaintext';
}

export function CodePanel({
  projectId,
  files,
  changedFiles,
  selectedPathOverride,
  onSelectPath,
  onSaved,
}: CodePanelProps) {
  const sortedPaths = useMemo(() => Object.keys(files).sort(), [files]);
  const [search, setSearch] = useState('');
  const [selectedPath, setSelectedPath] = useState<string>(() => {
    if (selectedPathOverride && selectedPathOverride in files) {
      return selectedPathOverride;
    }
    return files['src/App.tsx'] ? 'src/App.tsx' : (sortedPaths[0] ?? '');
  });
  const [draft, setDraft] = useState<string>('');
  const [mdViewMode, setMdViewMode] = useState<'preview' | 'edit'>('preview');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    () => new Set()
  );

  const monacoRef = useRef<Monaco | null>(null);

  useEffect(() => {
    if (selectedPathOverride && selectedPathOverride in files) {
      setSelectedPath(selectedPathOverride);
      setDraft(files[selectedPathOverride] ?? '');
      setStatusMsg(null);
      if (/\.(md|markdown)$/i.test(selectedPathOverride)) {
        setMdViewMode('preview');
      }
    }
  }, [files, selectedPathOverride]);

  useEffect(() => {
    if (!selectedPath || !(selectedPath in files)) {
      const next = files['src/App.tsx'] ? 'src/App.tsx' : (sortedPaths[0] ?? '');
      setSelectedPath(next);
      setDraft(next ? (files[next] ?? '') : '');
      if (next) {
        onSelectPath?.(next);
      }
    } else {
      setDraft(files[selectedPath] ?? '');
    }
  }, [files, onSelectPath, selectedPath, sortedPaths]);

  useEffect(() => {
    if (monacoRef.current) {
      syncMonacoExtraLibs(monacoRef.current, files);
    }
  }, [files, selectedPath]);

  const changedMap = useMemo(() => {
    const map = new Map<string, ChangedFile['type']>();
    for (const c of changedFiles) map.set(c.path, c.type);
    return map;
  }, [changedFiles]);

  const filteredPaths = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? sortedPaths.filter((p) => p.toLowerCase().includes(q))
      : sortedPaths;
  }, [search, sortedPaths]);

  const fileTree = useMemo(() => buildFileTree(filteredPaths), [filteredPaths]);
  const allFolderPaths = useMemo(
    () => collectFolderPaths(fileTree),
    [fileTree]
  );

  const isDirty = selectedPath ? draft !== (files[selectedPath] ?? '') : false;

  const handleSave = useCallback(async () => {
    if (!selectedPath || !isDirty || saving) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/files`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: [{ path: selectedPath, content: draft }],
          summary: `手动编辑 ${selectedPath}`,
        }),
      });
      const data = (await res.json()) as {
        versionNumber?: number;
        files?: Record<string, string>;
        changedFiles?: ChangedFile[];
        error?: string;
      };
      if (!res.ok || !data.files || data.versionNumber === undefined) {
        throw new Error(data.error || '保存失败');
      }
      onSaved({
        versionNumber: data.versionNumber,
        files: data.files,
        changedFiles: data.changedFiles ?? [],
      });
      setStatusMsg(`已保存为 v${data.versionNumber}`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }, [draft, isDirty, onSaved, projectId, saving, selectedPath]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleSave]);

  function toggleFolder(folderPath: string) {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  }

  function renderTreeNodes(nodes: FileTreeNode[], depth = 0) {
    const isSearching = search.trim().length > 0;
    return nodes.map((node) => {
      const paddingLeft = 8 + depth * 12;

      if (node.kind === 'folder') {
        const isExpanded = isSearching || !collapsedFolders.has(node.path);
        const hasChildChange = folderHasChanges(node, changedMap);

        return (
          <div key={node.path}>
            <button
              type="button"
              onClick={() => toggleFolder(node.path)}
              style={{ paddingLeft }}
              className="w-full flex items-center justify-between gap-1.5 pr-2 py-1 rounded-md text-left text-xs text-zinc-300 hover:bg-zinc-800/60 transition-colors"
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate font-mono text-[11px]">
                {isExpanded ? (
                  <ChevronDown className="w-3 h-3 text-zinc-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3 h-3 text-zinc-500 shrink-0" />
                )}
                {isExpanded ? (
                  <FolderOpen className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
                ) : (
                  <Folder className="w-3.5 h-3.5 text-amber-400/80 shrink-0" />
                )}
                <span className="truncate">{node.name}</span>
              </span>
              {hasChildChange && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              )}
            </button>

            {isExpanded && node.children && node.children.length > 0 && (
              <div>{renderTreeNodes(node.children, depth + 1)}</div>
            )}
          </div>
        );
      }

      const change = changedMap.get(node.path);
      const active = node.path === selectedPath;

      return (
        <button
          key={node.path}
          type="button"
          onClick={() => {
            setSelectedPath(node.path);
            onSelectPath?.(node.path);
            setDraft(files[node.path] ?? '');
            setStatusMsg(null);
            if (/\.(md|markdown)$/i.test(node.path)) {
              setMdViewMode('preview');
            }
          }}
          style={{ paddingLeft: paddingLeft + 14 }}
          className={`w-full flex items-center justify-between gap-1.5 pr-2 py-1 rounded-md text-left text-xs transition-colors ${
            active
              ? 'bg-blue-600/20 text-blue-200 border border-blue-500/30'
              : 'border border-transparent text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200'
          }`}
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate font-mono text-[11px]">
            <FileCode2 className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
            <span className="truncate">{node.name}</span>
          </span>
          {change && (
            <span
              className={`text-[10px] px-1 rounded shrink-0 ${
                change === 'added'
                  ? 'text-emerald-400 bg-emerald-500/10'
                  : 'text-amber-400 bg-amber-500/10'
              }`}
            >
              {change === 'added' ? 'A' : 'M'}
            </span>
          )}
        </button>
      );
    });
  }

  return (
    <div className="flex-1 flex min-h-0 bg-[#111114]">
      {/* Hierarchical Directory Tree */}
      <aside className="w-64 shrink-0 border-r border-zinc-800 bg-[#151518] flex flex-col">
        <div className="p-2 border-b border-zinc-800 space-y-1.5">
          <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1">
            <Search className="w-3.5 h-3.5 text-zinc-500" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索文件..."
              className="w-full bg-transparent text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
            />
          </div>
          {allFolderPaths.length > 0 && (
            <div className="flex items-center justify-between px-1 text-[10px] text-zinc-500">
              <span>{filteredPaths.length} 个文件</span>
              <button
                type="button"
                onClick={() =>
                  setCollapsedFolders((prev) =>
                    prev.size > 0 ? new Set() : new Set(allFolderPaths)
                  )
                }
                className="hover:text-zinc-300 transition-colors"
              >
                {collapsedFolders.size > 0 ? '全部展开' : '全部折叠'}
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
          {fileTree.length === 0 ? (
            <div className="px-2 py-3 text-xs text-zinc-500 text-center">
              无匹配文件
            </div>
          ) : (
            renderTreeNodes(fileTree, 0)
          )}
        </div>
      </aside>

      {/* Monaco / Markdown Viewer */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="h-9 shrink-0 border-b border-zinc-800 bg-[#18181b] px-3 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono text-zinc-200 truncate">
              {selectedPath || '未选择文件'}
            </span>
            {isDirty && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                未保存
              </span>
            )}
            {statusMsg && (
              <span className="text-[11px] text-zinc-400 truncate">
                {statusMsg}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {selectedPath && /\.(md|markdown)$/i.test(selectedPath) && (
              <>
                <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setMdViewMode('preview')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                      mdViewMode === 'preview'
                        ? 'bg-zinc-700 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    预览
                  </button>
                  <button
                    type="button"
                    onClick={() => setMdViewMode('edit')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
                      mdViewMode === 'edit'
                        ? 'bg-zinc-700 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Code2 className="w-3 h-3" />
                    编辑
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([draft], { type: 'text/markdown;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = selectedPath.split('/').pop() || 'document.md';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                  }}
                  title="下载 Markdown 文档"
                  className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 px-2 py-1 text-[11px] text-zinc-300"
                >
                  <Download className="w-3 h-3" />
                  下载
                </button>
              </>
            )}

            <button
              type="button"
              disabled={!isDirty || saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:bg-zinc-800 disabled:text-zinc-500 px-2.5 py-1 text-xs font-medium text-white transition-colors"
            >
              {saving ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Save className="w-3 h-3" />
              )}
              保存并同步
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 flex flex-col">
          {selectedPath ? (
            /\.(md|markdown)$/i.test(selectedPath) && mdViewMode === 'preview' ? (
              <div className="flex-1 overflow-y-auto p-6 bg-[#111114]">
                <div className="max-w-3xl mx-auto rounded-xl border border-zinc-800 bg-[#18181b] p-6">
                  <MarkdownContent content={draft} />
                </div>
              </div>
            ) : (
              <MonacoEditor
                height="100%"
                theme="vs-dark"
                path={`file:///${selectedPath}`}
                language={detectLanguage(selectedPath)}
                value={draft}
                beforeMount={(monaco) => {
                  monacoRef.current = monaco;
                  configureMonacoWorkspace(monaco, files);
                }}
                onChange={(val) => setDraft(val ?? '')}
                options={{
                  minimap: { enabled: false },
                  fontSize: 13,
                  tabSize: 2,
                  wordWrap: 'on',
                  scrollBeyondLastLine: false,
                  automaticLayout: true,
                }}
              />
            )
          ) : (
            <div className="h-full flex items-center justify-center text-xs text-zinc-500">
              从左侧选择文件进行查看或编辑
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
