import { describe, expect, it } from 'vitest';
import { applyPick, createDraft, requiredCubeSize, seatDoneThisStep, type DraftConfig } from './draft';
import { mulberry32, shuffled } from './rng';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);

const config = (over: Partial<DraftConfig> = {}): DraftConfig => ({
  players: 2,
  packsPerPlayer: 2,
  cardsPerPack: 3,
  picksPerRound: 1,
  seed: 42,
  ...over
});

describe('rng', () => {
  it('is deterministic per seed', () => {
    expect(shuffled(ids(10), mulberry32(7))).toEqual(shuffled(ids(10), mulberry32(7)));
    expect(shuffled(ids(10), mulberry32(7))).not.toEqual(shuffled(ids(10), mulberry32(8)));
  });
});

describe('createDraft', () => {
  it('deals the right packs and validates size', () => {
    const state = createDraft(config(), ids(12));
    expect(requiredCubeSize(config())).toBe(12);
    expect(state.hands).toHaveLength(2);
    expect(state.hands[0]).toHaveLength(3);
    expect(state.unopened[0]).toHaveLength(1);
    expect(state.round).toBe(0);
    expect(state.complete).toBe(false);
    expect(() => createDraft(config(), ids(11))).toThrow(/12/);
  });

  it('is deterministic per seed', () => {
    expect(createDraft(config(), ids(20)).hands).toEqual(createDraft(config(), ids(20)).hands);
  });
});

describe('applyPick', () => {
  it('moves the card to the pool and records history', () => {
    const state = createDraft(config(), ids(12));
    const card = state.hands[0][1];
    const next = applyPick(state, 0, card);
    expect(next.pools[0]).toEqual([card]);
    expect(next.hands[0]).toHaveLength(2);
    expect(next.history).toEqual([{ seat: 0, cardId: card, round: 0, pickInRound: 0 }]);
    expect(seatDoneThisStep(next, 0)).toBe(true);
    expect(seatDoneThisStep(next, 1)).toBe(false);
  });

  it('rejects double picks and unknown cards', () => {
    const state = createDraft(config(), ids(12));
    const next = applyPick(state, 0, state.hands[0][0]);
    expect(() => applyPick(next, 0, next.hands[0][0])).toThrow(/already/);
    expect(() => applyPick(state, 0, 'nope')).toThrow(/not in/);
  });

  it('rotates left on even rounds after all seats pick', () => {
    const state = createDraft(config(), ids(12));
    const h0 = state.hands[0];
    const h1 = state.hands[1];
    let next = applyPick(state, 0, h0[0]);
    next = applyPick(next, 1, h1[0]);
    expect(next.hands[1]).toEqual(h0.slice(1));
    expect(next.hands[0]).toEqual(h1.slice(1));
    expect(next.pickedThisStep).toEqual([0, 0]);
  });

  it('opens the next pack and flips direction, then completes', () => {
    let state = createDraft(config(), ids(12));
    const pickAll = (s: typeof state) => {
      let cur = s;
      while (!cur.complete && cur.round === s.round) {
        for (let seat = 0; seat < 2; seat++) {
          if (!seatDoneThisStep(cur, seat) && cur.hands[seat].length) {
            cur = applyPick(cur, seat, cur.hands[seat][0]);
          }
        }
      }
      return cur;
    };
    state = pickAll(state);
    expect(state.round).toBe(1);
    expect(state.hands[0]).toHaveLength(3);
    state = pickAll(state);
    expect(state.complete).toBe(true);
    expect(state.pools[0]).toHaveLength(6);
    expect(state.pools[1]).toHaveLength(6);
    expect(state.history).toHaveLength(12);
  });

  it('supports 2-pick rounds', () => {
    const state = createDraft(config({ picksPerRound: 2, cardsPerPack: 4, packsPerPlayer: 1 }), ids(8));
    let next = applyPick(state, 0, state.hands[0][0]);
    expect(seatDoneThisStep(next, 0)).toBe(false);
    next = applyPick(next, 0, next.hands[0][0]);
    expect(seatDoneThisStep(next, 0)).toBe(true);
  });

  it('never places a card in two pools (property)', () => {
    let state = createDraft(config({ players: 4, packsPerPlayer: 2, cardsPerPack: 4 }), ids(40));
    while (!state.complete) {
      for (let seat = 0; seat < 4; seat++) {
        if (!seatDoneThisStep(state, seat) && state.hands[seat].length) {
          state = applyPick(state, seat, state.hands[seat][state.hands[seat].length - 1]);
        }
      }
      const everywhere = [
        ...state.pools.flat(),
        ...state.hands.flat(),
        ...state.unopened.flat(2)
      ];
      expect(new Set(everywhere).size).toBe(everywhere.length);
    }
    expect(state.pools.flat()).toHaveLength(32);
  });
});
