import type { DraftState } from './draft';

export interface CardDraftStats {
  scryfallId: string;
  timesDrafted: number;
  firstPickRate: number;
  avgPickPosition: number;
  wheelRate: number;
}

export function draftStats(drafts: DraftState[]): CardDraftStats[] {
  const acc = new Map<string, { n: number; first: number; posSum: number; wheels: number }>();
  for (const draft of drafts) {
    const wheelAt = draft.config.players;
    for (const pick of draft.history) {
      const cur = acc.get(pick.cardId) ?? { n: 0, first: 0, posSum: 0, wheels: 0 };
      cur.n++;
      cur.posSum += pick.pickInRound + 1;
      if (pick.pickInRound === 0) cur.first++;
      if (pick.pickInRound >= wheelAt) cur.wheels++;
      acc.set(pick.cardId, cur);
    }
  }
  return [...acc.entries()]
    .map(([scryfallId, s]) => ({
      scryfallId,
      timesDrafted: s.n,
      firstPickRate: s.first / s.n,
      avgPickPosition: s.posSum / s.n,
      wheelRate: s.wheels / s.n
    }))
    .sort((a, b) => a.avgPickPosition - b.avgPickPosition || b.timesDrafted - a.timesDrafted);
}
