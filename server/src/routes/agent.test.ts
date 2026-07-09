import { describe, expect, it, vi } from 'vitest';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AgentDeps } from '../agent/agent';
import { createApp } from '../app';
import { createDb } from '../db/index';

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;

function parseSSE(text: string): { event: string; data: Record<string, unknown> }[] {
  return text
    .split(/\n\n/)
    .filter((frame) => frame.includes('data:'))
    .map((frame) => ({
      event: /event: (.+)/.exec(frame)?.[1] ?? 'message',
      data: JSON.parse(/data: (.+)/.exec(frame)![1]) as Record<string, unknown>
    }));
}

function successQuery(reply: string, sessionId = 'sess-1'): AgentDeps['runQuery'] {
  return () =>
    (async function* () {
      yield msg({ type: 'system', subtype: 'init', session_id: sessionId });
      yield msg({ type: 'result', subtype: 'success', result: reply });
    })();
}

function setup(runQuery: AgentDeps['runQuery'] = successQuery('ok')) {
  const app = createApp(createDb(':memory:'), {
    fetchCard: vi.fn(),
    autocomplete: vi.fn(),
    runQuery
  });
  return { app };
}

async function seed(app: ReturnType<typeof setup>['app'], withToken = true) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  if (withToken) {
    await app.request('/api/settings/agent', json({ token: 'sk-ant-oat-test' }, 'PUT'));
  }
  return cube.id as number;
}

describe('agent route', () => {
  it('400s when no token is configured', async () => {
    const { app } = setup();
    const cubeId = await seed(app, false);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'hi' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/token/i);
  });

  it('400s when message is missing', async () => {
    const { app } = setup();
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({}));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/message/i);
  });

  it('streams a turn as SSE ending with a done frame', async () => {
    const { app } = setup(successQuery('Consider more removal.', 'sess-42'));
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'advice?' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const frames = parseSSE(await res.text());
    expect(frames.at(-1)).toEqual({
      event: 'done',
      data: { reply: 'Consider more removal.', proposals: [], sessionId: 'sess-42' }
    });
  });

  it('forwards stream events as SSE frames before done', async () => {
    const streaming: AgentDeps['runQuery'] = () =>
      (async function* () {
        yield msg({ type: 'system', subtype: 'init', session_id: 's1' });
        yield msg({
          type: 'stream_event',
          event: {
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'tool_use', id: 't1', name: 'mcp__cube__get_cube', input: {} }
          }
        });
        yield msg({
          type: 'stream_event',
          event: {
            type: 'content_block_delta',
            index: 1,
            delta: { type: 'text_delta', text: 'Hello' }
          }
        });
        yield msg({ type: 'result', subtype: 'success', result: 'Hello there.' });
      })();
    const { app } = setup(streaming);
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'hi' }));
    const frames = parseSSE(await res.text());
    expect(frames).toEqual([
      { event: 'tool', data: { type: 'tool', name: 'mcp__cube__get_cube' } },
      { event: 'text', data: { type: 'text', text: 'Hello' } },
      {
        event: 'done',
        data: { reply: 'Hello there.', proposals: [], sessionId: 's1' }
      }
    ]);
  });

  it('reports query failure as an in-band error frame', async () => {
    const failing: AgentDeps['runQuery'] = () =>
      (async function* () {
        throw new Error('Claude usage limit reached');
        yield msg({});
      })();
    const { app } = setup(failing);
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'hi' }));
    expect(res.status).toBe(200);
    const frames = parseSSE(await res.text());
    expect(frames.at(-1)?.event).toBe('error');
    expect(String((frames.at(-1)?.data as { error: string }).error)).toMatch(/usage limit/i);
  });

  it('404s on unknown cube', async () => {
    const { app } = setup();
    expect((await app.request('/api/cubes/9/agent', json({ message: 'hi' }))).status).toBe(404);
  });
});
