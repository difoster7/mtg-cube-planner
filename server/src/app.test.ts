import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import { createDb } from './db/index';

describe('app', () => {
  it('responds to health check', async () => {
    const res = await createApp(createDb(':memory:')).request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('returns json 404 for unknown api paths', async () => {
    const res = await createApp(createDb(':memory:')).request('/api/nope');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'not found' });
  });
});
