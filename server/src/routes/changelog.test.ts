import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';
import type { CardRow } from '../scryfall/map';

const boltRow: CardRow = {
  scryfallId: 'abc-123',
  name: 'Lightning Bolt',
  manaCost: '{R}',
  manaValue: 1,
  colors: '["R"]',
  colorIdentity: '["R"]',
  typeLine: 'Instant',
  oracleText: 'Deals 3 damage.',
  rarity: 'common',
  set: 'lea',
  imageSmall: 's',
  imageNormal: 'n',
  priceUsd: '1.50',
  json: '{}'
};

function setup() {
  return createApp(createDb(':memory:'), {
    fetchCard: vi.fn().mockResolvedValue(boltRow),
    autocomplete: vi.fn()
  });
}

const json = (body: unknown) => ({
  method: 'POST' as const,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

async function seed(app: ReturnType<typeof setup>) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  const card = await (await app.request(`/api/cubes/${cube.id}/cards`, json({ name: 'Bolt' }))).json();
  return { cubeId: cube.id as number, rowId: card.id as number };
}

const events = async (app: ReturnType<typeof setup>, cubeId: number) =>
  (await app.request(`/api/cubes/${cubeId}/changelog`)).json();

describe('changelog', () => {
  it('records add events', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    const list = await events(app, cubeId);
    expect(list).toHaveLength(1);
    expect(list[0].event).toMatchObject({ kind: 'add', name: 'Lightning Bolt', board: 'main' });
  });

  it('records cut events', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}`, { method: 'DELETE' });
    const list = await events(app, cubeId);
    expect(list.at(-1).event).toMatchObject({ kind: 'cut', name: 'Lightning Bolt', board: 'main' });
  });

  it('records move events on board change only', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const patch = (body: unknown) =>
      app.request(`/api/cubes/${cubeId}/cards/${rowId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
    await patch({ board: 'maybe' });
    let list = await events(app, cubeId);
    expect(list.at(-1).event).toMatchObject({ kind: 'move', from: 'main', to: 'maybe' });
    const before = list.length;
    await patch({ notes: 'just a note' });
    await patch({ board: 'maybe' });
    list = await events(app, cubeId);
    expect(list).toHaveLength(before);
  });

  it('records tag attach and detach events', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const tag = await (
      await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))
    ).json();
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags/${tag.id}`, { method: 'DELETE' });
    const list = await events(app, cubeId);
    expect(list.at(-2).event).toMatchObject({ kind: 'tag', tag: 'burn', action: 'add' });
    expect(list.at(-1).event).toMatchObject({ kind: 'tag', tag: 'burn', action: 'remove' });
  });

  it('does not log duplicate attach', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }));
    const before = (await events(app, cubeId)).length;
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }));
    expect(await events(app, cubeId)).toHaveLength(before);
  });

  it('creates and lists named versions', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/versions`, json({ name: 'v1' }));
    expect(res.status).toBe(201);
    const entry = await res.json();
    expect(entry.event).toEqual({ kind: 'version', name: 'v1' });
    const list = await events(app, cubeId);
    expect(list.at(-1).event).toEqual({ kind: 'version', name: 'v1' });
  });

  it('400s on empty version name', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    expect((await app.request(`/api/cubes/${cubeId}/versions`, json({}))).status).toBe(400);
  });
});

describe('revert', () => {
  it('reverts composition to a named version via new events', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const version = await (
      await app.request(`/api/cubes/${cubeId}/versions`, json({ name: 'v1' }))
    ).json();
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}`, { method: 'DELETE' });

    const res = await app.request(`/api/cubes/${cubeId}/revert`, json({ eventId: version.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ added: 1, cut: 0 });

    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list).toHaveLength(1);
    expect(list[0].card.name).toBe('Lightning Bolt');

    const log = await events(app, cubeId);
    expect(log.at(-1).event).toMatchObject({ kind: 'add', name: 'Lightning Bolt' });
    expect(log.filter((entry: { event: { kind: string } }) => entry.event.kind === 'cut')).toHaveLength(1);
  });

  it('cuts cards added after the version', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    const version = await (
      await app.request(`/api/cubes/${cubeId}/versions`, json({ name: 'v1' }))
    ).json();
    await app.request(`/api/cubes/${cubeId}/cards`, json({ name: 'Bolt' }));
    const res = await app.request(`/api/cubes/${cubeId}/revert`, json({ eventId: version.id }));
    expect(await res.json()).toEqual({ added: 0, cut: 1 });
    expect(await (await app.request(`/api/cubes/${cubeId}/cards`)).json()).toHaveLength(1);
  });

  it('404s for an unknown event', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    expect(
      (await app.request(`/api/cubes/${cubeId}/revert`, json({ eventId: 999 }))).status
    ).toBe(404);
  });
});
