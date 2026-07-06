# Phase 3: Import/Export + Changelog Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Bulk import (plain text, CubeCobra CSV, MTGO .dek) with resolve-preview and apply-tags-to-all, plain-text/CSV export that round-trips tags, and an append-only changelog with named versions, diffs, and one-click revert.

**Architecture:** Parsers, serializers, and changelog replay/diff are pure TypeScript in `shared/` with heavy unit coverage. A new `changelog` SQLite table stores one JSON event per mutation; existing card/tag routes gain event logging. New server routes: bulk name resolve, bulk import (transactional), changelog list, version create, revert (computed via shared replay, applied as new events — history never rewritten). Client gains an Import page (paste → preview → import) and a History page (timeline, versions, diff, revert); exports are generated client-side from data already loaded.

**Tech stack:** unchanged (Hono, drizzle-orm + better-sqlite3, React 19 + Vite + Tailwind v4, TanStack Query, Vitest).

**Non-goals (deferred):**
- Deck exports in Cockatrice/MTGO/Arena formats — decks don't exist until Phase 4; the deck builder ships them.
- Persistent retry queue for unresolvable imports — unresolved names stay visible in the preview for manual fixing and re-preview (spec's graceful-degradation intent, minus a background queue).
- Set codes in imports are parsed and carried on `ImportEntry` but not used for resolution (resolution is by name; printing selection was deferred in Phase 2).
- Reverting tag state — revert restores card composition (add/cut per board); tag events are timeline-only.

## Global constraints (unchanged, still binding)

- Node >= 20; node is NOT on PATH — in Git Bash prefix with `export PATH="/c/Program Files/Microsoft Visual Studio/2022/Community/MSBuild/Microsoft/VisualStudio/NodeJs:$PATH"`.
- All packages `"type": "module"`, strict TS. `@cube/shared` is raw TS source, no build step.
- Run workspace commands from repo root with `-w`. Client has no `typecheck` script — `npm run build -w client` runs tsc.
- Migrations: `npx drizzle-kit generate` from `server/`, committed in `server/drizzle/`.
- Server tests use `createDb(':memory:')`; client tests stub `fetch`.
- New API routes mount in `server/src/app.ts` BEFORE the `app.all('/api/*', ...404)` guard.
- All cube mutations transactional (drizzle `db.transaction`).
- Branch `feat/phase-3-import-changelog`; one commit per task minimum.

---

## Task 1: Shared changelog logic (events, replay, diff)

**Files:**
- Create: `shared/src/changelog.ts`, `shared/src/changelog.test.ts`
- Modify: `shared/src/index.ts`

**Interfaces produced (used by Tasks 2, 3, 8):**
- `ChangelogEvent` (union: add/cut/move/tag/version), `ChangelogEntry { id, cubeId, createdAt, event }`
- `replayChangelog(entries, uptoId?) → CubeState { counts: Map<'scryfallId|board', number>, names: Map<scryfallId, name> }` — `uptoId` inclusive; `undefined` = replay all; `0` = empty state
- `diffChangelog(entries, fromId, toId) → { added: DiffLine[], cut: DiffLine[] }`
- `versionsIn(entries) → { id, name, createdAt }[]`
- `stateKey(scryfallId, board)`

**Step 1: Failing tests** — `shared/src/changelog.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import {
  diffChangelog,
  replayChangelog,
  versionsIn,
  type ChangelogEntry,
  type ChangelogEvent
} from './changelog';

const e = (id: number, event: ChangelogEvent): ChangelogEntry => ({
  id,
  cubeId: 1,
  createdAt: '2026-07-06',
  event
});

const sample: ChangelogEntry[] = [
  e(1, { kind: 'add', scryfallId: 'a', name: 'A', board: 'main' }),
  e(2, { kind: 'add', scryfallId: 'a', name: 'A', board: 'main' }),
  e(3, { kind: 'version', name: 'v1' }),
  e(4, { kind: 'cut', scryfallId: 'a', name: 'A', board: 'main' }),
  e(5, { kind: 'add', scryfallId: 'b', name: 'B', board: 'main' }),
  e(6, { kind: 'move', scryfallId: 'b', name: 'B', from: 'main', to: 'maybe' }),
  e(7, { kind: 'tag', scryfallId: 'b', name: 'B', tag: 'burn', action: 'add' })
];

describe('replayChangelog', () => {
  it('accumulates adds, cuts, and moves', () => {
    const state = replayChangelog(sample);
    expect(state.counts.get('a|main')).toBe(1);
    expect(state.counts.get('b|main')).toBeUndefined();
    expect(state.counts.get('b|maybe')).toBe(1);
    expect(state.names.get('b')).toBe('B');
  });

  it('stops at uptoId (inclusive)', () => {
    const state = replayChangelog(sample, 2);
    expect(state.counts.get('a|main')).toBe(2);
    expect(state.counts.has('b|maybe')).toBe(false);
  });

  it('returns empty state for uptoId 0', () => {
    expect(replayChangelog(sample, 0).counts.size).toBe(0);
  });
});

describe('diffChangelog', () => {
  it('computes added and cut between a version and now', () => {
    const diff = diffChangelog(sample, 3, undefined);
    expect(diff.added).toEqual([{ scryfallId: 'b', name: 'B', board: 'maybe', count: 1 }]);
    expect(diff.cut).toEqual([{ scryfallId: 'a', name: 'A', board: 'main', count: 1 }]);
  });

  it('treats fromId 0 as an empty cube', () => {
    const diff = diffChangelog(sample, 0, 3);
    expect(diff.added).toEqual([{ scryfallId: 'a', name: 'A', board: 'main', count: 2 }]);
    expect(diff.cut).toEqual([]);
  });
});

describe('versionsIn', () => {
  it('extracts version markers', () => {
    expect(versionsIn(sample)).toEqual([{ id: 3, name: 'v1', createdAt: '2026-07-06' }]);
  });
});
```

**Step 2: Run** `npm run test -w shared` — new file fails (module missing).

**Step 3: Implement** — `shared/src/changelog.ts`:

```ts
import type { Board } from './card';

export type ChangelogEvent =
  | { kind: 'add'; scryfallId: string; name: string; board: Board }
  | { kind: 'cut'; scryfallId: string; name: string; board: Board }
  | { kind: 'move'; scryfallId: string; name: string; from: Board; to: Board }
  | { kind: 'tag'; scryfallId: string; name: string; tag: string; action: 'add' | 'remove' }
  | { kind: 'version'; name: string };

export interface ChangelogEntry {
  id: number;
  cubeId: number;
  createdAt: string;
  event: ChangelogEvent;
}

export interface CubeState {
  counts: Map<string, number>;
  names: Map<string, string>;
}

export const stateKey = (scryfallId: string, board: Board) => `${scryfallId}|${board}`;

export function replayChangelog(entries: ChangelogEntry[], uptoId?: number): CubeState {
  const counts = new Map<string, number>();
  const names = new Map<string, string>();
  const bump = (key: string, delta: number) => {
    const next = (counts.get(key) ?? 0) + delta;
    if (next <= 0) counts.delete(key);
    else counts.set(key, next);
  };
  for (const entry of entries) {
    if (uptoId !== undefined && entry.id > uptoId) break;
    const ev = entry.event;
    if (ev.kind === 'version') continue;
    names.set(ev.scryfallId, ev.name);
    if (ev.kind === 'add') bump(stateKey(ev.scryfallId, ev.board), 1);
    else if (ev.kind === 'cut') bump(stateKey(ev.scryfallId, ev.board), -1);
    else if (ev.kind === 'move') {
      bump(stateKey(ev.scryfallId, ev.from), -1);
      bump(stateKey(ev.scryfallId, ev.to), 1);
    }
  }
  return { counts, names };
}

export interface DiffLine {
  scryfallId: string;
  name: string;
  board: Board;
  count: number;
}

export interface ChangelogDiff {
  added: DiffLine[];
  cut: DiffLine[];
}

export function diffChangelog(
  entries: ChangelogEntry[],
  fromId: number | undefined,
  toId: number | undefined
): ChangelogDiff {
  const from = replayChangelog(entries, fromId);
  const to = replayChangelog(entries, toId);
  const added: DiffLine[] = [];
  const cut: DiffLine[] = [];
  const keys = new Set([...from.counts.keys(), ...to.counts.keys()]);
  for (const key of keys) {
    const delta = (to.counts.get(key) ?? 0) - (from.counts.get(key) ?? 0);
    if (!delta) continue;
    const [scryfallId, board] = key.split('|') as [string, Board];
    const name = to.names.get(scryfallId) ?? from.names.get(scryfallId) ?? scryfallId;
    (delta > 0 ? added : cut).push({ scryfallId, name, board, count: Math.abs(delta) });
  }
  const byName = (a: DiffLine, b: DiffLine) => a.name.localeCompare(b.name);
  return { added: added.sort(byName), cut: cut.sort(byName) };
}

export function versionsIn(
  entries: ChangelogEntry[]
): { id: number; name: string; createdAt: string }[] {
  return entries.flatMap((entry) =>
    entry.event.kind === 'version'
      ? [{ id: entry.id, name: entry.event.name, createdAt: entry.createdAt }]
      : []
  );
}
```

**Step 4: Export** — add `export * from './changelog';` to `shared/src/index.ts`.

**Step 5: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: shared changelog events, replay, and diff`

---

## Task 2: Changelog table, event logging in routes, list/version endpoints

**Files:**
- Modify: `server/src/db/schema.ts` (add `changelog`)
- Create: `server/drizzle/0002_*.sql` (generated)
- Create: `server/src/changelog.ts`, `server/src/routes/changelog.ts`, `server/src/routes/changelog.test.ts`
- Modify: `server/src/routes/cubeCards.ts` (log add/cut/move), `server/src/routes/tags.ts` (log tag events), `server/src/app.ts` (mount)

**Interfaces produced:**
- `logEvent(db, cubeId, event: ChangelogEvent): ChangelogEntry` and `listEvents(db, cubeId): ChangelogEntry[]` in `server/src/changelog.ts`
- `GET /api/cubes/:cubeId/changelog` → `ChangelogEntry[]`
- `POST /api/cubes/:cubeId/versions` `{ name }` → 201 `ChangelogEntry`

**Step 1: Failing tests** — `server/src/routes/changelog.test.ts`:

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

const events = async (app: ReturnType<typeof setup>, cubeId: number) =>
  (await app.request(`/api/cubes/${cubeId}/changelog`)).json();

describe('changelog', () => {
  it('records add events', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    const list = await events(app, cubeId);
    expect(list).toHaveLength(1);
    expect(list[0].event).toMatchObject({ kind: 'add', name: 'Lightning Bolt', board: 'main' });
  });

  it('records cut events', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}`, { method: 'DELETE' });
    const list = await events(app, cubeId);
    expect(list.at(-1).event).toMatchObject({ kind: 'cut', name: 'Lightning Bolt', board: 'main' });
  });

  it('records move events on board change only', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const patch = (body: unknown) =>
      app.request(`/api/cubes/${cubeId}/cards/${rowId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
    await patch({ board: 'maybe' });
    let list = await events(app, cubeId);
    expect(list.at(-1).event).toMatchObject({ kind: 'move', from: 'main', to: 'maybe' });
    const before = list.length;
    await patch({ notes: 'just a note' });
    await patch({ board: 'maybe' });
    list = await events(app, cubeId);
    expect(list).toHaveLength(before);
  });

  it('records tag attach and detach events', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const tag = await (
      await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }))
    ).json();
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags/${tag.id}`, { method: 'DELETE' });
    const list = await events(app, cubeId);
    expect(list.at(-2).event).toMatchObject({ kind: 'tag', tag: 'burn', action: 'add' });
    expect(list.at(-1).event).toMatchObject({ kind: 'tag', tag: 'burn', action: 'remove' });
  });

  it('does not log duplicate attach', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }));
    const before = (await events(app, cubeId)).length;
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}/tags`, json({ name: 'burn' }));
    expect(await events(app, cubeId)).toHaveLength(before);
  });

  it('creates and lists named versions', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/versions`, json({ name: 'v1' }));
    expect(res.status).toBe(201);
    const entry = await res.json();
    expect(entry.event).toEqual({ kind: 'version', name: 'v1' });
    const list = await events(app, cubeId);
    expect(list.at(-1).event).toEqual({ kind: 'version', name: 'v1' });
  });

  it('400s on empty version name', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    expect((await app.request(`/api/cubes/${cubeId}/versions`, json({}))).status).toBe(400);
  });
});
```

**Step 2: Schema** — append to `server/src/db/schema.ts`:

```ts
export const changelog = sqliteTable('changelog', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cubeId: integer('cube_id')
    .notNull()
    .references(() => cubes.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  payload: text('payload').notNull(),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});
```

**Step 3: Migration** — from `server/`: `npx drizzle-kit generate` → `drizzle/0002_*.sql`. Inspect: `changelog` table with cube FK `ON DELETE cascade`.

**Step 4: Server helpers** — `server/src/changelog.ts`:

```ts
import { eq } from 'drizzle-orm';
import type { ChangelogEntry, ChangelogEvent } from '@cube/shared';
import type { Db } from './db/index';
import { changelog } from './db/schema';

export function logEvent(db: Db, cubeId: number, event: ChangelogEvent): ChangelogEntry {
  const row = db
    .insert(changelog)
    .values({ cubeId, type: event.kind, payload: JSON.stringify(event) })
    .returning()
    .get();
  return { id: row.id, cubeId: row.cubeId, createdAt: row.createdAt, event };
}

export function listEvents(db: Db, cubeId: number): ChangelogEntry[] {
  return db
    .select()
    .from(changelog)
    .where(eq(changelog.cubeId, cubeId))
    .all()
    .map((row) => ({
      id: row.id,
      cubeId: row.cubeId,
      createdAt: row.createdAt,
      event: JSON.parse(row.payload) as ChangelogEvent
    }));
}
```

**Step 5: Routes** — `server/src/routes/changelog.ts` (revert lands in Task 3):

```ts
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { listEvents, logEvent } from '../changelog';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';

export function changelogRoutes(db: Db) {
  const app = new Hono();

  app.get('/:cubeId/changelog', (c) =>
    c.json(listEvents(db, Number(c.req.param('cubeId'))))
  );

  app.post('/:cubeId/versions', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const body = await c.req.json<{ name?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);
    return c.json(logEvent(db, cubeId, { kind: 'version', name: body.name.trim() }), 201);
  });

  return app;
}
```

Mount in `server/src/app.ts` after the tags mount, before the 404 guard:

```ts
app.route('/api/cubes', changelogRoutes(db));
```

(with `import { changelogRoutes } from './routes/changelog';`)

**Step 6: Log events in `server/src/routes/cubeCards.ts`.** Add `import { logEvent } from '../changelog';`. Three handler changes:

POST — after the insert, before returning:

```ts
    const row = db
      .insert(cubeCards)
      .values({ cubeId, scryfallId: card.scryfallId })
      .returning()
      .get();
    logEvent(db, cubeId, {
      kind: 'add',
      scryfallId: card.scryfallId,
      name: card.name,
      board: 'main'
    });
    return c.json(toCubeCard({ cube_cards: row, cards: card }), 201);
```

PATCH — replace the whole handler (fetch-before-update so the old board is known):

```ts
  app.patch('/:cubeId/cards/:cardRowId', async (c) => {
    const cardRowId = Number(c.req.param('cardRowId'));
    const existing = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.id, cardRowId))
      .get();
    if (!existing) return c.json({ error: 'card not found' }, 404);
    const body = await c.req.json<{ notes?: string; board?: Board }>();
    const updates: { notes?: string; board?: string } = {};
    if (body.notes !== undefined) updates.notes = body.notes;
    if (body.board === 'main' || body.board === 'maybe') updates.board = body.board;
    if (!Object.keys(updates).length) return c.json({ error: 'nothing to update' }, 400);
    db.update(cubeCards).set(updates).where(eq(cubeCards.id, cardRowId)).run();
    const oldBoard = existing.cube_cards.board as Board;
    if (updates.board && updates.board !== oldBoard) {
      logEvent(db, existing.cube_cards.cubeId, {
        kind: 'move',
        scryfallId: existing.cards.scryfallId,
        name: existing.cards.name,
        from: oldBoard,
        to: updates.board as Board
      });
    }
    const row = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.id, cardRowId))
      .get()!;
    return c.json(toCubeCard(row, tagsForCubeCard(db, cardRowId)));
  });
```

DELETE — replace the whole handler (fetch first for the cut event):

```ts
  app.delete('/:cubeId/cards/:cardRowId', (c) => {
    const cardRowId = Number(c.req.param('cardRowId'));
    const existing = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.id, cardRowId))
      .get();
    if (!existing) return c.json({ error: 'card not found' }, 404);
    db.delete(cubeCards).where(eq(cubeCards.id, cardRowId)).run();
    logEvent(db, existing.cube_cards.cubeId, {
      kind: 'cut',
      scryfallId: existing.cards.scryfallId,
      name: existing.cards.name,
      board: existing.cube_cards.board as Board
    });
    return c.body(null, 204);
  });
```

**Step 7: Log events in `server/src/routes/tags.ts`.** Add imports:

```ts
import { logEvent } from '../changelog';
import { cards } from '../db/schema';  // extend existing schema import
```

Attach handler — join with `cards` for the name, and only log when the link was actually inserted:

```ts
  app.post('/:cubeId/cards/:cardRowId/tags', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cardRowId = Number(c.req.param('cardRowId'));
    const row = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(and(eq(cubeCards.id, cardRowId), eq(cubeCards.cubeId, cubeId)))
      .get();
    if (!row) return c.json({ error: 'card not found' }, 404);
    const body = await c.req.json<{ name?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);
    const tag = findOrCreateTag(db, cubeId, body.name.trim());
    const result = db
      .insert(cardTags)
      .values({ cubeCardId: cardRowId, tagId: tag.id })
      .onConflictDoNothing()
      .run();
    if (result.changes > 0) {
      logEvent(db, cubeId, {
        kind: 'tag',
        scryfallId: row.cards.scryfallId,
        name: row.cards.name,
        tag: tag.name,
        action: 'add'
      });
    }
    return c.json(tag, 201);
  });
```

Detach handler — fetch card + tag first:

```ts
  app.delete('/:cubeId/cards/:cardRowId/tags/:tagId', (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cardRowId = Number(c.req.param('cardRowId'));
    const tagId = Number(c.req.param('tagId'));
    const row = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.id, cardRowId))
      .get();
    const tag = db.select().from(tags).where(eq(tags.id, tagId)).get();
    const result = db
      .delete(cardTags)
      .where(and(eq(cardTags.cubeCardId, cardRowId), eq(cardTags.tagId, tagId)))
      .run();
    if (result.changes === 0) return c.json({ error: 'tag not attached' }, 404);
    if (row && tag) {
      logEvent(db, cubeId, {
        kind: 'tag',
        scryfallId: row.cards.scryfallId,
        name: row.cards.name,
        tag: tag.name,
        action: 'remove'
      });
    }
    return c.body(null, 204);
  });
```

Tag delete handler — enumerate attached cards before delete, log a remove per card:

```ts
  app.delete('/:cubeId/tags/:tagId', (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const tagId = Number(c.req.param('tagId'));
    const tag = db.select().from(tags).where(eq(tags.id, tagId)).get();
    if (!tag) return c.json({ error: 'tag not found' }, 404);
    const attached = db
      .select()
      .from(cardTags)
      .innerJoin(cubeCards, eq(cardTags.cubeCardId, cubeCards.id))
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cardTags.tagId, tagId))
      .all();
    db.delete(tags).where(eq(tags.id, tagId)).run();
    for (const row of attached) {
      logEvent(db, cubeId, {
        kind: 'tag',
        scryfallId: row.cards.scryfallId,
        name: row.cards.name,
        tag: tag.name,
        action: 'remove'
      });
    }
    return c.body(null, 204);
  });
```

**Step 8: Verify** `npm run test -w server` (all files — existing tags/cubeCards tests must still pass), `npm run typecheck -w server`. **Commit:** `feat: changelog table, event logging, list and version endpoints`

---

## Task 3: Revert endpoint

**Files:**
- Modify: `server/src/routes/changelog.ts`, `server/src/routes/changelog.test.ts`

**Interfaces produced:**
- `POST /api/cubes/:cubeId/revert` `{ eventId }` → `{ added: number, cut: number }` — restores card composition to the state at `eventId` by writing new add/cut events (history never rewritten).

**Step 1: Failing tests** — append to `server/src/routes/changelog.test.ts`:

```ts
describe('revert', () => {
  it('reverts composition to a named version via new events', async () => {
    const app = setup();
    const { cubeId, rowId } = await seed(app);
    const version = await (
      await app.request(`/api/cubes/${cubeId}/versions`, json({ name: 'v1' }))
    ).json();
    await app.request(`/api/cubes/${cubeId}/cards/${rowId}`, { method: 'DELETE' });

    const res = await app.request(`/api/cubes/${cubeId}/revert`, json({ eventId: version.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ added: 1, cut: 0 });

    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list).toHaveLength(1);
    expect(list[0].card.name).toBe('Lightning Bolt');

    const log = await events(app, cubeId);
    expect(log.at(-1).event).toMatchObject({ kind: 'add', name: 'Lightning Bolt' });
    expect(log.filter((entry: { event: { kind: string } }) => entry.event.kind === 'cut')).toHaveLength(1);
  });

  it('cuts cards added after the version', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    const version = await (
      await app.request(`/api/cubes/${cubeId}/versions`, json({ name: 'v1' }))
    ).json();
    await app.request(`/api/cubes/${cubeId}/cards`, json({ name: 'Bolt' }));
    const res = await app.request(`/api/cubes/${cubeId}/revert`, json({ eventId: version.id }));
    expect(await res.json()).toEqual({ added: 0, cut: 1 });
    expect(await (await app.request(`/api/cubes/${cubeId}/cards`)).json()).toHaveLength(1);
  });

  it('404s for an unknown event', async () => {
    const app = setup();
    const { cubeId } = await seed(app);
    expect(
      (await app.request(`/api/cubes/${cubeId}/revert`, json({ eventId: 999 }))).status
    ).toBe(404);
  });
});
```

**Step 2: Implement** — add to `changelogRoutes` in `server/src/routes/changelog.ts`. Extend imports:

```ts
import { inArray } from 'drizzle-orm';               // extend the drizzle-orm import
import { replayChangelog, type Board } from '@cube/shared';
import { cards, cubeCards, cubes } from '../db/schema'; // extend the schema import
```

Handler:

```ts
  app.post('/:cubeId/revert', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const body = await c.req.json<{ eventId?: number }>();
    if (typeof body.eventId !== 'number') return c.json({ error: 'eventId is required' }, 400);
    const entries = listEvents(db, cubeId);
    if (!entries.some((entry) => entry.id === body.eventId))
      return c.json({ error: 'event not found' }, 404);
    const target = replayChangelog(entries, body.eventId);

    const currentRows = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.cubeId, cubeId))
      .all();
    const current = new Map<string, { rowIds: number[]; name: string }>();
    for (const row of currentRows) {
      const key = `${row.cube_cards.scryfallId}|${row.cube_cards.board}`;
      const bucket = current.get(key) ?? { rowIds: [], name: row.cards.name };
      bucket.rowIds.push(row.cube_cards.id);
      current.set(key, bucket);
    }

    let added = 0;
    let cut = 0;
    db.transaction(() => {
      const keys = new Set([...target.counts.keys(), ...current.keys()]);
      for (const key of keys) {
        const [scryfallId, board] = key.split('|') as [string, Board];
        const want = target.counts.get(key) ?? 0;
        const have = current.get(key)?.rowIds.length ?? 0;
        const name = current.get(key)?.name ?? target.names.get(scryfallId) ?? scryfallId;
        for (let i = have; i < want; i++) {
          db.insert(cubeCards).values({ cubeId, scryfallId, board }).run();
          logEvent(db, cubeId, { kind: 'add', scryfallId, name, board });
          added++;
        }
        if (have > want) {
          const doomed = current.get(key)!.rowIds.slice(0, have - want);
          db.delete(cubeCards).where(inArray(cubeCards.id, doomed)).run();
          for (let i = 0; i < doomed.length; i++) {
            logEvent(db, cubeId, { kind: 'cut', scryfallId, name, board });
            cut++;
          }
        }
      }
    });
    return c.json({ added, cut });
  });
```

Note: statements inside the `db.transaction` callback run on the same better-sqlite3 connection, so they participate in the open transaction.

**Step 3: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: revert to changelog version via new events`

---

## Task 4: Shared import parsers

**Files:**
- Create: `shared/src/import.ts`, `shared/src/import.test.ts`
- Modify: `shared/src/index.ts`

**Interfaces produced (used by Tasks 6, 7):**
- `ImportEntry { name, count, set?, tags: string[], maybeboard: boolean }`
- `parseImport(input): ImportEntry[]` (auto-detect), plus `detectFormat`, `parsePlainText`, `parseCubeCobraCsv`, `parseDek`

**Step 1: Failing tests** — `shared/src/import.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { detectFormat, parseCubeCobraCsv, parseDek, parseImport, parsePlainText } from './import';

describe('detectFormat', () => {
  it('detects dek, csv, and text', () => {
    expect(detectFormat('<?xml version="1.0"?><Deck>')).toBe('dek');
    expect(detectFormat('name,CMC,Type\n"Bolt",1,Instant')).toBe('csv');
    expect(detectFormat('2x Lightning Bolt')).toBe('text');
  });
});

describe('parsePlainText', () => {
  it('parses counts, set codes, comments, collector numbers', () => {
    const input = [
      '2x Lightning Bolt',
      '1 Black Lotus (lea) 232',
      'Ancestral Recall (lea)',
      '# a comment',
      '// another',
      '',
      'Brainstorm'
    ].join('\n');
    expect(parsePlainText(input)).toEqual([
      { name: 'Lightning Bolt', count: 2, set: undefined, tags: [], maybeboard: false },
      { name: 'Black Lotus', count: 1, set: 'lea', tags: [], maybeboard: false },
      { name: 'Ancestral Recall', count: 1, set: 'lea', tags: [], maybeboard: false },
      { name: 'Brainstorm', count: 1, set: undefined, tags: [], maybeboard: false }
    ]);
  });
});

describe('parseCubeCobraCsv', () => {
  it('reads name, set, tags, maybeboard with quoted fields', () => {
    const input = [
      'name,CMC,Type,Color,Set,Collector Number,Rarity,Color Category,status,Finish,maybeboard,image URL,image Back URL,tags,Notes,MTGO ID',
      '"Fire // Ice",2,Instant,UR,apc,,uncommon,multi,Owned,Non-foil,false,,,"burn;draw",note here,',
      'Brainstorm,1,Instant,U,ice,,common,U,Owned,Non-foil,true,,,card draw,,'
    ].join('\n');
    expect(parseCubeCobraCsv(input)).toEqual([
      { name: 'Fire // Ice', count: 1, set: 'apc', tags: ['burn', 'draw'], maybeboard: false },
      { name: 'Brainstorm', count: 1, set: 'ice', tags: ['card draw'], maybeboard: true }
    ]);
  });

  it('returns empty for missing name column', () => {
    expect(parseCubeCobraCsv('foo,bar\n1,2')).toEqual([]);
  });
});

describe('parseDek', () => {
  it('reads quantity, sideboard, and decodes entities', () => {
    const input = `<?xml version="1.0" encoding="utf-8"?>
<Deck xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <Cards CatID="12345" Quantity="2" Sideboard="false" Name="Lightning Bolt" />
  <Cards CatID="678" Quantity="1" Sideboard="true" Name="Sword of Fire &amp; Ice" />
</Deck>`;
    expect(parseDek(input)).toEqual([
      { name: 'Lightning Bolt', count: 2, tags: [], maybeboard: false },
      { name: 'Sword of Fire & Ice', count: 1, tags: [], maybeboard: true }
    ]);
  });
});

describe('parseImport', () => {
  it('dispatches on detected format', () => {
    expect(parseImport('3 Brainstorm')).toEqual([
      { name: 'Brainstorm', count: 3, set: undefined, tags: [], maybeboard: false }
    ]);
  });
});
```

**Step 2: Implement** — `shared/src/import.ts`:

```ts
export interface ImportEntry {
  name: string;
  count: number;
  set?: string;
  tags: string[];
  maybeboard: boolean;
}

export type ImportFormat = 'text' | 'csv' | 'dek';

export function detectFormat(input: string): ImportFormat {
  const trimmed = input.trimStart();
  if (trimmed.startsWith('<')) return 'dek';
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  if (/^"?name"?,/i.test(firstLine)) return 'csv';
  return 'text';
}

export function parsePlainText(input: string): ImportEntry[] {
  const entries: ImportEntry[] = [];
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const m = /^(?:(\d+)x?\s+)?(.+?)(?:\s+\(([A-Za-z0-9]{2,6})\)(?:\s+[\w-]+)?)?$/.exec(line);
    if (!m) continue;
    entries.push({
      name: m[2],
      count: m[1] ? Number(m[1]) : 1,
      set: m[3]?.toLowerCase(),
      tags: [],
      maybeboard: false
    });
  }
  return entries;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function parseCubeCobraCsv(input: string): ImportEntry[] {
  const lines = input.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const nameIdx = header.indexOf('name');
  if (nameIdx === -1) return [];
  const setIdx = header.indexOf('set');
  const tagsIdx = header.indexOf('tags');
  const maybeIdx = header.indexOf('maybeboard');
  const entries: ImportEntry[] = [];
  for (const line of lines.slice(1)) {
    const fields = splitCsvLine(line);
    const name = (fields[nameIdx] ?? '').trim();
    if (!name) continue;
    entries.push({
      name,
      count: 1,
      set: setIdx === -1 ? undefined : fields[setIdx]?.trim().toLowerCase() || undefined,
      tags:
        tagsIdx === -1
          ? []
          : (fields[tagsIdx] ?? '')
              .split(';')
              .map((t) => t.trim())
              .filter(Boolean),
      maybeboard: maybeIdx !== -1 && (fields[maybeIdx] ?? '').trim().toLowerCase() === 'true'
    });
  }
  return entries;
}

function decodeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseDek(input: string): ImportEntry[] {
  const entries: ImportEntry[] = [];
  for (const m of input.matchAll(/<Cards\b[^>]*>/g)) {
    const tag = m[0];
    const name = /Name="([^"]*)"/.exec(tag)?.[1];
    if (!name) continue;
    const qty = Number(/Quantity="(\d+)"/.exec(tag)?.[1] ?? '1');
    entries.push({
      name: decodeXml(name),
      count: qty || 1,
      tags: [],
      maybeboard: /Sideboard="true"/i.test(tag)
    });
  }
  return entries;
}

export function parseImport(input: string): ImportEntry[] {
  const format = detectFormat(input);
  if (format === 'csv') return parseCubeCobraCsv(input);
  if (format === 'dek') return parseDek(input);
  return parsePlainText(input);
}
```

**Step 3: Export** — add `export * from './import';` to `shared/src/index.ts`.

**Step 4: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: import parsers for plain text, CubeCobra CSV, MTGO dek`

---

## Task 5: Shared export serializers

**Files:**
- Create: `shared/src/export.ts`, `shared/src/export.test.ts`
- Modify: `shared/src/index.ts`

**Interfaces produced (used by Task 8):**
- `exportPlainText(rows: CubeCard[]): string`
- `exportCubeCobraCsv(rows: CubeCard[]): string` — round-trips through `parseCubeCobraCsv` (name, set, tags, maybeboard)

**Step 1: Failing tests** — `shared/src/export.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { CubeCard } from './card';
import { exportCubeCobraCsv, exportPlainText } from './export';
import { parseCubeCobraCsv } from './import';

let nextId = 1;
function cc(over: {
  name: string;
  board?: 'main' | 'maybe';
  tags?: string[];
  notes?: string;
  colors?: string[];
}): CubeCard {
  const id = nextId++;
  return {
    id,
    cubeId: 1,
    board: over.board ?? 'main',
    notes: over.notes ?? '',
    addedAt: '',
    tags: (over.tags ?? []).map((name, i) => ({ id: i + 1, cubeId: 1, name, color: '#000' })),
    card: {
      scryfallId: String(id),
      name: over.name,
      manaCost: '{R}',
      manaValue: 1,
      colors: over.colors ?? ['R'],
      colorIdentity: over.colors ?? ['R'],
      typeLine: 'Instant',
      oracleText: '',
      rarity: 'common',
      set: 'lea',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null
    }
  };
}

describe('exportPlainText', () => {
  it('collapses duplicates and sections the maybeboard', () => {
    const rows = [
      cc({ name: 'Lightning Bolt' }),
      cc({ name: 'Lightning Bolt' }),
      cc({ name: 'Brainstorm' }),
      cc({ name: 'Counterspell', board: 'maybe' })
    ];
    expect(exportPlainText(rows)).toBe(
      'Brainstorm\n2x Lightning Bolt\n\n# Maybeboard\nCounterspell\n'
    );
  });
});

describe('exportCubeCobraCsv', () => {
  it('round-trips name, set, tags, and maybeboard through the importer', () => {
    const rows = [
      cc({ name: 'Fire // Ice', tags: ['burn', 'draw'] }),
      cc({ name: 'Counterspell', board: 'maybe', notes: 'test, with comma' })
    ];
    const parsed = parseCubeCobraCsv(exportCubeCobraCsv(rows));
    expect(parsed).toEqual([
      { name: 'Fire // Ice', count: 1, set: 'lea', tags: ['burn', 'draw'], maybeboard: false },
      { name: 'Counterspell', count: 1, set: 'lea', tags: [], maybeboard: true }
    ]);
  });

  it('quotes fields containing commas', () => {
    const csv = exportCubeCobraCsv([cc({ name: 'Ach! Hans, Run!' })]);
    expect(csv).toContain('"Ach! Hans, Run!"');
  });
});
```

**Step 2: Implement** — `shared/src/export.ts`:

```ts
import type { CubeCard } from './card';
import { colorCategory } from './colors';

function countByName(rows: CubeCard[], board: 'main' | 'maybe'): [string, number][] {
  const map = new Map<string, number>();
  for (const row of rows) {
    if (row.board !== board) continue;
    map.set(row.card.name, (map.get(row.card.name) ?? 0) + 1);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function exportPlainText(rows: CubeCard[]): string {
  const line = ([name, count]: [string, number]) => (count > 1 ? `${count}x ${name}` : name);
  const lines = countByName(rows, 'main').map(line);
  const maybe = countByName(rows, 'maybe').map(line);
  if (maybe.length) lines.push('', '# Maybeboard', ...maybe);
  return lines.join('\n') + '\n';
}

const CSV_HEADER =
  'name,CMC,Type,Color,Set,Collector Number,Rarity,Color Category,status,Finish,maybeboard,image URL,image Back URL,tags,Notes,MTGO ID';

function csvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function exportCubeCobraCsv(rows: CubeCard[]): string {
  const lines = [CSV_HEADER];
  for (const row of rows) {
    lines.push(
      [
        csvField(row.card.name),
        String(row.card.manaValue),
        csvField(row.card.typeLine),
        row.card.colors.join(''),
        row.card.set,
        '',
        row.card.rarity,
        colorCategory(row.card.colors),
        'Owned',
        'Non-foil',
        String(row.board === 'maybe'),
        '',
        '',
        csvField(row.tags.map((t) => t.name).join(';')),
        csvField(row.notes),
        ''
      ].join(',')
    );
  }
  return lines.join('\n') + '\n';
}
```

**Step 3: Export** — add `export * from './export';` to `shared/src/index.ts`.

**Step 4: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: plain text and CubeCobra CSV export`

---

## Task 6: Server resolve + import endpoints

**Files:**
- Create: `server/src/routes/import.ts`, `server/src/routes/import.test.ts`
- Modify: `server/src/app.ts` (mount)

**Interfaces produced (used by Task 7):**
- `POST /api/cards/resolve` `{ names: string[] }` → `{ resolved: Record<inputName, CardData>, unresolved: string[] }`
- `POST /api/cubes/:cubeId/import` `{ entries: { scryfallId, count?, maybeboard?, tags?[] }[], tags?: string[] }` → 201 `{ added: number }` (transactional; logs changelog add + tag events; `tags` applies to every imported card)

**Step 1: Failing tests** — `server/src/routes/import.test.ts`:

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
  const fetchCard = vi.fn(async (name: string) =>
    name.toLowerCase().includes('bolt') ? boltRow : null
  );
  const app = createApp(createDb(':memory:'), { fetchCard, autocomplete: vi.fn() });
  return { app, fetchCard };
}

const json = (body: unknown) => ({
  method: 'POST' as const,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

describe('resolve', () => {
  it('splits resolved and unresolved names', async () => {
    const { app } = setup();
    const res = await app.request('/api/cards/resolve', json({ names: ['Lightning Bolt', 'Xyzzy'] }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.resolved['Lightning Bolt'].scryfallId).toBe('abc-123');
    expect(body.unresolved).toEqual(['Xyzzy']);
  });

  it('deduplicates names before fetching', async () => {
    const { app, fetchCard } = setup();
    await app.request('/api/cards/resolve', json({ names: ['Bolt', 'Bolt'] }));
    expect(fetchCard).toHaveBeenCalledTimes(1);
  });
});

describe('import', () => {
  async function prepared() {
    const { app } = setup();
    const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
    await app.request('/api/cards/resolve', json({ names: ['Lightning Bolt'] }));
    return { app, cubeId: cube.id as number };
  }

  it('imports entries with counts, boards, and tags', async () => {
    const { app, cubeId } = await prepared();
    const res = await app.request(
      `/api/cubes/${cubeId}/import`,
      json({
        entries: [
          { scryfallId: 'abc-123', count: 2 },
          { scryfallId: 'abc-123', maybeboard: true, tags: ['burn'] }
        ],
        tags: ['imported']
      })
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ added: 3 });

    const list = await (await app.request(`/api/cubes/${cubeId}/cards`)).json();
    expect(list).toHaveLength(3);
    const maybe = list.filter((r: { board: string }) => r.board === 'maybe');
    expect(maybe).toHaveLength(1);
    expect(maybe[0].tags.map((t: { name: string }) => t.name).sort()).toEqual(['burn', 'imported']);
    const main = list.filter((r: { board: string }) => r.board === 'main');
    expect(main[0].tags.map((t: { name: string }) => t.name)).toEqual(['imported']);

    const log = await (await app.request(`/api/cubes/${cubeId}/changelog`)).json();
    expect(log.filter((e: { event: { kind: string } }) => e.event.kind === 'add')).toHaveLength(3);
  });

  it('400s on unknown scryfallId', async () => {
    const { app, cubeId } = await prepared();
    const res = await app.request(
      `/api/cubes/${cubeId}/import`,
      json({ entries: [{ scryfallId: 'nope' }] })
    );
    expect(res.status).toBe(400);
  });

  it('404s on missing cube', async () => {
    const { app } = setup();
    const res = await app.request('/api/cubes/999/import', json({ entries: [{ scryfallId: 'x' }] }));
    expect(res.status).toBe(404);
  });
});
```

**Step 2: Implement** — `server/src/routes/import.ts`:

```ts
import { eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Board, CardData } from '@cube/shared';
import { resolveCard, toCardData } from '../cards';
import { logEvent } from '../changelog';
import type { Db } from '../db/index';
import { cardTags, cards, cubeCards, cubes } from '../db/schema';
import { fetchCardByName } from '../scryfall/client';
import { findOrCreateTag } from '../tags';

interface ImportEntryPayload {
  scryfallId: string;
  count?: number;
  maybeboard?: boolean;
  tags?: string[];
}

export function importRoutes(db: Db, fetcher: typeof fetchCardByName = fetchCardByName) {
  const app = new Hono();

  app.post('/cards/resolve', async (c) => {
    const body = await c.req.json<{ names?: string[] }>();
    if (!Array.isArray(body.names)) return c.json({ error: 'names is required' }, 400);
    const resolved: Record<string, CardData> = {};
    const unresolved: string[] = [];
    for (const name of [...new Set(body.names)]) {
      const row = await resolveCard(db, name, fetcher);
      if (row) resolved[name] = toCardData(row);
      else unresolved.push(name);
    }
    return c.json({ resolved, unresolved });
  });

  app.post('/cubes/:cubeId/import', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const body = await c.req.json<{ entries?: ImportEntryPayload[]; tags?: string[] }>();
    if (!Array.isArray(body.entries) || !body.entries.length)
      return c.json({ error: 'entries is required' }, 400);

    const ids = [...new Set(body.entries.map((entry) => entry.scryfallId))];
    const known = db.select().from(cards).where(inArray(cards.scryfallId, ids)).all();
    const nameById = new Map(known.map((row) => [row.scryfallId, row.name]));
    const missing = ids.filter((id) => !nameById.has(id));
    if (missing.length) return c.json({ error: `unknown cards: ${missing.join(', ')}` }, 400);

    const globalTags = (body.tags ?? []).map((t) => t.trim()).filter(Boolean);
    let added = 0;
    db.transaction(() => {
      for (const entry of body.entries!) {
        const board: Board = entry.maybeboard ? 'maybe' : 'main';
        const name = nameById.get(entry.scryfallId)!;
        const tagNames = [
          ...new Set([...(entry.tags ?? []), ...globalTags].map((t) => t.trim()).filter(Boolean))
        ];
        const count = Math.max(1, Math.floor(entry.count ?? 1));
        for (let i = 0; i < count; i++) {
          const row = db
            .insert(cubeCards)
            .values({ cubeId, scryfallId: entry.scryfallId, board })
            .returning()
            .get();
          logEvent(db, cubeId, { kind: 'add', scryfallId: entry.scryfallId, name, board });
          for (const tagName of tagNames) {
            const tag = findOrCreateTag(db, cubeId, tagName);
            db.insert(cardTags)
              .values({ cubeCardId: row.id, tagId: tag.id })
              .onConflictDoNothing()
              .run();
            logEvent(db, cubeId, {
              kind: 'tag',
              scryfallId: entry.scryfallId,
              name,
              tag: tag.name,
              action: 'add'
            });
          }
          added++;
        }
      }
    });
    return c.json({ added }, 201);
  });

  return app;
}
```

**Step 3: Mount** — in `server/src/app.ts`, after the changelog mount, before the 404 guard:

```ts
app.route('/api', importRoutes(db, deps.fetchCard));
```

(with `import { importRoutes } from './routes/import';`)

**Step 4: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: bulk resolve and import endpoints with changelog events`

Note: resolve is sequential through the existing rate-limited Scryfall client (~150ms/uncached card). Fine for a local tool; Scryfall's `/cards/collection` bulk endpoint is a later optimization if needed.

---

## Task 7: Client Import page

**Files:**
- Modify: `client/src/api.ts`, `client/src/App.tsx`
- Create: `client/src/pages/ImportPage.tsx`, `client/src/pages/ImportPage.test.tsx`

**Step 1: API additions** — in `client/src/api.ts`, extend the type import to `{ Board, CardData, ChangelogEntry, Cube, CubeCard, Tag }` and append:

```ts
export const resolveCards = (names: string[]) =>
  req<{ resolved: Record<string, CardData>; unresolved: string[] }>('/api/cards/resolve', {
    method: 'POST',
    body: JSON.stringify({ names })
  });
export const importCards = (
  cubeId: number,
  payload: {
    entries: { scryfallId: string; count: number; maybeboard: boolean; tags: string[] }[];
    tags: string[];
  }
) => req<{ added: number }>(`/api/cubes/${cubeId}/import`, { method: 'POST', body: JSON.stringify(payload) });
export const listChangelog = (cubeId: number) =>
  req<ChangelogEntry[]>(`/api/cubes/${cubeId}/changelog`);
export const createVersion = (cubeId: number, name: string) =>
  req<ChangelogEntry>(`/api/cubes/${cubeId}/versions`, {
    method: 'POST',
    body: JSON.stringify({ name })
  });
export const revertTo = (cubeId: number, eventId: number) =>
  req<{ added: number; cut: number }>(`/api/cubes/${cubeId}/revert`, {
    method: 'POST',
    body: JSON.stringify({ eventId })
  });
```

**Step 2: Failing test** — `client/src/pages/ImportPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportPage } from './ImportPage';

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
      <MemoryRouter initialEntries={['/cubes/1/import']}>
        <Routes>
          <Route path="/cubes/:id/import" element={<ImportPage />} />
          <Route path="/cubes/:id" element={<div>cube page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const bolt = {
  scryfallId: 'abc-123',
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
  priceUsd: null
};

afterEach(() => vi.unstubAllGlobals());

describe('ImportPage', () => {
  it('previews, flags unresolved, imports resolved entries', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ resolved: { 'Lightning Bolt': bolt }, unresolved: ['Xyzzy'] })
      )
      .mockResolvedValueOnce(jsonResponse({ added: 2 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await userEvent.type(screen.getByRole('textbox', { name: /card list/i }), '2x Lightning Bolt\nXyzzy');
    await userEvent.click(screen.getByRole('button', { name: /preview/i }));

    await waitFor(() => expect(screen.getByText(/not found/)).toBeInTheDocument());
    expect(screen.getByText(/1 not found: Xyzzy/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/tags for all/i), 'imported');
    await userEvent.click(screen.getByRole('button', { name: /import 1 entr/i }));

    await waitFor(() => expect(screen.getByText('cube page')).toBeInTheDocument());
    const importCall = fetchMock.mock.calls[1];
    expect(importCall[0]).toBe('/api/cubes/1/import');
    expect(JSON.parse(importCall[1].body)).toEqual({
      entries: [{ scryfallId: 'abc-123', count: 2, maybeboard: false, tags: [] }],
      tags: ['imported']
    });
  });
});
```

**Step 3: Implement** — `client/src/pages/ImportPage.tsx`:

```tsx
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { parseImport, type CardData } from '@cube/shared';
import { importCards, resolveCards } from '../api';

type Resolution = { resolved: Record<string, CardData>; unresolved: string[] };

export function ImportPage() {
  const cubeId = Number(useParams().id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [resolution, setResolution] = useState<Resolution | null>(null);

  const entries = useMemo(() => parseImport(text), [text]);

  const preview = useMutation({
    mutationFn: () => resolveCards(entries.map((entry) => entry.name)),
    onSuccess: setResolution
  });

  const resolvedEntries = resolution
    ? entries.filter((entry) => resolution.resolved[entry.name])
    : [];

  const doImport = useMutation({
    mutationFn: () =>
      importCards(cubeId, {
        entries: resolvedEntries.map((entry) => ({
          scryfallId: resolution!.resolved[entry.name].scryfallId,
          count: entry.count,
          maybeboard: entry.maybeboard,
          tags: entry.tags
        })),
        tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean)
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cube-cards', cubeId] });
      queryClient.invalidateQueries({ queryKey: ['tags', cubeId] });
      queryClient.invalidateQueries({ queryKey: ['changelog', cubeId] });
      navigate(`/cubes/${cubeId}`);
    }
  });

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Import cards</h1>
        <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setResolution(null);
        }}
        rows={10}
        aria-label="Card list"
        placeholder={'Paste a list:\n2x Lightning Bolt\nAncestral Recall (lea)\n…or CubeCobra CSV / MTGO .dek'}
        className="w-full rounded border p-2 font-mono text-sm"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => preview.mutate()}
          disabled={!entries.length || preview.isPending}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
        >
          {preview.isPending ? 'Resolving…' : `Preview (${entries.length})`}
        </button>
        <label className="flex items-center gap-1 text-sm">
          Tags for all:
          <input
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="theme, package"
            className="rounded border px-2 py-1 text-sm"
          />
        </label>
      </div>
      {preview.isError && <p className="mt-2 text-sm text-red-600">{preview.error.message}</p>}
      {resolution && (
        <div className="mt-4">
          {resolution.unresolved.length > 0 && (
            <p className="mb-2 text-sm text-red-600">
              {resolution.unresolved.length} not found: {resolution.unresolved.join(', ')} — fix
              the list and preview again.
            </p>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-1">Card</th>
                <th>Count</th>
                <th>Board</th>
                <th>Tags</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, i) => {
                const hit = resolution.resolved[entry.name];
                return (
                  <tr key={`${entry.name}-${i}`} className="border-b">
                    <td className="py-1">{hit?.name ?? entry.name}</td>
                    <td>{entry.count}</td>
                    <td>{entry.maybeboard ? 'maybe' : 'main'}</td>
                    <td>{entry.tags.join(', ')}</td>
                    <td>
                      {hit ? (
                        <span className="text-green-700">ok</span>
                      ) : (
                        <span className="text-red-600">not found</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button
            type="button"
            onClick={() => doImport.mutate()}
            disabled={!resolvedEntries.length || doImport.isPending}
            className="mt-3 rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
          >
            {doImport.isPending
              ? 'Importing…'
              : `Import ${resolvedEntries.length} entr${resolvedEntries.length === 1 ? 'y' : 'ies'}`}
          </button>
          {doImport.isError && (
            <p className="mt-1 text-sm text-red-600">{doImport.error.message}</p>
          )}
        </div>
      )}
    </div>
  );
}
```

**Step 4: Route** — in `client/src/App.tsx` add `import { ImportPage } from './pages/ImportPage';` and:

```tsx
<Route path="/cubes/:id/import" element={<ImportPage />} />
```

**Step 5: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: import page with resolve preview and apply-tags-to-all`

---

## Task 8: History page, export buttons, final verification

**Files:**
- Create: `client/src/pages/HistoryPage.tsx`, `client/src/pages/HistoryPage.test.tsx`
- Modify: `client/src/App.tsx`, `client/src/pages/CubePage.tsx`

**Step 1: Failing test** — `client/src/pages/HistoryPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HistoryPage } from './HistoryPage';

const entries = [
  {
    id: 1,
    cubeId: 1,
    createdAt: '2026-07-06 10:00:00',
    event: { kind: 'add', scryfallId: 'a', name: 'Lightning Bolt', board: 'main' }
  },
  { id: 2, cubeId: 1, createdAt: '2026-07-06 10:01:00', event: { kind: 'version', name: 'v1' } },
  {
    id: 3,
    cubeId: 1,
    createdAt: '2026-07-06 10:02:00',
    event: { kind: 'cut', scryfallId: 'a', name: 'Lightning Bolt', board: 'main' }
  }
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
      <MemoryRouter initialEntries={['/cubes/1/history']}>
        <Routes>
          <Route path="/cubes/:id/history" element={<HistoryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('HistoryPage', () => {
  it('renders the timeline and computes the diff from a version to now', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(entries)));
    renderPage();
    await waitFor(() => expect(screen.getByText('Added Lightning Bolt')).toBeInTheDocument());
    expect(screen.getByText('Version: v1')).toBeInTheDocument();
    expect(screen.getByText('Cut Lightning Bolt')).toBeInTheDocument();

    const fromSelect = screen.getByLabelText(/from/i);
    await userEvent.selectOptions(fromSelect, '2');
    expect(screen.getByText('Cut (1)')).toBeInTheDocument();
  });

  it('saves a named version', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(entries))
      .mockResolvedValue(jsonResponse(entries[1]));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    await waitFor(() => expect(screen.getByText('Version: v1')).toBeInTheDocument());

    await userEvent.type(screen.getByPlaceholderText(/version name/i), 'v2');
    await userEvent.click(screen.getByRole('button', { name: /save version/i }));
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(call?.[0]).toBe('/api/cubes/1/versions');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ name: 'v2' });
  });
});
```

**Step 2: Implement** — `client/src/pages/HistoryPage.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { diffChangelog, versionsIn, type ChangelogEntry, type DiffLine } from '@cube/shared';
import { createVersion, listChangelog, revertTo } from '../api';

function describe(entry: ChangelogEntry): string {
  const ev = entry.event;
  switch (ev.kind) {
    case 'add':
      return `Added ${ev.name}${ev.board === 'maybe' ? ' (maybe)' : ''}`;
    case 'cut':
      return `Cut ${ev.name}${ev.board === 'maybe' ? ' (maybe)' : ''}`;
    case 'move':
      return `Moved ${ev.name}: ${ev.from} → ${ev.to}`;
    case 'tag':
      return ev.action === 'add' ? `Tagged ${ev.name} "${ev.tag}"` : `Untagged ${ev.name} "${ev.tag}"`;
    case 'version':
      return `Version: ${ev.name}`;
  }
}

function DiffColumn({ title, lines, color }: { title: string; lines: DiffLine[]; color: string }) {
  return (
    <div>
      <h3 className={`font-semibold ${color}`}>
        {title} ({lines.length})
      </h3>
      <ul>
        {lines.map((line) => (
          <li key={`${line.scryfallId}-${line.board}`}>
            {line.count > 1 ? `${line.count}x ` : ''}
            {line.name}
            {line.board === 'maybe' ? ' (maybe)' : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HistoryPage() {
  const cubeId = Number(useParams().id);
  const queryClient = useQueryClient();
  const [versionName, setVersionName] = useState('');
  const [fromId, setFromId] = useState(0);
  const [toId, setToId] = useState<number | undefined>(undefined);

  const { data: entries } = useQuery({
    queryKey: ['changelog', cubeId],
    queryFn: () => listChangelog(cubeId)
  });
  const versions = useMemo(() => versionsIn(entries ?? []), [entries]);
  const diff = useMemo(() => diffChangelog(entries ?? [], fromId, toId), [entries, fromId, toId]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['changelog', cubeId] });
    queryClient.invalidateQueries({ queryKey: ['cube-cards', cubeId] });
  };
  const saveVersion = useMutation({
    mutationFn: (name: string) => createVersion(cubeId, name),
    onSuccess: invalidate
  });
  const revert = useMutation({
    mutationFn: (eventId: number) => revertTo(cubeId, eventId),
    onSuccess: invalidate
  });

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">History</h1>
        <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>

      <form
        className="mb-6 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = versionName.trim();
          if (name) {
            saveVersion.mutate(name);
            setVersionName('');
          }
        }}
      >
        <input
          value={versionName}
          onChange={(e) => setVersionName(e.target.value)}
          placeholder="Version name (e.g. v1)"
          className="rounded border px-2 py-1 text-sm"
        />
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-sm text-white">
          Save version
        </button>
      </form>

      <div className="mb-6">
        <h2 className="mb-2 text-sm font-semibold">Compare</h2>
        <div className="flex items-center gap-2 text-sm">
          <label className="flex items-center gap-1">
            From
            <select
              value={fromId}
              onChange={(e) => setFromId(Number(e.target.value))}
              className="rounded border px-1 py-0.5"
            >
              <option value={0}>Start</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1">
            To
            <select
              value={toId ?? ''}
              onChange={(e) => setToId(e.target.value === '' ? undefined : Number(e.target.value))}
              className="rounded border px-1 py-0.5"
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
              <option value="">Now</option>
            </select>
          </label>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-4 text-sm">
          <DiffColumn title="Added" lines={diff.added} color="text-green-700" />
          <DiffColumn title="Cut" lines={diff.cut} color="text-red-700" />
        </div>
      </div>

      <h2 className="mb-2 text-sm font-semibold">Timeline</h2>
      {(entries ?? []).length === 0 && (
        <p className="text-sm text-gray-600">No changes recorded yet.</p>
      )}
      <ul className="space-y-1 text-sm">
        {[...(entries ?? [])].reverse().map((entry) => {
          const ev = entry.event;
          return (
            <li
              key={entry.id}
              className={`flex items-center justify-between rounded px-2 py-1 ${
                ev.kind === 'version' ? 'bg-blue-50 font-semibold' : ''
              }`}
            >
              <span>{describe(entry)}</span>
              <span className="flex items-center gap-3">
                <span className="text-xs font-normal text-gray-500">{entry.createdAt}</span>
                {ev.kind === 'version' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Revert cube to "${ev.name}"?`)) revert.mutate(entry.id);
                    }}
                    className="text-xs text-blue-700 underline"
                  >
                    Revert to here
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
```

**Step 3: Route** — in `client/src/App.tsx` add `import { HistoryPage } from './pages/HistoryPage';` and:

```tsx
<Route path="/cubes/:id/history" element={<HistoryPage />} />
```

**Step 4: CubePage links + export buttons.** In `client/src/pages/CubePage.tsx`:

Extend the shared import with the exporters:

```ts
import {
  exportCubeCobraCsv,
  exportPlainText,
  groupCards,
  matchesFilter,
  parseFilter,
  sortCards,
  type GroupDimension,
  type SortKey,
  type ViewMode
} from '@cube/shared';
```

Add above the component:

```ts
function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
```

Replace the header link block (`<div className="flex items-baseline gap-4">…</div>`) with:

```tsx
        <div className="flex items-baseline gap-4">
          <span className="text-sm text-gray-600">
            {filterText.trim()
              ? `${filtered.length} / ${cards?.length ?? 0} cards`
              : `${cards?.length ?? 0} cards`}
          </span>
          <button
            type="button"
            onClick={() => download(`${cube?.name ?? 'cube'}.txt`, exportPlainText(cards ?? []), 'text/plain')}
            className="text-sm text-blue-700 underline"
          >
            Export .txt
          </button>
          <button
            type="button"
            onClick={() => download(`${cube?.name ?? 'cube'}.csv`, exportCubeCobraCsv(cards ?? []), 'text/csv')}
            className="text-sm text-blue-700 underline"
          >
            Export .csv
          </button>
          <Link to={`/cubes/${cubeId}/import`} className="text-sm text-blue-700 underline">
            Import
          </Link>
          <Link to={`/cubes/${cubeId}/history`} className="text-sm text-blue-700 underline">
            History
          </Link>
          <Link to="/" className="text-sm text-blue-700 underline">
            All cubes
          </Link>
        </div>
```

**Step 5: Full verification**
- `npm run test -w shared && npm run test -w server && npm run test -w client`
- `npm run typecheck -w shared && npm run typecheck -w server`
- `npm run build -w client`
- API-level E2E against a live server (temp `DB_PATH`): resolve two names (one bogus) → import with counts/tags → GET cards shows rows+tags → GET changelog shows add+tag events → POST version → DELETE a card → POST revert → card restored, changelog appended.

**Commit:** `feat: history page with versions, diff, revert; cube export buttons`

---

## Exit criteria

- [ ] Paste plain text (`2x Name`, `Name (set)`, comments), CubeCobra CSV (quoted fields, `tags`/`maybeboard` columns), or MTGO .dek XML → parsed, previewed with unresolved names flagged, imported with per-entry tags + apply-tags-to-all
- [ ] Export .txt (counts collapsed, maybeboard sectioned) and CubeCobra-compatible .csv that round-trips tags through the importer
- [ ] Every add/cut/board-move/tag-change is recorded as an append-only changelog event; nothing hard-deleted
- [ ] Named versions; timeline UI; side-by-side added/cut diff between any two versions (or Start/Now)
- [ ] One-click revert to a version restores card composition by writing new events (history never rewritten)
- [ ] All workspace tests green; client build passes
