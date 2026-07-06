import { describe, expect, it } from 'vitest';
import type { CubeCard } from './card';
import { groupCards, primaryType, sortCards } from './organize';

let nextId = 1;
function cc(over: {
  name: string;
  mv?: number;
  colors?: string[];
  typeLine?: string;
  rarity?: string;
  set?: string;
  tags?: string[];
}): CubeCard {
  const id = nextId++;
  return {
    id,
    cubeId: 1,
    board: 'main',
    notes: '',
    addedAt: '',
    tags: (over.tags ?? []).map((name, i) => ({ id: i + 1, cubeId: 1, name, color: '#000' })),
    card: {
      scryfallId: String(id),
      name: over.name,
      manaCost: '',
      manaValue: over.mv ?? 0,
      colors: over.colors ?? [],
      colorIdentity: over.colors ?? [],
      typeLine: over.typeLine ?? 'Instant',
      oracleText: '',
      rarity: over.rarity ?? 'common',
      set: over.set ?? 'lea',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null
    }
  };
}

describe('primaryType', () => {
  it('prefers Creature over other types', () => {
    expect(primaryType('Artifact Creature — Golem')).toBe('Creature');
    expect(primaryType('Legendary Planeswalker — Jace')).toBe('Planeswalker');
    expect(primaryType('Tribal Weird')).toBe('Other');
  });
});

describe('sortCards', () => {
  it('sorts by mana value with name tiebreak', () => {
    const rows = [cc({ name: 'B', mv: 2 }), cc({ name: 'A', mv: 2 }), cc({ name: 'C', mv: 1 })];
    expect(sortCards(rows, 'mv').map((r) => r.card.name)).toEqual(['C', 'A', 'B']);
  });

  it('sorts by color in WUBRG order', () => {
    const rows = [
      cc({ name: 'Multi', colors: ['W', 'U'] }),
      cc({ name: 'Blue', colors: ['U'] }),
      cc({ name: 'White', colors: ['W'] }),
      cc({ name: 'None', colors: [] })
    ];
    expect(sortCards(rows, 'color').map((r) => r.card.name)).toEqual([
      'White',
      'Blue',
      'Multi',
      'None'
    ]);
  });
});

describe('groupCards', () => {
  it('returns a single All group for none', () => {
    const rows = [cc({ name: 'A' })];
    expect(groupCards(rows, 'none')).toEqual([{ key: 'All', rows }]);
  });

  it('groups by color with labels in WUBRG order', () => {
    const rows = [
      cc({ name: 'G', colors: ['G'] }),
      cc({ name: 'W', colors: ['W'] }),
      cc({ name: 'M', colors: ['U', 'B'] })
    ];
    expect(groupCards(rows, 'color').map((g) => g.key)).toEqual(['White', 'Green', 'Multicolor']);
  });

  it('buckets mana value with 7+ cap', () => {
    const rows = [cc({ name: 'Big', mv: 9 }), cc({ name: 'Small', mv: 1 })];
    expect(groupCards(rows, 'mv').map((g) => g.key)).toEqual(['1', '7+']);
  });

  it('puts cards in every tag group, Untagged last', () => {
    const rows = [cc({ name: 'A', tags: ['x', 'y'] }), cc({ name: 'B' })];
    const groups = groupCards(rows, 'tag');
    expect(groups.map((g) => g.key)).toEqual(['x', 'y', 'Untagged']);
    expect(groups[0].rows[0].card.name).toBe('A');
    expect(groups[1].rows[0].card.name).toBe('A');
  });
});
