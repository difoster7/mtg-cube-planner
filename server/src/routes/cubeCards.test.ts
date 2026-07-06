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

function setup(fetchCard = vi.fn().mockResolvedValue(boltRow)) {
  const app = createApp(createDb(':memory:'), {
    fetchCard,
    autocomplete: vi.fn().mockResolvedValue(['Lightning Bolt'])
  });
  return { app, fetchCard };
}

async function createCube(app: ReturnType<typeof setup>['app']) {
  const res = await app.request('/api/cubes', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test' })
  });
  return (await res.json()).id as number;
}

function addCard(app: ReturnType<typeof setup>['app'], cubeId: number, name: string) {
  return app.request(`/api/cubes/${cubeId}/cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name })
  });
}

describe('cube cards', () => {
  it('adds a card by name and lists it', async () => {
    const { app } = setup();
    const cubeId = await createCube(app);

    const added = await addCard(app, cubeId, 'lightning bolt');
    expect(added.status).toBe(201);
    const cubeCard = await added.json();
    expect(cubeCard.card.name).toBe('Lightning Bolt');
    expect(cubeCard.card.colors).toEqual(['R']);
    expect(cubeCard.board).toBe('main');

    const list = await app.request(`/api/cubes/${cubeId}/cards`);
    expect(await list.json()).toHaveLength(1);
  });

  it('uses the cache on second add (no second fetch)', async () => {
    const { app, fetchCard } = setup();
    const cubeId = await createCube(app);
    await addCard(app, cubeId, 'Lightning Bolt');
    await addCard(app, cubeId, 'Lightning Bolt');
    expect(fetchCard).toHaveBeenCalledTimes(1);
  });

  it('404s when the card cannot be resolved', async () => {
    const { app } = setup(vi.fn().mockResolvedValue(null));
    const cubeId = await createCube(app);
    expect((await addCard(app, cubeId, 'xyzzy')).status).toBe(404);
  });

  it('404s when the cube does not exist', async () => {
    const { app } = setup();
    expect((await addCard(app, 999, 'Lightning Bolt')).status).toBe(404);
  });

  it('removes a card', async () => {
    const { app } = setup();
    const cubeId = await createCube(app);
    const { id } = await (await addCard(app, cubeId, 'Lightning Bolt')).json();
    const del = await app.request(`/api/cubes/${cubeId}/cards/${id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    expect(await (await app.request(`/api/cubes/${cubeId}/cards`)).json()).toHaveLength(0);
  });

  it('proxies autocomplete', async () => {
    const { app } = setup();
    const res = await app.request('/api/scryfall/autocomplete?q=light');
    expect(await res.json()).toEqual(['Lightning Bolt']);
  });
});
