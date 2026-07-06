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

describe('tags', () => {
  it('creates a tag on attach and returns it in card listings', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);

    const res = await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }));
    expect(res.status).toBe(201);
    const tag = await res.json();
    expect(tag.name).toBe('burn');
    expect(tag.color).toMatch(/^#/);

    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list[0].tags).toEqual([tag]);

    const cubeTags = await (await app.request(`/api/cubes/${cubeId}/tags`)).json();
    expect(cubeTags).toEqual([tag]);
  });

  it('reuses an existing tag and ignores duplicate attach', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const first = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))).json();
    const second = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))).json();
    expect(second.id).toBe(first.id);
    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list[0].tags).toHaveLength(1);
  });

  it('assigns distinct palette colors to successive tags', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const a = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'a' }))).json();
    const b = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'b' }))).json();
    expect(a.color).not.toBe(b.color);
  });

  it('detaches a tag from a card', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const tag = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))).json();
    const del = await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags/${tag.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list[0].tags).toEqual([]);
  });

  it('deleting a tag removes it from cards', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const tag = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))).json();
    const del = await app.request(`/api/cubes/${cubeId}/tags/${tag.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list[0].tags).toEqual([]);
  });

  it('404s attaching to a missing card', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/cards/999/tags`, json({ name: 'x' }));
    expect(res.status).toBe(404);
  });

  it('patches notes and board on a cube card', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/cards/${rowId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ notes: 'test note', board: 'maybe' })
    });
    expect(res.status).toBe(200);
    const updated = await res.json();
    expect(updated.notes).toBe('test note');
    expect(updated.board).toBe('maybe');
    expect(updated.tags).toEqual([]);
  });
});
