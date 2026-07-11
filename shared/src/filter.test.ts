import { describe, expect, it } from 'vitest';
import type { CardData } from './card';
import { matchesFilter, parseFilter, splitFilterTokens } from './filter';

const card = (over: Partial<CardData> = {}): CardData => ({
  scryfallId: 'x',
  name: 'Lightning Bolt',
  manaCost: '{R}',
  manaValue: 1,
  colors: ['R'],
  colorIdentity: ['R'],
  typeLine: 'Instant',
  oracleText: '',
  rarity: 'common',
  set: 'lea',
  imageSmall: '',
  imageNormal: '',
  priceUsd: null,
  ...over
});

describe('splitFilterTokens', () => {
  it('keeps quoted values as single tokens', () => {
    expect(splitFilterTokens('t:creature tag:"wu blink" bolt')).toEqual([
      't:creature',
      'tag:"wu blink"',
      'bolt'
    ]);
  });
});

describe('parseFilter', () => {
  it('parses keys, operators, and bare words', () => {
    expect(parseFilter('t:creature mv<=2 c:w tag:storm r:rare s:lea bolt')).toEqual([
      { kind: 'type', value: 'creature' },
      { kind: 'mv', op: '<=', value: 2 },
      { kind: 'color', value: 'w' },
      { kind: 'tag', value: 'storm' },
      { kind: 'rarity', value: 'rare' },
      { kind: 'set', value: 'lea' },
      { kind: 'name', value: 'bolt' }
    ]);
  });

  it('treats unknown keys and bad numbers as name search', () => {
    expect(parseFilter('foo:bar mv:x')).toEqual([
      { kind: 'name', value: 'bar' },
      { kind: 'name', value: 'mv:x' }
    ]);
  });

  it('unquotes values', () => {
    expect(parseFilter('tag:"wu blink"')).toEqual([{ kind: 'tag', value: 'wu blink' }]);
  });
});

describe('matchesFilter', () => {
  it('matches name substring case-insensitively', () => {
    expect(matchesFilter(card(), [], parseFilter('BOLT'))).toBe(true);
    expect(matchesFilter(card(), [], parseFilter('shock'))).toBe(false);
  });

  it('matches colors including multi and colorless', () => {
    expect(matchesFilter(card(), [], parseFilter('c:r'))).toBe(true);
    expect(matchesFilter(card({ colors: ['W', 'U'] }), [], parseFilter('c:wu'))).toBe(true);
    expect(matchesFilter(card({ colors: ['W', 'U'] }), [], parseFilter('c:multi'))).toBe(true);
    expect(matchesFilter(card({ colors: [] }), [], parseFilter('c:colorless'))).toBe(true);
    expect(matchesFilter(card(), [], parseFilter('c:w'))).toBe(false);
  });

  it('applies numeric operators to mana value', () => {
    expect(matchesFilter(card(), [], parseFilter('mv<=2'))).toBe(true);
    expect(matchesFilter(card(), [], parseFilter('mv>1'))).toBe(false);
    expect(matchesFilter(card(), [], parseFilter('mv:1'))).toBe(true);
  });

  it('matches tags case-insensitively and ANDs clauses', () => {
    expect(matchesFilter(card(), ['Burn'], parseFilter('tag:burn'))).toBe(true);
    expect(matchesFilter(card(), ['Burn'], parseFilter('tag:burn t:creature'))).toBe(false);
  });
});

describe('oracle clause', () => {
  it('parses o: and oracle: into oracle clauses', () => {
    expect(parseFilter('o:myriad')).toEqual([{ kind: 'oracle', value: 'myriad' }]);
    expect(parseFilter('oracle:"draw a card"')).toEqual([{ kind: 'oracle', value: 'draw a card' }]);
  });

  it('matches oracle text case-insensitively', () => {
    const myriad = card({ oracleText: 'Myriad (When this creature attacks…)' });
    expect(matchesFilter(myriad, [], parseFilter('o:myriad'))).toBe(true);
    expect(matchesFilter(card({ oracleText: 'Flying' }), [], parseFilter('o:myriad'))).toBe(false);
    expect(matchesFilter(card({ oracleText: 'You may draw a card.' }), [], parseFilter('o:"draw a card"'))).toBe(true);
  });
});
