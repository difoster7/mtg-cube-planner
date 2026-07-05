# MTG Cube Planner — Phase 1: Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A running local web app: create cubes, add cards via Scryfall-powered quick-add, view them in a table, remove them — with the monorepo, database, and Scryfall plumbing every later phase builds on.

**Architecture:** npm-workspaces monorepo (`shared`, `server`, `client`). Hono server with SQLite (Drizzle + better-sqlite3) proxies and caches Scryfall. React/Vite SPA talks to it via `/api`. Shared package holds types and pure logic imported as TypeScript source by both sides.

**Tech Stack:** TypeScript (strict, ESM), Hono + @hono/node-server, better-sqlite3 + drizzle-orm, tsx, Vite + React 19, Tailwind v4, TanStack Query, React Router, Vitest (+ Testing Library/jsdom on client).

**Spec:** `docs/superpowers/specs/2026-07-05-mtg-cube-planner-design.md` (this plan implements spec Phasing item 1).

## Global Constraints

- Node >= 20 required (uses global `fetch`/`Response`).
- All packages are `"type": "module"`, TypeScript `strict: true`.
- Server listens on port 3000; Vite dev server on 5173 proxying `/api` → 3000.
- Scryfall requests only from the server, with `User-Agent: mtg-cube-planner/0.1` header and >= 100ms spacing between requests (their rate-limit guideline).
- SQLite file lives at `server/data/cube.db` (`data/` is gitignored); tests use `:memory:`.
- All work on branch `feat/phase-1-foundation`; one commit per task minimum.
- Workspace commands run from repo root with `-w` (e.g. `npm test -w server`); vitest/drizzle paths in tasks are relative to the workspace directory.
- Shared package is imported as raw TS source (`@cube/shared` → `shared/src/index.ts`); there is no build step for `shared` or `server` (server runs via tsx).

---

### Task 1: Monorepo scaffold + shared package

**Files:**
- Create: `package.json` (root), `tsconfig.base.json`
- Create: `shared/package.json`, `shared/tsconfig.json`
- Create: `shared/src/index.ts`, `shared/src/card.ts`, `shared/src/colors.ts`
- Test: `shared/src/colors.test.ts`

**Interfaces:**
- Consumes: nothing (first task).
- Produces: `@cube/shared` exporting `CardData`, `Cube`, `CubeCard`, `Board`, `ColorCategory`, `colorCategory(colors: string[]): ColorCategory`. All later tasks import these.

- [ ] **Step 1: Create branch**

```bash
git checkout -b feat/phase-1-foundation
```

(If the branch already exists with the plan document committed, just check it out.)

- [ ] **Step 2: Write root scaffolding files**

`package.json` (root):

```json
{
  "name": "mtg-cube-planner",
  "private": true,
  "type": "module",
  "workspaces": ["shared", "server", "client"],
  "scripts": {
    "dev": "concurrently -n server,client -c blue,green \"npm run dev -w server\" \"npm run dev -w client\"",
    "build": "npm run build -w client",
    "start": "npm run start -w server",
    "test": "npm run test -w shared --if-present && npm run test -w server --if-present && npm run test -w client --if-present"
  },
  "devDependencies": {
    "concurrently": "^9.0.0",
    "typescript": "^5.5.0"
  }
}
```

`tsconfig.base.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "noEmit": true
  }
}
```

- [ ] **Step 3: Write shared package config**

`shared/package.json`:

```json
{
  "name": "@cube/shared",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "types": "src/index.ts",
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "typescript": "^5.5.0",
    "vitest": "^3.0.0"
  }
}
```

`shared/tsconfig.json`:

```json
{
  "extends": "../tsconfig.base.json",
  "include": ["src"]
}
```

- [ ] **Step 4: Install dependencies**

Run from repo root: `npm install`
Expected: succeeds, creates root `package-lock.json` and `node_modules`.

- [ ] **Step 5: Write shared types**

`shared/src/card.ts`:

```ts
export interface CardData {
  scryfallId: string;
  name: string;
  manaCost: string;
  manaValue: number;
  colors: string[];
  colorIdentity: string[];
  typeLine: string;
  oracleText: string;
  rarity: string;
  set: string;
  imageSmall: string;
  imageNormal: string;
  priceUsd: string | null;
}

export type Board = 'main' | 'maybe';

export interface Cube {
  id: number;
  name: string;
  description: string;
  createdAt: string;
}

export interface CubeCard {
  id: number;
  cubeId: number;
  board: Board;
  notes: string;
  addedAt: string;
  card: CardData;
}
```

- [ ] **Step 6: Write the failing test**

`shared/src/colors.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { colorCategory } from './colors';

describe('colorCategory', () => {
  it('returns the color for mono-colored cards', () => {
    expect(colorCategory(['W'])).toBe('W');
    expect(colorCategory(['G'])).toBe('G');
  });

  it('returns multi for multicolored cards', () => {
    expect(colorCategory(['U', 'B'])).toBe('multi');
  });

  it('returns colorless for empty colors', () => {
    expect(colorCategory([])).toBe('colorless');
  });
});
```

- [ ] **Step 7: Run test to verify it fails**

Run: `npm test -w shared`
Expected: FAIL — cannot resolve `./colors`.

- [ ] **Step 8: Write minimal implementation**

`shared/src/colors.ts`:

```ts
export type ColorCategory = 'W' | 'U' | 'B' | 'R' | 'G' | 'multi' | 'colorless';

export function colorCategory(colors: string[]): ColorCategory {
  if (colors.length === 0) return 'colorless';
  if (colors.length > 1) return 'multi';
  return colors[0] as ColorCategory;
}
```

`shared/src/index.ts`:

```ts
export * from './card';
export * from './colors';
```

- [ ] **Step 9: Run tests to verify they pass**

Run: `npm test -w shared`
Expected: 3 tests PASS.

- [ ] **Step 10: Commit**

```bash
git add package.json package-lock.json tsconfig.base.json shared/
git commit -m "feat: monorepo scaffold with shared types package"
```

---

### Task 2: Server scaffold with health endpoint

**Files:**
- Create: `server/package.json`, `server/tsconfig.json`
- Create: `server/src/app.ts`, `server/src/index.ts`
- Test: `server/src/app.test.ts`

**Interfaces:**
- Consumes: nothing yet.
- Produces: `createApp(): Hono` in `server/src/app.ts` (signature becomes `createApp(db: Db, deps?)` in Tasks 6–7); `server/src/index.ts` entrypoint serving on port 3000.

- [ ] **Step 1: Write server package config**

`server/package.json`:

```json
{
  "name": "@cube/server",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "start": "tsx src/index.ts",
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@cube/shared": "*",
    "@hono/node-server": "^1.13.0",
    "better-sqlite3": "^11.5.0",
    "drizzle-orm": "^0.44.0",
    "hono": "^4.6.0"
  },
  "devDependencies": {
    "@types/better-sqlite3": "^7.6.0",
    "@types/node": "^22.0.0",
    "drizzle-kit": "^0.31.0",
    "tsx": "^4.19.0",
    "typescript": "^5.5.0",
    "vitest": "^3.0.0"
  }
}
```

`server/tsconfig.json`:

```json
{
  "extends": "../tsconfig.base.json",
  "compilerOptions": {
    "types": ["node"]
  },
  "include": ["src", "drizzle.config.ts"]
}
```

Run from repo root: `npm install`
Expected: succeeds (better-sqlite3 downloads a prebuilt binary).

- [ ] **Step 2: Write the failing test**

`server/src/app.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createApp } from './app';

describe('app', () => {
  it('responds to health check', async () => {
    const res = await createApp().request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -w server`
Expected: FAIL — cannot resolve `./app`.

- [ ] **Step 4: Write minimal implementation**

`server/src/app.ts`:

```ts
import { Hono } from 'hono';

export function createApp() {
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));
  return app;
}
```

`server/src/index.ts`:

```ts
import { serve } from '@hono/node-server';
import { createApp } from './app';

const app = createApp();

serve({ fetch: app.fetch, port: 3000 }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`);
});
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -w server`
Expected: PASS.

- [ ] **Step 6: Verify the server actually runs**

Run: `npm run dev -w server` (then Ctrl-C after checking)
Expected: prints `server listening on http://localhost:3000`; `curl http://localhost:3000/api/health` returns `{"ok":true}`.

- [ ] **Step 7: Commit**

```bash
git add server/ package-lock.json
git commit -m "feat: hono server scaffold with health endpoint"
```

---

### Task 3: Database schema, migrations, and connection

**Files:**
- Create: `server/drizzle.config.ts`
- Create: `server/src/db/schema.ts`, `server/src/db/index.ts`
- Create: `server/drizzle/` (generated migrations — committed)
- Test: `server/src/db/db.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `createDb(dbPath?: string): Db` and `type Db` from `server/src/db/index.ts`; Drizzle tables `cards`, `cubes`, `cubeCards` from `server/src/db/schema.ts`. Card JSON-array columns (`colors`, `colorIdentity`) are stored as JSON strings.

- [ ] **Step 1: Write the schema**

`server/src/db/schema.ts`:

```ts
import { sql } from 'drizzle-orm';
import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const cards = sqliteTable('cards', {
  scryfallId: text('scryfall_id').primaryKey(),
  name: text('name').notNull(),
  manaCost: text('mana_cost').notNull().default(''),
  manaValue: real('mana_value').notNull().default(0),
  colors: text('colors').notNull().default('[]'),
  colorIdentity: text('color_identity').notNull().default('[]'),
  typeLine: text('type_line').notNull().default(''),
  oracleText: text('oracle_text').notNull().default(''),
  rarity: text('rarity').notNull().default(''),
  set: text('set_code').notNull().default(''),
  imageSmall: text('image_small').notNull().default(''),
  imageNormal: text('image_normal').notNull().default(''),
  priceUsd: text('price_usd'),
  json: text('json').notNull()
});

export const cubes = sqliteTable('cubes', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  createdAt: text('created_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});

export const cubeCards = sqliteTable('cube_cards', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  cubeId: integer('cube_id')
    .notNull()
    .references(() => cubes.id, { onDelete: 'cascade' }),
  scryfallId: text('scryfall_id')
    .notNull()
    .references(() => cards.scryfallId),
  board: text('board').notNull().default('main'),
  notes: text('notes').notNull().default(''),
  addedAt: text('added_at')
    .notNull()
    .default(sql`(datetime('now'))`)
});
```

- [ ] **Step 2: Write drizzle config and generate the migration**

`server/drizzle.config.ts`:

```ts
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './drizzle'
});
```

Run in `server/`: `npx drizzle-kit generate`
Expected: creates `server/drizzle/0000_*.sql` plus `server/drizzle/meta/`. Inspect the SQL — it should contain `CREATE TABLE` for `cards`, `cubes`, `cube_cards`.

- [ ] **Step 3: Write the failing test**

`server/src/db/db.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createDb } from './index';
import { cubeCards, cubes } from './schema';

describe('createDb', () => {
  it('creates a working in-memory database', () => {
    const db = createDb(':memory:');
    const row = db.insert(cubes).values({ name: 'Test Cube' }).returning().get();
    expect(row.id).toBe(1);
    expect(row.name).toBe('Test Cube');
    expect(row.createdAt).toBeTruthy();
  });

  it('enforces foreign keys on cube_cards', () => {
    const db = createDb(':memory:');
    expect(() =>
      db.insert(cubeCards).values({ cubeId: 999, scryfallId: 'nope' }).run()
    ).toThrow();
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npm test -w server`
Expected: FAIL — cannot resolve `./index`.

- [ ] **Step 5: Write the connection module**

`server/src/db/index.ts`:

```ts
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema';

export type Db = BetterSQLite3Database<typeof schema>;

export function createDb(dbPath = process.env.DB_PATH ?? 'data/cube.db'): Db {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: 'drizzle' });
  return db;
}
```

(`migrationsFolder: 'drizzle'` is relative to the `server/` working directory, which is where both `npm run dev -w server` and vitest execute.)

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test -w server`
Expected: all PASS (app + db tests).

- [ ] **Step 7: Commit**

```bash
git add server/src/db/ server/drizzle.config.ts server/drizzle/
git commit -m "feat: sqlite schema, migrations, and connection module"
```

---

### Task 4: Scryfall card mapping (pure)

**Files:**
- Create: `server/src/scryfall/map.ts`
- Test: `server/src/scryfall/map.test.ts`

**Interfaces:**
- Consumes: `CardData` from `@cube/shared`.
- Produces: `mapScryfallCard(sf: ScryfallCardJson): CardRow` where `CardRow` matches the `cards` table insert shape (CardData fields with `colors`/`colorIdentity` as JSON strings, plus `json`). Tasks 5 and 7 rely on this exact shape.

- [ ] **Step 1: Write the failing test**

`server/src/scryfall/map.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { mapScryfallCard } from './map';

const bolt = {
  id: 'abc-123',
  name: 'Lightning Bolt',
  mana_cost: '{R}',
  cmc: 1,
  colors: ['R'],
  color_identity: ['R'],
  type_line: 'Instant',
  oracle_text: 'Lightning Bolt deals 3 damage to any target.',
  rarity: 'common',
  set: 'lea',
  image_uris: { small: 'https://img/small.jpg', normal: 'https://img/normal.jpg' },
  prices: { usd: '1.50' }
};

const mdfc = {
  id: 'def-456',
  name: 'Valakut Awakening // Valakut Stoneforge',
  cmc: 3,
  color_identity: ['R'],
  rarity: 'rare',
  set: 'znr',
  prices: { usd: null },
  card_faces: [
    {
      name: 'Valakut Awakening',
      mana_cost: '{2}{R}',
      colors: ['R'],
      type_line: 'Instant',
      oracle_text: 'Put any number of cards from your hand on the bottom of your library...',
      image_uris: { small: 'https://img/va-small.jpg', normal: 'https://img/va-normal.jpg' }
    },
    {
      name: 'Valakut Stoneforge',
      mana_cost: '',
      colors: [],
      type_line: 'Land',
      oracle_text: '{T}: Add {R}.',
      image_uris: { small: 'https://img/vs-small.jpg', normal: 'https://img/vs-normal.jpg' }
    }
  ]
};

describe('mapScryfallCard', () => {
  it('maps a normal single-faced card', () => {
    const row = mapScryfallCard(bolt);
    expect(row).toMatchObject({
      scryfallId: 'abc-123',
      name: 'Lightning Bolt',
      manaCost: '{R}',
      manaValue: 1,
      colors: '["R"]',
      colorIdentity: '["R"]',
      typeLine: 'Instant',
      rarity: 'common',
      set: 'lea',
      imageSmall: 'https://img/small.jpg',
      imageNormal: 'https://img/normal.jpg',
      priceUsd: '1.50'
    });
    expect(JSON.parse(row.json).id).toBe('abc-123');
  });

  it('falls back to the front face for double-faced cards', () => {
    const row = mapScryfallCard(mdfc);
    expect(row.manaCost).toBe('{2}{R}');
    expect(row.colors).toBe('["R"]');
    expect(row.imageNormal).toBe('https://img/va-normal.jpg');
    expect(row.oracleText).toContain('bottom of your library');
    expect(row.oracleText).toContain('Add {R}');
    expect(row.priceUsd).toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server`
Expected: FAIL — cannot resolve `./map`.

- [ ] **Step 3: Write the implementation**

`server/src/scryfall/map.ts`:

```ts
// Minimal typing of the Scryfall card JSON we consume.
export interface ScryfallCardJson {
  id: string;
  name: string;
  cmc?: number;
  mana_cost?: string;
  colors?: string[];
  color_identity?: string[];
  type_line?: string;
  oracle_text?: string;
  rarity?: string;
  set?: string;
  image_uris?: { small?: string; normal?: string };
  prices?: { usd?: string | null };
  card_faces?: Array<{
    mana_cost?: string;
    colors?: string[];
    type_line?: string;
    oracle_text?: string;
    image_uris?: { small?: string; normal?: string };
  }>;
}

export interface CardRow {
  scryfallId: string;
  name: string;
  manaCost: string;
  manaValue: number;
  colors: string;
  colorIdentity: string;
  typeLine: string;
  oracleText: string;
  rarity: string;
  set: string;
  imageSmall: string;
  imageNormal: string;
  priceUsd: string | null;
  json: string;
}

export function mapScryfallCard(sf: ScryfallCardJson): CardRow {
  const face = sf.card_faces?.[0];
  const images = sf.image_uris ?? face?.image_uris ?? {};
  const oracle =
    sf.oracle_text ??
    sf.card_faces?.map((f) => f.oracle_text ?? '').join('\n//\n') ??
    '';
  return {
    scryfallId: sf.id,
    name: sf.name,
    manaCost: sf.mana_cost ?? face?.mana_cost ?? '',
    manaValue: sf.cmc ?? 0,
    colors: JSON.stringify(sf.colors ?? face?.colors ?? []),
    colorIdentity: JSON.stringify(sf.color_identity ?? []),
    typeLine: sf.type_line ?? face?.type_line ?? '',
    oracleText: oracle,
    rarity: sf.rarity ?? '',
    set: sf.set ?? '',
    imageSmall: images.small ?? '',
    imageNormal: images.normal ?? '',
    priceUsd: sf.prices?.usd ?? null,
    json: JSON.stringify(sf)
  };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/scryfall/
git commit -m "feat: scryfall card json mapping"
```

---

### Task 5: Scryfall HTTP client

**Files:**
- Create: `server/src/scryfall/client.ts`
- Test: `server/src/scryfall/client.test.ts`

**Interfaces:**
- Consumes: `mapScryfallCard`, `CardRow` from Task 4.
- Produces: `autocompleteNames(q: string): Promise<string[]>` and `fetchCardByName(name: string): Promise<CardRow | null>` (null on 404 / no match). Task 7 injects `fetchCardByName` as a dependency.

- [ ] **Step 1: Write the failing test**

`server/src/scryfall/client.test.ts`:

```ts
import { afterEach, describe, expect, it, vi } from 'vitest';
import { autocompleteNames, fetchCardByName } from './client';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('autocompleteNames', () => {
  it('returns name suggestions', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ data: ['Lightning Bolt', 'Lightning Helix'] })
    );
    vi.stubGlobal('fetch', fetchMock);

    const names = await autocompleteNames('lightning');
    expect(names).toEqual(['Lightning Bolt', 'Lightning Helix']);
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain('/cards/autocomplete?q=lightning');
  });
});

describe('fetchCardByName', () => {
  it('returns a mapped card row', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          id: 'abc-123',
          name: 'Lightning Bolt',
          mana_cost: '{R}',
          cmc: 1,
          colors: ['R'],
          color_identity: ['R'],
          type_line: 'Instant',
          oracle_text: 'Deals 3 damage.',
          rarity: 'common',
          set: 'lea',
          image_uris: { small: 's', normal: 'n' },
          prices: { usd: '1.50' }
        })
      )
    );

    const card = await fetchCardByName('lightning bolt');
    expect(card?.name).toBe('Lightning Bolt');
    expect(card?.colors).toBe('["R"]');
  });

  it('returns null on 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 404)));
    expect(await fetchCardByName('xyzzy no such card')).toBeNull();
  });

  it('throws on server errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 500)));
    await expect(fetchCardByName('bolt')).rejects.toThrow('500');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server`
Expected: FAIL — cannot resolve `./client`.

- [ ] **Step 3: Write the implementation**

`server/src/scryfall/client.ts`:

```ts
import { mapScryfallCard, type CardRow } from './map';

const BASE = 'https://api.scryfall.com';
const HEADERS = { 'User-Agent': 'mtg-cube-planner/0.1', Accept: 'application/json' };
const MIN_INTERVAL_MS = 100;

let nextAllowed = 0;

async function throttledFetch(url: string): Promise<Response> {
  const now = Date.now();
  const wait = Math.max(0, nextAllowed - now);
  nextAllowed = Math.max(now, nextAllowed) + MIN_INTERVAL_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return fetch(url, { headers: HEADERS });
}

export async function autocompleteNames(q: string): Promise<string[]> {
  const res = await throttledFetch(`${BASE}/cards/autocomplete?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`Scryfall autocomplete failed: ${res.status}`);
  const body = (await res.json()) as { data: string[] };
  return body.data;
}

export async function fetchCardByName(name: string): Promise<CardRow | null> {
  const res = await throttledFetch(`${BASE}/cards/named?fuzzy=${encodeURIComponent(name)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Scryfall card lookup failed: ${res.status}`);
  return mapScryfallCard(await res.json());
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/scryfall/
git commit -m "feat: throttled scryfall http client"
```

---

### Task 6: Cube CRUD routes

**Files:**
- Create: `server/src/routes/cubes.ts`
- Modify: `server/src/app.ts` (add `db` parameter, mount routes)
- Modify: `server/src/index.ts` (create db, pass to app)
- Modify: `server/src/app.test.ts` (update `createApp` call)
- Test: `server/src/routes/cubes.test.ts`

**Interfaces:**
- Consumes: `createDb`, `Db`, `cubes` table from Task 3.
- Produces: `createApp(db: Db)`; REST endpoints `GET/POST /api/cubes`, `GET/DELETE /api/cubes/:id` returning `Cube` JSON (`{ id, name, description, createdAt }`). Client (Task 8) consumes these.

- [ ] **Step 1: Write the failing test**

`server/src/routes/cubes.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';

function testApp() {
  return createApp(createDb(':memory:'));
}

function post(app: ReturnType<typeof testApp>, path: string, body: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
}

describe('cube CRUD', () => {
  it('creates and lists cubes', async () => {
    const app = testApp();
    const created = await post(app, '/api/cubes', { name: 'Vintage Cube' });
    expect(created.status).toBe(201);
    const cube = await created.json();
    expect(cube.name).toBe('Vintage Cube');

    const list = await app.request('/api/cubes');
    expect(await list.json()).toHaveLength(1);
  });

  it('rejects cubes without a name', async () => {
    const res = await post(testApp(), '/api/cubes', {});
    expect(res.status).toBe(400);
  });

  it('gets a cube by id and 404s on missing', async () => {
    const app = testApp();
    const { id } = await (await post(app, '/api/cubes', { name: 'X' })).json();
    expect((await app.request(`/api/cubes/${id}`)).status).toBe(200);
    expect((await app.request('/api/cubes/999')).status).toBe(404);
  });

  it('deletes a cube', async () => {
    const app = testApp();
    const { id } = await (await post(app, '/api/cubes', { name: 'X' })).json();
    expect((await app.request(`/api/cubes/${id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await app.request(`/api/cubes/${id}`)).status).toBe(404);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server`
Expected: FAIL — `createApp` takes no argument yet / routes missing (404s).

- [ ] **Step 3: Write the routes and wire them up**

`server/src/routes/cubes.ts`:

```ts
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';

export function cubesRoutes(db: Db) {
  const app = new Hono();

  app.get('/', (c) => c.json(db.select().from(cubes).all()));

  app.post('/', async (c) => {
    const body = await c.req.json<{ name?: string; description?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);
    const row = db
      .insert(cubes)
      .values({ name: body.name.trim(), description: body.description ?? '' })
      .returning()
      .get();
    return c.json(row, 201);
  });

  app.get('/:id', (c) => {
    const row = db
      .select()
      .from(cubes)
      .where(eq(cubes.id, Number(c.req.param('id'))))
      .get();
    return row ? c.json(row) : c.json({ error: 'cube not found' }, 404);
  });

  app.delete('/:id', (c) => {
    const result = db
      .delete(cubes)
      .where(eq(cubes.id, Number(c.req.param('id'))))
      .run();
    return result.changes > 0 ? c.body(null, 204) : c.json({ error: 'cube not found' }, 404);
  });

  return app;
}
```

`server/src/app.ts` (full new content):

```ts
import { Hono } from 'hono';
import type { Db } from './db/index';
import { cubesRoutes } from './routes/cubes';

export function createApp(db: Db) {
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/cubes', cubesRoutes(db));
  return app;
}
```

`server/src/index.ts` (full new content):

```ts
import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createDb } from './db/index';

const app = createApp(createDb());

serve({ fetch: app.fetch, port: 3000 }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`);
});
```

Update `server/src/app.test.ts` health test to construct with a db:

```ts
import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import { createDb } from './db/index';

describe('app', () => {
  it('responds to health check', async () => {
    const res = await createApp(createDb(':memory:')).request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -w server`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/
git commit -m "feat: cube CRUD api routes"
```

---

### Task 7: Cube card routes + autocomplete proxy

**Files:**
- Create: `server/src/cards.ts` (resolution service), `server/src/routes/cubeCards.ts`, `server/src/routes/scryfall.ts`
- Modify: `server/src/app.ts` (mount new routes, add injectable deps)
- Test: `server/src/routes/cubeCards.test.ts`

**Interfaces:**
- Consumes: `Db`, tables (Task 3); `CardRow`, `fetchCardByName`, `autocompleteNames` (Tasks 4–5); `CubeCard`, `CardData` from `@cube/shared`.
- Produces:
  - `createApp(db: Db, deps?: { fetchCard?: typeof fetchCardByName; autocomplete?: typeof autocompleteNames })` — final Phase-1 signature.
  - `GET /api/cubes/:cubeId/cards` → `CubeCard[]`
  - `POST /api/cubes/:cubeId/cards` body `{ name: string }` → `CubeCard` (201) — resolves via cache-then-Scryfall
  - `DELETE /api/cubes/:cubeId/cards/:cardRowId` → 204
  - `GET /api/scryfall/autocomplete?q=...` → `string[]`
  - `resolveCard(db, name, fetcher): Promise<CardRow-select | null>` in `server/src/cards.ts`, plus `toCardData(row): CardData` (parses JSON columns).

- [ ] **Step 1: Write the failing test**

`server/src/routes/cubeCards.test.ts`:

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

function setup(fetchCard = vi.fn().mockResolvedValue(boltRow)) {
  const app = createApp(createDb(':memory:'), {
    fetchCard,
    autocomplete: vi.fn().mockResolvedValue(['Lightning Bolt'])
  });
  return { app, fetchCard };
}

async function createCube(app: ReturnType<typeof setup>['app']) {
  const res = await app.request('/api/cubes', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test' })
  });
  return (await res.json()).id as number;
}

function addCard(app: ReturnType<typeof setup>['app'], cubeId: number, name: string) {
  return app.request(`/api/cubes/${cubeId}/cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name })
  });
}

describe('cube cards', () => {
  it('adds a card by name and lists it', async () => {
    const { app } = setup();
    const cubeId = await createCube(app);

    const added = await addCard(app, cubeId, 'lightning bolt');
    expect(added.status).toBe(201);
    const cubeCard = await added.json();
    expect(cubeCard.card.name).toBe('Lightning Bolt');
    expect(cubeCard.card.colors).toEqual(['R']);
    expect(cubeCard.board).toBe('main');

    const list = await app.request(`/api/cubes/${cubeId}/cards`);
    expect(await list.json()).toHaveLength(1);
  });

  it('uses the cache on second add (no second fetch)', async () => {
    const { app, fetchCard } = setup();
    const cubeId = await createCube(app);
    await addCard(app, cubeId, 'Lightning Bolt');
    await addCard(app, cubeId, 'Lightning Bolt');
    expect(fetchCard).toHaveBeenCalledTimes(1);
  });

  it('404s when the card cannot be resolved', async () => {
    const { app } = setup(vi.fn().mockResolvedValue(null));
    const cubeId = await createCube(app);
    expect((await addCard(app, cubeId, 'xyzzy')).status).toBe(404);
  });

  it('404s when the cube does not exist', async () => {
    const { app } = setup();
    expect((await addCard(app, 999, 'Lightning Bolt')).status).toBe(404);
  });

  it('removes a card', async () => {
    const { app } = setup();
    const cubeId = await createCube(app);
    const { id } = await (await addCard(app, cubeId, 'Lightning Bolt')).json();
    const del = await app.request(`/api/cubes/${cubeId}/cards/${id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    expect(await (await app.request(`/api/cubes/${cubeId}/cards`)).json()).toHaveLength(0);
  });

  it('proxies autocomplete', async () => {
    const { app } = setup();
    const res = await app.request('/api/scryfall/autocomplete?q=light');
    expect(await res.json()).toEqual(['Lightning Bolt']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -w server`
Expected: FAIL — `createApp` deps parameter and routes don't exist.

- [ ] **Step 3: Write the card resolution service**

`server/src/cards.ts`:

```ts
import { eq, sql } from 'drizzle-orm';
import type { CardData } from '@cube/shared';
import type { Db } from './db/index';
import { cards } from './db/schema';
import { fetchCardByName } from './scryfall/client';

type CardSelect = typeof cards.$inferSelect;

export async function resolveCard(
  db: Db,
  name: string,
  fetcher: typeof fetchCardByName = fetchCardByName
): Promise<CardSelect | null> {
  const cached = db
    .select()
    .from(cards)
    .where(sql`lower(${cards.name}) = lower(${name})`)
    .get();
  if (cached) return cached;

  const fetched = await fetcher(name);
  if (!fetched) return null;

  db.insert(cards)
    .values(fetched)
    .onConflictDoUpdate({ target: cards.scryfallId, set: fetched })
    .run();
  return db.select().from(cards).where(eq(cards.scryfallId, fetched.scryfallId)).get() ?? null;
}

export function toCardData(row: CardSelect): CardData {
  return {
    scryfallId: row.scryfallId,
    name: row.name,
    manaCost: row.manaCost,
    manaValue: row.manaValue,
    colors: JSON.parse(row.colors),
    colorIdentity: JSON.parse(row.colorIdentity),
    typeLine: row.typeLine,
    oracleText: row.oracleText,
    rarity: row.rarity,
    set: row.set,
    imageSmall: row.imageSmall,
    imageNormal: row.imageNormal,
    priceUsd: row.priceUsd
  };
}
```

- [ ] **Step 4: Write the routes**

`server/src/routes/cubeCards.ts`:

```ts
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Board, CubeCard } from '@cube/shared';
import { resolveCard, toCardData } from '../cards';
import type { Db } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { fetchCardByName } from '../scryfall/client';

type JoinRow = { cube_cards: typeof cubeCards.$inferSelect; cards: typeof cards.$inferSelect };

function toCubeCard(row: JoinRow): CubeCard {
  return {
    id: row.cube_cards.id,
    cubeId: row.cube_cards.cubeId,
    board: row.cube_cards.board as Board,
    notes: row.cube_cards.notes,
    addedAt: row.cube_cards.addedAt,
    card: toCardData(row.cards)
  };
}

export function cubeCardsRoutes(db: Db, fetcher: typeof fetchCardByName = fetchCardByName) {
  const app = new Hono();

  app.get('/:cubeId/cards', (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const rows = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.cubeId, cubeId))
      .all();
    return c.json(rows.map(toCubeCard));
  });

  app.post('/:cubeId/cards', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);

    const body = await c.req.json<{ name?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);

    const card = await resolveCard(db, body.name.trim(), fetcher);
    if (!card) return c.json({ error: `no card found for "${body.name}"` }, 404);

    const row = db
      .insert(cubeCards)
      .values({ cubeId, scryfallId: card.scryfallId })
      .returning()
      .get();
    return c.json(toCubeCard({ cube_cards: row, cards: card }), 201);
  });

  app.delete('/:cubeId/cards/:cardRowId', (c) => {
    const result = db
      .delete(cubeCards)
      .where(eq(cubeCards.id, Number(c.req.param('cardRowId'))))
      .run();
    return result.changes > 0 ? c.body(null, 204) : c.json({ error: 'card not found' }, 404);
  });

  return app;
}
```

`server/src/routes/scryfall.ts`:

```ts
import { Hono } from 'hono';
import { autocompleteNames } from '../scryfall/client';

export function scryfallRoutes(autocomplete: typeof autocompleteNames = autocompleteNames) {
  const app = new Hono();

  app.get('/autocomplete', async (c) => {
    const q = c.req.query('q') ?? '';
    if (q.trim().length < 2) return c.json([]);
    return c.json(await autocomplete(q.trim()));
  });

  return app;
}
```

`server/src/app.ts` (full new content):

```ts
import { Hono } from 'hono';
import type { Db } from './db/index';
import { cubeCardsRoutes } from './routes/cubeCards';
import { cubesRoutes } from './routes/cubes';
import { scryfallRoutes } from './routes/scryfall';
import { autocompleteNames, fetchCardByName } from './scryfall/client';

export interface AppDeps {
  fetchCard?: typeof fetchCardByName;
  autocomplete?: typeof autocompleteNames;
}

export function createApp(db: Db, deps: AppDeps = {}) {
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/cubes', cubesRoutes(db));
  app.route('/api/cubes', cubeCardsRoutes(db, deps.fetchCard));
  app.route('/api/scryfall', scryfallRoutes(deps.autocomplete));
  return app;
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test -w server`
Expected: all PASS.

- [ ] **Step 6: Manual smoke test against real Scryfall**

Run: `npm run dev -w server`, then:

```bash
curl -X POST http://localhost:3000/api/cubes -H "content-type: application/json" -d "{\"name\":\"Smoke\"}"
curl -X POST http://localhost:3000/api/cubes/1/cards -H "content-type: application/json" -d "{\"name\":\"lightning bolt\"}"
curl "http://localhost:3000/api/scryfall/autocomplete?q=lightn"
```

Expected: cube created; card added with real Scryfall data (name "Lightning Bolt", image URLs); autocomplete returns names. Stop the server after.

- [ ] **Step 7: Commit**

```bash
git add server/src/
git commit -m "feat: cube card routes with scryfall resolution and autocomplete proxy"
```

---

### Task 8: Client scaffold + cube list page

**Files:**
- Create: `client/` via Vite scaffold, then modify `client/package.json`, `client/vite.config.ts`, `client/tsconfig.app.json`
- Create: `client/src/api.ts`, `client/src/pages/CubeListPage.tsx`
- Replace: `client/src/App.tsx`, `client/src/main.tsx`, `client/src/index.css`
- Delete: `client/src/App.css`, `client/src/assets/` contents (scaffold leftovers)

**Interfaces:**
- Consumes: server REST endpoints (Tasks 6–7); `Cube`, `CubeCard` types from `@cube/shared`.
- Produces: `client/src/api.ts` exporting `listCubes()`, `createCube(name)`, `getCube(id)`, `listCubeCards(cubeId)`, `addCardByName(cubeId, name)`, `removeCubeCard(cubeId, rowId)`, `autocomplete(q)` — Task 9 uses these. Routes: `/` (cube list), `/cubes/:id` (placeholder until Task 9).

- [ ] **Step 1: Scaffold the client**

Run from repo root:

```bash
npm create vite@latest client -- --template react-ts
```

Then edit `client/package.json`: set `"name": "@cube/client"`, `"version": "0.0.0"`, add `"private": true`. Keep the scaffolded scripts; the `dev`/`build`/`preview` scripts stay as generated.

Add `"@cube/shared": "*"` to the `dependencies` in `client/package.json` (npm links the workspace package), then run from repo root:

```bash
npm install -w client @tanstack/react-query react-router-dom
npm install -w client -D tailwindcss @tailwindcss/vite
```

- [ ] **Step 2: Configure Vite (proxy + tailwind)**

`client/vite.config.ts` (full content):

```ts
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { '/api': 'http://localhost:3000' }
  }
});
```

`client/src/index.css` (full content):

```css
@import "tailwindcss";
```

Delete `client/src/App.css` and `client/src/assets/react.svg`; remove their imports from scaffolded files (we replace `App.tsx` below anyway).

- [ ] **Step 3: Write the API client**

`client/src/api.ts`:

```ts
import type { Cube, CubeCard } from '@cube/shared';

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'content-type': 'application/json' },
    ...init
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Request failed: ${res.status}`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const listCubes = () => req<Cube[]>('/api/cubes');
export const createCube = (name: string) =>
  req<Cube>('/api/cubes', { method: 'POST', body: JSON.stringify({ name }) });
export const getCube = (id: number) => req<Cube>(`/api/cubes/${id}`);
export const listCubeCards = (cubeId: number) => req<CubeCard[]>(`/api/cubes/${cubeId}/cards`);
export const addCardByName = (cubeId: number, name: string) =>
  req<CubeCard>(`/api/cubes/${cubeId}/cards`, { method: 'POST', body: JSON.stringify({ name }) });
export const removeCubeCard = (cubeId: number, rowId: number) =>
  req<void>(`/api/cubes/${cubeId}/cards/${rowId}`, { method: 'DELETE' });
export const autocomplete = (q: string) =>
  req<string[]>(`/api/scryfall/autocomplete?q=${encodeURIComponent(q)}`);
```

- [ ] **Step 4: Write app shell and cube list page**

`client/src/main.tsx` (full content):

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
);
```

`client/src/App.tsx` (full content):

```tsx
import { Route, Routes } from 'react-router-dom';
import { CubeListPage } from './pages/CubeListPage';

export default function App() {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <Routes>
        <Route path="/" element={<CubeListPage />} />
        <Route path="/cubes/:id" element={<div>Cube view coming in Task 9</div>} />
      </Routes>
    </div>
  );
}
```

`client/src/pages/CubeListPage.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createCube, listCubes } from '../api';

export function CubeListPage() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const { data: cubes, isLoading } = useQuery({ queryKey: ['cubes'], queryFn: listCubes });
  const create = useMutation({
    mutationFn: createCube,
    onSuccess: () => {
      setName('');
      queryClient.invalidateQueries({ queryKey: ['cubes'] });
    }
  });

  return (
    <div>
      <h1 className="mb-4 text-2xl font-bold">My Cubes</h1>
      <form
        className="mb-6 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New cube name..."
          className="rounded border px-3 py-2"
        />
        <button type="submit" className="rounded bg-blue-600 px-4 py-2 text-white">
          Create
        </button>
      </form>
      {isLoading && <p>Loading...</p>}
      <ul className="space-y-2">
        {cubes?.map((cube) => (
          <li key={cube.id}>
            <Link to={`/cubes/${cube.id}`} className="text-blue-700 underline">
              {cube.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 5: Verify build and dev flow**

Run: `npm run build -w client`
Expected: Vite build succeeds (this type-checks via `tsc -b` in the scaffold's build script; fix any reported type errors before proceeding).

Run: `npm run dev` (from root — starts both), open `http://localhost:5173`.
Expected: cube list page renders; creating a cube adds it to the list; clicking it shows the Task 9 placeholder. Stop servers after.

- [ ] **Step 6: Commit**

```bash
git add client/ package-lock.json
git commit -m "feat: client scaffold with cube list page"
```

---

### Task 9: Cube page — quick-add + card table

**Files:**
- Create: `client/src/components/QuickAdd.tsx`, `client/src/components/CardTable.tsx`, `client/src/pages/CubePage.tsx`
- Create: `client/src/test-setup.ts`
- Modify: `client/src/App.tsx` (route to CubePage), `client/vite.config.ts` (vitest config), `client/package.json` (test script + dev deps)
- Test: `client/src/components/QuickAdd.test.tsx`

**Interfaces:**
- Consumes: `api.ts` functions (Task 8), `CubeCard` + `colorCategory` from `@cube/shared`.
- Produces: `QuickAdd({ onAdd: (name: string) => Promise<unknown> })`, `CardTable({ rows: CubeCard[]; onRemove: (id: number) => void })`, route `/cubes/:id` fully working. Phase 2 will extend CardTable.

- [ ] **Step 1: Add client test tooling**

Run from repo root:

```bash
npm install -w client -D vitest jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event
```

Add to `client/package.json` scripts: `"test": "vitest run"`.

Replace `client/vite.config.ts` with:

```ts
/// <reference types="vitest/config" />
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { '/api': 'http://localhost:3000' }
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts'
  }
});
```

`client/src/test-setup.ts`:

```ts
import '@testing-library/jest-dom/vitest';
```

- [ ] **Step 2: Write the failing test**

`client/src/components/QuickAdd.test.tsx`:

```tsx
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuickAdd } from './QuickAdd';

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('QuickAdd', () => {
  it('shows suggestions and adds the highlighted one on Enter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(['Lightning Bolt', 'Lightning Helix']))
    );
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(<QuickAdd onAdd={onAdd} />);

    const input = screen.getByPlaceholderText(/add a card/i);
    await userEvent.type(input, 'light');

    await waitFor(() => expect(screen.getByText('Lightning Bolt')).toBeInTheDocument());

    await userEvent.keyboard('{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Lightning Bolt');
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('adds raw input on Enter when there are no suggestions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse([])));
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(<QuickAdd onAdd={onAdd} />);

    await userEvent.type(screen.getByPlaceholderText(/add a card/i), 'bolt{Enter}');
    expect(onAdd).toHaveBeenCalledWith('bolt');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npm test -w client`
Expected: FAIL — cannot resolve `./QuickAdd`.

- [ ] **Step 4: Write QuickAdd**

`client/src/components/QuickAdd.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { autocomplete } from '../api';

export function QuickAdd({ onAdd }: { onAdd: (name: string) => Promise<unknown> }) {
  const [value, setValue] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    if (value.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      autocomplete(value.trim())
        .then(setSuggestions)
        .catch(() => setSuggestions([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [value]);

  async function submit(name: string) {
    if (!name) return;
    await onAdd(name);
    setValue('');
    setSuggestions([]);
    setHighlight(0);
  }

  return (
    <div className="relative">
      <input
        value={value}
        placeholder="Add a card..."
        className="w-full rounded border px-3 py-2"
        onChange={(e) => {
          setValue(e.target.value);
          setHighlight(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            void submit(suggestions[highlight] ?? value.trim());
          } else if (e.key === 'Escape') {
            setSuggestions([]);
          }
        }}
      />
      {suggestions.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full rounded border bg-white shadow">
          {suggestions.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                className={`block w-full px-3 py-1.5 text-left ${
                  i === highlight ? 'bg-blue-100' : ''
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  void submit(s);
                }}
                onMouseEnter={() => setHighlight(i)}
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm test -w client`
Expected: PASS.

- [ ] **Step 6: Write CardTable and CubePage**

`client/src/components/CardTable.tsx`:

```tsx
import type { CubeCard } from '@cube/shared';
import { colorCategory } from '@cube/shared';

export function CardTable({
  rows,
  onRemove
}: {
  rows: CubeCard[];
  onRemove: (id: number) => void;
}) {
  const sorted = [...rows].sort((a, b) => a.card.name.localeCompare(b.card.name));
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left">
          <th className="py-2">Name</th>
          <th>Cost</th>
          <th>Type</th>
          <th>MV</th>
          <th>Color</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => (
          <tr key={row.id} className="border-b hover:bg-gray-50">
            <td className="py-1.5">{row.card.name}</td>
            <td>{row.card.manaCost}</td>
            <td>{row.card.typeLine}</td>
            <td>{row.card.manaValue}</td>
            <td>{colorCategory(row.card.colors)}</td>
            <td className="text-right">
              <button
                type="button"
                onClick={() => onRemove(row.id)}
                className="px-2 text-red-600 hover:text-red-800"
                title="Remove"
              >
                ✕
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

`client/src/pages/CubePage.tsx`:

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { addCardByName, getCube, listCubeCards, removeCubeCard } from '../api';
import { CardTable } from '../components/CardTable';
import { QuickAdd } from '../components/QuickAdd';

export function CubePage() {
  const cubeId = Number(useParams().id);
  const queryClient = useQueryClient();
  const cardsKey = ['cube-cards', cubeId];

  const { data: cube } = useQuery({ queryKey: ['cube', cubeId], queryFn: () => getCube(cubeId) });
  const { data: cards } = useQuery({ queryKey: cardsKey, queryFn: () => listCubeCards(cubeId) });

  const add = useMutation({
    mutationFn: (name: string) => addCardByName(cubeId, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cardsKey })
  });
  const remove = useMutation({
    mutationFn: (rowId: number) => removeCubeCard(cubeId, rowId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cardsKey })
  });

  return (
    <div>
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
      <CardTable rows={cards ?? []} onRemove={(id) => remove.mutate(id)} />
    </div>
  );
}
```

Update `client/src/App.tsx` (full new content):

```tsx
import { Route, Routes } from 'react-router-dom';
import { CubeListPage } from './pages/CubeListPage';
import { CubePage } from './pages/CubePage';

export default function App() {
  return (
    <div className="mx-auto max-w-5xl p-6">
      <Routes>
        <Route path="/" element={<CubeListPage />} />
        <Route path="/cubes/:id" element={<CubePage />} />
      </Routes>
    </div>
  );
}
```

- [ ] **Step 7: Verify build, tests, and manual flow**

Run: `npm test -w client` — Expected: PASS.
Run: `npm run build -w client` — Expected: succeeds.
Run: `npm run dev`, open `http://localhost:5173`, create a cube, open it, type "lightn" in quick-add, pick "Lightning Bolt" — Expected: card appears in the table with cost/type/MV/color; ✕ removes it; add error (e.g. gibberish name) shows message. Stop servers.

- [ ] **Step 8: Commit**

```bash
git add client/ package-lock.json
git commit -m "feat: cube page with scryfall quick-add and card table"
```

---

### Task 10: Production serving + docs

**Files:**
- Modify: `server/src/app.ts` (static serving), `README.md`

**Interfaces:**
- Consumes: built client at `client/dist` (Task 8's build).
- Produces: `npm run build && npm start` serves the whole app at `http://localhost:3000`.

- [ ] **Step 1: Add static file serving**

In `server/src/app.ts`, add after the API routes (inside `createApp`, before `return app`):

```ts
app.use('*', serveStatic({ root: '../client/dist' }));
app.get('*', serveStatic({ path: '../client/dist/index.html' }));
```

with the import at the top:

```ts
import { serveStatic } from '@hono/node-server/serve-static';
```

(Paths are relative to the `server/` working directory. The second line is the SPA fallback so `/cubes/1` deep links work. When `client/dist` doesn't exist — dev mode — these middlewares simply serve nothing and API routes are unaffected.)

- [ ] **Step 2: Verify tests still pass**

Run: `npm test -w server`
Expected: all PASS.

- [ ] **Step 3: Verify production mode end-to-end**

```bash
npm run build
npm start
```

Open `http://localhost:3000` — Expected: full app works (create cube, add card, remove card, deep-link refresh on `/cubes/1`). Stop the server.

- [ ] **Step 4: Update README**

Replace `README.md` content with:

```markdown
# MTG Cube Planner

A local web app for building, organizing, and playtesting a Magic: The Gathering cube.

## Requirements

- Node.js >= 20

## Development

npm install
npm run dev        # server on :3000, client on :5173 (open this)

## Production

npm run build
npm start          # everything on http://localhost:3000

## Tests

npm test

Cube data is stored in `server/data/cube.db` (SQLite). Card data and images
come from [Scryfall](https://scryfall.com/docs/api).

See `docs/superpowers/specs/` for design documents and `docs/superpowers/plans/`
for implementation plans.
```

- [ ] **Step 5: Commit**

```bash
git add server/src/app.ts README.md
git commit -m "feat: production static serving and run docs"
```

---

## Phase 1 exit criteria

- `npm test` green across workspaces.
- `npm run dev`: create cube → quick-add with autocomplete → table view → remove card.
- `npm run build && npm start`: same flow served entirely from :3000.
- Second add of the same card name hits the SQLite cache, not Scryfall.

Later phases (views/tags, import/export + changelog, draft, analysis, agent, proxies) each get their own plan document building on these interfaces.
