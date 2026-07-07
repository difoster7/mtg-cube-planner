# Phase 6: AI Agent Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A collapsible agent chat sidebar on every cube page, backed by Claude via the user's API key (stored server-side), with read tools (cube, Scryfall search, card lookup) and proposal tools (add/cut/package/tags) rendered as accept/reject cards — the agent never mutates the cube directly.

**Architecture:** The API key lives in a new `settings` key/value table; the client only ever learns *whether* a key is set. A server-side agent module builds a grounded system prompt (cube summary via the shared analysis functions), runs the Anthropic messages API tool-use loop with raw `fetch` (injectable for tests), executes read tools against the DB/Scryfall, and collects `propose_*` tool calls into structured `AgentProposal`s returned alongside the text reply. The client renders proposals with Accept/Reject; accepts go through the existing REST endpoints (import/remove/tag), so the changelog records every agent-assisted change automatically.

**Tech stack:** unchanged; no new dependencies (raw fetch to `api.anthropic.com`, model `claude-sonnet-5`).

**Non-goals (deferred):**
- Token-level streaming. Replies are turn-based JSON; they still flow through the server and the key never reaches the browser (the spec's security intent). SSE streaming is a later enhancement.
- Right-click "discuss" on grid/columns views — wired on table rows and the card detail flyout only.
- Cross-session chat persistence — conversation state lives in the sidebar (client memory).

## Global constraints (unchanged, still binding)

- Node >= 20; node NOT on PATH — Git Bash prefix `export PATH="/c/Program Files/Microsoft Visual Studio/2022/Community/MSBuild/Microsoft/VisualStudio/NodeJs:$PATH"`.
- All packages `"type": "module"`, strict TS; `@cube/shared` raw TS source.
- Migrations via `npx drizzle-kit generate` from `server/`, committed.
- New API routes mount BEFORE the `app.all('/api/*', ...404)` guard.
- Server tests use `createDb(':memory:')`; client tests stub `fetch`.
- Never log or return the API key; agent errors must return an error payload, never crash the app.
- Branch `feat/phase-6-ai-agent`; one commit per task minimum.

---

## Task 1: settings table + agent-key routes

**Files:**
- Modify: `server/src/db/schema.ts`, `server/src/db/db.test.ts`
- Create: `server/drizzle/0004_*.sql` (generated), `server/src/routes/settings.ts`, `server/src/routes/settings.test.ts`
- Modify: `server/src/app.ts` (mount)

**Interfaces produced:**
- `settings` table (`key` TEXT PK, `value` TEXT)
- `GET /api/settings/agent` → `{ hasKey: boolean }`
- `PUT /api/settings/agent` `{ apiKey }` → `{ hasKey: true }` (upsert; key never echoed)
- `getSetting(db, key): string | null` helper exported from `settings.ts`

**Step 1: Failing tests** — `server/src/routes/settings.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';

function setup() {
  return createApp(createDb(':memory:'), { fetchCard: vi.fn(), autocomplete: vi.fn() });
}

describe('agent settings', () => {
  it('reports hasKey=false, stores a key, never echoes it', async () => {
    const app = setup();
    expect(await (await app.request('/api/settings/agent')).json()).toEqual({ hasKey: false });

    const put = await app.request('/api/settings/agent', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey: 'sk-ant-test123' })
    });
    expect(put.status).toBe(200);
    const putBody = await put.json();
    expect(putBody).toEqual({ hasKey: true });
    expect(JSON.stringify(putBody)).not.toContain('sk-ant');

    expect(await (await app.request('/api/settings/agent')).json()).toEqual({ hasKey: true });
  });

  it('400s on empty key', async () => {
    const app = setup();
    const res = await app.request('/api/settings/agent', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ apiKey: '  ' })
    });
    expect(res.status).toBe(400);
  });
});
```

Append to `server/src/db/db.test.ts` (extend schema import with `settings`):

```ts
describe('settings schema', () => {
  it('upserts key/value pairs', () => {
    const db = createDb(':memory:');
    db.insert(settings).values({ key: 'k', value: 'v1' }).run();
    db.insert(settings)
      .values({ key: 'k', value: 'v2' })
      .onConflictDoUpdate({ target: settings.key, set: { value: 'v2' } })
      .run();
    expect(db.select().from(settings).all()).toEqual([{ key: 'k', value: 'v2' }]);
  });
});
```

**Step 2: Schema** — append to `server/src/db/schema.ts`:

```ts
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
});
```

**Step 3: Migration** — from `server/`: `npx drizzle-kit generate` → inspect `drizzle/0004_*.sql`.

**Step 4: Routes** — `server/src/routes/settings.ts`:

```ts
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { settings } from '../db/schema';

export const AGENT_KEY_SETTING = 'anthropic_api_key';

export function getSetting(db: Db, key: string): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
}

export function settingsRoutes(db: Db) {
  const app = new Hono();

  app.get('/agent', (c) => c.json({ hasKey: getSetting(db, AGENT_KEY_SETTING) !== null }));

  app.put('/agent', async (c) => {
    const body = await c.req.json<{ apiKey?: string }>();
    const apiKey = body.apiKey?.trim();
    if (!apiKey) return c.json({ error: 'apiKey is required' }, 400);
    db.insert(settings)
      .values({ key: AGENT_KEY_SETTING, value: apiKey })
      .onConflictDoUpdate({ target: settings.key, set: { value: apiKey } })
      .run();
    return c.json({ hasKey: true });
  });

  return app;
}
```

Mount in `server/src/app.ts` before the 404 guard: `app.route('/api/settings', settingsRoutes(db));` (with import).

**Step 5: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: settings table and agent key routes`

---

## Task 2: Scryfall search + shared agent types

**Files:**
- Modify: `server/src/scryfall/client.ts`, `server/src/scryfall/client.test.ts`
- Create: `shared/src/agent.ts`
- Modify: `shared/src/index.ts`

**Interfaces produced:**
- `searchScryfall(query, limit = 8) → { name, manaCost, typeLine, oracleText, rarity }[]` (throttled; empty array on 404/no results)
- Shared: `ChatMessage { role: 'user' | 'assistant'; content: string }`
- Shared: `ProposalCard { name: string; reason?: string }` and

```ts
export type AgentProposal =
  | { kind: 'add'; cards: ProposalCard[] }
  | { kind: 'cut'; cards: ProposalCard[] }
  | { kind: 'package'; theme: string; cards: ProposalCard[] }
  | { kind: 'tag'; tags: string[]; cards: string[] };
```

**Step 1: Failing test** — append to `server/src/scryfall/client.test.ts` (follow the file's existing fetch-stubbing pattern; read it first and mirror how `fetchCardByName` is tested):

```ts
describe('searchScryfall', () => {
  it('maps search results to compact entries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            data: [
              {
                id: '1',
                name: 'Lightning Bolt',
                mana_cost: '{R}',
                type_line: 'Instant',
                oracle_text: 'Deals 3 damage.',
                rarity: 'common'
              }
            ]
          }),
          { status: 200 }
        )
      )
    );
    const results = await searchScryfall('bolt');
    expect(results).toEqual([
      {
        name: 'Lightning Bolt',
        manaCost: '{R}',
        typeLine: 'Instant',
        oracleText: 'Deals 3 damage.',
        rarity: 'common'
      }
    ]);
  });

  it('returns [] on 404 (no results)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 404 })));
    expect(await searchScryfall('xyzzy')).toEqual([]);
  });
});
```

**Step 2: Implement** — append to `server/src/scryfall/client.ts`:

```ts
export interface ScryfallSearchResult {
  name: string;
  manaCost: string;
  typeLine: string;
  oracleText: string;
  rarity: string;
}

export async function searchScryfall(query: string, limit = 8): Promise<ScryfallSearchResult[]> {
  const res = await throttledFetch(`${BASE}/cards/search?q=${encodeURIComponent(query)}`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Scryfall search failed: ${res.status}`);
  const body = (await res.json()) as { data: ScryfallCardJson[] };
  return body.data.slice(0, limit).map((sf) => {
    const face = sf.card_faces?.[0];
    return {
      name: sf.name,
      manaCost: sf.mana_cost ?? face?.mana_cost ?? '',
      typeLine: sf.type_line ?? face?.type_line ?? '',
      oracleText: sf.oracle_text ?? face?.oracle_text ?? '',
      rarity: sf.rarity ?? ''
    };
  });
}
```

(Import `ScryfallCardJson` from `./map` — extend the existing import.)

**Step 3: Shared types** — `shared/src/agent.ts`:

```ts
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ProposalCard {
  name: string;
  reason?: string;
}

export type AgentProposal =
  | { kind: 'add'; cards: ProposalCard[] }
  | { kind: 'cut'; cards: ProposalCard[] }
  | { kind: 'package'; theme: string; cards: ProposalCard[] }
  | { kind: 'tag'; tags: string[]; cards: string[] };
```

Add `export * from './agent';` to `shared/src/index.ts`.

**Step 4: Verify** `npm run test -w server`, `npm run typecheck -w server -w shared`. **Commit:** `feat: scryfall search and shared agent types`

---

## Task 3: Agent core — grounded prompt, tools, tool-use loop

**Files:**
- Create: `server/src/agent/agent.ts`, `server/src/agent/agent.test.ts`, `server/src/agent/anthropic.ts`

**Interfaces produced (used by Task 4):**
- `callAnthropic(apiKey, body) → AnthropicResponse` (raw fetch; throws with status text on failure)
- `runAgentTurn(db, cubeId, messages: ChatMessage[], deps) → { reply: string; proposals: AgentProposal[] }` where `deps = { callModel?, fetcher?, search? }`
- Model constant `AGENT_MODEL = 'claude-sonnet-5'`; loop cap 8 iterations.

**Step 1: Failing tests** — `server/src/agent/agent.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createDb } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { runAgentTurn, type AnthropicResponse } from './agent';

function seedDb() {
  const db = createDb(':memory:');
  const cube = db.insert(cubes).values({ name: 'Test Cube' }).returning().get();
  db.insert(cards)
    .values({
      scryfallId: 'bolt-1',
      name: 'Lightning Bolt',
      manaCost: '{R}',
      manaValue: 1,
      colors: '["R"]',
      colorIdentity: '["R"]',
      typeLine: 'Instant',
      oracleText: 'Deals 3 damage.',
      rarity: 'common',
      set: 'lea',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null,
      json: '{}'
    })
    .run();
  db.insert(cubeCards).values({ cubeId: cube.id, scryfallId: 'bolt-1' }).run();
  return { db, cubeId: cube.id };
}

const text = (t: string): AnthropicResponse => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: t }]
});

describe('runAgentTurn', () => {
  it('grounds the system prompt with a cube summary', async () => {
    const { db, cubeId } = seedDb();
    const callModel = vi.fn(async (_key: string, body: any): Promise<AnthropicResponse> => {
      expect(body.system).toContain('Test Cube');
      expect(body.system).toContain('1 cards');
      expect(body.model).toBe('claude-sonnet-5');
      expect(body.tools.map((t: { name: string }) => t.name).sort()).toEqual([
        'get_cube',
        'lookup_card',
        'propose_add',
        'propose_cut',
        'propose_package',
        'propose_tags',
        'search_scryfall'
      ]);
      return text('Hello!');
    });
    const result = await runAgentTurn(db, cubeId, [{ role: 'user', content: 'hi' }], {
      apiKey: 'k',
      callModel
    });
    expect(result.reply).toBe('Hello!');
    expect(result.proposals).toEqual([]);
  });

  it('executes read tools and feeds results back', async () => {
    const { db, cubeId } = seedDb();
    const callModel = vi
      .fn()
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'get_cube', input: {} }]
      })
      .mockResolvedValueOnce(text('Your cube has Lightning Bolt.'));
    const result = await runAgentTurn(db, cubeId, [{ role: 'user', content: 'what is in my cube?' }], {
      apiKey: 'k',
      callModel
    });
    expect(result.reply).toBe('Your cube has Lightning Bolt.');
    const secondCall = callModel.mock.calls[1][1];
    const toolResult = secondCall.messages.at(-1);
    expect(toolResult.role).toBe('user');
    expect(JSON.stringify(toolResult.content)).toContain('Lightning Bolt');
  });

  it('collects proposals from propose tools', async () => {
    const { db, cubeId } = seedDb();
    const callModel = vi
      .fn()
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          { type: 'text', text: 'How about a storm package?' },
          {
            type: 'tool_use',
            id: 't1',
            name: 'propose_package',
            input: { theme: 'storm', cards: [{ name: 'Brain Freeze', reason: 'wincon' }] }
          }
        ]
      })
      .mockResolvedValueOnce(text('Proposed a storm package for review.'));
    const result = await runAgentTurn(db, cubeId, [{ role: 'user', content: 'storm?' }], {
      apiKey: 'k',
      callModel
    });
    expect(result.proposals).toEqual([
      { kind: 'package', theme: 'storm', cards: [{ name: 'Brain Freeze', reason: 'wincon' }] }
    ]);
    expect(result.reply).toBe('Proposed a storm package for review.');
  });

  it('uses lookup and search deps', async () => {
    const { db, cubeId } = seedDb();
    const search = vi.fn().mockResolvedValue([{ name: 'Tendrils of Agony' }]);
    const callModel = vi
      .fn()
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'search_scryfall', input: { query: 'storm' } }]
      })
      .mockResolvedValueOnce(text('found'));
    await runAgentTurn(db, cubeId, [{ role: 'user', content: 'find storm cards' }], {
      apiKey: 'k',
      callModel,
      search
    });
    expect(search).toHaveBeenCalledWith('storm');
  });
});
```

**Step 2: Anthropic caller** — `server/src/agent/anthropic.ts`:

```ts
export async function callAnthropic(apiKey: string, body: unknown): Promise<unknown> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Anthropic API error ${res.status}: ${errBody.slice(0, 300)}`);
  }
  return res.json();
}
```

**Step 3: Agent core** — `server/src/agent/agent.ts`:

```ts
import { eq } from 'drizzle-orm';
import {
  colorBalance,
  manaCurve,
  type AgentProposal,
  type AnalysisRow,
  type ChatMessage
} from '@cube/shared';
import { toCardData } from '../cards';
import { resolveCard } from '../cards';
import type { Db } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { fetchCardByName, searchScryfall } from '../scryfall/client';
import { cardTagsForCube } from '../tags';
import { callAnthropic } from './anthropic';

export const AGENT_MODEL = 'claude-sonnet-5';
const MAX_ITERATIONS = 8;

export interface AnthropicContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

export interface AnthropicResponse {
  stop_reason: string;
  content: AnthropicContentBlock[];
}

export interface AgentDeps {
  apiKey: string;
  callModel?: (apiKey: string, body: unknown) => Promise<AnthropicResponse>;
  fetcher?: typeof fetchCardByName;
  search?: typeof searchScryfall;
}

const TOOLS = [
  {
    name: 'get_cube',
    description: 'Read the full cube list: every card with mana value, colors, type, rarity, board, and tags.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'lookup_card',
    description: 'Look up a single Magic card by (fuzzy) name. Returns its details or "not found".',
    input_schema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name']
    }
  },
  {
    name: 'search_scryfall',
    description: 'Search Scryfall with full search syntax (e.g. "o:storm cmc<=3"). Returns up to 8 compact results.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query']
    }
  },
  {
    name: 'propose_add',
    description: 'Propose adding cards to the cube. The user reviews and accepts or rejects; you never change the cube directly.',
    input_schema: {
      type: 'object',
      properties: {
        cards: {
          type: 'array',
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, reason: { type: 'string' } },
            required: ['name']
          }
        }
      },
      required: ['cards']
    }
  },
  {
    name: 'propose_cut',
    description: 'Propose cutting cards from the cube. The user reviews and accepts or rejects.',
    input_schema: {
      type: 'object',
      properties: {
        cards: {
          type: 'array',
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, reason: { type: 'string' } },
            required: ['name']
          }
        }
      },
      required: ['cards']
    }
  },
  {
    name: 'propose_package',
    description: 'Propose a themed package of cards. Accepted packages land on the maybeboard tagged with the theme.',
    input_schema: {
      type: 'object',
      properties: {
        theme: { type: 'string' },
        cards: {
          type: 'array',
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, reason: { type: 'string' } },
            required: ['name']
          }
        }
      },
      required: ['theme', 'cards']
    }
  },
  {
    name: 'propose_tags',
    description: 'Propose adding tags to existing cube cards. The user reviews and accepts or rejects.',
    input_schema: {
      type: 'object',
      properties: {
        cards: { type: 'array', items: { type: 'string' } },
        tags: { type: 'array', items: { type: 'string' } }
      },
      required: ['cards', 'tags']
    }
  }
];

function cubeRows(db: Db, cubeId: number) {
  const rows = db
    .select()
    .from(cubeCards)
    .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
    .where(eq(cubeCards.cubeId, cubeId))
    .all();
  const tagMap = cardTagsForCube(db, cubeId);
  return rows.map((row) => ({
    card: toCardData(row.cards),
    board: row.cube_cards.board,
    tags: (tagMap.get(row.cube_cards.id) ?? []).map((t) => t.name)
  }));
}

function buildSystemPrompt(db: Db, cubeId: number): string {
  const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
  const rows = cubeRows(db, cubeId).filter((r) => r.board === 'main');
  const analysisRows: AnalysisRow[] = rows.map((r) => ({ card: r.card, tags: r.tags }));
  const balance = colorBalance(analysisRows)
    .map((b) => `${b.category}:${b.count}`)
    .join(' ');
  const curve = manaCurve(analysisRows).overall.join('/');
  const tagCounts = new Map<string, number>();
  for (const r of analysisRows)
    for (const t of r.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const topTags =
    [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name, count]) => `${name}(${count})`)
      .join(', ') || 'none yet';
  return [
    `You are a Magic: The Gathering cube design assistant for the cube "${cube?.name ?? 'Unknown'}".`,
    `Cube summary: ${rows.length} cards main board. Color balance: ${balance || 'empty'}. Curve (0-7+): ${curve}. Tags: ${topTags}.`,
    'Use the read tools (get_cube, lookup_card, search_scryfall) to ground every claim about card pools.',
    'You can NEVER modify the cube. To suggest changes, call propose_add, propose_cut, propose_package, or propose_tags — the user reviews each proposal.',
    'After making proposals, summarize them briefly. Keep replies concise.'
  ].join('\n');
}

export async function runAgentTurn(
  db: Db,
  cubeId: number,
  history: ChatMessage[],
  deps: AgentDeps
): Promise<{ reply: string; proposals: AgentProposal[] }> {
  const callModel = deps.callModel ?? (callAnthropic as AgentDeps['callModel'])!;
  const fetcher = deps.fetcher ?? fetchCardByName;
  const search = deps.search ?? searchScryfall;
  const proposals: AgentProposal[] = [];

  const runTool = async (name: string, input: Record<string, unknown>): Promise<string> => {
    switch (name) {
      case 'get_cube': {
        const rows = cubeRows(db, cubeId).map((r) => ({
          name: r.card.name,
          mv: r.card.manaValue,
          colors: r.card.colors.join('') || 'C',
          type: r.card.typeLine,
          rarity: r.card.rarity,
          board: r.board,
          tags: r.tags
        }));
        return JSON.stringify(rows);
      }
      case 'lookup_card': {
        const row = await resolveCard(db, String(input.name ?? ''), fetcher);
        if (!row) return `No card found for "${input.name}".`;
        const card = toCardData(row);
        return JSON.stringify({
          name: card.name,
          manaCost: card.manaCost,
          manaValue: card.manaValue,
          colors: card.colors,
          typeLine: card.typeLine,
          oracleText: card.oracleText,
          rarity: card.rarity
        });
      }
      case 'search_scryfall':
        return JSON.stringify(await search(String(input.query ?? '')));
      case 'propose_add':
        proposals.push({ kind: 'add', cards: (input.cards as { name: string; reason?: string }[]) ?? [] });
        return 'Proposal recorded; shown to the user for review.';
      case 'propose_cut':
        proposals.push({ kind: 'cut', cards: (input.cards as { name: string; reason?: string }[]) ?? [] });
        return 'Proposal recorded; shown to the user for review.';
      case 'propose_package':
        proposals.push({
          kind: 'package',
          theme: String(input.theme ?? ''),
          cards: (input.cards as { name: string; reason?: string }[]) ?? []
        });
        return 'Package proposal recorded; shown to the user for review.';
      case 'propose_tags':
        proposals.push({
          kind: 'tag',
          tags: (input.tags as string[]) ?? [],
          cards: (input.cards as string[]) ?? []
        });
        return 'Tag proposal recorded; shown to the user for review.';
      default:
        return `Unknown tool: ${name}`;
    }
  };

  const messages: unknown[] = history.map((m) => ({ role: m.role, content: m.content }));
  let reply = '';
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await callModel(deps.apiKey, {
      model: AGENT_MODEL,
      max_tokens: 2000,
      system: buildSystemPrompt(db, cubeId),
      tools: TOOLS,
      messages
    });
    const textBlocks = response.content.filter((b) => b.type === 'text' && b.text);
    reply = textBlocks.map((b) => b.text).join('\n');
    if (response.stop_reason !== 'tool_use') break;
    messages.push({ role: 'assistant', content: response.content });
    const toolUses = response.content.filter((b) => b.type === 'tool_use');
    const results = [];
    for (const use of toolUses) {
      results.push({
        type: 'tool_result',
        tool_use_id: use.id,
        content: await runTool(use.name ?? '', use.input ?? {})
      });
    }
    messages.push({ role: 'user', content: results });
  }
  return { reply, proposals };
}
```

**Step 4: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: agent core with grounded prompt and tool loop`

---

## Task 4: Agent chat route

**Files:**
- Create: `server/src/routes/agent.ts`, `server/src/routes/agent.test.ts`
- Modify: `server/src/app.ts` (mount + `AppDeps.callModel`)

**Interfaces produced (used by Task 5):**
- `POST /api/cubes/:cubeId/agent` `{ messages: ChatMessage[] }` → `{ reply: string; proposals: AgentProposal[] }`; 400 if no key configured; 404 unknown cube; 502 `{ error }` if the model call fails.

**Step 1: Failing tests** — `server/src/routes/agent.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

function setup(callModel = vi.fn()) {
  const app = createApp(createDb(':memory:'), { fetchCard: vi.fn(), autocomplete: vi.fn(), callModel });
  return { app, callModel };
}

async function seed(app: ReturnType<typeof setup>['app'], withKey = true) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  if (withKey) {
    await app.request('/api/settings/agent', json({ apiKey: 'sk-test' }, 'PUT'));
  }
  return cube.id as number;
}

describe('agent route', () => {
  it('400s when no key is configured', async () => {
    const { app } = setup();
    const cubeId = await seed(app, false);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ messages: [{ role: 'user', content: 'hi' }] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/key/i);
  });

  it('runs a turn and returns reply + proposals', async () => {
    const callModel = vi.fn().mockResolvedValue({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'Consider more removal.' }]
    });
    const { app } = setup(callModel);
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ messages: [{ role: 'user', content: 'advice?' }] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: 'Consider more removal.', proposals: [] });
    expect(callModel.mock.calls[0][0]).toBe('sk-test');
  });

  it('502s with an error payload when the model call fails', async () => {
    const callModel = vi.fn().mockRejectedValue(new Error('Anthropic API error 529'));
    const { app } = setup(callModel);
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ messages: [{ role: 'user', content: 'hi' }] }));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/529/);
  });

  it('404s on unknown cube', async () => {
    const { app } = setup();
    expect((await app.request('/api/cubes/9/agent', json({ messages: [] }))).status).toBe(404);
  });
});
```

**Step 2: Route** — `server/src/routes/agent.ts`:

```ts
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { ChatMessage } from '@cube/shared';
import type { AgentDeps } from '../agent/agent';
import { runAgentTurn } from '../agent/agent';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';
import { fetchCardByName, searchScryfall } from '../scryfall/client';
import { AGENT_KEY_SETTING, getSetting } from './settings';

export function agentRoutes(
  db: Db,
  deps: { callModel?: AgentDeps['callModel']; fetcher?: typeof fetchCardByName; search?: typeof searchScryfall } = {}
) {
  const app = new Hono();

  app.post('/:cubeId/agent', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const apiKey = getSetting(db, AGENT_KEY_SETTING);
    if (!apiKey) return c.json({ error: 'No API key configured. Set one in agent settings.' }, 400);
    const body = await c.req.json<{ messages?: ChatMessage[] }>();
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (!messages.length) return c.json({ error: 'messages is required' }, 400);
    try {
      const result = await runAgentTurn(db, cubeId, messages, {
        apiKey,
        callModel: deps.callModel,
        fetcher: deps.fetcher,
        search: deps.search
      });
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'agent error' }, 502);
    }
  });

  return app;
}
```

**Step 3: Mount** — in `server/src/app.ts`:
- Extend `AppDeps` with `callModel?: AgentDeps['callModel'];` (import type from `../agent/agent` — adjust path `./agent/agent`).
- Mount before the 404 guard: `app.route('/api/cubes', agentRoutes(db, { callModel: deps.callModel, fetcher: deps.fetchCard }));`

Note the ordering: agentRoutes defines `POST /:cubeId/agent` which does not collide with existing cube routes.

**Step 4: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: agent chat endpoint with key gating and error isolation`

---

## Task 5: Chat sidebar (key setup, chat, proposals UI)

**Files:**
- Modify: `client/src/api.ts`, `client/src/App.tsx`
- Create: `client/src/agentBus.ts`, `client/src/components/ChatSidebar.tsx`, `client/src/components/ChatSidebar.test.tsx`

**Step 1: API additions** — append to `client/src/api.ts` (extend type import with `AgentProposal, ChatMessage`):

```ts
export const getAgentSettings = () => req<{ hasKey: boolean }>('/api/settings/agent');
export const setAgentKey = (apiKey: string) =>
  req<{ hasKey: boolean }>('/api/settings/agent', { method: 'PUT', body: JSON.stringify({ apiKey }) });
export const agentChat = (cubeId: number, messages: ChatMessage[]) =>
  req<{ reply: string; proposals: AgentProposal[] }>(`/api/cubes/${cubeId}/agent`, {
    method: 'POST',
    body: JSON.stringify({ messages })
  });
```

**Step 2: agentBus** — `client/src/agentBus.ts`:

```ts
type Handler = (prompt: string) => void;

let handler: Handler | null = null;

export const agentBus = {
  subscribe(h: Handler): () => void {
    handler = h;
    return () => {
      if (handler === h) handler = null;
    };
  },
  discuss(prompt: string) {
    handler?.(prompt);
  }
};
```

**Step 3: Failing test** — `client/src/components/ChatSidebar.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatSidebar } from './ChatSidebar';

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

function renderSidebar() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ChatSidebar cubeId={1} cardNames={['Lightning Bolt']} />
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('ChatSidebar', () => {
  it('prompts for a key and saves it', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent' && init?.method === 'PUT') return jsonResponse({ hasKey: true });
      if (url === '/api/settings/agent') return jsonResponse({ hasKey: false });
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/sk-ant/i)).toBeInTheDocument());
    await userEvent.type(screen.getByPlaceholderText(/sk-ant/i), 'sk-ant-xyz');
    await userEvent.click(screen.getByRole('button', { name: /save key/i }));
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(put![1]!.body as string)).toEqual({ apiKey: 'sk-ant-xyz' });
  });

  it('sends a message and renders reply plus proposal card', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasKey: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return jsonResponse({
          reply: 'Try adding Lightning Bolt.',
          proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt', reason: 'efficient' }] }]
        });
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/ask the agent/i)).toBeInTheDocument());
    await userEvent.type(screen.getByPlaceholderText(/ask the agent/i), 'what should I add?{Enter}');

    await waitFor(() => expect(screen.getByText(/try adding/i)).toBeInTheDocument());
    expect(screen.getByText(/add · 1 card/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /accept/i })).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(([u, init]) => u === '/api/cubes/1/agent' && init?.method === 'POST');
    expect(JSON.parse(post![1]!.body as string)).toEqual({
      messages: [{ role: 'user', content: 'what should I add?' }]
    });
  });
});
```

**Step 4: Implement** — `client/src/components/ChatSidebar.tsx` (proposal Accept/Reject handlers land in Task 6; this task renders proposals with buttons wired to a no-op `onResolve` placeholder is NOT allowed — instead wire Accept/Reject to local status only in this task, real actions in Task 6):

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { AgentProposal, ChatMessage } from '@cube/shared';
import { agentChat, getAgentSettings, setAgentKey } from '../api';
import { agentBus } from '../agentBus';

interface ProposalItem {
  proposal: AgentProposal;
  status: 'pending' | 'accepted' | 'rejected';
}

function proposalLabel(p: AgentProposal): string {
  switch (p.kind) {
    case 'add':
      return `Add · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}`;
    case 'cut':
      return `Cut · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}`;
    case 'package':
      return `Package "${p.theme}" · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}`;
    case 'tag':
      return `Tag [${p.tags.join(', ')}] · ${p.cards.length} card${p.cards.length === 1 ? '' : 's'}`;
  }
}

function proposalCardNames(p: AgentProposal): { name: string; reason?: string }[] {
  return p.kind === 'tag' ? p.cards.map((name) => ({ name })) : p.cards;
}

export function ChatSidebar({
  cubeId,
  cardNames,
  onAccept
}: {
  cubeId: number;
  cardNames: string[];
  onAccept?: (proposal: AgentProposal) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [proposals, setProposals] = useState<ProposalItem[]>([]);
  const [keyInput, setKeyInput] = useState('');
  const queryClient = useQueryClient();
  const bottomRef = useRef<HTMLDivElement>(null);

  const { data: agentSettings } = useQuery({
    queryKey: ['agent-settings'],
    queryFn: getAgentSettings
  });

  useEffect(
    () =>
      agentBus.subscribe((prompt) => {
        setOpen(true);
        setInput(prompt);
      }),
    []
  );

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [history, proposals]);

  const saveKey = useMutation({
    mutationFn: (key: string) => setAgentKey(key),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['agent-settings'] })
  });

  const send = useMutation({
    mutationFn: (messages: ChatMessage[]) => agentChat(cubeId, messages),
    onSuccess: (result) => {
      setHistory((h) => [...h, { role: 'assistant', content: result.reply }]);
      setProposals((p) => [
        ...p,
        ...result.proposals.map((proposal) => ({ proposal, status: 'pending' as const }))
      ]);
    }
  });

  const submit = () => {
    const content = input.trim();
    if (!content || send.isPending) return;
    const next: ChatMessage[] = [...history, { role: 'user', content }];
    setHistory(next);
    setInput('');
    send.mutate(next);
  };

  const resolve = async (index: number, accept: boolean) => {
    const item = proposals[index];
    if (!item || item.status !== 'pending') return;
    if (accept && onAccept) await onAccept(item.proposal);
    setProposals((list) =>
      list.map((p, i) => (i === index ? { ...p, status: accept ? 'accepted' : 'rejected' } : p))
    );
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-20 rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-lg"
      >
        Agent
      </button>
    );
  }

  return (
    <aside className="fixed right-0 top-0 z-20 flex h-full w-96 flex-col border-l bg-white shadow-xl">
      <div className="flex items-center justify-between border-b p-3">
        <h2 className="text-sm font-bold">Cube agent</h2>
        <button type="button" onClick={() => setOpen(false)} className="px-2 text-gray-500 hover:text-black">
          ✕
        </button>
      </div>

      {agentSettings && !agentSettings.hasKey ? (
        <form
          className="space-y-2 p-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            if (keyInput.trim()) saveKey.mutate(keyInput.trim());
          }}
        >
          <p>Enter your Anthropic API key. It is stored on the local server and never sent to the browser again.</p>
          <input
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            type="password"
            placeholder="sk-ant-…"
            className="w-full rounded border px-2 py-1"
          />
          <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">
            Save key
          </button>
          {saveKey.isError && <p className="text-red-600">{saveKey.error.message}</p>}
        </form>
      ) : (
        <>
          <div className="flex-1 space-y-3 overflow-y-auto p-3 text-sm">
            {history.length === 0 && (
              <p className="text-gray-500">
                Ask about your cube — curve, archetypes, what to add or cut. Suggestions arrive as
                proposals you can accept or reject.
              </p>
            )}
            {history.map((m, i) => (
              <div
                key={i}
                className={`rounded-lg px-3 py-2 ${
                  m.role === 'user' ? 'ml-6 bg-blue-50' : 'mr-6 bg-gray-100'
                }`}
              >
                {m.content}
              </div>
            ))}
            {proposals.map((item, i) => (
              <div key={`p-${i}`} className="mr-6 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
                <p className="font-semibold">{proposalLabel(item.proposal)}</p>
                <ul className="mt-1 list-disc pl-5">
                  {proposalCardNames(item.proposal).map((cardRef) => (
                    <li key={cardRef.name}>
                      {cardRef.name}
                      {cardRef.reason && <span className="text-gray-600"> — {cardRef.reason}</span>}
                    </li>
                  ))}
                </ul>
                {item.status === 'pending' ? (
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => resolve(i, true)}
                      className="rounded bg-green-600 px-3 py-0.5 text-white"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => resolve(i, false)}
                      className="rounded border px-3 py-0.5"
                    >
                      Reject
                    </button>
                  </div>
                ) : (
                  <p className="mt-1 text-xs font-semibold uppercase text-gray-500">{item.status}</p>
                )}
              </div>
            ))}
            {send.isPending && <p className="text-gray-500">Thinking…</p>}
            {send.isError && <p className="text-red-600">{send.error.message}</p>}
            <div ref={bottomRef} />
          </div>
          <div className="border-t p-3">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
              }}
              placeholder="Ask the agent…"
              className="w-full rounded border px-2 py-1.5 text-sm"
            />
          </div>
        </>
      )}
    </aside>
  );
}
```

Note: `cardNames` is accepted now and used by the hover-chip rendering in Task 6; until then it is an unused prop — to keep the build green under strict TS/lint, reference it in Task 6 only and omit it from the Task 5 props. Concretely: in THIS task declare the component with props `{ cubeId, onAccept }` only, and the test passes `cardNames` — remove `cardNames={['Lightning Bolt']}` from the Task 5 test render and add it back in Task 6.

**Step 5: Mount in App** — `client/src/App.tsx`:

```tsx
import { Route, Routes, useMatch } from 'react-router-dom';
// ...existing page imports...
import { ChatSidebar } from './components/ChatSidebar';

export default function App() {
  const cubeMatch = useMatch('/cubes/:id/*');
  const cubeExact = useMatch('/cubes/:id');
  const cubeId = Number(cubeMatch?.params.id ?? cubeExact?.params.id ?? NaN);
  return (
    <div className="mx-auto max-w-5xl p-6">
      <Routes>
        {/* ...existing routes unchanged... */}
      </Routes>
      {!Number.isNaN(cubeId) && <ChatSidebar key={cubeId} cubeId={cubeId} />}
    </div>
  );
}
```

**Step 6: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: agent chat sidebar with key setup and proposal cards`

---

## Task 6: Proposal actions, hover card chips, right-click discuss

**Files:**
- Create: `client/src/hooks/useProposalActions.ts`
- Modify: `client/src/components/ChatSidebar.tsx` (accept wiring + hover chips + `cardNames` prop), `client/src/App.tsx` (pass accept handler + names), `client/src/components/CardTable.tsx` (context menu), `client/src/components/CardDetail.tsx` (discuss button)
- Modify: `client/src/components/ChatSidebar.test.tsx`

**Step 1: Proposal actions hook** — `client/src/hooks/useProposalActions.ts`:

```ts
import { useQueryClient } from '@tanstack/react-query';
import type { AgentProposal, CubeCard } from '@cube/shared';
import { addCardTag, importCards, removeCubeCard, resolveCards } from '../api';

export function useProposalActions(cubeId: number, cards: CubeCard[] | undefined) {
  const queryClient = useQueryClient();

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['cube-cards', cubeId] });
    queryClient.invalidateQueries({ queryKey: ['tags', cubeId] });
    queryClient.invalidateQueries({ queryKey: ['changelog', cubeId] });
  };

  const rowByName = (name: string) =>
    (cards ?? []).find((r) => r.card.name.toLowerCase() === name.toLowerCase());

  return async (proposal: AgentProposal): Promise<void> => {
    if (proposal.kind === 'add' || proposal.kind === 'package') {
      const names = proposal.cards.map((c) => c.name);
      const { resolved } = await resolveCards(names);
      const entries = names
        .filter((n) => resolved[n])
        .map((n) => ({
          scryfallId: resolved[n].scryfallId,
          count: 1,
          maybeboard: proposal.kind === 'package',
          tags: [] as string[]
        }));
      if (entries.length) {
        await importCards(cubeId, {
          entries,
          tags: proposal.kind === 'package' ? [proposal.theme] : []
        });
      }
    } else if (proposal.kind === 'cut') {
      for (const cardRef of proposal.cards) {
        const row = rowByName(cardRef.name);
        if (row) await removeCubeCard(cubeId, row.id);
      }
    } else {
      for (const name of proposal.cards) {
        const row = rowByName(name);
        if (!row) continue;
        for (const tag of proposal.tags) await addCardTag(cubeId, row.id, tag);
      }
    }
    invalidate();
  };
}
```

**Step 2: Hover card chips** — add to `ChatSidebar.tsx` and use for assistant messages; restore the `cardNames: string[]` prop:

```tsx
function CardRefText({ text, cardNames }: { text: string; cardNames: string[] }) {
  if (!cardNames.length) return <>{text}</>;
  const escaped = [...cardNames]
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const parts = text.split(new RegExp(`(${escaped.join('|')})`, 'gi'));
  const lookup = new Map(cardNames.map((n) => [n.toLowerCase(), n]));
  return (
    <>
      {parts.map((part, i) =>
        lookup.has(part.toLowerCase()) ? (
          <span key={i} className="group relative font-semibold text-blue-800">
            {part}
            <span className="pointer-events-none absolute bottom-full left-0 z-30 hidden w-48 group-hover:block">
              <CardHoverImage name={lookup.get(part.toLowerCase())!} />
            </span>
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}
```

`CardHoverImage` needs the image URL — pass a `imageByName: Map<string, string>` prop instead of a separate component. Final prop shape for ChatSidebar:

```ts
{
  cubeId: number;
  cardNames: string[];              // for chip matching
  imageByName: Map<string, string>; // name (lowercase) -> imageNormal
  onAccept: (p: AgentProposal) => Promise<void>;
}
```

Simplify `CardRefText` accordingly — the hover popup is just:

```tsx
<img src={imageByName.get(part.toLowerCase()) ?? ''} alt={part} className="w-48 rounded-lg shadow-xl" />
```

(render the popup only when `imageByName.get(...)` is truthy). Assistant messages render `<CardRefText text={m.content} … />`; user messages stay plain.

**Step 3: Wire in App** — `client/src/App.tsx` fetches the cube's cards for the active cube (TanStack Query with `enabled: !Number.isNaN(cubeId)`, same `['cube-cards', cubeId]` key so it shares the cache with pages) and passes `cardNames`, `imageByName`, and `onAccept={useProposalActions(cubeId, cards)}` to `ChatSidebar`. Because hooks can't be called conditionally, extract a small `CubeAgent` component:

```tsx
function CubeAgent({ cubeId }: { cubeId: number }) {
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });
  const onAccept = useProposalActions(cubeId, cards);
  const names = useMemo(() => [...new Set((cards ?? []).map((r) => r.card.name))], [cards]);
  const imageByName = useMemo(
    () => new Map((cards ?? []).map((r) => [r.card.name.toLowerCase(), r.card.imageNormal])),
    [cards]
  );
  return <ChatSidebar key={cubeId} cubeId={cubeId} cardNames={names} imageByName={imageByName} onAccept={onAccept} />;
}
```

Rendered as `{!Number.isNaN(cubeId) && <CubeAgent cubeId={cubeId} />}`.

**Step 4: Right-click discuss** — in `client/src/components/CardTable.tsx`, on the card `<tr>` add:

```tsx
                onContextMenu={(e) => {
                  e.preventDefault();
                  agentBus.discuss(`Let's discuss ${row.card.name}.`);
                }}
```

(with `import { agentBus } from '../agentBus';`). In `client/src/components/CardDetail.tsx`, add under the board buttons:

```tsx
      <button
        type="button"
        onClick={() => agentBus.discuss(`Let's discuss ${row.card.name}.`)}
        className="mt-2 text-sm text-blue-700 underline"
      >
        Discuss with agent
      </button>
```

(with the same import.)

**Step 5: Update tests** — in `ChatSidebar.test.tsx`: render with the full prop set (`cardNames={['Lightning Bolt']}`, `imageByName={new Map([['lightning bolt', 'http://img']])}`, `onAccept={acceptSpy}`); add a third test: after receiving the add proposal, click Accept → `acceptSpy` called with the proposal and status flips to "accepted":

```tsx
  it('accept invokes the handler and marks the proposal', async () => {
    const acceptSpy = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasKey: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return jsonResponse({
          reply: 'ok',
          proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt' }] }]
        });
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar(acceptSpy);

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/ask the agent/i)).toBeInTheDocument());
    await userEvent.type(screen.getByPlaceholderText(/ask the agent/i), 'add bolt{Enter}');
    await waitFor(() => expect(screen.getByRole('button', { name: /accept/i })).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /accept/i }));
    await waitFor(() => expect(screen.getByText(/accepted/i)).toBeInTheDocument());
    expect(acceptSpy).toHaveBeenCalledWith({ kind: 'add', cards: [{ name: 'Lightning Bolt' }] });
  });
```

(update `renderSidebar` to accept the spy and pass all props).

**Step 6: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: proposal actions, card hover chips, discuss-with-agent`

---

## Task 7: Full verification + E2E

**Step 1:** `npm run test -w shared && npm run test -w server && npm run test -w client`; `npm run typecheck -w shared && npm run typecheck -w server`; `npm run build -w client`.

**Step 2: API-level E2E** (temp `DB_PATH`, no real Anthropic key):
- `GET /api/settings/agent` → `{ hasKey: false }`
- `POST /api/cubes/1/agent` → 400 (key gate works)
- `PUT /api/settings/agent` with a dummy key → `{ hasKey: true }`; GET confirms; the raw key never appears in any response
- `POST /api/cubes/1/agent` with dummy key → 502 with an error payload (graceful failure against the real Anthropic API with an invalid key — proves errors don't crash the app)

A real-key conversation is a manual test for the user (`npm run dev`, open Agent sidebar, save key, chat).

**Step 3: Commit** any fixes, then finish with superpowers:finishing-a-development-branch (merge to main per precedent).

---

## Exit criteria

- [ ] API key stored via settings UI, server-side only; client learns only `hasKey`
- [ ] Collapsible Agent sidebar on all cube pages; conversation with Claude proxied through the server
- [ ] Agent tools: get_cube, lookup_card, search_scryfall (read) + propose_add/cut/package/tags (proposals)
- [ ] System prompt grounded with cube name, size, color balance, curve, top tags
- [ ] Proposals render as accept/reject cards; accepted adds → main board, packages → maybeboard tagged with theme, cuts/tags via existing endpoints — all recorded in the changelog; the agent never mutates directly
- [ ] Card names in agent replies render as hover-preview chips; right-click a table row or use the flyout button to pre-load "discuss with agent"
- [ ] Agent/model errors return error payloads (400/502) and never break the rest of the app
- [ ] All workspace tests green; client build passes
