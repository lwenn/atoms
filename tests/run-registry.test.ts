import { afterEach, describe, expect, it } from 'vitest';
import {
  abortActiveRun,
  completeActiveRun,
  createActiveRun,
  createRunSseResponse,
  getActiveRun,
  pushRunEvent,
  subscribeToActiveRun,
} from '../src/lib/agents/run-registry';
import type { ChatStreamEvent } from '../src/types/chat';

const TEST_PROJECTS = ['proj-coalesce', 'proj-replay', 'proj-stop', 'proj-sse'];

afterEach(() => {
  for (const id of TEST_PROJECTS) {
    completeActiveRun(id);
  }
});

describe('Active run registry & decoupled SSE helpers', () => {
  it('coalesces consecutive text-delta chunks and updates tool-step entries in place', () => {
    const id = 'proj-coalesce';
    const run = createActiveRun(id);

    pushRunEvent(id, { type: 'agent-start', messageId: 'm1', agent: 'alex' });
    pushRunEvent(id, { type: 'text-delta', messageId: 'm1', delta: 'Hello ' });
    pushRunEvent(id, { type: 'text-delta', messageId: 'm1', delta: 'world!' });
    pushRunEvent(id, {
      type: 'tool-step',
      messageId: 'm1',
      step: { id: 's1', tool: 'writeFiles', label: 'Writing...', status: 'running' },
    });
    pushRunEvent(id, {
      type: 'tool-step',
      messageId: 'm1',
      step: {
        id: 's1',
        tool: 'writeFiles',
        label: '写入 1 个文件',
        status: 'done',
        durationMs: 120,
      },
    });
    pushRunEvent(id, { type: 'text-delta', messageId: 'm1', delta: 'Done.' });

    expect(run.events).toHaveLength(4);
    expect(run.events[0]).toEqual({
      type: 'agent-start',
      messageId: 'm1',
      agent: 'alex',
    });
    expect(run.events[1]).toEqual({
      type: 'text-delta',
      messageId: 'm1',
      delta: 'Hello world!',
    });
    expect(run.events[2]).toEqual({
      type: 'tool-step',
      messageId: 'm1',
      step: {
        id: 's1',
        tool: 'writeFiles',
        label: '写入 1 个文件',
        status: 'done',
        durationMs: 120,
      },
    });
    expect(run.events[3]).toEqual({
      type: 'text-delta',
      messageId: 'm1',
      delta: 'Done.',
    });
  });

  it('replays buffered events and delivers live events without aborting run when client unsubscribes', () => {
    const id = 'proj-replay';
    const run = createActiveRun(id);
    pushRunEvent(id, { type: 'agent-start', messageId: 'm1', agent: 'emma' });
    pushRunEvent(id, { type: 'text-delta', messageId: 'm1', delta: 'Spec ' });

    const live: Array<ChatStreamEvent | null> = [];
    const sub = subscribeToActiveRun(id, (ev) => live.push(ev));
    expect(sub).not.toBeNull();
    expect(sub!.replay).toEqual([
      { type: 'agent-start', messageId: 'm1', agent: 'emma' },
      { type: 'text-delta', messageId: 'm1', delta: 'Spec ' },
    ]);

    pushRunEvent(id, { type: 'text-delta', messageId: 'm1', delta: 'ready.' });
    expect(live).toEqual([
      { type: 'text-delta', messageId: 'm1', delta: 'ready.' },
    ]);

    sub!.unsubscribe();
    expect(run.abortController.signal.aborted).toBe(false);
    expect(getActiveRun(id)).toBe(run);

    pushRunEvent(id, { type: 'handoff', from: 'emma', to: 'alex' });
    expect(live).toHaveLength(1);
  });

  it('aborts active run explicitly via abortActiveRun and closes subscribers cleanly on completeActiveRun', () => {
    const id = 'proj-stop';
    const run = createActiveRun(id);
    const seen: Array<ChatStreamEvent | null> = [];
    subscribeToActiveRun(id, (ev) => seen.push(ev));

    expect(abortActiveRun(id)).toBe(true);
    expect(run.abortController.signal.aborted).toBe(true);

    completeActiveRun(id);
    expect(seen).toEqual([null]);
    expect(getActiveRun(id)).toBeUndefined();
    expect(abortActiveRun(id)).toBe(false);
  });

  it('detaches SSE HTTP client on clientSignal abort while keeping active run alive', async () => {
    const id = 'proj-sse';
    const run = createActiveRun(id);
    pushRunEvent(id, { type: 'sandbox-waking' });

    const clientController = new AbortController();
    const res = createRunSseResponse(id, clientController.signal);
    expect(res).not.toBeNull();

    const reader = res!.body!.getReader();
    const firstChunk = await reader.read();
    expect(firstChunk.done).toBe(false);
    expect(new TextDecoder().decode(firstChunk.value)).toContain('sandbox-waking');

    // Simulates navigating away from project in browser
    clientController.abort('navigated_away');
    const afterAbort = await reader.read();
    expect(afterAbort.done).toBe(true);

    // Server run remains alive and un-aborted
    expect(run.abortController.signal.aborted).toBe(false);
    expect(getActiveRun(id)).toBe(run);
  });
});
