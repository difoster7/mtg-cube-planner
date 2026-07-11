import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';

function testApp() {
  return createApp(createDb(':memory:'));
}

function post(app: ReturnType<typeof testApp>, path: string, body: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}

describe('cube CRUD', () => {
  it('creates and lists cubes', async () => {
    const app = testApp();
    const created = await post(app, '/api/cubes', { name: 'Vintage Cube' });
    expect(created.status).toBe(201);
    const cube = await created.json();
    expect(cube.name).toBe('Vintage Cube');

    const list = await app.request('/api/cubes');
    expect(await list.json()).toHaveLength(1);
  });

  it('rejects cubes without a name', async () => {
    const res = await post(testApp(), '/api/cubes', {});
    expect(res.status).toBe(400);
  });

  it('gets a cube by id and 404s on missing', async () => {
    const app = testApp();
    const { id } = await (await post(app, '/api/cubes', { name: 'X' })).json();
    expect((await app.request(`/api/cubes/${id}`)).status).toBe(200);
    expect((await app.request('/api/cubes/999')).status).toBe(404);
  });

  it('deletes a cube', async () => {
    const app = testApp();
    const { id } = await (await post(app, '/api/cubes', { name: 'X' })).json();
    expect((await app.request(`/api/cubes/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await app.request(`/api/cubes/${id}`)).status).toBe(404);
  });

  it('PATCH accepts agentInstructions alone and alongside notes', async () => {
    const app = testApp();
    const cube = await (await post(app, '/api/cubes', { name: 'C' })).json();

    const solo = await app.request(`/api/cubes/${cube.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentInstructions: 'Prefer budget cards.' })
    });
    expect(solo.status).toBe(200);
    const soloBody = await solo.json();
    expect(soloBody.agentInstructions).toBe('Prefer budget cards.');
    expect(soloBody.notes).toBe('');

    const both = await app.request(`/api/cubes/${cube.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ notes: 'primer', agentInstructions: '2HG cube.' })
    });
    expect(await both.json()).toMatchObject({ notes: 'primer', agentInstructions: '2HG cube.' });
  });

  it('PATCH 400s when neither field is present or a field is mistyped', async () => {
    const app = testApp();
    const cube = await (await post(app, '/api/cubes', { name: 'C' })).json();
    expect(
      (
        await app.request(`/api/cubes/${cube.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({})
        })
      ).status
    ).toBe(400);
    expect(
      (
        await app.request(`/api/cubes/${cube.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ agentInstructions: 5 })
        })
      ).status
    ).toBe(400);
  });
});
