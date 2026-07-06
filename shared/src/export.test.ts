import { describe, expect, it } from 'vitest';
import type { CubeCard } from './card';
import { exportCubeCobraCsv, exportPlainText } from './export';
import { parseCubeCobraCsv } from './import';

let nextId = 1;
function cc(over: {
  name: string;
  board?: 'main' | 'maybe';
  tags?: string[];
  notes?: string;
  colors?: string[];
}): CubeCard {
  const id = nextId++;
  return {
    id,
    cubeId: 1,
    board: over.board ?? 'main',
    notes: over.notes ?? '',
    addedAt: '',
    tags: (over.tags ?? []).map((name, i) => ({ id: i + 1, cubeId: 1, name, color: '#000' })),
    card: {
      scryfallId: String(id),
      name: over.name,
      manaCost: '{R}',
      manaValue: 1,
      colors: over.colors ?? ['R'],
      colorIdentity: over.colors ?? ['R'],
      typeLine: 'Instant',
      oracleText: '',
      rarity: 'common',
      set: 'lea',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null
    }
  };
}

describe('exportPlainText', () => {
  it('collapses duplicates and sections the maybeboard', () => {
    const rows = [
      cc({ name: 'Lightning Bolt' }),
      cc({ name: 'Lightning Bolt' }),
      cc({ name: 'Brainstorm' }),
      cc({ name: 'Counterspell', board: 'maybe' })
    ];
    expect(exportPlainText(rows)).toBe(
      'Brainstorm\n2x Lightning Bolt\n\n# Maybeboard\nCounterspell\n'
    );
  });
});

describe('exportCubeCobraCsv', () => {
  it('round-trips name, set, tags, and maybeboard through the importer', () => {
    const rows = [
      cc({ name: 'Fire // Ice', tags: ['burn', 'draw'] }),
      cc({ name: 'Counterspell', board: 'maybe', notes: 'test, with comma' })
    ];
    const parsed = parseCubeCobraCsv(exportCubeCobraCsv(rows));
    expect(parsed).toEqual([
      { name: 'Fire // Ice', count: 1, set: 'lea', tags: ['burn', 'draw'], maybeboard: false },
      { name: 'Counterspell', count: 1, set: 'lea', tags: [], maybeboard: true }
    ]);
  });

  it('quotes fields containing commas', () => {
    const csv = exportCubeCobraCsv([cc({ name: 'Ach! Hans, Run!' })]);
    expect(csv).toContain('"Ach! Hans, Run!"');
  });
});
