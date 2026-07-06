import { describe, expect, it } from 'vitest';
import { advanceBots, botPick, defaultRater } from './bots';
import type { CardData } from './card';
import { createDraft, type DraftConfig } from './draft';

function card(over: Partial<CardData> & { scryfallId: string }): CardData {
  return {
    name: over.scryfallId,
    manaCost: '',
    manaValue: 3,
    colors: [],
    colorIdentity: [],
    typeLine: 'Creature',
    oracleText: '',
    rarity: 'common',
    set: 'tst',
    imageSmall: '',
    imageNormal: '',
    priceUsd: null,
    ...over
  };
}

const byId = (cards: CardData[]) => new Map(cards.map((c) => [c.scryfallId, c]));

describe('defaultRater', () => {
  it('prefers higher rarity in an empty pool', () => {
    expect(defaultRater(card({ scryfallId: 'r', rarity: 'rare' }), [])).toBeGreaterThan(
      defaultRater(card({ scryfallId: 'c', rarity: 'common' }), [])
    );
  });

  it('prefers on-color cards once committed', () => {
    const pool = Array.from({ length: 6 }, (_, i) => card({ scryfallId: `p${i}`, colors: ['R'] }));
    const onColor = card({ scryfallId: 'on', colors: ['R'] });
    const offColor = card({ scryfallId: 'off', colors: ['U'] });
    expect(defaultRater(onColor, pool)).toBeGreaterThan(defaultRater(offColor, pool));
  });
});

describe('botPick / advanceBots', () => {
  const config: DraftConfig = {
    players: 4,
    packsPerPlayer: 2,
    cardsPerPack: 4,
    picksPerRound: 1,
    seed: 9
  };
  const cards = Array.from({ length: 32 }, (_, i) =>
    card({ scryfallId: `c${i}`, colors: i % 2 ? ['R'] : ['U'], rarity: i % 8 === 0 ? 'rare' : 'common' })
  );

  it('botPick returns a card from the seat hand', () => {
    const state = createDraft(config, cards.map((c) => c.scryfallId));
    expect(state.hands[1]).toContain(botPick(state, 1, byId(cards)));
  });

  it('runs a full draft with bots in every seat, deterministically', () => {
    const idsOf = cards.map((c) => c.scryfallId);
    const a = advanceBots(createDraft(config, idsOf), -1, byId(cards));
    const b = advanceBots(createDraft(config, idsOf), -1, byId(cards));
    expect(a.complete).toBe(true);
    expect(a.pools.flat().sort()).toEqual(idsOf.sort());
    expect(a.pools).toEqual(b.pools);
    expect(a.history).toHaveLength(32);
  });

  it('stops and waits for the user seat', () => {
    const state = advanceBots(createDraft(config, cards.map((c) => c.scryfallId)), 0, byId(cards));
    expect(state.complete).toBe(false);
    expect(state.pools[0]).toHaveLength(0);
    expect(state.pools[1]).toHaveLength(1);
  });
});
