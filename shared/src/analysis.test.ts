import { describe, expect, it } from 'vitest';
import {
  archetypeCoverage,
  colorBalance,
  colorPairSupport,
  creatureRatioByColor,
  duplicateCards,
  manaCurve,
  manaFixing,
  typeBreakdown,
  untaggedCards,
  type AnalysisRow
} from './analysis';
import type { CardData } from './card';

let n = 0;
export function row(over: Partial<CardData> & { tags?: string[] } = {}): AnalysisRow {
  const { tags, ...card } = over;
  n++;
  return {
    tags: tags ?? [],
    card: {
      scryfallId: `s${n}`,
      name: `Card ${n}`,
      manaCost: '',
      manaValue: 2,
      colors: ['R'],
      colorIdentity: ['R'],
      typeLine: 'Creature — Goblin',
      oracleText: '',
      rarity: 'common',
      set: 'tst',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null,
      ...card
    }
  };
}

describe('manaCurve', () => {
  it('buckets 0-7+ overall and per color', () => {
    const rows = [
      row({ manaValue: 0 }),
      row({ manaValue: 2 }),
      row({ manaValue: 2, colors: ['U'] }),
      row({ manaValue: 9 })
    ];
    const { overall, byColor } = manaCurve(rows);
    expect(overall).toEqual([1, 0, 2, 0, 0, 0, 0, 1]);
    expect(byColor.R).toEqual([1, 0, 1, 0, 0, 0, 0, 1]);
    expect(byColor.U).toEqual([0, 0, 1, 0, 0, 0, 0, 0]);
  });
});

describe('colorBalance', () => {
  it('counts categories in WUBRG order', () => {
    const rows = [
      row({ colors: ['G'] }),
      row({ colors: ['W'] }),
      row({ colors: ['W'] }),
      row({ colors: ['U', 'B'] }),
      row({ colors: [] })
    ];
    expect(colorBalance(rows)).toEqual([
      { category: 'W', count: 2 },
      { category: 'G', count: 1 },
      { category: 'multi', count: 1 },
      { category: 'colorless', count: 1 }
    ]);
  });
});

describe('typeBreakdown', () => {
  it('counts primary types descending', () => {
    const rows = [
      row({ typeLine: 'Instant' }),
      row({ typeLine: 'Artifact Creature — Golem' }),
      row({ typeLine: 'Creature — Elf' }),
      row({ typeLine: 'Land' })
    ];
    expect(typeBreakdown(rows)).toEqual([
      { type: 'Creature', count: 2 },
      { type: 'Instant', count: 1 },
      { type: 'Land', count: 1 }
    ]);
  });
});

describe('creatureRatioByColor', () => {
  it('reports creature counts per color category', () => {
    const rows = [
      row({ colors: ['R'], typeLine: 'Creature — Goblin' }),
      row({ colors: ['R'], typeLine: 'Instant' }),
      row({ colors: ['U'], typeLine: 'Sorcery' })
    ];
    expect(creatureRatioByColor(rows)).toEqual([
      { category: 'U', creatures: 0, total: 1 },
      { category: 'R', creatures: 1, total: 2 }
    ]);
  });
});

describe('archetypeCoverage', () => {
  it('counts tags and flags starved archetypes', () => {
    const rows = [
      row({ tags: ['storm', 'combo'] }),
      row({ tags: ['storm'] }),
      row({ tags: ['aggro'] })
    ];
    expect(archetypeCoverage(rows, 2)).toEqual([
      { name: 'storm', count: 2, starved: false },
      { name: 'aggro', count: 1, starved: true },
      { name: 'combo', count: 1, starved: true }
    ]);
  });
});

describe('colorPairSupport', () => {
  it('counts exact gold cards and playable cards per pair', () => {
    const rows = [
      row({ colorIdentity: ['W', 'U'] }),
      row({ colorIdentity: ['U'] }),
      row({ colorIdentity: ['B', 'R', 'G'] }),
      row({ colorIdentity: [] })
    ];
    const wu = colorPairSupport(rows).find((p) => p.pair === 'WU')!;
    expect(wu).toEqual({ pair: 'WU', exact: 1, playable: 2 });
    const ub = colorPairSupport(rows).find((p) => p.pair === 'UB')!;
    expect(ub).toEqual({ pair: 'UB', exact: 0, playable: 1 });
  });
});

describe('composition checks', () => {
  it('finds duplicates', () => {
    const rows = [row({ name: 'Bolt' }), row({ name: 'Bolt' }), row({ name: 'Snap' })];
    expect(duplicateCards(rows)).toEqual([{ name: 'Bolt', count: 2 }]);
  });

  it('lists untagged card names uniquely', () => {
    const rows = [row({ name: 'A' }), row({ name: 'A' }), row({ name: 'B', tags: ['x'] })];
    expect(untaggedCards(rows)).toEqual(['A']);
  });

  it('counts mana fixing against a 10% guideline', () => {
    const rows = [
      row({ typeLine: 'Land', colorIdentity: ['W', 'U'], name: 'Tundra' }),
      row({ typeLine: 'Land', colorIdentity: [], name: 'Wastes' }),
      row({ oracleText: 'Add one mana of any color.', name: 'Bird' }),
      row({ oracleText: 'Search your library for a basic land card.', name: 'Rampant Growth' }),
      row({ name: 'Vanilla' })
    ];
    const fixing = manaFixing(rows);
    expect(fixing.names.sort()).toEqual(['Bird', 'Rampant Growth', 'Tundra']);
    expect(fixing.count).toBe(3);
    expect(fixing.recommended).toBe(1);
  });
});
