import { describe, expect, it } from 'vitest';
import { mapScryfallCard } from './map';

const bolt = {
  id: 'abc-123',
  name: 'Lightning Bolt',
  mana_cost: '{R}',
  cmc: 1,
  colors: ['R'],
  color_identity: ['R'],
  type_line: 'Instant',
  oracle_text: 'Lightning Bolt deals 3 damage to any target.',
  rarity: 'common',
  set: 'lea',
  image_uris: { small: 'https://img/small.jpg', normal: 'https://img/normal.jpg' },
  prices: { usd: '1.50' }
};

const mdfc = {
  id: 'def-456',
  name: 'Valakut Awakening // Valakut Stoneforge',
  cmc: 3,
  color_identity: ['R'],
  rarity: 'rare',
  set: 'znr',
  prices: { usd: null },
  card_faces: [
    {
      name: 'Valakut Awakening',
      mana_cost: '{2}{R}',
      colors: ['R'],
      type_line: 'Instant',
      oracle_text: 'Put any number of cards from your hand on the bottom of your library...',
      image_uris: { small: 'https://img/va-small.jpg', normal: 'https://img/va-normal.jpg' }
    },
    {
      name: 'Valakut Stoneforge',
      mana_cost: '',
      colors: [],
      type_line: 'Land',
      oracle_text: '{T}: Add {R}.',
      image_uris: { small: 'https://img/vs-small.jpg', normal: 'https://img/vs-normal.jpg' }
    }
  ]
};

describe('mapScryfallCard', () => {
  it('maps a normal single-faced card', () => {
    const row = mapScryfallCard(bolt);
    expect(row).toMatchObject({
      scryfallId: 'abc-123',
      name: 'Lightning Bolt',
      manaCost: '{R}',
      manaValue: 1,
      colors: '["R"]',
      colorIdentity: '["R"]',
      typeLine: 'Instant',
      rarity: 'common',
      set: 'lea',
      imageSmall: 'https://img/small.jpg',
      imageNormal: 'https://img/normal.jpg',
      priceUsd: '1.50'
    });
    expect(JSON.parse(row.json).id).toBe('abc-123');
  });

  it('falls back to the front face for double-faced cards', () => {
    const row = mapScryfallCard(mdfc);
    expect(row.manaCost).toBe('{2}{R}');
    expect(row.colors).toBe('["R"]');
    expect(row.imageNormal).toBe('https://img/va-normal.jpg');
    expect(row.oracleText).toContain('bottom of your library');
    expect(row.oracleText).toContain('Add {R}');
    expect(row.priceUsd).toBeNull();
  });
});
