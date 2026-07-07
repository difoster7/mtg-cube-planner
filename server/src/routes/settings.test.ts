import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';

function setup() {
  return createApp(createDb(':memory:'), { fetchCard: vi.fn(), autocomplete: vi.fn() });
}

describe('agent settings', () => {
  it('reports hasKey=false, stores a key, never echoes it', async () => {
    const app = setup();
    expect(await (await app.request('/api/settings/agent')).json()).toEqual({ hasKey: false });

    const put = await app.request('/api/settings/agent', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey: 'sk-ant-test123' })
    });
    expect(put.status).toBe(200);
    const putBody = await put.json();
    expect(putBody).toEqual({ hasKey: true });
    expect(JSON.stringify(putBody)).not.toContain('sk-ant');

    expect(await (await app.request('/api/settings/agent')).json()).toEqual({ hasKey: true });
  });

  it('400s on empty key', async () => {
    const app = setup();
    const res = await app.request('/api/settings/agent', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey: '  ' })
    });
    expect(res.status).toBe(400);
  });
});
