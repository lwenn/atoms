'use client';

import { useCallback, useEffect, useState } from 'react';
import { Database, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';

interface DatabasePanelProps {
  projectId: string;
}

export function DatabasePanel({ projectId }: DatabasePanelProps) {
  const [collections, setCollections] = useState<string[]>([]);
  const [recordsByCollection, setRecordsByCollection] = useState<
    Record<string, Array<Record<string, unknown>>>
  >({});
  const [activeCollection, setActiveCollection] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newCollection, setNewCollection] = useState('todos');
  const [newJson, setNewJson] = useState('{\n  "title": "测试数据",\n  "done": false\n}');
  const [submitting, setSubmitting] = useState(false);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/records`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        collections?: string[];
        recordsByCollection?: Record<string, Array<Record<string, unknown>>>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || '加载集合失败');
      const cols = data.collections ?? [];
      setCollections(cols);
      setRecordsByCollection(data.recordsByCollection ?? {});
      setActiveCollection((prev) =>
        prev && cols.includes(prev) ? prev : (cols[0] ?? '')
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  async function handleCreate() {
    if (submitting) return;
    setError(null);
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(newJson) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('JSON 必须是对象');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'JSON 格式不正确');
      return;
    }

    const col = (activeCollection || newCollection).trim();
    if (!col) {
      setError('请输入集合名称');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/records`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection: col, data: parsed }),
      });
      const json = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(json.error || '新增失败');
      await loadRecords();
      setActiveCollection(col);
    } catch (err) {
      setError(err instanceof Error ? err.message : '新增失败');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteRecord(recordId: string) {
    await fetch(
      `/api/projects/${projectId}/records?recordId=${encodeURIComponent(recordId)}`,
      { method: 'DELETE' }
    );
    await loadRecords();
  }

  async function handleClearCollection(col: string) {
    await fetch(
      `/api/projects/${projectId}/records?collection=${encodeURIComponent(col)}`,
      { method: 'DELETE' }
    );
    await loadRecords();
  }

  const activeRows = activeCollection
    ? (recordsByCollection[activeCollection] ?? [])
    : [];

  return (
    <div className="flex-1 flex min-h-0 bg-[#111114] text-xs">
      {/* Collections Sidebar */}
      <aside className="w-52 shrink-0 border-r border-zinc-800 bg-[#151518] flex flex-col">
        <div className="h-9 px-3 border-b border-zinc-800 flex items-center justify-between">
          <span className="font-medium text-zinc-200 flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-emerald-400" />
            Collections
          </span>
          <button
            type="button"
            onClick={() => void loadRecords()}
            title="刷新数据"
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
          {collections.length === 0 && !loading ? (
            <div className="p-2 text-[11px] text-zinc-500">
              暂无业务集合，可在右侧手动插入测试记录或让应用通过 atomsDB 写入。
            </div>
          ) : (
            collections.map((col) => (
              <button
                key={col}
                type="button"
                onClick={() => setActiveCollection(col)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-left transition-colors ${
                  activeCollection === col
                    ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-500/30'
                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                }`}
              >
                <span className="font-mono truncate">{col}</span>
                <span className="text-[10px] text-zinc-500">
                  {(recordsByCollection[col] ?? []).length}
                </span>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* Main Records & Insert Form */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <div className="h-9 px-3 border-b border-zinc-800 bg-[#18181b] flex items-center justify-between">
          <span className="font-mono text-zinc-200">
            {activeCollection ? `collection("${activeCollection}")` : 'App Database'}
          </span>
          {activeCollection && (
            <button
              type="button"
              onClick={() => void handleClearCollection(activeCollection)}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-red-400 hover:bg-red-500/10"
            >
              <Trash2 className="w-3 h-3" />
              清空集合
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-red-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center gap-2 text-zinc-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              正在读取云端 BaaS 记录...
            </div>
          ) : activeRows.length > 0 ? (
            <div className="space-y-2">
              {activeRows.map((row) => {
                const rid = String(row.id ?? '');
                return (
                  <div
                    key={rid}
                    className="rounded-lg border border-zinc-800 bg-[#18181b] p-3 flex items-start justify-between gap-3"
                  >
                    <pre className="text-[11px] font-mono text-zinc-200 overflow-x-auto whitespace-pre-wrap">
                      {JSON.stringify(row, null, 2)}
                    </pre>
                    <button
                      type="button"
                      onClick={() => void handleDeleteRecord(rid)}
                      title="删除此记录"
                      className="p-1.5 rounded text-zinc-500 hover:text-red-400 hover:bg-zinc-800 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-lg border border-zinc-800 bg-[#18181b] p-4 text-zinc-500">
              当前集合为空。在页面操作生成的应用或下方手动插入一条记录即可立即同步至 Neon Postgres。
            </div>
          )}

          {/* Manual Insert Box */}
          <div className="rounded-xl border border-zinc-800 bg-[#18181b] p-3 space-y-2">
            <div className="font-medium text-zinc-200 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 text-blue-400" />
              手动新增测试记录
            </div>
            {!activeCollection && (
              <input
                type="text"
                value={newCollection}
                onChange={(e) => setNewCollection(e.target.value)}
                placeholder="集合名称 (例如 todos)"
                className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-zinc-100 focus:outline-none focus:border-blue-500"
              />
            )}
            <textarea
              rows={4}
              value={newJson}
              onChange={(e) => setNewJson(e.target.value)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 p-2 font-mono text-[11px] text-zinc-100 focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleCreate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3 py-1.5 font-medium text-white"
            >
              {submitting ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Plus className="w-3 h-3" />
              )}
              写入云端数据库
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
