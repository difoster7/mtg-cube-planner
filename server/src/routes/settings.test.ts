import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';

function setup() {
  return createApp(createDb(':memory:'), { fetchCard: vi.fn(), autocomplete: vi.fn() });
}

describe('agent settings', () => {
  it('reports hasToken=false, stores a token, never echoes it', async () => {
    const app = setup();
    expect(await (await app.request('/api/settings/agent')).json()).toEqual({ hasToken: false });

    const put = await app.request('/api/settings/agent', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'sk-ant-oat-test123' })
    });
    expect(put.status).toBe(200);
    const putBody = await put.json();
    expect(putBody).toEqual({ hasToken: true });
    expect(JSON.stringify(putBody)).not.toContain('sk-ant');

    expect(await (await app.request('/api/settings/agent')).json()).toEqual({ hasToken: true });
  });

  it('400s on empty token', async () => {
    const app = setup();
    const res = await app.request('/api/settings/agent', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: '  ' })
    });
    expect(res.status).toBe(400);
  });
});
