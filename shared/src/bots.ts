import type { CardData } from './card';
import { applyPick, seatDoneThisStep, type DraftState } from './draft';

export type CardRater = (card: CardData, pool: CardData[]) => number;

const RARITY_SCORE: Record<string, number> = { mythic: 4, rare: 3, uncommon: 2, common: 1 };

export const defaultRater: CardRater = (card, pool) => {
  const rarity = RARITY_SCORE[card.rarity] ?? 1;
  const mv = card.manaValue;
  const curve = mv >= 2 && mv <= 4 ? 1 : mv <= 6 ? 0.5 : 0;
  const slot = Math.min(mv, 7);
  const crowded = pool.filter((c) => Math.min(c.manaValue, 7) === slot).length;
  const crowdPenalty = Math.min(crowded * 0.2, 1);
  const colorCounts = new Map<string, number>();
  for (const c of pool)
    for (const col of c.colors) colorCounts.set(col, (colorCounts.get(col) ?? 0) + 1);
  const top = [...colorCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([c]) => c);
  const commitment = Math.min(pool.length * 0.15, 1.5);
  const color =
    card.colors.length === 0
      ? 0.5
      : top.length && card.colors.every((c) => top.includes(c))
        ? commitment
        : 0;
  return rarity + curve + color - crowdPenalty;
};

export function botPick(
  state: DraftState,
  seat: number,
  cardsById: Map<string, CardData>,
  rater: CardRater = defaultRater
): string {
  const pool = state.pools[seat]
    .map((id) => cardsById.get(id))
    .filter((c): c is CardData => !!c);
  let best = state.hands[seat][0];
  let bestScore = -Infinity;
  for (const id of state.hands[seat]) {
    const card = cardsById.get(id);
    const score = card ? rater(card, pool) : 0;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

export function advanceBots(
  state: DraftState,
  userSeat: number,
  cardsById: Map<string, CardData>,
  rater: CardRater = defaultRater
): DraftState {
  let next = state;
  let changed = true;
  while (changed && !next.complete) {
    changed = false;
    for (let s = 0; s < next.config.players; s++) {
      if (s === userSeat || seatDoneThisStep(next, s)) continue;
      next = applyPick(next, s, botPick(next, s, cardsById, rater));
      changed = true;
    }
  }
  return next;
}
