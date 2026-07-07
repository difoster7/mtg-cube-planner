# Phase 5: Analysis & Statistics Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** An Analysis page per cube: mana curve (overall + per color), color balance, type breakdown, creature ratios, archetype coverage with starved flags, color-pair support matrix, composition checks (duplicates, untagged, mana fixing vs. guideline) — all viewable at any changelog version.

**Architecture:** All statistics are pure functions in `shared/src/analysis.ts` operating on `AnalysisRow { card: CardData; tags: string[] }`. The client converts current cube cards to rows for "Now"; for a historical version it replays the changelog (`replayChangelog` for composition, new `replayTags` for tag state) and resolves any since-cut cards' `CardData` through the existing `/api/cards/resolve` endpoint (events carry card names). No new server code.

**Tech stack:** unchanged.

**Non-goals (deferred):**
- Draft-informed stats (first-pick rates, wheel rates) — Phase 7.
- Charts libraries — bars are plain CSS divs.
- Per-copy tag fidelity in historical views: `replayTags` tracks tags per scryfallId, so multiple copies of one card share tag state at a version (current-state views are exact).

## Global constraints (unchanged, still binding)

- Node >= 20; node NOT on PATH — Git Bash prefix `export PATH="/c/Program Files/Microsoft Visual Studio/2022/Community/MSBuild/Microsoft/VisualStudio/NodeJs:$PATH"`.
- All packages `"type": "module"`, strict TS; `@cube/shared` is raw TS source.
- Workspace commands from repo root with `-w`; client type-verified via `npm run build -w client`.
- Client tests stub `fetch`.
- Branch `feat/phase-5-analysis`; one commit per task minimum.

---

## Task 1: Core stats — curve, color balance, types, creature ratio

**Files:**
- Create: `shared/src/analysis.ts`, `shared/src/analysis.test.ts`
- Modify: `shared/src/index.ts`

**Interfaces produced (used by Tasks 2, 4, 5):**
- `AnalysisRow { card: CardData; tags: string[] }`
- `curveBucket(mv): number` (0–7, 7 = "7+")
- `manaCurve(rows) → { overall: number[8], byColor: Partial<Record<ColorCategory, number[8]>> }`
- `colorBalance(rows) → { category: ColorCategory; count: number }[]` (WUBRG/multi/colorless order, present only)
- `typeBreakdown(rows) → { type: string; count: number }[]` (desc by count, via `primaryType`)
- `creatureRatioByColor(rows) → { category: ColorCategory; creatures: number; total: number }[]`

**Step 1: Failing tests** — `shared/src/analysis.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  colorBalance,
  creatureRatioByColor,
  manaCurve,
  typeBreakdown,
  type AnalysisRow
} from './analysis';
import type { CardData } from './card';

let n = 0;
export function row(over: Partial<CardData> & { tags?: string[] } = {}): AnalysisRow {
  const { tags, ...card } = over;
  n++;
  return {
    tags: tags ?? [],
    card: {
      scryfallId: `s${n}`,
      name: `Card ${n}`,
      manaCost: '',
      manaValue: 2,
      colors: ['R'],
      colorIdentity: ['R'],
      typeLine: 'Creature — Goblin',
      oracleText: '',
      rarity: 'common',
      set: 'tst',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null,
      ...card
    }
  };
}

describe('manaCurve', () => {
  it('buckets 0-7+ overall and per color', () => {
    const rows = [
      row({ manaValue: 0 }),
      row({ manaValue: 2 }),
      row({ manaValue: 2, colors: ['U'] }),
      row({ manaValue: 9 })
    ];
    const { overall, byColor } = manaCurve(rows);
    expect(overall).toEqual([1, 0, 2, 0, 0, 0, 0, 1]);
    expect(byColor.R).toEqual([1, 0, 1, 0, 0, 0, 0, 1]);
    expect(byColor.U).toEqual([0, 0, 1, 0, 0, 0, 0, 0]);
  });
});

describe('colorBalance', () => {
  it('counts categories in WUBRG order', () => {
    const rows = [
      row({ colors: ['G'] }),
      row({ colors: ['W'] }),
      row({ colors: ['W'] }),
      row({ colors: ['U', 'B'] }),
      row({ colors: [] })
    ];
    expect(colorBalance(rows)).toEqual([
      { category: 'W', count: 2 },
      { category: 'G', count: 1 },
      { category: 'multi', count: 1 },
      { category: 'colorless', count: 1 }
    ]);
  });
});

describe('typeBreakdown', () => {
  it('counts primary types descending', () => {
    const rows = [
      row({ typeLine: 'Instant' }),
      row({ typeLine: 'Artifact Creature — Golem' }),
      row({ typeLine: 'Creature — Elf' }),
      row({ typeLine: 'Land' })
    ];
    expect(typeBreakdown(rows)).toEqual([
      { type: 'Creature', count: 2 },
      { type: 'Instant', count: 1 },
      { type: 'Land', count: 1 }
    ]);
  });
});

describe('creatureRatioByColor', () => {
  it('reports creature counts per color category', () => {
    const rows = [
      row({ colors: ['R'], typeLine: 'Creature — Goblin' }),
      row({ colors: ['R'], typeLine: 'Instant' }),
      row({ colors: ['U'], typeLine: 'Sorcery' })
    ];
    expect(creatureRatioByColor(rows)).toEqual([
      { category: 'U', creatures: 0, total: 1 },
      { category: 'R', creatures: 1, total: 2 }
    ]);
  });
});
```

**Step 2: Implement** — `shared/src/analysis.ts`:

```ts
import type { CardData } from './card';
import { colorCategory, type ColorCategory } from './colors';
import { primaryType } from './organize';

export interface AnalysisRow {
  card: CardData;
  tags: string[];
}

const CATEGORY_ORDER: ColorCategory[] = ['W', 'U', 'B', 'R', 'G', 'multi', 'colorless'];

export function curveBucket(mv: number): number {
  return Math.min(Math.max(Math.floor(mv), 0), 7);
}

export function manaCurve(rows: AnalysisRow[]): {
  overall: number[];
  byColor: Partial<Record<ColorCategory, number[]>>;
} {
  const overall = Array(8).fill(0) as number[];
  const byColor: Partial<Record<ColorCategory, number[]>> = {};
  for (const { card } of rows) {
    const bucket = curveBucket(card.manaValue);
    overall[bucket]++;
    const cat = colorCategory(card.colors);
    (byColor[cat] ??= Array(8).fill(0) as number[])[bucket]++;
  }
  return { overall, byColor };
}

export function colorBalance(rows: AnalysisRow[]): { category: ColorCategory; count: number }[] {
  const counts = new Map<ColorCategory, number>();
  for (const { card } of rows) {
    const cat = colorCategory(card.colors);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return CATEGORY_ORDER.filter((c) => counts.has(c)).map((category) => ({
    category,
    count: counts.get(category)!
  }));
}

export function typeBreakdown(rows: AnalysisRow[]): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { card } of rows) {
    const type = primaryType(card.typeLine);
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

export function creatureRatioByColor(
  rows: AnalysisRow[]
): { category: ColorCategory; creatures: number; total: number }[] {
  const map = new Map<ColorCategory, { creatures: number; total: number }>();
  for (const { card } of rows) {
    const cat = colorCategory(card.colors);
    const cur = map.get(cat) ?? { creatures: 0, total: 0 };
    cur.total++;
    if (primaryType(card.typeLine) === 'Creature') cur.creatures++;
    map.set(cat, cur);
  }
  return CATEGORY_ORDER.filter((c) => map.has(c)).map((category) => ({
    category,
    ...map.get(category)!
  }));
}
```

**Step 3: Export** — add `export * from './analysis';` to `shared/src/index.ts`.

**Step 4: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: core cube stats (curve, colors, types, creature ratio)`

---

## Task 2: Archetype coverage + composition checks

**Files:**
- Modify: `shared/src/analysis.ts`, `shared/src/analysis.test.ts`

**Interfaces produced (used by Tasks 4, 5):**
- `archetypeCoverage(rows, minCards = 8) → { name: string; count: number; starved: boolean }[]` (desc by count)
- `COLOR_PAIRS` (10 guild pairs), `colorPairSupport(rows) → { pair: string; exact: number; playable: number }[]` — playable = nonempty color identity ⊆ pair; exact = two-color identity matching the pair
- `duplicateCards(rows) → { name: string; count: number }[]`
- `untaggedCards(rows) → string[]` (unique names)
- `manaFixing(rows) → { names: string[]; count: number; recommended: number }` (recommended = 10% of cube, rounded)

**Step 1: Failing tests** — append to `shared/src/analysis.test.ts` (extend the analysis import with the new names):

```ts
describe('archetypeCoverage', () => {
  it('counts tags and flags starved archetypes', () => {
    const rows = [
      row({ tags: ['storm', 'combo'] }),
      row({ tags: ['storm'] }),
      row({ tags: ['aggro'] })
    ];
    expect(archetypeCoverage(rows, 2)).toEqual([
      { name: 'storm', count: 2, starved: false },
      { name: 'aggro', count: 1, starved: true },
      { name: 'combo', count: 1, starved: true }
    ]);
  });
});

describe('colorPairSupport', () => {
  it('counts exact gold cards and playable cards per pair', () => {
    const rows = [
      row({ colorIdentity: ['W', 'U'] }),
      row({ colorIdentity: ['U'] }),
      row({ colorIdentity: ['B', 'R', 'G'] }),
      row({ colorIdentity: [] })
    ];
    const wu = colorPairSupport(rows).find((p) => p.pair === 'WU')!;
    expect(wu).toEqual({ pair: 'WU', exact: 1, playable: 2 });
    const ub = colorPairSupport(rows).find((p) => p.pair === 'UB')!;
    expect(ub).toEqual({ pair: 'UB', exact: 0, playable: 1 });
  });
});

describe('composition checks', () => {
  it('finds duplicates', () => {
    const rows = [row({ name: 'Bolt' }), row({ name: 'Bolt' }), row({ name: 'Snap' })];
    expect(duplicateCards(rows)).toEqual([{ name: 'Bolt', count: 2 }]);
  });

  it('lists untagged card names uniquely', () => {
    const rows = [row({ name: 'A' }), row({ name: 'A' }), row({ name: 'B', tags: ['x'] })];
    expect(untaggedCards(rows)).toEqual(['A']);
  });

  it('counts mana fixing against a 10% guideline', () => {
    const rows = [
      row({ typeLine: 'Land', colorIdentity: ['W', 'U'], name: 'Tundra' }),
      row({ typeLine: 'Land', colorIdentity: [], name: 'Wastes' }),
      row({ oracleText: 'Add one mana of any color.', name: 'Bird' }),
      row({ oracleText: 'Search your library for a basic land card.', name: 'Rampant Growth' }),
      row({ name: 'Vanilla' })
    ];
    const fixing = manaFixing(rows);
    expect(fixing.names.sort()).toEqual(['Bird', 'Rampant Growth', 'Tundra']);
    expect(fixing.count).toBe(3);
    expect(fixing.recommended).toBe(1);
  });
});
```

Note: `row()` sets `manaValue: 2` and no oracle text by default, so `Vanilla` and `Wastes` do not count as fixing.

**Step 2: Implement** — append to `shared/src/analysis.ts`:

```ts
export function archetypeCoverage(
  rows: AnalysisRow[],
  minCards = 8
): { name: string; count: number; starved: boolean }[] {
  const counts = new Map<string, number>();
  for (const { tags } of rows) for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count, starved: count < minCards }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export const COLOR_PAIRS = ['WU', 'UB', 'BR', 'RG', 'GW', 'WB', 'UR', 'BG', 'RW', 'GU'];

export function colorPairSupport(
  rows: AnalysisRow[]
): { pair: string; exact: number; playable: number }[] {
  return COLOR_PAIRS.map((pair) => {
    let exact = 0;
    let playable = 0;
    for (const { card } of rows) {
      const identity = [...new Set(card.colorIdentity)];
      if (!identity.length) continue;
      if (!identity.every((c) => pair.includes(c))) continue;
      playable++;
      if (identity.length === 2) exact++;
    }
    return { pair, exact, playable };
  });
}

export function duplicateCards(rows: AnalysisRow[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { card } of rows) counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function untaggedCards(rows: AnalysisRow[]): string[] {
  return [...new Set(rows.filter((r) => r.tags.length === 0).map((r) => r.card.name))].sort();
}

function isManaFixing(card: CardData): boolean {
  if (/\bLand\b/.test(card.typeLine) && new Set(card.colorIdentity).size >= 2) return true;
  if (/any color/i.test(card.oracleText)) return true;
  if (/search your library/i.test(card.oracleText) && /land/i.test(card.oracleText)) return true;
  return false;
}

export function manaFixing(rows: AnalysisRow[]): {
  names: string[];
  count: number;
  recommended: number;
} {
  const names = [...new Set(rows.filter((r) => isManaFixing(r.card)).map((r) => r.card.name))];
  return { names, count: names.length, recommended: Math.round(rows.length * 0.1) };
}
```

**Step 3: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: archetype coverage and composition checks`

---

## Task 3: replayTags (tag state at a changelog point)

**Files:**
- Modify: `shared/src/changelog.ts`, `shared/src/changelog.test.ts`

**Interfaces produced (used by Task 5):**
- `replayTags(entries, uptoId?) → Map<scryfallId, string[]>` — walks tag add/remove events, same `uptoId` semantics as `replayChangelog`.

**Step 1: Failing tests** — append to `shared/src/changelog.test.ts` (extend the import with `replayTags`):

```ts
describe('replayTags', () => {
  const tagged: ChangelogEntry[] = [
    e(1, { kind: 'tag', scryfallId: 'a', name: 'A', tag: 'burn', action: 'add' }),
    e(2, { kind: 'tag', scryfallId: 'a', name: 'A', tag: 'combo', action: 'add' }),
    e(3, { kind: 'version', name: 'v1' }),
    e(4, { kind: 'tag', scryfallId: 'a', name: 'A', tag: 'burn', action: 'remove' })
  ];

  it('applies adds and removes up to a point', () => {
    expect(replayTags(tagged, 3).get('a')?.sort()).toEqual(['burn', 'combo']);
    expect(replayTags(tagged).get('a')).toEqual(['combo']);
  });
});
```

**Step 2: Implement** — append to `shared/src/changelog.ts`:

```ts
export function replayTags(entries: ChangelogEntry[], uptoId?: number): Map<string, string[]> {
  const sets = new Map<string, Set<string>>();
  for (const entry of entries) {
    if (uptoId !== undefined && entry.id > uptoId) break;
    const ev = entry.event;
    if (ev.kind !== 'tag') continue;
    const set = sets.get(ev.scryfallId) ?? new Set<string>();
    if (ev.action === 'add') set.add(ev.tag);
    else set.delete(ev.tag);
    sets.set(ev.scryfallId, set);
  }
  return new Map([...sets.entries()].map(([id, set]) => [id, [...set]]));
}
```

**Step 3: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: replayTags for historical tag state`

---

## Task 4: Analysis page ("Now" mode)

**Files:**
- Create: `client/src/pages/AnalysisPage.tsx`, `client/src/pages/AnalysisPage.test.tsx`
- Modify: `client/src/App.tsx`, `client/src/pages/CubePage.tsx`

**Step 1: Failing test** — `client/src/pages/AnalysisPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalysisPage } from './AnalysisPage';

const card = (id: string, over: Record<string, unknown> = {}) => ({
  scryfallId: id,
  name: `Card ${id.toUpperCase()}`,
  manaCost: '{R}',
  manaValue: 2,
  colors: ['R'],
  colorIdentity: ['R'],
  typeLine: 'Creature — Goblin',
  oracleText: '',
  rarity: 'common',
  set: 'tst',
  imageSmall: '',
  imageNormal: '',
  priceUsd: null,
  ...over
});

const cubeCards = [
  { id: 1, cubeId: 1, board: 'main', notes: '', addedAt: '', tags: [{ id: 1, cubeId: 1, name: 'aggro', color: '#f00' }], card: card('a') },
  { id: 2, cubeId: 1, board: 'main', notes: '', addedAt: '', tags: [], card: card('b', { name: 'Card B', typeLine: 'Instant', manaValue: 1 }) },
  { id: 3, cubeId: 1, board: 'main', notes: '', addedAt: '', tags: [], card: card('b2', { name: 'Card B' }) },
  { id: 4, cubeId: 1, board: 'maybe', notes: '', addedAt: '', tags: [], card: card('m') }
];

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
      <MemoryRouter initialEntries={['/cubes/1/analysis']}>
        <Routes>
          <Route path="/cubes/:id/analysis" element={<AnalysisPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('AnalysisPage', () => {
  it('shows stats for the current main board', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/cubes/1/cards') return jsonResponse(cubeCards);
        if (url === '/api/cubes/1/changelog') return jsonResponse([]);
        return jsonResponse({ error: `unexpected ${url}` });
      })
    );
    renderPage();

    // 3 main-board cards (maybeboard excluded)
    await waitFor(() => expect(screen.getByText(/3 cards/i)).toBeInTheDocument());
    // starved tag chip (1 < default threshold 8)
    expect(screen.getByText(/aggro \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/aggro \(1\)/).className).toMatch(/red/);
    // duplicate detected
    expect(screen.getByText(/Card B ×2/)).toBeInTheDocument();
    // untagged count (Card B twice → one name, plus nothing else untagged... Card B only)
    expect(screen.getByText(/1 untagged/i)).toBeInTheDocument();
    // mana fixing guideline line
    expect(screen.getByText(/mana fixing: 0 \/ 0 recommended/i)).toBeInTheDocument();
  });
});
```

**Step 2: Implement** — `client/src/pages/AnalysisPage.tsx` (version selector arrives in Task 5; this task renders "Now" only but structures the page around a `rows` variable):

```tsx
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  archetypeCoverage,
  colorBalance,
  colorPairSupport,
  creatureRatioByColor,
  duplicateCards,
  manaCurve,
  manaFixing,
  typeBreakdown,
  untaggedCards,
  type AnalysisRow
} from '@cube/shared';
import { listCubeCards } from '../api';

const CAT_LABEL: Record<string, string> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
  multi: 'Multi',
  colorless: 'Colorless'
};

const CAT_BG: Record<string, string> = {
  W: 'bg-yellow-200',
  U: 'bg-blue-400',
  B: 'bg-gray-600',
  R: 'bg-red-500',
  G: 'bg-green-500',
  multi: 'bg-amber-400',
  colorless: 'bg-gray-300'
};

function CurveBars({ counts }: { counts: number[] }) {
  const max = Math.max(...counts, 1);
  return (
    <div className="flex h-28 items-end gap-1">
      {counts.map((count, mv) => (
        <div key={mv} className="flex h-full w-9 flex-col items-center justify-end">
          <span className="text-xs text-gray-600">{count || ''}</span>
          <div className="w-full rounded-t bg-blue-500" style={{ height: `${(count / max) * 75}%` }} />
          <span className="text-xs text-gray-500">{mv === 7 ? '7+' : mv}</span>
        </div>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function AnalysisPage() {
  const cubeId = Number(useParams().id);
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });

  const rows: AnalysisRow[] = useMemo(
    () =>
      (cards ?? [])
        .filter((r) => r.board === 'main')
        .map((r) => ({ card: r.card, tags: r.tags.map((t) => t.name) })),
    [cards]
  );

  const curve = manaCurve(rows);
  const balance = colorBalance(rows);
  const types = typeBreakdown(rows);
  const creatures = creatureRatioByColor(rows);
  const coverage = archetypeCoverage(rows);
  const pairs = colorPairSupport(rows);
  const dupes = duplicateCards(rows);
  const untagged = untaggedCards(rows);
  const fixing = manaFixing(rows);
  const total = rows.length;

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Analysis</h1>
        <div className="flex items-baseline gap-4">
          <span className="text-sm text-gray-600">{total} cards</span>
          <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
            Back to cube
          </Link>
        </div>
      </div>

      <Section title="Mana curve">
        <CurveBars counts={curve.overall} />
        <table className="mt-3 text-xs">
          <tbody>
            {Object.entries(curve.byColor).map(([cat, counts]) => (
              <tr key={cat}>
                <td className="pr-2 font-semibold">{CAT_LABEL[cat]}</td>
                {counts.map((c, mv) => (
                  <td key={mv} className="w-8 text-center text-gray-600">
                    {c || '·'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Color balance">
        <div className="space-y-1 text-sm">
          {balance.map(({ category, count }) => (
            <div key={category} className="flex items-center gap-2">
              <span className="w-20">{CAT_LABEL[category]}</span>
              <div
                className={`h-4 rounded ${CAT_BG[category]}`}
                style={{ width: `${(count / Math.max(total, 1)) * 100 * 3}px` }}
              />
              <span className="text-gray-600">{count}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Types">
        <ul className="text-sm">
          {types.map(({ type, count }) => (
            <li key={type}>
              {type}: {count}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Creature ratio by color">
        <ul className="text-sm">
          {creatures.map(({ category, creatures: c, total: t }) => (
            <li key={category}>
              {CAT_LABEL[category]}: {c}/{t} creatures
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Archetype coverage">
        {coverage.length === 0 && <p className="text-sm text-gray-600">No tags yet.</p>}
        <div className="flex flex-wrap gap-1 text-sm">
          {coverage.map(({ name, count, starved }) => (
            <span
              key={name}
              className={`rounded-full border px-2 py-0.5 ${
                starved ? 'border-red-400 text-red-700' : 'border-gray-300 text-gray-800'
              }`}
              title={starved ? 'Starved archetype' : undefined}
            >
              {name} ({count})
            </span>
          ))}
        </div>
        <table className="mt-3 text-xs">
          <thead>
            <tr className="text-left">
              <th className="pr-3">Pair</th>
              <th className="pr-3">Gold</th>
              <th>Playable</th>
            </tr>
          </thead>
          <tbody>
            {pairs.map(({ pair, exact, playable }) => (
              <tr key={pair} className={exact === 0 ? 'text-red-700' : ''}>
                <td className="pr-3 font-semibold">{pair}</td>
                <td className="pr-3">{exact}</td>
                <td>{playable}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Composition checks">
        <ul className="space-y-1 text-sm">
          <li>
            {dupes.length === 0
              ? 'No duplicates.'
              : dupes.map((d) => `${d.name} ×${d.count}`).join(', ')}
          </li>
          <li>
            {untagged.length} untagged
            {untagged.length > 0 && (
              <span className="text-gray-600"> — {untagged.slice(0, 10).join(', ')}{untagged.length > 10 ? '…' : ''}</span>
            )}
          </li>
          <li>
            Mana fixing: {fixing.count} / {fixing.recommended} recommended
            {fixing.names.length > 0 && (
              <span className="text-gray-600"> — {fixing.names.slice(0, 10).join(', ')}</span>
            )}
          </li>
        </ul>
      </Section>
    </div>
  );
}
```

**Step 3: Route + link** — in `client/src/App.tsx` add `import { AnalysisPage } from './pages/AnalysisPage';` and:

```tsx
<Route path="/cubes/:id/analysis" element={<AnalysisPage />} />
```

In `client/src/pages/CubePage.tsx` header links, before the Draft link:

```tsx
          <Link to={`/cubes/${cubeId}/analysis`} className="text-sm text-blue-700 underline">
            Analysis
          </Link>
```

**Step 4: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: analysis page with curve, balance, coverage, checks`

---

## Task 5: Historical versions + final verification

**Files:**
- Modify: `client/src/pages/AnalysisPage.tsx`, `client/src/pages/AnalysisPage.test.tsx`

**Step 1: Failing test** — append to `client/src/pages/AnalysisPage.test.tsx` (add `userEvent` import):

```tsx
describe('AnalysisPage at a version', () => {
  it('computes stats from the changelog, resolving cut cards by name', async () => {
    const entries = [
      { id: 1, cubeId: 1, createdAt: '', event: { kind: 'add', scryfallId: 'x', name: 'Card X', board: 'main' } },
      { id: 2, cubeId: 1, createdAt: '', event: { kind: 'add', scryfallId: 'a', name: 'Card A', board: 'main' } },
      { id: 3, cubeId: 1, createdAt: '', event: { kind: 'version', name: 'v1' } },
      { id: 4, cubeId: 1, createdAt: '', event: { kind: 'cut', scryfallId: 'x', name: 'Card X', board: 'main' } }
    ];
    const current = [cubeCards[0]]; // only Card A remains
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/cubes/1/cards') return jsonResponse(current);
        if (url === '/api/cubes/1/changelog') return jsonResponse(entries);
        if (url === '/api/cards/resolve' && init?.method === 'POST') {
          expect(JSON.parse(init.body as string)).toEqual({ names: ['Card X'] });
          return jsonResponse({ resolved: { 'Card X': card('x', { name: 'Card X' }) }, unresolved: [] });
        }
        return jsonResponse({ error: `unexpected ${url}` });
      })
    );
    renderPage();

    await waitFor(() => expect(screen.getByText(/1 cards/i)).toBeInTheDocument());
    await userEvent.selectOptions(screen.getByLabelText(/as of/i), '3');
    await waitFor(() => expect(screen.getByText(/2 cards/i)).toBeInTheDocument());
  });
});
```

**Step 2: Implement** — modify `client/src/pages/AnalysisPage.tsx`:

Extend imports:

```tsx
import { useMemo, useState } from 'react';
import {
  // ...existing analysis imports...
  replayChangelog,
  replayTags,
  versionsIn,
  type CardData
} from '@cube/shared';
import { listChangelog, listCubeCards, resolveCards } from '../api';
```

Inside the component, replace the `rows` computation with version-aware logic:

```tsx
  const [versionId, setVersionId] = useState<number | undefined>(undefined);

  const { data: entries } = useQuery({
    queryKey: ['changelog', cubeId],
    queryFn: () => listChangelog(cubeId)
  });
  const versions = useMemo(() => versionsIn(entries ?? []), [entries]);
  const historical = versionId !== undefined;

  const currentByScryfallId = useMemo(
    () => new Map((cards ?? []).map((r) => [r.card.scryfallId, r.card])),
    [cards]
  );

  const versionState = useMemo(
    () => (historical ? replayChangelog(entries ?? [], versionId) : null),
    [historical, entries, versionId]
  );

  const missingNames = useMemo(() => {
    if (!versionState) return [] as string[];
    const names: string[] = [];
    for (const key of versionState.counts.keys()) {
      const [scryfallId, board] = key.split('|');
      if (board !== 'main' || currentByScryfallId.has(scryfallId)) continue;
      names.push(versionState.names.get(scryfallId) ?? scryfallId);
    }
    return [...new Set(names)];
  }, [versionState, currentByScryfallId]);

  const { data: resolvedMissing } = useQuery({
    queryKey: ['analysis-resolve', cubeId, versionId],
    queryFn: () => resolveCards(missingNames),
    enabled: historical && missingNames.length > 0
  });

  const rows: AnalysisRow[] = useMemo(() => {
    if (!historical) {
      return (cards ?? [])
        .filter((r) => r.board === 'main')
        .map((r) => ({ card: r.card, tags: r.tags.map((t) => t.name) }));
    }
    if (!versionState) return [];
    const tagsAt = replayTags(entries ?? [], versionId);
    const byName: Record<string, CardData> = resolvedMissing?.resolved ?? {};
    const out: AnalysisRow[] = [];
    for (const [key, count] of versionState.counts) {
      const [scryfallId, board] = key.split('|');
      if (board !== 'main') continue;
      const name = versionState.names.get(scryfallId) ?? scryfallId;
      const cardData = currentByScryfallId.get(scryfallId) ?? byName[name];
      if (!cardData) continue;
      const tagNames = tagsAt.get(scryfallId) ?? [];
      for (let i = 0; i < count; i++) out.push({ card: cardData, tags: tagNames });
    }
    return out;
  }, [historical, cards, versionState, entries, versionId, resolvedMissing, currentByScryfallId]);
```

Add the selector to the header (next to the card count):

```tsx
          <label className="flex items-center gap-1 text-sm">
            As of
            <select
              value={versionId ?? ''}
              onChange={(e) =>
                setVersionId(e.target.value === '' ? undefined : Number(e.target.value))
              }
              className="rounded border px-1 py-0.5"
            >
              <option value="">Now</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
```

**Step 3: Full verification**
- `npm run test -w shared && npm run test -w server && npm run test -w client`
- `npm run typecheck -w shared && npm run typecheck -w server`
- `npm run build -w client`

**Step 4: Commit** `feat: analysis at any changelog version`, then finish with superpowers:finishing-a-development-branch (merge to main per precedent).

---

## Exit criteria

- [ ] Mana curve histogram overall + per color category (0–7+ buckets)
- [ ] Color balance, type breakdown, creature ratio per color
- [ ] Archetype coverage: per-tag counts with starved flags; 10-pair support matrix (gold + playable counts)
- [ ] Composition checks: duplicates/singleton violations, untagged cards, mana-fixing count vs. 10% guideline
- [ ] "As of" selector recomputes every stat at any named version (cut cards resolved by name from the server cache)
- [ ] All stats are pure `shared/` functions with unit tests; all workspace tests green; client build passes
