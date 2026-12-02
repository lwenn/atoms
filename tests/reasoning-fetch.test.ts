import { describe, expect, it } from 'vitest';
import { createReasoningCompatibleFetch } from '@/lib/agents/reasoning-fetch';

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'content-type': 'text/event-stream; charset=utf-8' },
  });
}

describe('createReasoningCompatibleFetch', () => {
  it('captures reasoning_content from SSE tool-call turns and re-injects it on the next step', async () => {
    const capturedBodies: string[] = [];
    let callCount = 0;

    const mockFetch: typeof fetch = async (_input, init) => {
      callCount += 1;
      if (typeof init?.body === 'string') {
        capturedBodies.push(init.body);
      }

      if (callCount === 1) {
        return makeSseResponse([
          'data: {"choices":[{"delta":{"reasoning_content":"Step 1: plan "}}]}\n\n',
          'data: {"choices":[{"delta":{"reasoning_content":"the file layout."}}]}\n\n',
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_write_1","type":"function","function":{"name":"writeFiles","arguments":"{}"}}]}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }

      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'Done!' } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const wrappedFetch = createReasoningCompatibleFetch(mockFetch);

    // Step 1: stream response and consume it completely
    const res1 = await wrappedFetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'Build a counter app' }],
      }),
    });
    const text1 = await res1.text();
    expect(text1).toContain('call_write_1');

    // Step 2: AI SDK sends assistant(tool_calls) + tool(result) without reasoning_content
    await wrappedFetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': '123',
      },
      body: JSON.stringify({
        messages: [
          { role: 'user', content: 'Build a counter app' },
          {
            role: 'assistant',
            content: '',
            tool_calls: [
              {
                id: 'call_write_1',
                type: 'function',
                function: { name: 'writeFiles', arguments: '{}' },
              },
            ],
          },
          { role: 'tool', tool_call_id: 'call_write_1', content: '{"ok":true}' },
        ],
      }),
    });

    expect(capturedBodies).toHaveLength(2);
    const step2Payload = JSON.parse(capturedBodies[1]) as {
      messages: Array<Record<string, unknown>>;
    };
    expect(step2Payload.messages[1].reasoning_content).toBe(
      'Step 1: plan the file layout.'
    );
  });

  it('captures reasoning_content from non-streaming JSON responses', async () => {
    const capturedBodies: string[] = [];
    let callCount = 0;

    const mockFetch: typeof fetch = async (_input, init) => {
      callCount += 1;
      if (typeof init?.body === 'string') {
        capturedBodies.push(init.body);
      }

      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: null,
                  reasoning_content: 'Need to inspect route.',
                  tool_calls: [
                    {
                      id: 'call_json_1',
                      type: 'function',
                      function: { name: 'routeTask', arguments: '{}' },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'ok' } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const wrappedFetch = createReasoningCompatibleFetch(mockFetch);

    const res1 = await wrappedFetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    });
    const json1 = (await res1.json()) as { choices: unknown[] };
    expect(json1.choices).toHaveLength(1);

    await wrappedFetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({
        messages: [
          { role: 'user', content: 'hi' },
          {
            role: 'assistant',
            tool_calls: [{ id: 'call_json_1', type: 'function', function: {} }],
          },
          { role: 'tool', tool_call_id: 'call_json_1', content: 'ok' },
        ],
      }),
    });

    const step2Payload = JSON.parse(capturedBodies[1]) as {
      messages: Array<Record<string, unknown>>;
    };
    expect(step2Payload.messages[1].reasoning_content).toBe('Need to inspect route.');
  });

  it('acts as a no-op for non-thinking models without reasoning_content', async () => {
    const capturedBodies: string[] = [];
    let callCount = 0;

    const mockFetch: typeof fetch = async (_input, init) => {
      callCount += 1;
      if (typeof init?.body === 'string') {
        capturedBodies.push(init.body);
      }

      if (callCount === 1) {
        return makeSseResponse([
          'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_plain_1","type":"function","function":{"name":"writeFiles","arguments":"{}"}}]}}]}\n\n',
          'data: [DONE]\n\n',
        ]);
      }

      return new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const wrappedFetch = createReasoningCompatibleFetch(mockFetch);

    const res1 = await wrappedFetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
    });
    await res1.text();

    const step2Body = JSON.stringify({
      messages: [
        { role: 'user', content: 'hi' },
        {
          role: 'assistant',
          tool_calls: [{ id: 'call_plain_1', type: 'function', function: {} }],
        },
        { role: 'tool', tool_call_id: 'call_plain_1', content: 'ok' },
      ],
    });

    await wrappedFetch('https://api.example.com/v1/chat/completions', {
      method: 'POST',
      body: step2Body,
    });

    expect(capturedBodies[1]).toBe(step2Body);
  });
});
