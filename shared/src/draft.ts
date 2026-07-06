import { mulberry32, shuffled } from './rng';

export interface DraftConfig {
  players: number;
  packsPerPlayer: number;
  cardsPerPack: number;
  picksPerRound: number;
  seed: number;
}

export interface DraftPickRecord {
  seat: number;
  cardId: string;
  round: number;
  pickInRound: number;
}

export interface DraftState {
  config: DraftConfig;
  round: number;
  hands: string[][];
  unopened: string[][][];
  pools: string[][];
  pickedThisStep: number[];
  history: DraftPickRecord[];
  complete: boolean;
}

export interface DraftRecord {
  id: number;
  cubeId: number;
  status: 'active' | 'complete';
  state: DraftState;
  createdAt: string;
}

export function requiredCubeSize(config: DraftConfig): number {
  return config.players * config.packsPerPlayer * config.cardsPerPack;
}

export function createDraft(config: DraftConfig, cardIds: string[]): DraftState {
  const need = requiredCubeSize(config);
  if (cardIds.length < need)
    throw new Error(`draft needs ${need} cards, cube has ${cardIds.length}`);
  const deck = shuffled(cardIds, mulberry32(config.seed)).slice(0, need);
  const unopened: string[][][] = [];
  let i = 0;
  for (let s = 0; s < config.players; s++) {
    const packs: string[][] = [];
    for (let p = 0; p < config.packsPerPlayer; p++) {
      packs.push(deck.slice(i, i + config.cardsPerPack));
      i += config.cardsPerPack;
    }
    unopened.push(packs);
  }
  return {
    config,
    round: 0,
    hands: unopened.map((packs) => packs[0]),
    unopened: unopened.map((packs) => packs.slice(1)),
    pools: Array.from({ length: config.players }, () => []),
    pickedThisStep: Array(config.players).fill(0),
    history: [],
    complete: false
  };
}

export function seatDoneThisStep(state: DraftState, seat: number): boolean {
  return (
    state.pickedThisStep[seat] >= state.config.picksPerRound ||
    state.hands[seat].length === 0
  );
}

export function applyPick(state: DraftState, seat: number, cardId: string): DraftState {
  if (state.complete) throw new Error('draft is complete');
  if (seatDoneThisStep(state, seat)) throw new Error(`seat ${seat} has already picked this step`);
  const idx = state.hands[seat].indexOf(cardId);
  if (idx === -1) throw new Error(`card ${cardId} is not in seat ${seat}'s pack`);
  const pickInRound = state.history.filter(
    (p) => p.seat === seat && p.round === state.round
  ).length;
  const next: DraftState = {
    ...state,
    hands: state.hands.map((h, s) => (s === seat ? h.filter((_, j) => j !== idx) : h)),
    pools: state.pools.map((p, s) => (s === seat ? [...p, cardId] : p)),
    pickedThisStep: state.pickedThisStep.map((n, s) => (s === seat ? n + 1 : n)),
    history: [...state.history, { seat, cardId, round: state.round, pickInRound }]
  };
  return maybeAdvance(next);
}

function maybeAdvance(state: DraftState): DraftState {
  const n = state.config.players;
  for (let s = 0; s < n; s++) if (!seatDoneThisStep(state, s)) return state;
  const fresh = Array(n).fill(0);
  if (state.hands.every((h) => h.length === 0)) {
    if (state.unopened[0].length === 0) {
      return { ...state, pickedThisStep: fresh, complete: true };
    }
    return {
      ...state,
      round: state.round + 1,
      hands: state.unopened.map((packs) => packs[0]),
      unopened: state.unopened.map((packs) => packs.slice(1)),
      pickedThisStep: fresh
    };
  }
  const dir = state.round % 2 === 0 ? 1 : -1;
  const hands = state.hands.map((_, s) => state.hands[(s - dir + n) % n]);
  return { ...state, hands, pickedThisStep: fresh };
}
