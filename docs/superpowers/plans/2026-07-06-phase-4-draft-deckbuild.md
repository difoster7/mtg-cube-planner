# Phase 4: Draft + Deckbuild Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Solo playtest drafting against bots (pure shared engine, seeded/reproducible, full pick history with pack-by-pack review) and a two-pane deck builder with basic-land stepper, live stats, saved decks, and Arena/MTGO/Cockatrice exports.

**Architecture:** The draft engine is a pure, shared state machine — `applyPick(state, seat, cardId) → newState`, no I/O — with a seeded PRNG for reproducibility. Bots are a pluggable rating heuristic layered on top (`advanceBots` drives every non-user seat). The client runs the whole draft locally and persists full `DraftState` snapshots to new `drafts`/`decks` tables via thin CRUD routes. Deck exporters are pure shared serializers.

**Tech stack:** unchanged (Hono, drizzle-orm + better-sqlite3, React 19 + Vite + Tailwind v4, TanStack Query, Vitest).

**Non-goals (deferred):**
- Drag-and-drop in the deck builder — click-to-move only (spec allows "drag or click").
- Draft-informed stats (first-pick rates etc.) — Phase 7 per spec.
- Remote/multiplayer draft — future extension; engine purity is the enabler, nothing more needed now.
- Changelog events for drafts/decks — the changelog tracks cube composition only.

## Global constraints (unchanged, still binding)

- Node >= 20; node is NOT on PATH — in Git Bash prefix with `export PATH="/c/Program Files/Microsoft Visual Studio/2022/Community/MSBuild/Microsoft/VisualStudio/NodeJs:$PATH"`.
- All packages `"type": "module"`, strict TS. `@cube/shared` is raw TS source, no build step.
- Run workspace commands from repo root with `-w`. Client has no `typecheck` script — `npm run build -w client` runs tsc.
- Migrations: `npx drizzle-kit generate` from `server/`, committed in `server/drizzle/`.
- Server tests use `createDb(':memory:')`; client tests stub `fetch`.
- New API routes mount in `server/src/app.ts` BEFORE the `app.all('/api/*', ...404)` guard.
- Branch `feat/phase-4-draft-deckbuild`; one commit per task minimum.

---

## Task 1: Seeded RNG + draft engine

**Files:**
- Create: `shared/src/rng.ts`, `shared/src/draft.ts`, `shared/src/draft.test.ts`
- Modify: `shared/src/index.ts`

**Interfaces produced (used by Tasks 2, 5, 7):**
- `mulberry32(seed): () => number`, `shuffled(items, rand): T[]`
- `DraftConfig { players, packsPerPlayer, cardsPerPack, picksPerRound, seed }`
- `DraftState { config, round, hands, unopened, pools, pickedThisStep, history, complete }` (all card refs are scryfallIds)
- `DraftPickRecord { seat, cardId, round, pickInRound }`
- `requiredCubeSize(config): number`
- `createDraft(config, cardIds): DraftState` (throws if too few cards)
- `applyPick(state, seat, cardId): DraftState` (pure; auto-rotates/opens packs/completes)
- `seatDoneThisStep(state, seat): boolean`
- `DraftRecord { id, cubeId, status, state, createdAt }` (server row shape)

**Semantics:** All seats pick simultaneously each step. A seat is done for the step when it has made `picksPerRound` picks or its pack is empty. When every seat is done: rotate packs (even rounds pass left/+1, odd rounds pass right/−1); if all packs are empty, open the next pack (round+1) or complete the draft.

**Step 1: Failing tests** — `shared/src/draft.test.ts`:

```ts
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
```

**Step 2: Implement** — `shared/src/rng.ts`:

```ts
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled<T>(items: T[], rand: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
```

`shared/src/draft.ts`:

```ts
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
```

**Step 3: Export** — add to `shared/src/index.ts`:

```ts
export * from './draft';
export * from './rng';
```

**Step 4: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: pure seeded draft engine with pick history`

---

## Task 2: Bot picker

**Files:**
- Create: `shared/src/bots.ts`, `shared/src/bots.test.ts`
- Modify: `shared/src/index.ts`

**Interfaces produced (used by Tasks 7):**
- `CardRater = (card: CardData, pool: CardData[]) => number`
- `defaultRater: CardRater` (rarity quality + curve sweet spot + color commitment − crowded-slot penalty)
- `botPick(state, seat, cardsById, rater?): string`
- `advanceBots(state, userSeat, cardsById, rater?): DraftState` — picks for every non-user seat until all bots wait on the user or the draft completes; pass `userSeat: -1` to let bots run the entire draft.

**Step 1: Failing tests** — `shared/src/bots.test.ts`:

```ts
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
```

**Step 2: Implement** — `shared/src/bots.ts`:

```ts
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
```

**Step 3: Export** — add `export * from './bots';` to `shared/src/index.ts`.

**Step 4: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: bot picker with pluggable rating heuristic`

---

## Task 3: Deck types + exporters (Arena / MTGO .dek / Cockatrice .cod)

**Files:**
- Create: `shared/src/deck.ts`, `shared/src/deckExport.ts`, `shared/src/deckExport.test.ts`
- Modify: `shared/src/index.ts`

**Interfaces produced (used by Tasks 5, 8, 9):**
- `BasicColor`, `DeckLands = Record<BasicColor, number>`, `BASIC_LAND_NAMES`, `emptyLands()`
- `Deck { id, draftId, name, main: string[], side: string[], lands, createdAt }`
- `exportDeckArena(main: CardData[], side: CardData[], lands): string`
- `exportDeckDek(main, side, lands): string`
- `exportDeckCod(name, main, side, lands): string`

**Step 1: Failing tests** — `shared/src/deckExport.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { CardData } from './card';
import { emptyLands } from './deck';
import { exportDeckArena, exportDeckCod, exportDeckDek } from './deckExport';

function card(name: string): CardData {
  return {
    scryfallId: name,
    name,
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
    priceUsd: null
  };
}

const main = [card('Lightning Bolt'), card('Lightning Bolt'), card('Brainstorm')];
const side = [card('Pyroblast')];
const lands = { ...emptyLands(), R: 8, U: 7 };

describe('exportDeckArena', () => {
  it('collapses counts, includes lands, sections the sideboard', () => {
    expect(exportDeckArena(main, side, lands)).toBe(
      'Deck\n1 Brainstorm\n2 Lightning Bolt\n7 Island\n8 Mountain\n\nSideboard\n1 Pyroblast\n'
    );
  });
});

describe('exportDeckDek', () => {
  it('writes MTGO XML with quantities and sideboard flags', () => {
    const dek = exportDeckDek([card('Sword of Fire & Ice')], side, emptyLands());
    expect(dek).toContain('<Cards CatID="0" Quantity="1" Sideboard="false" Name="Sword of Fire &amp; Ice" />');
    expect(dek).toContain('<Cards CatID="0" Quantity="1" Sideboard="true" Name="Pyroblast" />');
  });
});

describe('exportDeckCod', () => {
  it('writes Cockatrice zones with the deck name', () => {
    const cod = exportDeckCod('My Deck', main, side, lands);
    expect(cod).toContain('<deckname>My Deck</deckname>');
    expect(cod).toContain('<zone name="main">');
    expect(cod).toContain('<card number="2" name="Lightning Bolt"/>');
    expect(cod).toContain('<card number="8" name="Mountain"/>');
    expect(cod).toContain('<zone name="side">');
  });
});
```

**Step 2: Implement** — `shared/src/deck.ts`:

```ts
export type BasicColor = 'W' | 'U' | 'B' | 'R' | 'G';

export type DeckLands = Record<BasicColor, number>;

export const BASIC_COLORS: BasicColor[] = ['W', 'U', 'B', 'R', 'G'];

export const BASIC_LAND_NAMES: Record<BasicColor, string> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest'
};

export const emptyLands = (): DeckLands => ({ W: 0, U: 0, B: 0, R: 0, G: 0 });

export interface Deck {
  id: number;
  draftId: number;
  name: string;
  main: string[];
  side: string[];
  lands: DeckLands;
  createdAt: string;
}
```

`shared/src/deckExport.ts`:

```ts
import type { CardData } from './card';
import { BASIC_COLORS, BASIC_LAND_NAMES, type DeckLands } from './deck';

function counted(cards: CardData[]): [string, number][] {
  const map = new Map<string, number>();
  for (const c of cards) map.set(c.name, (map.get(c.name) ?? 0) + 1);
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function landEntries(lands: DeckLands): [string, number][] {
  return BASIC_COLORS.filter((c) => lands[c] > 0).map((c) => [BASIC_LAND_NAMES[c], lands[c]]);
}

export function exportDeckArena(main: CardData[], side: CardData[], lands: DeckLands): string {
  const lines = ['Deck'];
  for (const [name, n] of [...counted(main), ...landEntries(lands)]) lines.push(`${n} ${name}`);
  if (side.length) {
    lines.push('', 'Sideboard');
    for (const [name, n] of counted(side)) lines.push(`${n} ${name}`);
  }
  return lines.join('\n') + '\n';
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportDeckDek(main: CardData[], side: CardData[], lands: DeckLands): string {
  const line = (name: string, n: number, sb: boolean) =>
    `  <Cards CatID="0" Quantity="${n}" Sideboard="${sb}" Name="${xmlEscape(name)}" />`;
  const lines = ['<?xml version="1.0" encoding="utf-8"?>', '<Deck>'];
  for (const [name, n] of [...counted(main), ...landEntries(lands)]) lines.push(line(name, n, false));
  for (const [name, n] of counted(side)) lines.push(line(name, n, true));
  lines.push('</Deck>');
  return lines.join('\n') + '\n';
}

export function exportDeckCod(
  deckName: string,
  main: CardData[],
  side: CardData[],
  lands: DeckLands
): string {
  const zone = (zoneName: string, entries: [string, number][]) => [
    `  <zone name="${zoneName}">`,
    ...entries.map(([n, q]) => `    <card number="${q}" name="${xmlEscape(n)}"/>`),
    '  </zone>'
  ];
  return (
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<cockatrice_deck version="1">',
      `  <deckname>${xmlEscape(deckName)}</deckname>`,
      ...zone('main', [...counted(main), ...landEntries(lands)]),
      ...zone('side', counted(side)),
      '</cockatrice_deck>'
    ].join('\n') + '\n'
  );
}
```

**Step 3: Export** — add to `shared/src/index.ts`:

```ts
export * from './deck';
export * from './deckExport';
```

**Step 4: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: deck types and Arena/MTGO/Cockatrice exporters`

---

## Task 4: drafts + decks schema and migration

**Files:**
- Modify: `server/src/db/schema.ts`
- Create: `server/drizzle/0003_*.sql` (generated)
- Modify: `server/src/db/db.test.ts`

**Step 1: Failing test** — append to `server/src/db/db.test.ts` (extend the schema import with `decks, drafts`):

```ts
describe('drafts and decks schema', () => {
  it('stores drafts and cascades decks on draft delete', () => {
    const db = createDb(':memory:');
    const cube = db.insert(cubes).values({ name: 'C' }).returning().get();
    const draft = db
      .insert(drafts)
      .values({ cubeId: cube.id, state: '{}' })
      .returning()
      .get();
    expect(draft.status).toBe('active');
    const deck = db.insert(decks).values({ draftId: draft.id }).returning().get();
    expect(JSON.parse(deck.lands)).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0 });
    db.delete(drafts).where(eq(drafts.id, draft.id)).run();
    expect(db.select().from(decks).all()).toHaveLength(0);
  });
});
```

**Step 2: Schema** — append to `server/src/db/schema.ts`:

```ts
export const drafts = sqliteTable('drafts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cubeId: integer('cube_id')
    .notNull()
    .references(() => cubes.id, { onDelete: 'cascade' }),
  status: text('status').notNull().default('active'),
  state: text('state').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});

export const decks = sqliteTable('decks', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  draftId: integer('draft_id')
    .notNull()
    .references(() => drafts.id, { onDelete: 'cascade' }),
  name: text('name').notNull().default('Draft deck'),
  main: text('main').notNull().default('[]'),
  side: text('side').notNull().default('[]'),
  lands: text('lands').notNull().default('{"W":0,"U":0,"B":0,"R":0,"G":0}'),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});
```

**Step 3: Migration** — from `server/`: `npx drizzle-kit generate` → inspect `drizzle/0003_*.sql` (both tables, FKs `ON DELETE cascade`).

**Step 4: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: drafts and decks tables with migration`

---

## Task 5: Server draft + deck routes

**Files:**
- Create: `server/src/routes/drafts.ts`, `server/src/routes/drafts.test.ts`
- Modify: `server/src/app.ts` (mount)

**Interfaces produced (used by Tasks 6–9):**
- `POST /api/cubes/:cubeId/drafts` `{ state: DraftState }` → 201 `DraftRecord`
- `GET /api/cubes/:cubeId/drafts` → `DraftRecord[]`
- `GET /api/drafts/:draftId` → `DraftRecord` | 404
- `PATCH /api/drafts/:draftId` `{ state }` → `DraftRecord` (status derived from `state.complete`)
- `POST /api/drafts/:draftId/decks` `{ name?, main?, side?, lands? }` → 201 `Deck`
- `GET /api/drafts/:draftId/decks` → `Deck[]`
- `GET /api/decks/:deckId` → `Deck` | 404
- `PATCH /api/decks/:deckId` `{ name?, main?, side?, lands? }` → `Deck` | 404

**Step 1: Failing tests** — `server/src/routes/drafts.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createDraft } from '@cube/shared';
import { createApp } from '../app';
import { createDb } from '../db/index';

function setup() {
  return createApp(createDb(':memory:'), { fetchCard: vi.fn(), autocomplete: vi.fn() });
}

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

const state = createDraft(
  { players: 2, packsPerPlayer: 1, cardsPerPack: 2, picksPerRound: 1, seed: 1 },
  ['a', 'b', 'c', 'd']
);

async function seedDraft(app: ReturnType<typeof setup>) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  const draft = await (
    await app.request(`/api/cubes/${cube.id}/drafts`, json({ state }))
  ).json();
  return { cubeId: cube.id as number, draftId: draft.id as number };
}

describe('draft routes', () => {
  it('creates, lists, gets, and patches a draft with derived status', async () => {
    const app = setup();
    const { cubeId, draftId } = await seedDraft(app);

    const list = await (await app.request(`/api/cubes/${cubeId}/drafts`)).json();
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('active');
    expect(list[0].state.hands).toEqual(state.hands);

    const done = { ...state, complete: true };
    const patched = await (
      await app.request(`/api/drafts/${draftId}`, json({ state: done }, 'PATCH'))
    ).json();
    expect(patched.status).toBe('complete');

    const got = await (await app.request(`/api/drafts/${draftId}`)).json();
    expect(got.state.complete).toBe(true);
  });

  it('404s on unknown cube or draft', async () => {
    const app = setup();
    expect((await app.request('/api/cubes/9/drafts', json({ state }))).status).toBe(404);
    expect((await app.request('/api/drafts/9')).status).toBe(404);
    expect((await app.request('/api/drafts/9', json({ state }, 'PATCH'))).status).toBe(404);
  });
});

describe('deck routes', () => {
  it('creates, gets, and patches a deck', async () => {
    const app = setup();
    const { draftId } = await seedDraft(app);

    const created = await (
      await app.request(`/api/drafts/${draftId}/decks`, json({ side: ['a', 'b'] }))
    ).json();
    expect(created.name).toBe('Draft deck');
    expect(created.side).toEqual(['a', 'b']);
    expect(created.lands).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0 });

    const list = await (await app.request(`/api/drafts/${draftId}/decks`)).json();
    expect(list).toHaveLength(1);

    const patched = await (
      await app.request(
        `/api/decks/${created.id}`,
        json({ name: 'Izzet', main: ['a'], side: ['b'], lands: { W: 0, U: 9, B: 0, R: 8, G: 0 } }, 'PATCH')
      )
    ).json();
    expect(patched.name).toBe('Izzet');
    expect(patched.main).toEqual(['a']);
    expect(patched.lands.U).toBe(9);

    const got = await (await app.request(`/api/decks/${created.id}`)).json();
    expect(got.main).toEqual(['a']);
  });

  it('404s on unknown draft or deck', async () => {
    const app = setup();
    expect((await app.request('/api/drafts/9/decks', json({}))).status).toBe(404);
    expect((await app.request('/api/decks/9')).status).toBe(404);
    expect((await app.request('/api/decks/9', json({ name: 'x' }, 'PATCH'))).status).toBe(404);
  });
});
```

**Step 2: Implement** — `server/src/routes/drafts.ts`:

```ts
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Deck, DeckLands, DraftRecord, DraftState } from '@cube/shared';
import type { Db } from '../db/index';
import { cubes, decks, drafts } from '../db/schema';

type DraftRow = typeof drafts.$inferSelect;
type DeckRow = typeof decks.$inferSelect;

const toDraft = (row: DraftRow): DraftRecord => ({
  id: row.id,
  cubeId: row.cubeId,
  status: row.status as 'active' | 'complete',
  state: JSON.parse(row.state) as DraftState,
  createdAt: row.createdAt
});

const toDeck = (row: DeckRow): Deck => ({
  id: row.id,
  draftId: row.draftId,
  name: row.name,
  main: JSON.parse(row.main) as string[],
  side: JSON.parse(row.side) as string[],
  lands: JSON.parse(row.lands) as DeckLands,
  createdAt: row.createdAt
});

interface DeckPatch {
  name?: string;
  main?: string[];
  side?: string[];
  lands?: DeckLands;
}

export function draftsRoutes(db: Db) {
  const app = new Hono();

  app.post('/cubes/:cubeId/drafts', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const body = await c.req.json<{ state?: DraftState }>();
    if (!body.state) return c.json({ error: 'state is required' }, 400);
    const row = db
      .insert(drafts)
      .values({
        cubeId,
        state: JSON.stringify(body.state),
        status: body.state.complete ? 'complete' : 'active'
      })
      .returning()
      .get();
    return c.json(toDraft(row), 201);
  });

  app.get('/cubes/:cubeId/drafts', (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    return c.json(db.select().from(drafts).where(eq(drafts.cubeId, cubeId)).all().map(toDraft));
  });

  app.get('/drafts/:draftId', (c) => {
    const row = db
      .select()
      .from(drafts)
      .where(eq(drafts.id, Number(c.req.param('draftId'))))
      .get();
    return row ? c.json(toDraft(row)) : c.json({ error: 'draft not found' }, 404);
  });

  app.patch('/drafts/:draftId', async (c) => {
    const draftId = Number(c.req.param('draftId'));
    const body = await c.req.json<{ state?: DraftState }>();
    if (!body.state) return c.json({ error: 'state is required' }, 400);
    const row = db
      .update(drafts)
      .set({
        state: JSON.stringify(body.state),
        status: body.state.complete ? 'complete' : 'active'
      })
      .where(eq(drafts.id, draftId))
      .returning()
      .get();
    return row ? c.json(toDraft(row)) : c.json({ error: 'draft not found' }, 404);
  });

  app.post('/drafts/:draftId/decks', async (c) => {
    const draftId = Number(c.req.param('draftId'));
    const draft = db.select().from(drafts).where(eq(drafts.id, draftId)).get();
    if (!draft) return c.json({ error: 'draft not found' }, 404);
    const body = await c.req.json<DeckPatch>();
    const row = db
      .insert(decks)
      .values({
        draftId,
        ...(body.name ? { name: body.name } : {}),
        ...(body.main ? { main: JSON.stringify(body.main) } : {}),
        ...(body.side ? { side: JSON.stringify(body.side) } : {}),
        ...(body.lands ? { lands: JSON.stringify(body.lands) } : {})
      })
      .returning()
      .get();
    return c.json(toDeck(row), 201);
  });

  app.get('/drafts/:draftId/decks', (c) => {
    const draftId = Number(c.req.param('draftId'));
    return c.json(db.select().from(decks).where(eq(decks.draftId, draftId)).all().map(toDeck));
  });

  app.get('/decks/:deckId', (c) => {
    const row = db
      .select()
      .from(decks)
      .where(eq(decks.id, Number(c.req.param('deckId'))))
      .get();
    return row ? c.json(toDeck(row)) : c.json({ error: 'deck not found' }, 404);
  });

  app.patch('/decks/:deckId', async (c) => {
    const deckId = Number(c.req.param('deckId'));
    const body = await c.req.json<DeckPatch>();
    const updates: Partial<Record<'name' | 'main' | 'side' | 'lands', string>> = {};
    if (body.name?.trim()) updates.name = body.name.trim();
    if (body.main) updates.main = JSON.stringify(body.main);
    if (body.side) updates.side = JSON.stringify(body.side);
    if (body.lands) updates.lands = JSON.stringify(body.lands);
    if (!Object.keys(updates).length) return c.json({ error: 'nothing to update' }, 400);
    const row = db.update(decks).set(updates).where(eq(decks.id, deckId)).returning().get();
    return row ? c.json(toDeck(row)) : c.json({ error: 'deck not found' }, 404);
  });

  return app;
}
```

**Step 3: Mount** — in `server/src/app.ts` after the import mount, before the 404 guard:

```ts
app.route('/api', draftsRoutes(db));
```

(with `import { draftsRoutes } from './routes/drafts';`)

**Step 4: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: draft and deck CRUD routes`

---

## Task 6: Client API + download util + draft setup page

**Files:**
- Modify: `client/src/api.ts`, `client/src/App.tsx`, `client/src/pages/CubePage.tsx`
- Create: `client/src/download.ts`, `client/src/pages/DraftSetupPage.tsx`, `client/src/pages/DraftSetupPage.test.tsx`

**Step 1: Extract download helper** — create `client/src/download.ts`:

```ts
export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
```

In `client/src/pages/CubePage.tsx`: delete the local `download` function and add `import { download } from '../download';`.

**Step 2: API additions** — in `client/src/api.ts`, extend the type import to include `Deck, DeckLands, DraftRecord, DraftState` and append:

```ts
export const saveDraft = (cubeId: number, state: DraftState) =>
  req<DraftRecord>(`/api/cubes/${cubeId}/drafts`, { method: 'POST', body: JSON.stringify({ state }) });
export const listDrafts = (cubeId: number) => req<DraftRecord[]>(`/api/cubes/${cubeId}/drafts`);
export const getDraft = (draftId: number) => req<DraftRecord>(`/api/drafts/${draftId}`);
export const updateDraft = (draftId: number, state: DraftState) =>
  req<DraftRecord>(`/api/drafts/${draftId}`, { method: 'PATCH', body: JSON.stringify({ state }) });
export const createDeck = (
  draftId: number,
  payload: { name?: string; main?: string[]; side?: string[]; lands?: DeckLands }
) => req<Deck>(`/api/drafts/${draftId}/decks`, { method: 'POST', body: JSON.stringify(payload) });
export const listDecks = (draftId: number) => req<Deck[]>(`/api/drafts/${draftId}/decks`);
export const getDeck = (deckId: number) => req<Deck>(`/api/decks/${deckId}`);
export const updateDeck = (
  deckId: number,
  patch: { name?: string; main?: string[]; side?: string[]; lands?: DeckLands }
) => req<Deck>(`/api/decks/${deckId}`, { method: 'PATCH', body: JSON.stringify(patch) });
```

**Step 3: Failing test** — `client/src/pages/DraftSetupPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DraftSetupPage } from './DraftSetupPage';

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

const cubeCards = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  cubeId: 1,
  board: 'main',
  notes: '',
  addedAt: '',
  tags: [],
  card: {
    scryfallId: `s${i}`,
    name: `Card ${i}`,
    manaCost: '{1}',
    manaValue: 1,
    colors: ['R'],
    colorIdentity: ['R'],
    typeLine: 'Instant',
    oracleText: '',
    rarity: 'common',
    set: 'tst',
    imageSmall: '',
    imageNormal: '',
    priceUsd: null
  }
}));

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/cubes/1/draft']}>
        <Routes>
          <Route path="/cubes/:id/draft" element={<DraftSetupPage />} />
          <Route path="/drafts/:id" element={<div>draft page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('DraftSetupPage', () => {
  it('blocks start when the cube is too small, starts when valid', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/cubes/1/cards') return jsonResponse(cubeCards);
      if (url === '/api/cubes/1/drafts' && init?.method === 'POST')
        return jsonResponse({ id: 5, cubeId: 1, status: 'active', state: {}, createdAt: '' });
      if (url === '/api/cubes/1/drafts') return jsonResponse([]);
      return jsonResponse({ error: 'unexpected' });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await waitFor(() =>
      expect(screen.getByText(/8 main-board cards available/i)).toBeInTheDocument()
    );
    // defaults 8×3×15 need 360 cards
    expect(screen.getByRole('button', { name: /start draft/i })).toBeDisabled();

    await userEvent.clear(screen.getByLabelText(/players/i));
    await userEvent.type(screen.getByLabelText(/players/i), '2');
    await userEvent.clear(screen.getByLabelText(/packs per player/i));
    await userEvent.type(screen.getByLabelText(/packs per player/i), '2');
    await userEvent.clear(screen.getByLabelText(/cards per pack/i));
    await userEvent.type(screen.getByLabelText(/cards per pack/i), '2');
    await userEvent.type(screen.getByLabelText(/seed/i), '7');

    const start = screen.getByRole('button', { name: /start draft/i });
    expect(start).toBeEnabled();
    await userEvent.click(start);

    await waitFor(() => expect(screen.getByText('draft page')).toBeInTheDocument());
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    const sent = JSON.parse(post![1]!.body as string);
    expect(sent.state.config).toMatchObject({
      players: 2,
      packsPerPlayer: 2,
      cardsPerPack: 2,
      picksPerRound: 1,
      seed: 7
    });
    // bots pre-picked for seats 1..n-1; user seat still waiting
    expect(sent.state.pools[1]).toHaveLength(1);
    expect(sent.state.pools[0]).toHaveLength(0);
  });
});
```

**Step 4: Implement** — `client/src/pages/DraftSetupPage.tsx`:

```tsx
import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { advanceBots, createDraft, requiredCubeSize, type DraftConfig } from '@cube/shared';
import { listCubeCards, listDrafts, saveDraft } from '../api';

function NumField({
  label,
  value,
  onChange
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      {label}
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-20 rounded border px-2 py-1"
      />
    </label>
  );
}

export function DraftSetupPage() {
  const cubeId = Number(useParams().id);
  const navigate = useNavigate();
  const [players, setPlayers] = useState(8);
  const [packsPerPlayer, setPacksPerPlayer] = useState(3);
  const [cardsPerPack, setCardsPerPack] = useState(15);
  const [picksPerRound, setPicksPerRound] = useState(1);
  const [seedText, setSeedText] = useState('');

  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });
  const { data: drafts } = useQuery({
    queryKey: ['drafts', cubeId],
    queryFn: () => listDrafts(cubeId)
  });

  const mainCards = useMemo(
    () => (cards ?? []).filter((row) => row.board === 'main'),
    [cards]
  );
  const cardsById = useMemo(
    () => new Map(mainCards.map((row) => [row.card.scryfallId, row.card])),
    [mainCards]
  );

  const config: DraftConfig = {
    players,
    packsPerPlayer,
    cardsPerPack,
    picksPerRound,
    seed: seedText.trim() ? Number(seedText.trim()) : Math.floor(Math.random() * 2 ** 31)
  };
  const required = requiredCubeSize(config);
  const valid =
    players >= 2 &&
    packsPerPlayer >= 1 &&
    cardsPerPack >= 1 &&
    picksPerRound >= 1 &&
    mainCards.length >= required;

  const start = useMutation({
    mutationFn: () => {
      const initial = createDraft(config, mainCards.map((row) => row.card.scryfallId));
      return saveDraft(cubeId, advanceBots(initial, 0, cardsById));
    },
    onSuccess: (draft) => navigate(`/drafts/${draft.id}`)
  });

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Playtest draft</h1>
        <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>
      <div className="max-w-xs space-y-2">
        <NumField label="Players" value={players} onChange={setPlayers} />
        <NumField label="Packs per player" value={packsPerPlayer} onChange={setPacksPerPlayer} />
        <NumField label="Cards per pack" value={cardsPerPack} onChange={setCardsPerPack} />
        <NumField label="Picks per round" value={picksPerRound} onChange={setPicksPerRound} />
        <label className="flex items-center justify-between gap-2 text-sm">
          Seed (optional)
          <input
            value={seedText}
            onChange={(e) => setSeedText(e.target.value)}
            className="w-20 rounded border px-2 py-1"
          />
        </label>
        <p className="text-sm text-gray-600">
          Needs {required} cards — {mainCards.length} main-board cards available.
        </p>
        <button
          type="button"
          onClick={() => start.mutate()}
          disabled={!valid || start.isPending}
          className="rounded bg-blue-600 px-4 py-1.5 text-sm text-white disabled:opacity-50"
        >
          Start draft
        </button>
        {start.isError && <p className="text-sm text-red-600">{start.error.message}</p>}
      </div>

      {(drafts ?? []).length > 0 && (
        <div className="mt-8">
          <h2 className="mb-2 text-sm font-semibold">Past drafts</h2>
          <ul className="space-y-1 text-sm">
            {(drafts ?? []).map((d) => (
              <li key={d.id}>
                <Link to={`/drafts/${d.id}`} className="text-blue-700 underline">
                  Draft #{d.id}
                </Link>{' '}
                — {d.status} — {d.createdAt}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
```

**Step 5: Route + link** — in `client/src/App.tsx` add `import { DraftSetupPage } from './pages/DraftSetupPage';` and:

```tsx
<Route path="/cubes/:id/draft" element={<DraftSetupPage />} />
```

In `client/src/pages/CubePage.tsx` header links, before the Import link:

```tsx
          <Link to={`/cubes/${cubeId}/draft`} className="text-sm text-blue-700 underline">
            Draft
          </Link>
```

**Step 6: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: draft setup page with validation and past drafts`

---

## Task 7: Draft page (pick loop, pool panel, review)

**Files:**
- Create: `client/src/pages/DraftPage.tsx`, `client/src/pages/DraftPage.test.tsx`
- Modify: `client/src/App.tsx`

**Step 1: Failing test** — `client/src/pages/DraftPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { advanceBots, createDraft } from '@cube/shared';
import { DraftPage } from './DraftPage';

const cards = ['a', 'b', 'c', 'd'].map((id, i) => ({
  id: i + 1,
  cubeId: 1,
  board: 'main',
  notes: '',
  addedAt: '',
  tags: [],
  card: {
    scryfallId: id,
    name: `Card ${id.toUpperCase()}`,
    manaCost: '{1}',
    manaValue: 1,
    colors: ['R'],
    colorIdentity: ['R'],
    typeLine: 'Instant',
    oracleText: '',
    rarity: 'common',
    set: 'tst',
    imageSmall: '',
    imageNormal: '',
    priceUsd: null
  }
}));
const cardsById = new Map(cards.map((r) => [r.card.scryfallId, r.card]));

const initialState = advanceBots(
  createDraft(
    { players: 2, packsPerPlayer: 1, cardsPerPack: 2, picksPerRound: 1, seed: 1 },
    ['a', 'b', 'c', 'd']
  ),
  0,
  cardsById
);

const draftRecord = { id: 1, cubeId: 1, status: 'active', state: initialState, createdAt: '' };

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/drafts/1']}>
        <Routes>
          <Route path="/drafts/:id" element={<DraftPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('DraftPage', () => {
  it('lets the user pick through to completion and persists state', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/drafts/1' && init?.method === 'PATCH') {
        return jsonResponse({ ...draftRecord, state: JSON.parse(init.body as string).state });
      }
      if (url === '/api/drafts/1') return jsonResponse(draftRecord);
      if (url === '/api/cubes/1/cards') return jsonResponse(cards);
      if (url === '/api/drafts/1/decks') return jsonResponse([]);
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await waitFor(() => expect(screen.getByText(/pack 1/i)).toBeInTheDocument());
    // user hand is 2 cards; pick the first by its name button
    const firstPick = initialState.hands[0][0];
    await userEvent.click(screen.getByRole('button', { name: cardsById.get(firstPick)!.name }));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true)
    );

    // one card left after rotation — pick it to finish
    const remaining = await screen.findAllByRole('button', { name: /^Card [A-D]$/ });
    await userEvent.click(remaining[0]);

    await waitFor(() => expect(screen.getByText(/draft complete/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /build deck/i })).toBeInTheDocument();
  });
});
```

**Step 2: Implement** — `client/src/pages/DraftPage.tsx`:

```tsx
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  advanceBots,
  applyPick,
  colorCategory,
  emptyLands,
  type CardData,
  type DraftState
} from '@cube/shared';
import { createDeck, getDraft, listCubeCards, listDecks, updateDraft } from '../api';

function PackGrid({
  cardIds,
  cardsById,
  onPick
}: {
  cardIds: string[];
  cardsById: Map<string, CardData>;
  onPick: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
      {cardIds.map((id) => {
        const card = cardsById.get(id);
        return (
          <button key={id} type="button" onClick={() => onPick(id)} title={card?.name ?? id}>
            {card?.imageNormal ? (
              <img src={card.imageNormal} alt={card.name} className="w-full rounded-xl hover:ring-2 hover:ring-blue-500" />
            ) : (
              <span className="flex aspect-[63/88] w-full items-center justify-center rounded-xl border p-2 text-center text-xs hover:ring-2 hover:ring-blue-500">
                {card?.name ?? id}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const COLOR_LABELS: Record<string, string> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
  multi: 'Multicolor',
  colorless: 'Colorless'
};

function PoolPanel({ cardIds, cardsById }: { cardIds: string[]; cardsById: Map<string, CardData> }) {
  const groups = new Map<string, CardData[]>();
  for (const id of cardIds) {
    const card = cardsById.get(id);
    if (!card) continue;
    const key = colorCategory(card.colors);
    const list = groups.get(key) ?? [];
    list.push(card);
    groups.set(key, list);
  }
  const order = ['W', 'U', 'B', 'R', 'G', 'multi', 'colorless'];
  return (
    <aside className="w-56 shrink-0 text-sm">
      <h2 className="mb-2 font-semibold">Your picks ({cardIds.length})</h2>
      {order
        .filter((key) => groups.has(key))
        .map((key) => {
          const list = groups.get(key)!.sort((a, b) => a.manaValue - b.manaValue || a.name.localeCompare(b.name));
          return (
            <div key={key} className="mb-2">
              <h3 className="text-xs font-semibold text-gray-600">
                {COLOR_LABELS[key]} ({list.length})
              </h3>
              <ul>
                {list.map((card, i) => (
                  <li key={`${card.scryfallId}-${i}`}>
                    {card.name} <span className="text-gray-400">({card.manaValue})</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
    </aside>
  );
}

export function DraftPage() {
  const draftId = Number(useParams().id);
  const navigate = useNavigate();
  const [state, setState] = useState<DraftState | null>(null);
  const [reviewRound, setReviewRound] = useState(0);
  const [reviewSeat, setReviewSeat] = useState(0);

  const { data: draft } = useQuery({ queryKey: ['draft', draftId], queryFn: () => getDraft(draftId) });
  const cubeId = draft?.cubeId;
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId!),
    enabled: !!cubeId
  });
  const complete = state?.complete ?? false;
  const { data: decks } = useQuery({
    queryKey: ['decks', draftId],
    queryFn: () => listDecks(draftId),
    enabled: complete
  });

  useEffect(() => {
    if (draft && !state) setState(draft.state);
  }, [draft, state]);

  const cardsById = useMemo(
    () => new Map((cards ?? []).map((row) => [row.card.scryfallId, row.card])),
    [cards]
  );

  const persist = useMutation({ mutationFn: (s: DraftState) => updateDraft(draftId, s) });
  const buildDeck = useMutation({
    mutationFn: () =>
      createDeck(draftId, { name: `Draft #${draftId} deck`, side: state?.pools[0] ?? [], lands: emptyLands() }),
    onSuccess: (deck) => navigate(`/decks/${deck.id}`)
  });

  const pick = (cardId: string) => {
    if (!state || state.complete || !cardsById.size) return;
    const next = advanceBots(applyPick(state, 0, cardId), 0, cardsById);
    setState(next);
    persist.mutate(next);
  };

  if (!state) return <p className="text-sm text-gray-600">Loading…</p>;

  const name = (id: string) => cardsById.get(id)?.name ?? id;
  const userPicksThisRound = state.history.filter((p) => p.seat === 0 && p.round === state.round).length;
  const reviewPicks = state.history.filter((p) => p.seat === reviewSeat && p.round === reviewRound);

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Draft #{draftId}</h1>
        <Link to={`/cubes/${draft?.cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>

      {!complete ? (
        <div className="flex gap-6">
          <div className="flex-1">
            <h2 className="mb-2 text-sm font-semibold">
              Pack {state.round + 1} · Pick {userPicksThisRound + 1} · {state.hands[0].length} cards
            </h2>
            <PackGrid cardIds={state.hands[0]} cardsById={cardsById} onPick={pick} />
          </div>
          <PoolPanel cardIds={state.pools[0]} cardsById={cardsById} />
        </div>
      ) : (
        <div>
          <p className="mb-3 text-sm font-semibold text-green-700">
            Draft complete — {state.pools[0].length} cards in your pool.
          </p>
          <button
            type="button"
            onClick={() =>
              decks?.length ? navigate(`/decks/${decks[0].id}`) : buildDeck.mutate()
            }
            disabled={buildDeck.isPending}
            className="mb-6 rounded bg-blue-600 px-4 py-1.5 text-sm text-white disabled:opacity-50"
          >
            Build deck
          </button>

          <div className="flex gap-6">
            <div className="flex-1">
              <h2 className="mb-2 text-sm font-semibold">Pick history</h2>
              <div className="mb-2 flex gap-2 text-sm">
                <label className="flex items-center gap-1">
                  Pack
                  <select
                    value={reviewRound}
                    onChange={(e) => setReviewRound(Number(e.target.value))}
                    className="rounded border px-1 py-0.5"
                  >
                    {Array.from({ length: state.config.packsPerPlayer }, (_, i) => (
                      <option key={i} value={i}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1">
                  Seat
                  <select
                    value={reviewSeat}
                    onChange={(e) => setReviewSeat(Number(e.target.value))}
                    className="rounded border px-1 py-0.5"
                  >
                    {Array.from({ length: state.config.players }, (_, i) => (
                      <option key={i} value={i}>
                        {i === 0 ? 'You' : `Bot ${i}`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <ol className="list-decimal pl-6 text-sm">
                {reviewPicks.map((p) => (
                  <li key={`${p.seat}-${p.round}-${p.pickInRound}`}>{name(p.cardId)}</li>
                ))}
              </ol>
            </div>
            <PoolPanel cardIds={state.pools[0]} cardsById={cardsById} />
          </div>
        </div>
      )}
    </div>
  );
}
```

**Step 3: Route** — in `client/src/App.tsx` add `import { DraftPage } from './pages/DraftPage';` and:

```tsx
<Route path="/drafts/:id" element={<DraftPage />} />
```

**Step 4: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: draft page with bot picking loop and history review`

---

## Task 8: Deck builder page

**Files:**
- Create: `client/src/pages/DeckPage.tsx`, `client/src/pages/DeckPage.test.tsx`
- Modify: `client/src/App.tsx`

**Step 1: Failing test** — `client/src/pages/DeckPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeckPage } from './DeckPage';

const cards = ['a', 'b'].map((id, i) => ({
  id: i + 1,
  cubeId: 1,
  board: 'main',
  notes: '',
  addedAt: '',
  tags: [],
  card: {
    scryfallId: id,
    name: `Card ${id.toUpperCase()}`,
    manaCost: '{1}',
    manaValue: i + 1,
    colors: ['R'],
    colorIdentity: ['R'],
    typeLine: 'Instant',
    oracleText: '',
    rarity: 'common',
    set: 'tst',
    imageSmall: '',
    imageNormal: '',
    priceUsd: null
  }
}));

const deck = {
  id: 3,
  draftId: 1,
  name: 'Draft deck',
  main: [],
  side: ['a', 'b'],
  lands: { W: 0, U: 0, B: 0, R: 0, G: 0 },
  createdAt: ''
};

const draft = {
  id: 1,
  cubeId: 1,
  status: 'complete',
  state: { pools: [['a', 'b']], config: { players: 2 } },
  createdAt: ''
};

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/decks/3']}>
        <Routes>
          <Route path="/decks/:id" element={<DeckPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('DeckPage', () => {
  it('moves cards pool→deck, steps lands, and saves', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/decks/3' && init?.method === 'PATCH') {
        return jsonResponse({ ...deck, ...JSON.parse(init.body as string) });
      }
      if (url === '/api/decks/3') return jsonResponse(deck);
      if (url === '/api/drafts/1') return jsonResponse(draft);
      if (url === '/api/cubes/1/cards') return jsonResponse(cards);
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await waitFor(() => expect(screen.getByText(/pool \(2\)/i)).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Card A' }));
    expect(screen.getByText(/deck \(1 \+ 0 lands\)/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /add mountain/i }));
    await userEvent.click(screen.getByRole('button', { name: /add mountain/i }));
    expect(screen.getByText(/deck \(1 \+ 2 lands\)/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true)
    );
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(patch![1]!.body as string)).toEqual({
      name: 'Draft deck',
      main: ['a'],
      side: ['b'],
      lands: { W: 0, U: 0, B: 0, R: 2, G: 0 }
    });
  });
});
```

**Step 2: Implement** — `client/src/pages/DeckPage.tsx`:

```tsx
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BASIC_COLORS,
  BASIC_LAND_NAMES,
  emptyLands,
  exportDeckArena,
  exportDeckCod,
  exportDeckDek,
  type CardData,
  type DeckLands
} from '@cube/shared';
import { getDeck, getDraft, listCubeCards, updateDeck } from '../api';
import { download } from '../download';

function CardList({
  ids,
  cardsById,
  onMove
}: {
  ids: string[];
  cardsById: Map<string, CardData>;
  onMove: (index: number) => void;
}) {
  const sorted = ids
    .map((id, index) => ({ id, index, card: cardsById.get(id) }))
    .sort(
      (a, b) =>
        (a.card?.manaValue ?? 0) - (b.card?.manaValue ?? 0) ||
        (a.card?.name ?? a.id).localeCompare(b.card?.name ?? b.id)
    );
  return (
    <ul className="space-y-0.5 text-sm">
      {sorted.map(({ id, index, card }) => (
        <li key={`${id}-${index}`}>
          <button
            type="button"
            onClick={() => onMove(index)}
            className="w-full rounded px-1 text-left hover:bg-blue-50"
          >
            {card?.name ?? id} <span className="text-gray-400">({card?.manaValue ?? '?'})</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function DeckPage() {
  const deckId = Number(useParams().id);
  const [name, setName] = useState('');
  const [main, setMain] = useState<string[] | null>(null);
  const [lands, setLands] = useState<DeckLands>(emptyLands());

  const { data: deck } = useQuery({ queryKey: ['deck', deckId], queryFn: () => getDeck(deckId) });
  const draftId = deck?.draftId;
  const { data: draft } = useQuery({
    queryKey: ['draft', draftId],
    queryFn: () => getDraft(draftId!),
    enabled: !!draftId
  });
  const cubeId = draft?.cubeId;
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId!),
    enabled: !!cubeId
  });

  useEffect(() => {
    if (deck && main === null) {
      setName(deck.name);
      setMain(deck.main);
      setLands(deck.lands);
    }
  }, [deck, main]);

  const cardsById = useMemo(
    () => new Map((cards ?? []).map((row) => [row.card.scryfallId, row.card])),
    [cards]
  );

  const pool = draft?.state.pools[0] ?? [];
  const side = useMemo(() => {
    const remaining = [...pool];
    for (const id of main ?? []) {
      const i = remaining.indexOf(id);
      if (i !== -1) remaining.splice(i, 1);
    }
    return remaining;
  }, [pool, main]);

  const save = useMutation({
    mutationFn: () => updateDeck(deckId, { name, main: main ?? [], side, lands })
  });

  if (!deck || main === null) return <p className="text-sm text-gray-600">Loading…</p>;

  const landTotal = BASIC_COLORS.reduce((sum, c) => sum + lands[c], 0);
  const resolve = (ids: string[]) =>
    ids.map((id) => cardsById.get(id)).filter((c): c is CardData => !!c);
  const mainCards = resolve(main);
  const curve = Array.from({ length: 8 }, (_, mv) =>
    mainCards.filter((c) => Math.min(c.manaValue, 7) === mv).length
  );
  const colorCounts = new Map<string, number>();
  for (const c of mainCards)
    for (const col of c.colors) colorCounts.set(col, (colorCounts.get(col) ?? 0) + 1);

  const exports: [string, () => string][] = [
    ['Arena .txt', () => exportDeckArena(mainCards, resolve(side), lands)],
    ['MTGO .dek', () => exportDeckDek(mainCards, resolve(side), lands)],
    ['Cockatrice .cod', () => exportDeckCod(name, mainCards, resolve(side), lands)]
  ];
  const extFor = (label: string) => label.split('.').pop() ?? 'txt';

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Deck name"
          className="rounded border px-2 py-1 text-lg font-bold"
        />
        <div className="flex items-baseline gap-3">
          <Link to={`/drafts/${deck.draftId}`} className="text-sm text-blue-700 underline">
            Back to draft
          </Link>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={save.isPending}
          className="rounded bg-blue-600 px-4 py-1 text-white disabled:opacity-50"
        >
          Save
        </button>
        {save.isSuccess && <span className="text-green-700">Saved.</span>}
        {exports.map(([label, make]) => (
          <button
            key={label}
            type="button"
            onClick={() => download(`${name}.${extFor(label)}`, make(), 'text/plain')}
            className="text-blue-700 underline"
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
        {BASIC_COLORS.map((c) => (
          <span key={c} className="flex items-center gap-1">
            {BASIC_LAND_NAMES[c]}
            <button
              type="button"
              aria-label={`Remove ${BASIC_LAND_NAMES[c]}`}
              onClick={() => setLands({ ...lands, [c]: Math.max(0, lands[c] - 1) })}
              className="rounded border px-1.5"
            >
              −
            </button>
            {lands[c]}
            <button
              type="button"
              aria-label={`Add ${BASIC_LAND_NAMES[c]}`}
              onClick={() => setLands({ ...lands, [c]: lands[c] + 1 })}
              className="rounded border px-1.5"
            >
              +
            </button>
          </span>
        ))}
      </div>

      <div className="mb-4 text-sm text-gray-700">
        Curve:{' '}
        {curve.map((n, mv) => (
          <span key={mv} className="mr-2">
            {mv === 7 ? '7+' : mv}:{n}
          </span>
        ))}
        · Colors:{' '}
        {[...colorCounts.entries()].map(([c, n]) => (
          <span key={c} className="mr-1">
            {c}:{n}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-6">
        <section>
          <h2 className="mb-2 text-sm font-semibold">Pool ({side.length})</h2>
          <CardList
            ids={side}
            cardsById={cardsById}
            onMove={(i) => setMain([...main, side[i]])}
          />
        </section>
        <section>
          <h2 className="mb-2 text-sm font-semibold">
            Deck ({main.length} + {landTotal} lands)
          </h2>
          <CardList
            ids={main}
            cardsById={cardsById}
            onMove={(i) => setMain(main.filter((_, j) => j !== i))}
          />
        </section>
      </div>
    </div>
  );
}
```

**Step 3: Route** — in `client/src/App.tsx` add `import { DeckPage } from './pages/DeckPage';` and:

```tsx
<Route path="/decks/:id" element={<DeckPage />} />
```

**Step 4: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: two-pane deck builder with land stepper, stats, exports`

---

## Task 9: Full verification + E2E

**Step 1: All workspaces**
- `npm run test -w shared && npm run test -w server && npm run test -w client`
- `npm run typecheck -w shared && npm run typecheck -w server`
- `npm run build -w client`

**Step 2: API-level E2E** against a live server (temp `DB_PATH`):
- Create cube; import enough cards (reuse resolve+import with counts to seed quickly).
- POST a draft state built by the engine (via a small node -e script using tsx, or simply verify CRUD: POST state JSON, PATCH with `complete: true` → status flips, GET returns it).
- POST a deck, PATCH main/side/lands, GET reflects changes.

**Step 3: Commit** any fixes, then finish with superpowers:finishing-a-development-branch (merge to main per project precedent).

---

## Exit criteria

- [ ] Draft setup with defaults 8/3/15/1, optional seed, cube-size validation against main board
- [ ] Solo draft vs bots: user seat 1 picks from grid, picks accumulate in color/mv-grouped side panel, packs pass alternating directions, multi-pick rounds supported
- [ ] Engine is pure + seeded: same seed ⇒ same draft; property test proves no card ever lands in two pools
- [ ] Every pick by every seat recorded; completed drafts reviewable pack-by-pack per seat
- [ ] Drafts persisted (resumable via saved state) and listed per cube
- [ ] Deck builder: two-pane pool/deck click-to-move, basic-land stepper, live curve/color stats, named decks saved
- [ ] Deck exports: Arena text, MTGO .dek, Cockatrice .cod
- [ ] All workspace tests green; client build passes
