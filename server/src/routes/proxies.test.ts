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
  imageNormal: 'http://img.local/bolt.jpg',
  priceUsd: '1.50',
  json: '{}'
};

const json = (body: unknown) => ({
  method: 'POST' as const,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

function setup() {
  return createApp(createDb(':memory:'), {
    fetchCard: vi.fn().mockResolvedValue(boltRow),
    autocomplete: vi.fn(),
    fetchImage: vi.fn(async () => null)
  });
}

async function seed(app: ReturnType<typeof setup>) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  await app.request(`/api/cubes/${cube.id}/cards`, json({ name: 'Bolt' }));
  return cube.id as number;
}

describe('proxies route', () => {
  it('returns a pdf for requested cards (duplicates allowed)', async () => {
    const app = setup();
    const cubeId = await seed(app);
    const res = await app.request(
      `/api/cubes/${cubeId}/proxies`,
      json({ scryfallIds: ['abc-123', 'abc-123'] })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/pdf');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
  });

  it('400s on empty or unknown ids', async () => {
    const app = setup();
    const cubeId = await seed(app);
    expect(
      (await app.request(`/api/cubes/${cubeId}/proxies`, json({ scryfallIds: [] }))).status
    ).toBe(400);
    expect(
      (await app.request(`/api/cubes/${cubeId}/proxies`, json({ scryfallIds: ['nope'] }))).status
    ).toBe(400);
  });

  it('404s on unknown cube', async () => {
    const app = setup();
    expect((await app.request('/api/cubes/9/proxies', json({ scryfallIds: ['x'] }))).status).toBe(404);
  });
});
