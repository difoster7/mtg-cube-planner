# Phase 2: Views & Organization Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Add tags, a card detail flyout, grid and stacked-column views, sort/group/filter, and per-cube view settings to the cube page.

**Architecture:** Tags live in two new SQLite tables (`tags`, `card_tags`) served by new Hono routes under `/api/cubes`. All organization logic (filter parsing/matching, sorting, grouping) is pure TypeScript in `shared/` with unit tests, consumed by the client. The cube page gains a view switcher (table/grid/columns), sort/group selects, a filter bar whose chips edit a single query string, and a right-side card detail flyout. View/sort/group settings persist per cube in localStorage; filter text is transient.

**Tech stack:** unchanged from Phase 1 (Hono, drizzle-orm + better-sqlite3, React 19 + Vite + Tailwind v4, TanStack Query, Vitest).

**Non-goals (deferred):** printing/art selection in the flyout (later phase), tag rename/recolor UI (PATCH/DELETE endpoints exist for Phase 6 agent tools; no client functions until a UI needs them), bulk paste import (Phase 3), a dedicated maybeboard section (Phase 2 only adds the board toggle + badges).

## Global constraints (from Phase 1, still binding)

- Node >= 20. On this machine node is NOT on PATH; in Git Bash prefix commands with `export PATH="/c/Program Files/Microsoft Visual Studio/2022/Community/MSBuild/Microsoft/VisualStudio/NodeJs:$PATH"`.
- All packages `"type": "module"`, strict TS. Shared is imported as raw TS source (`@cube/shared` → `shared/src/index.ts`), no build step.
- Run workspace commands from repo root with `-w` (e.g. `npm run test -w server`).
- Drizzle migrations are generated with `npx drizzle-kit generate` from `server/` and committed in `server/drizzle/`.
- Tests use `createDb(':memory:')` on the server; client tests stub `fetch` (see `client/src/components/QuickAdd.test.tsx`).
- New API routes must be mounted in `server/src/app.ts` BEFORE the `app.all('/api/*', ...404)` guard.
- Work on branch `feat/phase-2-views`; one commit per task minimum.

---

## Task 1: Tags schema + migration

**Files:**
- Modify: `shared/src/card.ts` (add `Tag`)
- Modify: `server/src/db/schema.ts` (add `tags`, `cardTags`)
- Create: `server/drizzle/0001_*.sql` (generated)
- Modify: `server/src/db/db.test.ts`

**Step 1: Write failing tests** — append to `server/src/db/db.test.ts` (update imports):

```ts
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from './index';
import { cardTags, cards, cubeCards, cubes, tags } from './schema';
```

```ts
describe('tags schema', () => {
  it('enforces unique tag names per cube', () => {
    const db = createDb(':memory:');
    const cube = db.insert(cubes).values({ name: 'C' }).returning().get();
    db.insert(tags).values({ cubeId: cube.id, name: 'removal' }).run();
    expect(() => db.insert(tags).values({ cubeId: cube.id, name: 'removal' }).run()).toThrow();
  });

  it('cascades card_tags when a cube card is deleted', () => {
    const db = createDb(':memory:');
    const cube = db.insert(cubes).values({ name: 'C' }).returning().get();
    db.insert(cards).values({ scryfallId: 's1', name: 'Bolt', json: '{}' }).run();
    const cc = db.insert(cubeCards).values({ cubeId: cube.id, scryfallId: 's1' }).returning().get();
    const tag = db.insert(tags).values({ cubeId: cube.id, name: 'burn' }).returning().get();
    db.insert(cardTags).values({ cubeCardId: cc.id, tagId: tag.id }).run();
    db.delete(cubeCards).where(eq(cubeCards.id, cc.id)).run();
    expect(db.select().from(cardTags).all()).toHaveLength(0);
  });
});
```

Run `npm run test -w server` — the new tests fail (tables don't exist).

**Step 2: Add tables** — append to `server/src/db/schema.ts` (extend the core import with `primaryKey` and `uniqueIndex`):

```ts
export const tags = sqliteTable(
  'tags',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    cubeId: integer('cube_id')
      .notNull()
      .references(() => cubes.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').notNull().default('#3b82f6')
  },
  (t) => [uniqueIndex('tags_cube_name_idx').on(t.cubeId, t.name)]
);

export const cardTags = sqliteTable(
  'card_tags',
  {
    cubeCardId: integer('cube_card_id')
      .notNull()
      .references(() => cubeCards.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' })
  },
  (t) => [primaryKey({ columns: [t.cubeCardId, t.tagId] })]
);
```

**Step 3: Generate migration** — from `server/`: `npx drizzle-kit generate`. Expect a new `drizzle/0001_*.sql` creating both tables. Inspect it: `card_tags` must have a composite PK and both FKs `ON DELETE cascade`; `tags` must have the unique index.

**Step 4: Add shared type** — append to `shared/src/card.ts`:

```ts
export interface Tag {
  id: number;
  cubeId: number;
  name: string;
  color: string;
}
```

**Verify:** `npm run test -w server` all green; `npm run typecheck -w server -w shared`.

**Commit:** `feat: tags and card_tags tables with migration`

---

## Task 2: Tag service + routes, card PATCH, tags on CubeCard

**Files:**
- Modify: `shared/src/card.ts` (add `tags: Tag[]` to `CubeCard`)
- Create: `server/src/tags.ts`
- Create: `server/src/routes/tags.ts`
- Modify: `server/src/routes/cubeCards.ts` (tags in responses + PATCH)
- Modify: `server/src/app.ts` (mount)
- Create: `server/src/routes/tags.test.ts`

**Step 1: Failing tests** — `server/src/routes/tags.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';
import type { CardRow } from '../scryfall/map';

const boltRow: CardRow = {
  scryfallId: 'abc-123',
  name: 'Lightning Bolt',
  manaCost: '{R}',
  manaValue: 1,
  colors: '["R"]',
  colorIdentity: '["R"]',
  typeLine: 'Instant',
  oracleText: 'Deals 3 damage.',
  rarity: 'common',
  set: 'lea',
  imageSmall: 's',
  imageNormal: 'n',
  priceUsd: '1.50',
  json: '{}'
};

function setup() {
  return createApp(createDb(':memory:'), {
    fetchCard: vi.fn().mockResolvedValue(boltRow),
    autocomplete: vi.fn()
  });
}

const json = (body: unknown) => ({
  method: 'POST' as const,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

async function seed(app: ReturnType<typeof setup>) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  const card = await (await app.request(`/api/cubes/${cube.id}/cards`, json({ name: 'Bolt' }))).json();
  return { cubeId: cube.id as number, rowId: card.id as number };
}

describe('tags', () => {
  it('creates a tag on attach and returns it in card listings', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);

    const res = await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }));
    expect(res.status).toBe(201);
    const tag = await res.json();
    expect(tag.name).toBe('burn');
    expect(tag.color).toMatch(/^#/);

    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list[0].tags).toEqual([tag]);

    const cubeTags = await (await app.request(`/api/cubes/${cubeId}/tags`)).json();
    expect(cubeTags).toEqual([tag]);
  });

  it('reuses an existing tag and ignores duplicate attach', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const first = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))).json();
    const second = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))).json();
    expect(second.id).toBe(first.id);
    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list[0].tags).toHaveLength(1);
  });

  it('assigns distinct palette colors to successive tags', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const a = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'a' }))).json();
    const b = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'b' }))).json();
    expect(a.color).not.toBe(b.color);
  });

  it('detaches a tag from a card', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const tag = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))).json();
    const del = await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags/${tag.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list[0].tags).toEqual([]);
  });

  it('deleting a tag removes it from cards', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const tag = await (await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))).json();
    const del = await app.request(`/api/cubes/${cubeId}/tags/${tag.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list[0].tags).toEqual([]);
  });

  it('404s attaching to a missing card', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/cards/999/tags`, json({ name: 'x' }));
    expect(res.status).toBe(404);
  });

  it('patches notes and board on a cube card', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/cards/${rowId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ notes: 'test note', board: 'maybe' })
    });
    expect(res.status).toBe(200);
    const updated = await res.json();
    expect(updated.notes).toBe('test note');
    expect(updated.board).toBe('maybe');
    expect(updated.tags).toEqual([]);
  });
});
```

**Step 2: Tag service** — `server/src/tags.ts`:

```ts
import { and, eq } from 'drizzle-orm';
import type { Tag } from '@cube/shared';
import type { Db } from './db/index';
import { cardTags, cubeCards, tags } from './db/schema';

export const TAG_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899'
];

export function findOrCreateTag(db: Db, cubeId: number, name: string): Tag {
  const existing = db
    .select()
    .from(tags)
    .where(and(eq(tags.cubeId, cubeId), eq(tags.name, name)))
    .get();
  if (existing) return existing;
  const count = db.select().from(tags).where(eq(tags.cubeId, cubeId)).all().length;
  return db
    .insert(tags)
    .values({ cubeId, name, color: TAG_COLORS[count % TAG_COLORS.length] })
    .returning()
    .get();
}

export function cardTagsForCube(db: Db, cubeId: number): Map<number, Tag[]> {
  const rows = db
    .select({ cubeCardId: cardTags.cubeCardId, tag: tags })
    .from(cardTags)
    .innerJoin(tags, eq(cardTags.tagId, tags.id))
    .innerJoin(cubeCards, eq(cardTags.cubeCardId, cubeCards.id))
    .where(eq(cubeCards.cubeId, cubeId))
    .all();
  const map = new Map<number, Tag[]>();
  for (const row of rows) {
    const list = map.get(row.cubeCardId) ?? [];
    list.push(row.tag);
    map.set(row.cubeCardId, list);
  }
  return map;
}

export function tagsForCubeCard(db: Db, cubeCardId: number): Tag[] {
  return db
    .select({ tag: tags })
    .from(cardTags)
    .innerJoin(tags, eq(cardTags.tagId, tags.id))
    .where(eq(cardTags.cubeCardId, cubeCardId))
    .all()
    .map((row) => row.tag);
}
```

**Step 3: Tag routes** — `server/src/routes/tags.ts`:

```ts
import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { cardTags, cubeCards, tags } from '../db/schema';
import { findOrCreateTag } from '../tags';

export function tagsRoutes(db: Db) {
  const app = new Hono();

  app.get('/:cubeId/tags', (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    return c.json(db.select().from(tags).where(eq(tags.cubeId, cubeId)).all());
  });

  app.patch('/:cubeId/tags/:tagId', async (c) => {
    const body = await c.req.json<{ name?: string; color?: string }>();
    const updates: { name?: string; color?: string } = {};
    if (body.name?.trim()) updates.name = body.name.trim();
    if (body.color) updates.color = body.color;
    if (!Object.keys(updates).length) return c.json({ error: 'nothing to update' }, 400);
    const row = db
      .update(tags)
      .set(updates)
      .where(eq(tags.id, Number(c.req.param('tagId'))))
      .returning()
      .get();
    return row ? c.json(row) : c.json({ error: 'tag not found' }, 404);
  });

  app.delete('/:cubeId/tags/:tagId', (c) => {
    const result = db
      .delete(tags)
      .where(eq(tags.id, Number(c.req.param('tagId'))))
      .run();
    return result.changes > 0 ? c.body(null, 204) : c.json({ error: 'tag not found' }, 404);
  });

  app.post('/:cubeId/cards/:cardRowId/tags', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cardRowId = Number(c.req.param('cardRowId'));
    const row = db
      .select()
      .from(cubeCards)
      .where(and(eq(cubeCards.id, cardRowId), eq(cubeCards.cubeId, cubeId)))
      .get();
    if (!row) return c.json({ error: 'card not found' }, 404);
    const body = await c.req.json<{ name?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);
    const tag = findOrCreateTag(db, cubeId, body.name.trim());
    db.insert(cardTags)
      .values({ cubeCardId: cardRowId, tagId: tag.id })
      .onConflictDoNothing()
      .run();
    return c.json(tag, 201);
  });

  app.delete('/:cubeId/cards/:cardRowId/tags/:tagId', (c) => {
    const result = db
      .delete(cardTags)
      .where(
        and(
          eq(cardTags.cubeCardId, Number(c.req.param('cardRowId'))),
          eq(cardTags.tagId, Number(c.req.param('tagId')))
        )
      )
      .run();
    return result.changes > 0 ? c.body(null, 204) : c.json({ error: 'tag not attached' }, 404);
  });

  return app;
}
```

**Step 4: CubeCard carries tags** — in `shared/src/card.ts` add to `CubeCard`:

```ts
  tags: Tag[];
```

In `server/src/routes/cubeCards.ts`:
- `toCubeCard(row: JoinRow, tags: Tag[] = []): CubeCard` — add `tags` to the returned object (`import type { Tag } from '@cube/shared'`).
- GET list: `const tagMap = cardTagsForCube(db, cubeId);` then `rows.map((row) => toCubeCard(row, tagMap.get(row.cube_cards.id) ?? []))`.
- POST keeps `toCubeCard({ ... })` (new card has no tags).
- Add PATCH (import `tagsForCubeCard` from `../tags`):

```ts
  app.patch('/:cubeId/cards/:cardRowId', async (c) => {
    const cardRowId = Number(c.req.param('cardRowId'));
    const body = await c.req.json<{ notes?: string; board?: Board }>();
    const updates: { notes?: string; board?: string } = {};
    if (body.notes !== undefined) updates.notes = body.notes;
    if (body.board === 'main' || body.board === 'maybe') updates.board = body.board;
    if (!Object.keys(updates).length) return c.json({ error: 'nothing to update' }, 400);
    const result = db.update(cubeCards).set(updates).where(eq(cubeCards.id, cardRowId)).run();
    if (result.changes === 0) return c.json({ error: 'card not found' }, 404);
    const row = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.id, cardRowId))
      .get()!;
    return c.json(toCubeCard(row, tagsForCubeCard(db, cardRowId)));
  });
```

**Step 5: Mount** — in `server/src/app.ts` after the cubeCards mount (before the 404 guard):

```ts
app.route('/api/cubes', tagsRoutes(db));
```

**Verify:** `npm run test -w server`, `npm run typecheck -w server -w shared -w client` (client compiles because `CubeCard.tags` is only read in new code later; existing client code doesn't construct CubeCard values — QuickAdd tests don't either. CardDetail test fixture comes later).

**Commit:** `feat: tag routes, card tags in responses, cube card PATCH`

---

## Task 3: Shared filter language

**Files:**
- Create: `shared/src/filter.ts`, `shared/src/filter.test.ts`
- Modify: `shared/src/index.ts`

**Step 1: Failing tests** — `shared/src/filter.test.ts`:

```ts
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
```

**Step 2: Implement** — `shared/src/filter.ts`:

```ts
import type { CardData } from './card';

export type NumOp = '<' | '<=' | '>' | '>=' | '=';

export type FilterClause =
  | { kind: 'name'; value: string }
  | { kind: 'color'; value: string }
  | { kind: 'type'; value: string }
  | { kind: 'mv'; op: NumOp; value: number }
  | { kind: 'tag'; value: string }
  | { kind: 'rarity'; value: string }
  | { kind: 'set'; value: string };

const TOKEN = /[A-Za-z]+(?:<=|>=|<|>|=|:)(?:"[^"]*"|[^\s"]+)|"[^"]*"|\S+/g;

export function splitFilterTokens(input: string): string[] {
  return input.match(TOKEN) ?? [];
}

function unquote(value: string): string {
  return value.startsWith('"') && value.endsWith('"') && value.length >= 2
    ? value.slice(1, -1)
    : value;
}

export function parseFilter(input: string): FilterClause[] {
  return splitFilterTokens(input).map((token): FilterClause => {
    const m = /^([A-Za-z]+)(<=|>=|<|>|=|:)(.+)$/.exec(token);
    if (!m) return { kind: 'name', value: unquote(token) };
    const [, key, opRaw, rawValue] = m;
    const value = unquote(rawValue);
    switch (key.toLowerCase()) {
      case 'c':
      case 'color':
        return { kind: 'color', value: value.toLowerCase() };
      case 't':
      case 'type':
        return { kind: 'type', value };
      case 'mv':
      case 'cmc': {
        const num = Number(value);
        if (Number.isNaN(num)) return { kind: 'name', value: token };
        return { kind: 'mv', op: opRaw === ':' ? '=' : (opRaw as NumOp), value: num };
      }
      case 'tag':
        return { kind: 'tag', value };
      case 'r':
      case 'rarity':
        return { kind: 'rarity', value };
      case 's':
      case 'set':
        return { kind: 'set', value };
      default:
        return { kind: 'name', value };
    }
  });
}

function matchesColor(colors: string[], value: string): boolean {
  if (value === 'c' || value === 'colorless') return colors.length === 0;
  if (value === 'm' || value === 'multi') return colors.length >= 2;
  const wanted = value
    .toUpperCase()
    .split('')
    .filter((ch) => 'WUBRG'.includes(ch));
  if (!wanted.length) return false;
  return wanted.every((ch) => colors.includes(ch));
}

const NUM_OPS: Record<NumOp, (a: number, b: number) => boolean> = {
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
  '=': (a, b) => a === b
};

export function matchesFilter(
  card: CardData,
  tagNames: string[],
  clauses: FilterClause[]
): boolean {
  return clauses.every((clause) => {
    switch (clause.kind) {
      case 'name':
        return card.name.toLowerCase().includes(clause.value.toLowerCase());
      case 'color':
        return matchesColor(card.colors, clause.value);
      case 'type':
        return card.typeLine.toLowerCase().includes(clause.value.toLowerCase());
      case 'mv':
        return NUM_OPS[clause.op](card.manaValue, clause.value);
      case 'tag':
        return tagNames.some((t) => t.toLowerCase() === clause.value.toLowerCase());
      case 'rarity':
        return card.rarity.toLowerCase() === clause.value.toLowerCase();
      case 'set':
        return card.set.toLowerCase() === clause.value.toLowerCase();
    }
  });
}
```

Note: `parseFilter('foo:bar')` → name clause with value `bar` (the unknown-key branch drops the key); the test above expects exactly that.

**Step 3: Export** — add `export * from './filter';` to `shared/src/index.ts`.

**Verify:** `npm run test -w shared`.

**Commit:** `feat: shared filter language (parse + match)`

---

## Task 4: Shared sort/group logic

**Files:**
- Create: `shared/src/organize.ts`, `shared/src/organize.test.ts`
- Modify: `shared/src/index.ts`

**Step 1: Failing tests** — `shared/src/organize.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { CubeCard } from './card';
import { groupCards, primaryType, sortCards } from './organize';

let nextId = 1;
function cc(over: {
  name: string;
  mv?: number;
  colors?: string[];
  typeLine?: string;
  rarity?: string;
  set?: string;
  tags?: string[];
}): CubeCard {
  const id = nextId++;
  return {
    id,
    cubeId: 1,
    board: 'main',
    notes: '',
    addedAt: '',
    tags: (over.tags ?? []).map((name, i) => ({ id: i + 1, cubeId: 1, name, color: '#000' })),
    card: {
      scryfallId: String(id),
      name: over.name,
      manaCost: '',
      manaValue: over.mv ?? 0,
      colors: over.colors ?? [],
      colorIdentity: over.colors ?? [],
      typeLine: over.typeLine ?? 'Instant',
      oracleText: '',
      rarity: over.rarity ?? 'common',
      set: over.set ?? 'lea',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null
    }
  };
}

describe('primaryType', () => {
  it('prefers Creature over other types', () => {
    expect(primaryType('Artifact Creature — Golem')).toBe('Creature');
    expect(primaryType('Legendary Planeswalker — Jace')).toBe('Planeswalker');
    expect(primaryType('Tribal Weird')).toBe('Other');
  });
});

describe('sortCards', () => {
  it('sorts by mana value with name tiebreak', () => {
    const rows = [cc({ name: 'B', mv: 2 }), cc({ name: 'A', mv: 2 }), cc({ name: 'C', mv: 1 })];
    expect(sortCards(rows, 'mv').map((r) => r.card.name)).toEqual(['C', 'A', 'B']);
  });

  it('sorts by color in WUBRG order', () => {
    const rows = [
      cc({ name: 'Multi', colors: ['W', 'U'] }),
      cc({ name: 'Blue', colors: ['U'] }),
      cc({ name: 'White', colors: ['W'] }),
      cc({ name: 'None', colors: [] })
    ];
    expect(sortCards(rows, 'color').map((r) => r.card.name)).toEqual([
      'White',
      'Blue',
      'Multi',
      'None'
    ]);
  });
});

describe('groupCards', () => {
  it('returns a single All group for none', () => {
    const rows = [cc({ name: 'A' })];
    expect(groupCards(rows, 'none')).toEqual([{ key: 'All', rows }]);
  });

  it('groups by color with labels in WUBRG order', () => {
    const rows = [
      cc({ name: 'G', colors: ['G'] }),
      cc({ name: 'W', colors: ['W'] }),
      cc({ name: 'M', colors: ['U', 'B'] })
    ];
    expect(groupCards(rows, 'color').map((g) => g.key)).toEqual(['White', 'Green', 'Multicolor']);
  });

  it('buckets mana value with 7+ cap', () => {
    const rows = [cc({ name: 'Big', mv: 9 }), cc({ name: 'Small', mv: 1 })];
    expect(groupCards(rows, 'mv').map((g) => g.key)).toEqual(['1', '7+']);
  });

  it('puts cards in every tag group, Untagged last', () => {
    const rows = [cc({ name: 'A', tags: ['x', 'y'] }), cc({ name: 'B' })];
    const groups = groupCards(rows, 'tag');
    expect(groups.map((g) => g.key)).toEqual(['x', 'y', 'Untagged']);
    expect(groups[0].rows[0].card.name).toBe('A');
    expect(groups[1].rows[0].card.name).toBe('A');
  });
});
```

**Step 2: Implement** — `shared/src/organize.ts`:

```ts
import type { CubeCard } from './card';
import { colorCategory, type ColorCategory } from './colors';

export type GroupDimension = 'none' | 'color' | 'type' | 'mv' | 'tag' | 'rarity' | 'set';
export type SortKey = 'name' | 'mv' | 'color' | 'type' | 'rarity' | 'set';
export type ViewMode = 'table' | 'grid' | 'columns';

export interface CardGroup {
  key: string;
  rows: CubeCard[];
}

const TYPE_ORDER = [
  'Creature',
  'Planeswalker',
  'Instant',
  'Sorcery',
  'Artifact',
  'Enchantment',
  'Battle',
  'Land'
];

const COLOR_ORDER: ColorCategory[] = ['W', 'U', 'B', 'R', 'G', 'multi', 'colorless'];

const COLOR_LABELS: Record<ColorCategory, string> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
  multi: 'Multicolor',
  colorless: 'Colorless'
};

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'mythic'];

export function primaryType(typeLine: string): string {
  const front = typeLine.split('//')[0];
  for (const t of TYPE_ORDER) {
    if (front.includes(t)) return t;
  }
  return 'Other';
}

function rankIn(list: string[], value: string): number {
  const i = list.indexOf(value);
  return i === -1 ? list.length : i;
}

function sortRank(row: CubeCard, key: SortKey): string | number {
  switch (key) {
    case 'name':
      return row.card.name;
    case 'mv':
      return row.card.manaValue;
    case 'color':
      return COLOR_ORDER.indexOf(colorCategory(row.card.colors));
    case 'type':
      return rankIn(TYPE_ORDER, primaryType(row.card.typeLine));
    case 'rarity':
      return rankIn(RARITY_ORDER, row.card.rarity);
    case 'set':
      return row.card.set;
  }
}

export function sortCards(rows: CubeCard[], key: SortKey): CubeCard[] {
  return [...rows].sort((a, b) => {
    const ra = sortRank(a, key);
    const rb = sortRank(b, key);
    const cmp =
      typeof ra === 'string' && typeof rb === 'string'
        ? ra.localeCompare(rb)
        : (ra as number) - (rb as number);
    return cmp !== 0 ? cmp : a.card.name.localeCompare(b.card.name);
  });
}

export function groupCards(rows: CubeCard[], dim: GroupDimension): CardGroup[] {
  if (dim === 'none') return [{ key: 'All', rows }];

  if (dim === 'tag') {
    const byTag = new Map<string, CubeCard[]>();
    const untagged: CubeCard[] = [];
    for (const row of rows) {
      if (!row.tags.length) {
        untagged.push(row);
        continue;
      }
      for (const tag of row.tags) {
        const list = byTag.get(tag.name) ?? [];
        list.push(row);
        byTag.set(tag.name, list);
      }
    }
    const groups = [...byTag.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, groupRows]) => ({ key, rows: groupRows }));
    if (untagged.length) groups.push({ key: 'Untagged', rows: untagged });
    return groups;
  }

  const keyFor = (row: CubeCard): string => {
    switch (dim) {
      case 'color':
        return COLOR_LABELS[colorCategory(row.card.colors)];
      case 'type':
        return primaryType(row.card.typeLine);
      case 'mv':
        return row.card.manaValue >= 7 ? '7+' : String(Math.floor(row.card.manaValue));
      case 'rarity':
        return row.card.rarity || 'unknown';
      case 'set':
        return row.card.set;
      default:
        return 'All';
    }
  };

  const orderFor = (key: string): number => {
    switch (dim) {
      case 'color':
        return COLOR_ORDER.findIndex((c) => COLOR_LABELS[c] === key);
      case 'type':
        return rankIn(TYPE_ORDER, key);
      case 'mv':
        return key === '7+' ? 7 : Number(key);
      case 'rarity':
        return rankIn(RARITY_ORDER, key);
      default:
        return 0;
    }
  };

  const map = new Map<string, CubeCard[]>();
  for (const row of rows) {
    const key = keyFor(row);
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => orderFor(a) - orderFor(b) || a.localeCompare(b))
    .map(([key, groupRows]) => ({ key, rows: groupRows }));
}
```

**Step 3: Export** — add `export * from './organize';` to `shared/src/index.ts`.

**Verify:** `npm run test -w shared`.

**Commit:** `feat: shared sort and group logic`

---

## Task 5: Client tag API, TagChip, CardDetail flyout

**Files:**
- Modify: `client/src/api.ts`
- Create: `client/src/components/TagChip.tsx`
- Create: `client/src/components/CardDetail.tsx`, `client/src/components/CardDetail.test.tsx`

**Step 1: API functions** — append to `client/src/api.ts` (extend the type import to `{ Board, Cube, CubeCard, Tag }`):

```ts
export const listTags = (cubeId: number) => req<Tag[]>(`/api/cubes/${cubeId}/tags`);
export const addCardTag = (cubeId: number, rowId: number, name: string) =>
  req<Tag>(`/api/cubes/${cubeId}/cards/${rowId}/tags`, {
    method: 'POST',
    body: JSON.stringify({ name })
  });
export const removeCardTag = (cubeId: number, rowId: number, tagId: number) =>
  req<void>(`/api/cubes/${cubeId}/cards/${rowId}/tags/${tagId}`, { method: 'DELETE' });
export const updateCubeCard = (
  cubeId: number,
  rowId: number,
  patch: { notes?: string; board?: Board }
) =>
  req<CubeCard>(`/api/cubes/${cubeId}/cards/${rowId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  });
```

**Step 2: TagChip** — `client/src/components/TagChip.tsx`:

```tsx
import type { Tag } from '@cube/shared';

export function TagChip({
  tag,
  onRemove,
  onClick,
  active
}: {
  tag: Tag;
  onRemove?: () => void;
  onClick?: () => void;
  active?: boolean;
}) {
  return (
    <span
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-white ${
        onClick ? 'cursor-pointer' : ''
      } ${active ? 'ring-2 ring-blue-600 ring-offset-1' : ''}`}
      style={{ backgroundColor: tag.color }}
    >
      {tag.name}
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="leading-none hover:opacity-70"
          title={`Remove ${tag.name}`}
        >
          ×
        </button>
      )}
    </span>
  );
}
```

**Step 3: Failing tests** — `client/src/components/CardDetail.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CubeCard } from '@cube/shared';
import { CardDetail } from './CardDetail';

const row: CubeCard = {
  id: 1,
  cubeId: 2,
  board: 'main',
  notes: '',
  addedAt: '2026-07-05',
  tags: [],
  card: {
    scryfallId: 'abc',
    name: 'Lightning Bolt',
    manaCost: '{R}',
    manaValue: 1,
    colors: ['R'],
    colorIdentity: ['R'],
    typeLine: 'Instant',
    oracleText: 'Deals 3 damage.',
    rarity: 'common',
    set: 'lea',
    imageSmall: '',
    imageNormal: '',
    priceUsd: '1.50'
  }
};

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

function renderDetail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CardDetail row={row} onClose={() => {}} />
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('CardDetail', () => {
  it('adds a tag via the form', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    renderDetail();
    await userEvent.type(screen.getByPlaceholderText(/add tag/i), 'storm{Enter}');
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(call?.[0]).toBe('/api/cubes/2/cards/1/tags');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ name: 'storm' });
  });

  it('moves the card to the maybeboard', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    renderDetail();
    await userEvent.click(screen.getByRole('button', { name: 'maybe' }));
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(call?.[0]).toBe('/api/cubes/2/cards/1');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ board: 'maybe' });
  });
});
```

**Step 4: CardDetail** — `client/src/components/CardDetail.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Board, CubeCard } from '@cube/shared';
import { addCardTag, listTags, removeCardTag, updateCubeCard } from '../api';
import { TagChip } from './TagChip';

export function CardDetail({ row, onClose }: { row: CubeCard; onClose: () => void }) {
  const queryClient = useQueryClient();
  const cubeId = row.cubeId;
  const [tagInput, setTagInput] = useState('');
  const [notes, setNotes] = useState(row.notes);

  const { data: cubeTags } = useQuery({
    queryKey: ['tags', cubeId],
    queryFn: () => listTags(cubeId)
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['cube-cards', cubeId] });
    queryClient.invalidateQueries({ queryKey: ['tags', cubeId] });
  };
  const addTag = useMutation({
    mutationFn: (name: string) => addCardTag(cubeId, row.id, name),
    onSuccess: invalidate
  });
  const removeTag = useMutation({
    mutationFn: (tagId: number) => removeCardTag(cubeId, row.id, tagId),
    onSuccess: invalidate
  });
  const patch = useMutation({
    mutationFn: (p: { notes?: string; board?: Board }) => updateCubeCard(cubeId, row.id, p),
    onSuccess: invalidate
  });

  return (
    <aside className="fixed right-0 top-0 z-10 h-full w-80 overflow-y-auto border-l bg-white p-4 shadow-lg">
      <div className="mb-2 flex items-start justify-between gap-2">
        <h2 className="text-lg font-bold">{row.card.name}</h2>
        <button
          type="button"
          onClick={onClose}
          className="px-2 text-gray-500 hover:text-black"
          title="Close"
        >
          ✕
        </button>
      </div>
      {row.card.imageNormal && (
        <img src={row.card.imageNormal} alt={row.card.name} className="mb-3 w-full rounded-xl" />
      )}
      <p className="text-sm text-gray-700">
        {row.card.typeLine}
        {row.card.manaCost && ` · ${row.card.manaCost}`}
      </p>
      <p className="mt-2 whitespace-pre-line text-sm">{row.card.oracleText}</p>
      {row.card.priceUsd && <p className="mt-2 text-sm text-gray-600">${row.card.priceUsd}</p>}

      <div className="mt-4 flex gap-2">
        {(['main', 'maybe'] as const).map((board) => (
          <button
            key={board}
            type="button"
            onClick={() => patch.mutate({ board })}
            className={`rounded border px-3 py-1 text-sm capitalize ${
              row.board === board ? 'border-blue-600 bg-blue-50 font-semibold' : 'border-gray-300'
            }`}
          >
            {board}
          </button>
        ))}
      </div>

      <div className="mt-4">
        <h3 className="mb-1 text-sm font-semibold">Tags</h3>
        <div className="flex flex-wrap gap-1">
          {row.tags.map((tag) => (
            <TagChip key={tag.id} tag={tag} onRemove={() => removeTag.mutate(tag.id)} />
          ))}
        </div>
        <form
          className="mt-2"
          onSubmit={(e) => {
            e.preventDefault();
            const name = tagInput.trim();
            if (name) {
              addTag.mutate(name);
              setTagInput('');
            }
          }}
        >
          <input
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            list="tag-options"
            placeholder="Add tag"
            className="w-full rounded border px-2 py-1 text-sm"
          />
          <datalist id="tag-options">
            {cubeTags?.map((t) => (
              <option key={t.id} value={t.name} />
            ))}
          </datalist>
        </form>
      </div>

      <div className="mt-4">
        <h3 className="mb-1 text-sm font-semibold">Notes</h3>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes !== row.notes) patch.mutate({ notes });
          }}
          rows={3}
          className="w-full rounded border px-2 py-1 text-sm"
        />
      </div>
    </aside>
  );
}
```

Note: notes state initializes from props once; the CubePage renders `<CardDetail key={selected.id} ...>` (Task 6) so switching cards remounts and resets it.

**Verify:** `npm run test -w client`, `npm run typecheck -w client`.

**Commit:** `feat: tag api, TagChip, card detail flyout`

---

## Task 6: View settings, CardGrid, CardTable rework, CubePage rewrite

**Files:**
- Create: `client/src/hooks/useViewSettings.ts`
- Create: `client/src/components/CardGrid.tsx`
- Modify: `client/src/components/CardTable.tsx`
- Modify: `client/src/pages/CubePage.tsx`

**Step 1: View settings hook** — `client/src/hooks/useViewSettings.ts`:

```ts
import { useState } from 'react';
import type { GroupDimension, SortKey, ViewMode } from '@cube/shared';

export interface ViewSettings {
  view: ViewMode;
  sort: SortKey;
  group: GroupDimension;
}

const DEFAULTS: ViewSettings = { view: 'table', sort: 'name', group: 'none' };

export function useViewSettings(cubeId: number) {
  const key = `cube-view-${cubeId}`;
  const [settings, setSettings] = useState<ViewSettings>(() => {
    try {
      return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(key) ?? '{}') };
    } catch {
      return DEFAULTS;
    }
  });
  const update = (patch: Partial<ViewSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  };
  return { settings, update };
}
```

**Step 2: CardGrid** — `client/src/components/CardGrid.tsx`:

```tsx
import type { CardGroup, CubeCard } from '@cube/shared';

export function CardGrid({
  groups,
  onSelect
}: {
  groups: CardGroup[];
  onSelect: (row: CubeCard) => void;
}) {
  const showHeaders = groups.length > 1 || groups[0]?.key !== 'All';
  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.key}>
          {showHeaders && (
            <h2 className="mb-2 text-sm font-semibold text-gray-700">
              {group.key} <span className="font-normal text-gray-500">({group.rows.length})</span>
            </h2>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {group.rows.map((row) => (
              <button
                key={`${group.key}-${row.id}`}
                type="button"
                onClick={() => onSelect(row)}
                className="text-left"
                title={row.card.name}
              >
                {row.card.imageNormal ? (
                  <img
                    src={row.card.imageNormal}
                    alt={row.card.name}
                    loading="lazy"
                    className={`w-full rounded-xl ${row.board === 'maybe' ? 'opacity-50' : ''}`}
                  />
                ) : (
                  <div className="flex aspect-[63/88] w-full items-center justify-center rounded-xl border p-2 text-center text-xs">
                    {row.card.name}
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
```

**Step 3: CardTable rework** — replace `client/src/components/CardTable.tsx`:

```tsx
import { Fragment } from 'react';
import type { CardGroup, CubeCard } from '@cube/shared';
import { TagChip } from './TagChip';

export function CardTable({
  groups,
  onSelect,
  onRemove
}: {
  groups: CardGroup[];
  onSelect: (row: CubeCard) => void;
  onRemove: (id: number) => void;
}) {
  const showHeaders = groups.length > 1 || groups[0]?.key !== 'All';
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left">
          <th className="py-2">Name</th>
          <th>Cost</th>
          <th>Type</th>
          <th>MV</th>
          <th>Tags</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => (
          <Fragment key={group.key}>
            {showHeaders && (
              <tr className="border-b bg-gray-100">
                <td colSpan={6} className="py-1.5 font-semibold">
                  {group.key}{' '}
                  <span className="font-normal text-gray-500">({group.rows.length})</span>
                </td>
              </tr>
            )}
            {group.rows.map((row) => (
              <tr
                key={`${group.key}-${row.id}`}
                className="cursor-pointer border-b hover:bg-gray-50"
                onClick={() => onSelect(row)}
              >
                <td className="py-1.5">
                  {row.card.name}
                  {row.board === 'maybe' && (
                    <span className="ml-2 rounded bg-amber-100 px-1 text-xs text-amber-800">
                      maybe
                    </span>
                  )}
                </td>
                <td>{row.card.manaCost}</td>
                <td>{row.card.typeLine}</td>
                <td>{row.card.manaValue}</td>
                <td>
                  <span className="flex flex-wrap gap-1">
                    {row.tags.map((tag) => (
                      <TagChip key={tag.id} tag={tag} />
                    ))}
                  </span>
                </td>
                <td className="text-right">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemove(row.id);
                    }}
                    className="px-2 text-red-600 hover:text-red-800"
                    title="Remove"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}
```

Row keys include the group key because tag grouping puts the same row in multiple groups. Sorting moved out of the table — CubePage owns it now.

**Step 4: CubePage rewrite** — replace `client/src/pages/CubePage.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { groupCards, sortCards, type GroupDimension, type SortKey, type ViewMode } from '@cube/shared';
import { addCardByName, getCube, listCubeCards, removeCubeCard } from '../api';
import { CardDetail } from '../components/CardDetail';
import { CardGrid } from '../components/CardGrid';
import { CardTable } from '../components/CardTable';
import { QuickAdd } from '../components/QuickAdd';
import { useViewSettings } from '../hooks/useViewSettings';

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'table', label: 'Table' },
  { id: 'grid', label: 'Grid' }
];
const SORTS: SortKey[] = ['name', 'mv', 'color', 'type', 'rarity', 'set'];
const GROUPS: GroupDimension[] = ['none', 'color', 'type', 'mv', 'tag', 'rarity', 'set'];

export function CubePage() {
  const cubeId = Number(useParams().id);
  const queryClient = useQueryClient();
  const cardsKey = ['cube-cards', cubeId];
  const { settings, update } = useViewSettings(cubeId);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const { data: cube } = useQuery({ queryKey: ['cube', cubeId], queryFn: () => getCube(cubeId) });
  const { data: cards } = useQuery({ queryKey: cardsKey, queryFn: () => listCubeCards(cubeId) });

  const add = useMutation({
    mutationFn: (name: string) => addCardByName(cubeId, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cardsKey })
  });
  const remove = useMutation({
    mutationFn: (rowId: number) => removeCubeCard(cubeId, rowId),
    onSuccess: (_data, rowId) => {
      if (rowId === selectedId) setSelectedId(null);
      queryClient.invalidateQueries({ queryKey: cardsKey });
    }
  });

  const groups = useMemo(
    () => groupCards(sortCards(cards ?? [], settings.sort), settings.group),
    [cards, settings.sort, settings.group]
  );
  const selected = cards?.find((r) => r.id === selectedId) ?? null;

  return (
    <div className={selected ? 'pr-80' : ''}>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">{cube?.name ?? '...'}</h1>
        <div className="flex items-baseline gap-4">
          <span className="text-sm text-gray-600">{cards?.length ?? 0} cards</span>
          <Link to="/" className="text-sm text-blue-700 underline">
            All cubes
          </Link>
        </div>
      </div>
      <div className="mb-4">
        <QuickAdd onAdd={(name) => add.mutateAsync(name)} />
        {add.isError && <p className="mt-1 text-sm text-red-600">{add.error.message}</p>}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <div className="flex rounded border">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => update({ view: v.id })}
              className={`px-3 py-1 ${settings.view === v.id ? 'bg-blue-600 text-white' : ''}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1">
          Sort
          <select
            value={settings.sort}
            onChange={(e) => update({ sort: e.target.value as SortKey })}
            className="rounded border px-1 py-0.5"
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          Group
          <select
            value={settings.group}
            onChange={(e) => update({ group: e.target.value as GroupDimension })}
            className="rounded border px-1 py-0.5"
          >
            {GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
      </div>
      {settings.view === 'grid' ? (
        <CardGrid groups={groups} onSelect={(row) => setSelectedId(row.id)} />
      ) : (
        <CardTable
          groups={groups}
          onSelect={(row) => setSelectedId(row.id)}
          onRemove={(id) => remove.mutate(id)}
        />
      )}
      {selected && (
        <CardDetail key={selected.id} row={selected} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}
```

(The Columns view button and branch land in Task 7.)

**Verify:** `npm run test -w client`, `npm run typecheck -w client`, `npm run build -w client`.

**Commit:** `feat: view settings, grid view, grouped table, detail flyout wiring`

---

## Task 7: Stacked columns view

**Files:**
- Create: `client/src/components/CardColumns.tsx`
- Modify: `client/src/pages/CubePage.tsx`

**Step 1: CardColumns** — `client/src/components/CardColumns.tsx`:

```tsx
import type { CardGroup, CubeCard } from '@cube/shared';

export function CardColumns({
  groups,
  onSelect
}: {
  groups: CardGroup[];
  onSelect: (row: CubeCard) => void;
}) {
  return (
    <div className="flex items-start gap-3 overflow-x-auto pb-4">
      {groups.map((group) => (
        <div key={group.key} className="w-40 shrink-0">
          <h2 className="mb-2 text-center text-sm font-semibold text-gray-700">
            {group.key} <span className="font-normal text-gray-500">({group.rows.length})</span>
          </h2>
          <div>
            {group.rows.map((row, i) => (
              <button
                key={`${group.key}-${row.id}`}
                type="button"
                onClick={() => onSelect(row)}
                className={`relative block w-full ${i > 0 ? '-mt-[121%]' : ''}`}
                style={{ zIndex: i }}
                title={row.card.name}
              >
                {row.card.imageNormal ? (
                  <img
                    src={row.card.imageNormal}
                    alt={row.card.name}
                    loading="lazy"
                    className={`w-full rounded-lg shadow ${row.board === 'maybe' ? 'opacity-50' : ''}`}
                  />
                ) : (
                  <div className="flex aspect-[63/88] w-full items-center justify-center rounded-lg border bg-white p-2 text-center text-xs">
                    {row.card.name}
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
```

Card images are 63×88, so height ≈ 139.7% of width; `-mt-[121%]` leaves a ~19%-of-width strip (the title bar) visible per card, CubeCobra style.

**Step 2: Wire in** — in `CubePage.tsx`:
- Add `{ id: 'columns', label: 'Columns' }` to `VIEWS`.
- Import `CardColumns` and change the view branch:

```tsx
      {settings.view === 'grid' ? (
        <CardGrid groups={groups} onSelect={(row) => setSelectedId(row.id)} />
      ) : settings.view === 'columns' ? (
        <CardColumns groups={groups} onSelect={(row) => setSelectedId(row.id)} />
      ) : (
        <CardTable ... />
      )}
```

**Verify:** `npm run typecheck -w client`, `npm run build -w client`. Manual: `npm run dev`, switch to Columns with Group=color — overlapping stacks with name strips visible, click opens flyout.

**Commit:** `feat: stacked columns view`

---

## Task 8: Filter bar + final wiring + E2E

**Files:**
- Create: `client/src/components/FilterBar.tsx`, `client/src/components/FilterBar.test.tsx`
- Modify: `client/src/pages/CubePage.tsx`

**Step 1: Failing tests** — `client/src/components/FilterBar.test.tsx`:

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterBar, toggleToken } from './FilterBar';

describe('toggleToken', () => {
  it('appends a missing token', () => {
    expect(toggleToken('t:creature', 'c:w')).toBe('t:creature c:w');
  });

  it('removes a present token', () => {
    expect(toggleToken('t:creature c:w bolt', 'c:w')).toBe('t:creature bolt');
  });

  it('handles quoted tag tokens', () => {
    const q = toggleToken('', 'tag:"wu blink"');
    expect(q).toBe('tag:"wu blink"');
    expect(toggleToken(q, 'tag:"wu blink"')).toBe('');
  });
});

describe('FilterBar', () => {
  it('toggles a color chip into the query', async () => {
    const onChange = vi.fn();
    render(<FilterBar query="" onChange={onChange} tags={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'W' }));
    expect(onChange).toHaveBeenCalledWith('c:w');
  });

  it('toggles a tag chip', async () => {
    const onChange = vi.fn();
    render(
      <FilterBar
        query=""
        onChange={onChange}
        tags={[{ id: 1, cubeId: 1, name: 'removal', color: '#f00' }]}
      />
    );
    await userEvent.click(screen.getByText('removal'));
    expect(onChange).toHaveBeenCalledWith('tag:removal');
  });
});
```

**Step 2: FilterBar** — `client/src/components/FilterBar.tsx`:

```tsx
import type { Tag } from '@cube/shared';
import { splitFilterTokens } from '@cube/shared';
import { TagChip } from './TagChip';

export function toggleToken(query: string, token: string): string {
  const tokens = splitFilterTokens(query);
  const next = tokens.includes(token)
    ? tokens.filter((t) => t !== token)
    : [...tokens, token];
  return next.join(' ');
}

const COLOR_CHIPS = [
  { token: 'c:w', label: 'W', className: 'bg-amber-100 text-amber-900' },
  { token: 'c:u', label: 'U', className: 'bg-blue-200 text-blue-900' },
  { token: 'c:b', label: 'B', className: 'bg-gray-300 text-gray-900' },
  { token: 'c:r', label: 'R', className: 'bg-red-200 text-red-900' },
  { token: 'c:g', label: 'G', className: 'bg-green-200 text-green-900' },
  { token: 'c:multi', label: 'M', className: 'bg-yellow-200 text-yellow-900' },
  { token: 'c:colorless', label: 'C', className: 'bg-gray-100 text-gray-700' }
];

const TYPE_CHIPS = ['creature', 'instant', 'sorcery', 'artifact', 'enchantment', 'planeswalker', 'land'];

export function FilterBar({
  query,
  onChange,
  tags
}: {
  query: string;
  onChange: (q: string) => void;
  tags: Tag[];
}) {
  const tokens = splitFilterTokens(query);
  const tagToken = (name: string) => (/\s/.test(name) ? `tag:"${name}"` : `tag:${name}`);
  return (
    <div className="mb-4 space-y-2">
      <input
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Filter: t:creature mv<=2 c:w tag:removal"
        className="w-full rounded border px-3 py-1.5 text-sm"
      />
      <div className="flex flex-wrap items-center gap-1">
        {COLOR_CHIPS.map(({ token, label, className }) => (
          <button
            key={token}
            type="button"
            onClick={() => onChange(toggleToken(query, token))}
            className={`h-6 w-6 rounded-full text-xs font-bold ${className} ${
              tokens.includes(token) ? 'ring-2 ring-blue-600' : ''
            }`}
          >
            {label}
          </button>
        ))}
        <span className="mx-1 text-gray-300">|</span>
        {TYPE_CHIPS.map((type) => {
          const token = `t:${type}`;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onChange(toggleToken(query, token))}
              className={`rounded border px-2 py-0.5 text-xs capitalize ${
                tokens.includes(token) ? 'border-blue-600 bg-blue-50' : 'border-gray-300'
              }`}
            >
              {type}
            </button>
          );
        })}
        {tags.length > 0 && <span className="mx-1 text-gray-300">|</span>}
        {tags.map((tag) => (
          <TagChip
            key={tag.id}
            tag={tag}
            active={tokens.includes(tagToken(tag.name))}
            onClick={() => onChange(toggleToken(query, tagToken(tag.name)))}
          />
        ))}
      </div>
    </div>
  );
}
```

**Step 3: Wire filtering into CubePage:**
- Add imports: `matchesFilter`, `parseFilter` from `@cube/shared`; `FilterBar` component; `listTags` from `../api`.
- Add state + query:

```tsx
  const [filterText, setFilterText] = useState('');
  const { data: cubeTags } = useQuery({
    queryKey: ['tags', cubeId],
    queryFn: () => listTags(cubeId)
  });
```

- Filter before grouping:

```tsx
  const filtered = useMemo(() => {
    const clauses = parseFilter(filterText);
    if (!clauses.length) return cards ?? [];
    return (cards ?? []).filter((r) =>
      matchesFilter(r.card, r.tags.map((t) => t.name), clauses)
    );
  }, [cards, filterText]);

  const groups = useMemo(
    () => groupCards(sortCards(filtered, settings.sort), settings.group),
    [filtered, settings.sort, settings.group]
  );
```

- Render `<FilterBar query={filterText} onChange={setFilterText} tags={cubeTags ?? []} />` between the controls row and the view.
- Card count shows filtering: replace the count span with

```tsx
          <span className="text-sm text-gray-600">
            {filterText.trim()
              ? `${filtered.length} / ${cards?.length ?? 0} cards`
              : `${cards?.length ?? 0} cards`}
          </span>
```

**Step 4: Full verification**
- `npm run test -w shared`, `npm run test -w server`, `npm run test -w client`
- `npm run typecheck -w shared -w server -w client` (run each `-w` separately if npm balks)
- `npm run build -w client`
- Manual E2E with `npm run dev`: add cards; tag one from the flyout; filter `t:instant`, `mv<=2`, click color/type/tag chips; group by tag (card in two tag groups appears twice); switch views; move a card to maybe (badge/dim); reload — view/sort/group persist, filter clears.

**Commit:** `feat: filter bar with query syntax and quick chips`

---

## Exit criteria

- [ ] Tags: create-on-attach with palette colors, unique per cube, cascade on card/cube delete
- [ ] `GET /cards` includes `tags`; PATCH card updates notes/board
- [ ] Filter syntax `t:creature mv<=2 c:w tag:storm r:rare s:lea` + bare-word name search, chips toggle tokens in the same query string
- [ ] Sort by name/mv/color/type/rarity/set; group by none/color/type/mv/tag/rarity/set with ordered group headers
- [ ] Table, grid, and stacked-columns views; click opens detail flyout (image, oracle, price, board toggle, tags, notes)
- [ ] View/sort/group persist per cube across reloads (localStorage)
- [ ] All workspace tests green; client build passes
