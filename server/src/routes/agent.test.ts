import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

function setup(callModel = vi.fn()) {
  const app = createApp(createDb(':memory:'), {
    fetchCard: vi.fn(),
    autocomplete: vi.fn(),
    callModel
  });
  return { app, callModel };
}

async function seed(app: ReturnType<typeof setup>['app'], withKey = true) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  if (withKey) {
    await app.request('/api/settings/agent', json({ apiKey: 'sk-test' }, 'PUT'));
  }
  return cube.id as number;
}

describe('agent route', () => {
  it('400s when no key is configured', async () => {
    const { app } = setup();
    const cubeId = await seed(app, false);
    const res = await app.request(
      `/api/cubes/${cubeId}/agent`,
      json({ messages: [{ role: 'user', content: 'hi' }] })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/key/i);
  });

  it('runs a turn and returns reply + proposals', async () => {
    const callModel = vi.fn().mockResolvedValue({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'Consider more removal.' }]
    });
    const { app } = setup(callModel);
    const cubeId = await seed(app);
    const res = await app.request(
      `/api/cubes/${cubeId}/agent`,
      json({ messages: [{ role: 'user', content: 'advice?' }] })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: 'Consider more removal.', proposals: [] });
    expect(callModel.mock.calls[0][0]).toBe('sk-test');
  });

  it('502s with an error payload when the model call fails', async () => {
    const callModel = vi.fn().mockRejectedValue(new Error('Anthropic API error 529'));
    const { app } = setup(callModel);
    const cubeId = await seed(app);
    const res = await app.request(
      `/api/cubes/${cubeId}/agent`,
      json({ messages: [{ role: 'user', content: 'hi' }] })
    );
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/529/);
  });

  it('404s on unknown cube', async () => {
    const { app } = setup();
    expect((await app.request('/api/cubes/9/agent', json({ messages: [] }))).status).toBe(404);
  });
});
