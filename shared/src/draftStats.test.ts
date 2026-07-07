import { describe, expect, it } from 'vitest';
import { draftStats } from './draftStats';
import type { DraftState } from './draft';

function draft(
  history: [seat: number, cardId: string, round: number, pickInRound: number][],
  players = 4
): DraftState {
  return {
    config: { players, packsPerPlayer: 1, cardsPerPack: 8, picksPerRound: 1, seed: 1 },
    round: 0,
    hands: [],
    unopened: [],
    pools: [],
    pickedThisStep: [],
    history: history.map(([seat, cardId, round, pickInRound]) => ({
      seat,
      cardId,
      round,
      pickInRound
    })),
    complete: true
  };
}

describe('draftStats', () => {
  it('computes first-pick rate, avg position, wheel rate per card', () => {
    const drafts = [
      draft([
        [0, 'bolt', 0, 0],
        [1, 'snap', 0, 0],
        [0, 'wheely', 0, 5]
      ]),
      draft([[2, 'bolt', 0, 2]])
    ];
    const stats = draftStats(drafts);
    const bolt = stats.find((s) => s.scryfallId === 'bolt')!;
    expect(bolt.timesDrafted).toBe(2);
    expect(bolt.firstPickRate).toBe(0.5);
    expect(bolt.avgPickPosition).toBe(2);
    expect(bolt.wheelRate).toBe(0);

    const wheely = stats.find((s) => s.scryfallId === 'wheely')!;
    expect(wheely.wheelRate).toBe(1);
    expect(wheely.firstPickRate).toBe(0);

    expect(stats.map((s) => s.scryfallId)).toEqual(['snap', 'bolt', 'wheely']);
  });

  it('returns empty for no drafts', () => {
    expect(draftStats([])).toEqual([]);
  });
});
