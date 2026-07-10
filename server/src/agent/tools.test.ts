import { describe, expect, it, vi } from 'vitest';
import type { AgentProposal } from '@cube/shared';
import { createDb } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { createToolHandlers, CUBE_TOOL_NAMES } from './tools';

function seedDb() {
  const db = createDb(':memory:');
  const cube = db.insert(cubes).values({ name: 'Test Cube' }).returning().get();
  db.insert(cards)
    .values({
      scryfallId: 'bolt-1',
      name: 'Lightning Bolt',
      manaCost: '{R}',
      manaValue: 1,
      colors: '["R"]',
      colorIdentity: '["R"]',
      typeLine: 'Instant',
      oracleText: 'Deals 3 damage.',
      rarity: 'common',
      set: 'lea',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null,
      json: '{}'
    })
    .run();
  db.insert(cubeCards).values({ cubeId: cube.id, scryfallId: 'bolt-1' }).run();
  return { db, cubeId: cube.id };
}

function handlers(overrides: Parameters<typeof createToolHandlers>[3] = {}) {
  const { db, cubeId } = seedDb();
  const proposals: AgentProposal[] = [];
  return { h: createToolHandlers(db, cubeId, proposals, overrides), proposals };
}

describe('cube tool handlers', () => {
  it('get_cube returns the cube list as JSON', async () => {
    const { h } = handlers();
    const rows = JSON.parse(await h.get_cube());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Lightning Bolt', mv: 1, colors: 'R', board: 'main' });
  });

  it('lookup_card returns card details from the db', async () => {
    const { h } = handlers({ fetcher: vi.fn() });
    const card = JSON.parse(await h.lookup_card({ name: 'Lightning Bolt' }));
    expect(card).toMatchObject({ name: 'Lightning Bolt', manaValue: 1, typeLine: 'Instant' });
  });

  it('lookup_card reports missing cards', async () => {
    const { h } = handlers({ fetcher: vi.fn().mockResolvedValue(null) });
    expect(await h.lookup_card({ name: 'Nonexistent' })).toContain('No card found');
  });

  it('search_scryfall delegates to the search dep', async () => {
    const search = vi.fn().mockResolvedValue([{ name: 'Tendrils of Agony' }]);
    const { h } = handlers({ search });
    const out = await h.search_scryfall({ query: 'o:storm' });
    expect(search).toHaveBeenCalledWith('o:storm');
    expect(out).toContain('Tendrils of Agony');
  });

  it('get_notes returns cube notes or a placeholder', async () => {
    const db = createDb(':memory:');
    const cube = db
      .insert(cubes)
      .values({ name: 'Notes Cube', notes: '# Primer\nAggro is good.' })
      .returning()
      .get();
    const h = createToolHandlers(db, cube.id, []);
    expect(await h.get_notes()).toBe('# Primer\nAggro is good.');

    const empty = db.insert(cubes).values({ name: 'Empty' }).returning().get();
    const h2 = createToolHandlers(db, empty.id, []);
    expect(await h2.get_notes()).toContain('no notes');
  });

  it('propose_notes records a notes proposal', async () => {
    const { h, proposals } = handlers();
    const msg = await h.propose_notes({ notes: '# New primer', summary: 'Rewrote intro' });
    expect(msg).toMatch(/recorded/i);
    expect(proposals).toEqual([{ kind: 'notes', notes: '# New primer', summary: 'Rewrote intro' }]);
  });

  it('propose tools accumulate proposals and confirm', async () => {
    const { h, proposals } = handlers();
    const msg = await h.propose_package({
      theme: 'storm',
      cards: [{ name: 'Brain Freeze', reason: 'wincon' }]
    });
    await h.propose_add({ cards: [{ name: 'Ponder' }] });
    await h.propose_tags({ cards: ['Lightning Bolt'], tags: ['removal'] });
    expect(msg).toMatch(/recorded/i);
    expect(proposals).toEqual([
      { kind: 'package', theme: 'storm', cards: [{ name: 'Brain Freeze', reason: 'wincon' }] },
      { kind: 'add', cards: [{ name: 'Ponder' }] },
      { kind: 'tag', tags: ['removal'], cards: ['Lightning Bolt'] }
    ]);
  });
});

describe('CUBE_TOOL_NAMES', () => {
  it('lists all 9 namespaced tools', () => {
    expect([...CUBE_TOOL_NAMES].sort()).toEqual([
      'mcp__cube__get_cube',
      'mcp__cube__get_notes',
      'mcp__cube__lookup_card',
      'mcp__cube__propose_add',
      'mcp__cube__propose_cut',
      'mcp__cube__propose_notes',
      'mcp__cube__propose_package',
      'mcp__cube__propose_tags',
      'mcp__cube__search_scryfall'
    ]);
  });
});
