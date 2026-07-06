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
  const fetchCard = vi.fn(async (name: string) =>
    name.toLowerCase().includes('bolt') ? boltRow : null
  );
  const app = createApp(createDb(':memory:'), { fetchCard, autocomplete: vi.fn() });
  return { app, fetchCard };
}

const json = (body: unknown) => ({
  method: 'POST' as const,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

describe('resolve', () => {
  it('splits resolved and unresolved names', async () => {
    const { app } = setup();
    const res = await app.request('/api/cards/resolve', json({ names: ['Lightning Bolt', 'Xyzzy'] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.resolved['Lightning Bolt'].scryfallId).toBe('abc-123');
    expect(body.unresolved).toEqual(['Xyzzy']);
  });

  it('deduplicates names before fetching', async () => {
    const { app, fetchCard } = setup();
    await app.request('/api/cards/resolve', json({ names: ['Bolt', 'Bolt'] }));
    expect(fetchCard).toHaveBeenCalledTimes(1);
  });
});

describe('import', () => {
  async function prepared() {
    const { app } = setup();
    const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
    await app.request('/api/cards/resolve', json({ names: ['Lightning Bolt'] }));
    return { app, cubeId: cube.id as number };
  }

  it('imports entries with counts, boards, and tags', async () => {
    const { app, cubeId } = await prepared();
    const res = await app.request(
      `/api/cubes/${cubeId}/import`,
      json({
        entries: [
          { scryfallId: 'abc-123', count: 2 },
          { scryfallId: 'abc-123', maybeboard: true, tags: ['burn'] }
        ],
        tags: ['imported']
      })
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ added: 3 });

    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list).toHaveLength(3);
    const maybe = list.filter((r: { board: string }) => r.board === 'maybe');
    expect(maybe).toHaveLength(1);
    expect(maybe[0].tags.map((t: { name: string }) => t.name).sort()).toEqual(['burn', 'imported']);
    const main = list.filter((r: { board: string }) => r.board === 'main');
    expect(main[0].tags.map((t: { name: string }) => t.name)).toEqual(['imported']);

    const log = await (await app.request(`/api/cubes/${cubeId}/changelog`)).json();
    expect(log.filter((e: { event: { kind: string } }) => e.event.kind === 'add')).toHaveLength(3);
  });

  it('400s on unknown scryfallId', async () => {
    const { app, cubeId } = await prepared();
    const res = await app.request(
      `/api/cubes/${cubeId}/import`,
      json({ entries: [{ scryfallId: 'nope' }] })
    );
    expect(res.status).toBe(400);
  });

  it('404s on missing cube', async () => {
    const { app } = setup();
    const res = await app.request('/api/cubes/999/import', json({ entries: [{ scryfallId: 'x' }] }));
    expect(res.status).toBe(404);
  });
});
