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

  it('runs a turn and returns reply, proposals, and sessionId', async () => {
    const { app } = setup(successQuery('Consider more removal.', 'sess-42'));
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'advice?' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      reply: 'Consider more removal.',
      proposals: [],
      sessionId: 'sess-42'
    });
  });

  it('502s with an error payload when the query fails', async () => {
    const failing: AgentDeps['runQuery'] = () =>
      (async function* () {
        throw new Error('Claude usage limit reached');
        yield msg({});
      })();
    const { app } = setup(failing);
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'hi' }));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/usage limit/i);
  });

  it('404s on unknown cube', async () => {
    const { app } = setup();
    expect((await app.request('/api/cubes/9/agent', json({ message: 'hi' }))).status).toBe(404);
  });
});
