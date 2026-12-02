import type { ChatStreamEvent } from '@/types/chat';

export interface ActiveRun {
  projectId: string;
  abortController: AbortController;
  events: ChatStreamEvent[];
  subscribers: Set<(ev: ChatStreamEvent | null) => void>;
  done: boolean;
  startedAt: number;
}

const REGISTRY_SYMBOL = Symbol.for('atoms.activeRuns');
const MAX_BUFFERED_EVENTS = 400;

function getRunMap(): Map<string, ActiveRun> {
  const g = globalThis as unknown as Record<symbol, Map<string, ActiveRun> | undefined>;
  if (!g[REGISTRY_SYMBOL]) {
    g[REGISTRY_SYMBOL] = new Map<string, ActiveRun>();
  }
  return g[REGISTRY_SYMBOL];
}

function cloneEvent(event: ChatStreamEvent): ChatStreamEvent {
  if (event.type === 'tool-step') {
    return { ...event, step: { ...event.step } };
  }
  if (event.type === 'plan-card') {
    return {
      ...event,
      plan: {
        ...event.plan,
        features: [...event.plan.features],
        routes: [...event.plan.routes],
        collections: [...event.plan.collections],
      },
    };
  }
  return { ...event };
}

export function createActiveRun(projectId: string): ActiveRun {
  const map = getRunMap();
  const prev = map.get(projectId);
  if (prev && !prev.done) {
    prev.done = true;
    for (const sub of [...prev.subscribers]) {
      try {
        sub(null);
      } catch {
        // ignore subscriber errors
      }
    }
    prev.subscribers.clear();
  }

  const run: ActiveRun = {
    projectId,
    abortController: new AbortController(),
    events: [],
    subscribers: new Set(),
    done: false,
    startedAt: Date.now(),
  };
  map.set(projectId, run);
  return run;
}

export function getActiveRun(projectId: string): ActiveRun | undefined {
  const run = getRunMap().get(projectId);
  if (!run || run.done) return undefined;
  return run;
}

export function pushRunEvent(projectId: string, event: ChatStreamEvent): void {
  const run = getActiveRun(projectId);
  if (!run) return;

  if (event.type === 'text-delta') {
    const last = run.events[run.events.length - 1];
    if (last && last.type === 'text-delta' && last.messageId === event.messageId) {
      last.delta += event.delta;
    } else {
      run.events.push({ ...event });
    }
  } else if (event.type === 'tool-step') {
    const idx = run.events.findIndex(
      (e) =>
        e.type === 'tool-step' &&
        e.messageId === event.messageId &&
        e.step.id === event.step.id
    );
    if (idx >= 0) {
      run.events[idx] = cloneEvent(event);
    } else {
      run.events.push(cloneEvent(event));
    }
  } else {
    run.events.push(cloneEvent(event));
  }

  while (run.events.length > MAX_BUFFERED_EVENTS) {
    const chunkIdx = run.events.findIndex((e) => e.type === 'terminal-chunk');
    if (chunkIdx >= 0) {
      run.events.splice(chunkIdx, 1);
    } else {
      run.events.shift();
    }
  }

  for (const sub of [...run.subscribers]) {
    try {
      sub(event);
    } catch {
      run.subscribers.delete(sub);
    }
  }
}

export function completeActiveRun(projectId: string): void {
  const map = getRunMap();
  const run = map.get(projectId);
  if (!run) return;

  run.done = true;
  for (const sub of [...run.subscribers]) {
    try {
      sub(null);
    } catch {
      // ignore subscriber errors
    }
  }
  run.subscribers.clear();
  if (map.get(projectId) === run) {
    map.delete(projectId);
  }
}

export function subscribeToActiveRun(
  projectId: string,
  onEvent: (ev: ChatStreamEvent | null) => void
): { replay: ChatStreamEvent[]; unsubscribe: () => void } | null {
  const run = getActiveRun(projectId);
  if (!run) return null;

  const replay = run.events.map(cloneEvent);
  run.subscribers.add(onEvent);

  return {
    replay,
    unsubscribe: () => {
      run.subscribers.delete(onEvent);
    },
  };
}

export function abortActiveRun(projectId: string): boolean {
  const run = getActiveRun(projectId);
  if (!run) return false;
  if (!run.abortController.signal.aborted) {
    run.abortController.abort('user_stop');
  }
  return true;
}

export const SSE_RESPONSE_HEADERS = {
  'Content-Type': 'text/event-stream; charset=utf-8',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  'X-Accel-Buffering': 'no',
} as const;

export function createRunSseResponse(
  projectId: string,
  clientSignal?: AbortSignal
): Response | null {
  if (!getActiveRun(projectId)) return null;

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
      let unsubscribe = () => {};

      const closeListener = () => {
        if (closed) return;
        closed = true;
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        unsubscribe();
        clientSignal?.removeEventListener('abort', closeListener);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      cleanup = closeListener;

      const sendRaw = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closeListener();
        }
      };

      const sendEvent = (ev: ChatStreamEvent | null) => {
        if (ev === null) {
          closeListener();
          return;
        }
        sendRaw(`data: ${JSON.stringify(ev)}\n\n`);
      };

      const subscription = subscribeToActiveRun(projectId, sendEvent);
      if (!subscription) {
        closeListener();
        return;
      }
      unsubscribe = subscription.unsubscribe;

      if (clientSignal?.aborted) {
        closeListener();
        return;
      }

      clientSignal?.addEventListener('abort', closeListener, { once: true });

      heartbeatTimer = setInterval(() => {
        sendRaw(': heartbeat\n\n');
      }, 15_000);

      for (const bufferedEvent of subscription.replay) {
        if (closed) break;
        sendEvent(bufferedEvent);
      }
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: SSE_RESPONSE_HEADERS,
  });
}
