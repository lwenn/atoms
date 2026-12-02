/**
 * OpenAI-compatible Thinking Mode (`reasoning_content`) fetch wrapper.
 *
 * Models running in thinking/reasoning mode (e.g. DeepSeek reasoner/thinking,
 * Qwen/Kimi thinking endpoints) return `reasoning_content` alongside `tool_calls`
 * on assistant turns and require `reasoning_content` to be passed back on those
 * assistant messages in subsequent multi-step tool-calling requests.
 *
 * `@ai-sdk/openai-compatible@^0.2.0` drops `reasoning_content` when serializing
 * assistant tool-call messages across `maxSteps` iterations. This wrapper:
 * 1. Inspects streaming SSE and non-streaming JSON responses with zero delay
 *    and caches `reasoning_content` keyed by each emitted `tool_call.id`.
 * 2. Re-injects the cached `reasoning_content` into matching outgoing assistant
 *    messages that contain `tool_calls`.
 * 3. Acts as a no-op pass-through for non-thinking models (no extra vendor
 *    fields are ever added).
 */

const MAX_CACHE_ENTRIES = 500;

interface ReasoningCache {
  set(toolCallId: string, reasoning: string): void;
  get(toolCallId: string): string | undefined;
  has(toolCallId: string): boolean;
}

function createBoundedReasoningCache(maxEntries = MAX_CACHE_ENTRIES): ReasoningCache {
  const store = new Map<string, string>();
  return {
    set(toolCallId: string, reasoning: string) {
      if (store.has(toolCallId)) {
        store.delete(toolCallId);
      }
      store.set(toolCallId, reasoning);
      while (store.size > maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey === undefined) break;
        store.delete(oldestKey);
      }
    },
    get(toolCallId: string) {
      return store.get(toolCallId);
    },
    has(toolCallId: string) {
      return store.has(toolCallId);
    },
  };
}

function stripTransferHeaders(headers: Headers): Headers {
  const next = new Headers(headers);
  next.delete('content-encoding');
  next.delete('content-length');
  return next;
}

function stripContentLengthFromInitHeaders(
  headers: HeadersInit | undefined
): HeadersInit | undefined {
  if (!headers) return headers;
  const next = new Headers(headers);
  if (!next.has('content-length')) return headers;
  next.delete('content-length');
  return next;
}

function injectReasoningIntoRequestBody(
  body: string,
  cache: ReasoningCache
): { body: string; mutated: boolean } {
  if (!body.includes('"tool_calls"') || !body.includes('"messages"')) {
    return { body, mutated: false };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return { body, mutated: false };
  }

  if (!Array.isArray(parsed.messages)) {
    return { body, mutated: false };
  }

  let mutated = false;
  for (const msg of parsed.messages) {
    if (!msg || typeof msg !== 'object') continue;
    const record = msg as Record<string, unknown>;
    if (
      record.role !== 'assistant' ||
      !Array.isArray(record.tool_calls) ||
      record.tool_calls.length === 0 ||
      record.reasoning_content !== undefined
    ) {
      continue;
    }

    for (const tc of record.tool_calls) {
      if (!tc || typeof tc !== 'object') continue;
      const id = (tc as Record<string, unknown>).id;
      if (typeof id === 'string' && cache.has(id)) {
        record.reasoning_content = cache.get(id);
        mutated = true;
        break;
      }
    }
  }

  return mutated ? { body: JSON.stringify(parsed), mutated: true } : { body, mutated: false };
}

function inspectSseResponse(response: Response, cache: ReasoningCache): Response {
  if (!response.body) return response;

  const decoder = new TextDecoder('utf-8');
  let lineBuffer = '';
  let sawReasoningField = false;
  let reasoningContent = '';
  const toolCallIds = new Set<string>();

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      return;
    }

    const choices = parsed.choices;
    if (!Array.isArray(choices) || choices.length === 0) return;
    const first = choices[0] as Record<string, unknown> | undefined;
    const delta = first?.delta as Record<string, unknown> | undefined;
    if (!delta || typeof delta !== 'object') return;

    if (typeof delta.reasoning_content === 'string') {
      sawReasoningField = true;
      reasoningContent += delta.reasoning_content;
    } else if (typeof delta.reasoning === 'string') {
      sawReasoningField = true;
      reasoningContent += delta.reasoning;
    }

    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        if (!tc || typeof tc !== 'object') continue;
        const id = (tc as Record<string, unknown>).id;
        if (typeof id === 'string' && id.length > 0) {
          toolCallIds.add(id);
        }
      }
    }
  };

  const persistIfNeeded = () => {
    if (!sawReasoningField || toolCallIds.size === 0) return;
    for (const id of toolCallIds) {
      cache.set(id, reasoningContent);
    }
  };

  const transform = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      lineBuffer += decoder.decode(chunk, { stream: true });
      const lines = lineBuffer.split('\n');
      lineBuffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
      controller.enqueue(chunk);
    },
    flush() {
      lineBuffer += decoder.decode();
      if (lineBuffer.length > 0) {
        for (const line of lineBuffer.split('\n')) {
          processLine(line);
        }
      }
      persistIfNeeded();
    },
  });

  return new Response(response.body.pipeThrough(transform), {
    status: response.status,
    statusText: response.statusText,
    headers: stripTransferHeaders(response.headers),
  });
}

async function inspectJsonResponse(
  response: Response,
  cache: ReasoningCache
): Promise<Response> {
  const rawText = await response.text();
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const choices = parsed.choices;
    if (Array.isArray(choices) && choices.length > 0) {
      const first = choices[0] as Record<string, unknown> | undefined;
      const message = first?.message as Record<string, unknown> | undefined;
      if (message && typeof message === 'object') {
        const reasoning =
          typeof message.reasoning_content === 'string'
            ? message.reasoning_content
            : typeof message.reasoning === 'string'
              ? message.reasoning
              : undefined;
        if (reasoning !== undefined && Array.isArray(message.tool_calls)) {
          for (const tc of message.tool_calls) {
            if (!tc || typeof tc !== 'object') continue;
            const id = (tc as Record<string, unknown>).id;
            if (typeof id === 'string' && id.length > 0) {
              cache.set(id, reasoning);
            }
          }
        }
      }
    }
  } catch {
    // Non-JSON or malformed payload; return untouched text
  }

  return new Response(rawText, {
    status: response.status,
    statusText: response.statusText,
    headers: stripTransferHeaders(response.headers),
  });
}

export function createReasoningCompatibleFetch(
  baseFetch: typeof fetch = globalThis.fetch
): typeof fetch {
  const cache = createBoundedReasoningCache();

  return async (input, init) => {
    let nextInit = init;
    if (init && typeof init.body === 'string') {
      const injected = injectReasoningIntoRequestBody(init.body, cache);
      if (injected.mutated) {
        nextInit = {
          ...init,
          headers: stripContentLengthFromInitHeaders(init.headers),
          body: injected.body,
        };
      }
    }

    const response = await baseFetch(input, nextInit);
    if (!response.ok) return response;

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.includes('text/event-stream')) {
      return inspectSseResponse(response, cache);
    }
    if (contentType.includes('application/json')) {
      return inspectJsonResponse(response, cache);
    }
    return response;
  };
}
