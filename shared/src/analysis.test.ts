import { describe, expect, it } from 'vitest';
import {
  colorBalance,
  creatureRatioByColor,
  manaCurve,
  typeBreakdown,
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
