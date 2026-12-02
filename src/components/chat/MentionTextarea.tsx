'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import {
  applyMentionSelection,
  detectActiveMention,
  filterMentionAgents,
  type AgentMentionOption,
} from '@/components/chat/mention-utils';

interface MentionTextareaProps {
  value: string;
  onChange: (nextValue: string) => void;
  onSubmit: () => void;
  rows?: number;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  popupPlacement?: 'top' | 'bottom';
  textareaRef?: RefObject<HTMLTextAreaElement | null>;
}

export function MentionTextarea({
  value,
  onChange,
  onSubmit,
  rows = 2,
  disabled = false,
  placeholder,
  className = '',
  popupPlacement = 'top',
  textareaRef,
}: MentionTextareaProps) {
  const internalRef = useRef<HTMLTextAreaElement | null>(null);
  const ref = textareaRef ?? internalRef;

  const [cursorPos, setCursorPos] = useState<number>(value.length);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const activeMention = useMemo(
    () => (disabled ? null : detectActiveMention(value, cursorPos)),
    [cursorPos, disabled, value]
  );

  const mentionKey = activeMention
    ? `${activeMention.start}:${activeMention.query}`
    : null;

  const matches = useMemo(
    () => (activeMention ? filterMentionAgents(activeMention.query) : []),
    [activeMention]
  );

  const isOpen = Boolean(
    activeMention && matches.length > 0 && dismissedKey !== mentionKey
  );

  useEffect(() => {
    setSelectedIndex(0);
  }, [mentionKey]);

  // Keep cursor position synced when value changes externally (e.g. clicking @ trigger button)
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (document.activeElement === el) {
      setCursorPos(el.selectionStart ?? value.length);
    } else {
      setCursorPos(value.length);
    }
  }, [ref, value]);

  function syncCursorFromElement(el: HTMLTextAreaElement | null) {
    if (!el) return;
    setCursorPos(el.selectionStart ?? el.value.length);
  }

  function selectOption(option: AgentMentionOption) {
    if (!activeMention) return;
    const { nextValue, nextCursor } = applyMentionSelection(
      value,
      activeMention.start,
      cursorPos,
      option.label
    );
    setDismissedKey(null);
    onChange(nextValue);
    setCursorPos(nextCursor);
    requestAnimationFrame(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (isOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((idx) => (idx + 1) % matches.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((idx) => (idx - 1 + matches.length) % matches.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        const picked = matches[selectedIndex] ?? matches[0];
        if (picked) selectOption(picked);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setDismissedKey(mentionKey);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    }
  }

  return (
    <div className="relative w-full">
      {isOpen && (
        <div
          role="listbox"
          aria-label="选择团队角色"
          className={`absolute left-0 right-0 z-30 rounded-xl border border-zinc-700/90 bg-[#18181b] shadow-2xl shadow-black/70 overflow-hidden ${
            popupPlacement === 'top' ? 'bottom-full mb-2' : 'top-full mt-2'
          }`}
        >
          <div className="px-3 py-1.5 border-b border-zinc-800 bg-[#141417] flex items-center justify-between text-[11px] text-zinc-400">
            <span>选择智能体角色（@ 点名直达）</span>
            <span className="hidden sm:inline text-zinc-500">
              ↑↓ 选择 · Enter/Tab 确认 · Esc 关闭
            </span>
          </div>
          <div className="p-1 max-h-60 overflow-y-auto space-y-0.5">
            {matches.map((opt, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectOption(opt);
                  }}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors ${
                    active
                      ? 'bg-blue-600/20 border border-blue-500/30 text-zinc-100'
                      : 'border border-transparent text-zinc-300 hover:bg-zinc-800/70'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${opt.badgeClass}`}
                  >
                    {opt.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-white">
                        @{opt.label}
                      </span>
                      <span className="text-[11px] text-zinc-400">
                        {opt.roleTitle}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate">
                      {opt.description}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <textarea
        ref={ref}
        value={value}
        onChange={(e) => {
          setDismissedKey(null);
          setCursorPos(e.target.selectionStart ?? e.target.value.length);
          onChange(e.target.value);
        }}
        onClick={(e) => syncCursorFromElement(e.currentTarget)}
        onFocus={(e) => syncCursorFromElement(e.currentTarget)}
        onKeyUp={(e) => syncCursorFromElement(e.currentTarget)}
        onKeyDown={handleKeyDown}
        rows={rows}
        disabled={disabled}
        placeholder={placeholder}
        className={className}
      />
    </div>
  );
}
