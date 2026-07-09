# Agent SDK Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the hand-rolled Anthropic Messages-API loop with the Claude Agent SDK, authenticated via a Claude Pro `claude setup-token` OAuth token.

**Architecture:** The 7 cube tools move into an in-process MCP server (`server/src/agent/tools.ts`) built with the SDK's `tool()`/`createSdkMcpServer()`. `runAgentTurn` becomes a wrapper around the SDK's `query()` with an injectable `runQuery` seam for tests. Conversation continuity uses SDK session resume: the route returns a `sessionId` the client echoes back. Settings store the OAuth token instead of an API key.

**Tech Stack:** `@anthropic-ai/claude-agent-sdk`, `zod`, Hono, Drizzle/SQLite, Vitest, React Query.

**Spec:** `docs/superpowers/specs/2026-07-07-agent-sdk-refactor-design.md`

## Global Constraints

- Model: `opus` (spec decision — not sonnet).
- `maxTurns: 8` (replaces `MAX_ITERATIONS`).
- `allowedTools`: exactly the 7 `mcp__cube__*` tools; all Claude Code built-ins in `disallowedTools`; no `canUseTool` callback.
- Auth: `CLAUDE_CODE_OAUTH_TOKEN` in the SDK subprocess env, sourced from the DB setting `claude_oauth_token`; `ANTHROPIC_API_KEY` must be removed from the subprocess env.
- Tests never spawn the real SDK subprocess.
- Work on branch `feat/agent-sdk`. Commit after every task.
- All server commands run from `server/`; workspace installs run from the repo root.

---

### Task 1: Dependencies

**Files:**
- Modify: `package-lock.json`, `server/package.json` (via npm)

**Interfaces:**
- Produces: `@anthropic-ai/claude-agent-sdk` and `zod` importable from `@cube/server`.

- [ ] **Step 1: Review pre-existing uncommitted package.json changes**

The working tree already has uncommitted edits to `package.json`, `package-lock.json`, and `server/package.json` from before this work.

Run: `git diff package.json server/package.json`

If the diff is anything other than trivial version/lockfile noise the user already knows about, STOP and ask the user whether to commit, stash, or discard it before installing new deps. Do not silently fold unknown changes into this task's commit.

- [ ] **Step 2: Install SDK + zod into the server workspace**

Run from repo root:

```powershell
npm install @anthropic-ai/claude-agent-sdk zod --workspace @cube/server
```

Expected: `server/package.json` gains both deps; lockfile updated.

- [ ] **Step 3: Verify import resolves**

Run from `server/`:

```powershell
npx tsx -e "import('@anthropic-ai/claude-agent-sdk').then(m => console.log(typeof m.query, typeof m.tool, typeof m.createSdkMcpServer))"
```

Expected: `function function function`

- [ ] **Step 4: Commit**

```powershell
git add package.json package-lock.json server/package.json
git commit -m "chore: add claude-agent-sdk and zod to server"
```

(Include the pre-existing package.json noise only if Step 1 confirmed it's safe.)

---

### Task 2: Cube tools module

**Files:**
- Create: `server/src/agent/tools.ts`
- Create: `server/src/agent/tools.test.ts`

**Interfaces:**
- Consumes: `resolveCard`, `toCardData` from `../cards`; `cardTagsForCube` from `../tags`; `fetchCardByName`, `searchScryfall` from `../scryfall/client`; Drizzle tables.
- Produces:
  - `cubeRows(db: Db, cubeId: number)` — moved verbatim from `agent.ts`
  - `createToolHandlers(db, cubeId, proposals: AgentProposal[], deps?: ToolDeps)` → object with async methods `get_cube()`, `lookup_card({name})`, `search_scryfall({query})`, `propose_add({cards})`, `propose_cut({cards})`, `propose_package({theme, cards})`, `propose_tags({cards, tags})`, each returning `Promise<string>`
  - `createCubeMcpServer(handlers)` → SDK MCP server config for `mcpServers: { cube: ... }`
  - `CUBE_TOOL_NAMES: string[]` — the 7 `mcp__cube__*` names
  - `interface ToolDeps { fetcher?: typeof fetchCardByName; search?: typeof searchScryfall }`

- [ ] **Step 1: Write the failing tests**

Create `server/src/agent/tools.test.ts`:

```typescript
import { describe, expect, it, vi } from 'vitest';
import type { AgentProposal } from '@cube/shared';
import { createDb } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { createToolHandlers, CUBE_TOOL_NAMES } from './tools';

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

function handlers(overrides: Parameters<typeof createToolHandlers>[3] = {}) {
  const { db, cubeId } = seedDb();
  const proposals: AgentProposal[] = [];
  return { h: createToolHandlers(db, cubeId, proposals, overrides), proposals };
}

describe('cube tool handlers', () => {
  it('get_cube returns the cube list as JSON', async () => {
    const { h } = handlers();
    const rows = JSON.parse(await h.get_cube());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: 'Lightning Bolt', mv: 1, colors: 'R', board: 'main' });
  });

  it('lookup_card returns card details from the db', async () => {
    const { h } = handlers({ fetcher: vi.fn() });
    const card = JSON.parse(await h.lookup_card({ name: 'Lightning Bolt' }));
    expect(card).toMatchObject({ name: 'Lightning Bolt', manaValue: 1, typeLine: 'Instant' });
  });

  it('lookup_card reports missing cards', async () => {
    const { h } = handlers({ fetcher: vi.fn().mockResolvedValue(null) });
    expect(await h.lookup_card({ name: 'Nonexistent' })).toContain('No card found');
  });

  it('search_scryfall delegates to the search dep', async () => {
    const search = vi.fn().mockResolvedValue([{ name: 'Tendrils of Agony' }]);
    const { h } = handlers({ search });
    const out = await h.search_scryfall({ query: 'o:storm' });
    expect(search).toHaveBeenCalledWith('o:storm');
    expect(out).toContain('Tendrils of Agony');
  });

  it('propose tools accumulate proposals and confirm', async () => {
    const { h, proposals } = handlers();
    const msg = await h.propose_package({
      theme: 'storm',
      cards: [{ name: 'Brain Freeze', reason: 'wincon' }]
    });
    await h.propose_add({ cards: [{ name: 'Ponder' }] });
    await h.propose_tags({ cards: ['Lightning Bolt'], tags: ['removal'] });
    expect(msg).toMatch(/recorded/i);
    expect(proposals).toEqual([
      { kind: 'package', theme: 'storm', cards: [{ name: 'Brain Freeze', reason: 'wincon' }] },
      { kind: 'add', cards: [{ name: 'Ponder' }] },
      { kind: 'tag', tags: ['removal'], cards: ['Lightning Bolt'] }
    ]);
  });
});

describe('CUBE_TOOL_NAMES', () => {
  it('lists all 7 namespaced tools', () => {
    expect([...CUBE_TOOL_NAMES].sort()).toEqual([
      'mcp__cube__get_cube',
      'mcp__cube__lookup_card',
      'mcp__cube__propose_add',
      'mcp__cube__propose_cut',
      'mcp__cube__propose_package',
      'mcp__cube__propose_tags',
      'mcp__cube__search_scryfall'
    ]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run from `server/`: `npx vitest run src/agent/tools.test.ts`
Expected: FAIL — `Cannot find module './tools'` (or equivalent).

- [ ] **Step 3: Implement `tools.ts`**

Create `server/src/agent/tools.ts`. `cubeRows` moves verbatim from `agent.ts`; handler bodies are the current `runTool` cases; descriptions are the current tool descriptions:

```typescript
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import type { AgentProposal, ProposalCard } from '@cube/shared';
import { resolveCard, toCardData } from '../cards';
import type { Db } from '../db/index';
import { cards, cubeCards } from '../db/schema';
import { fetchCardByName, searchScryfall } from '../scryfall/client';
import { cardTagsForCube } from '../tags';

export interface ToolDeps {
  fetcher?: typeof fetchCardByName;
  search?: typeof searchScryfall;
}

export function cubeRows(db: Db, cubeId: number) {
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

const PROPOSAL_ACK = 'Proposal recorded; shown to the user for review.';

export function createToolHandlers(
  db: Db,
  cubeId: number,
  proposals: AgentProposal[],
  deps: ToolDeps = {}
) {
  const fetcher = deps.fetcher ?? fetchCardByName;
  const search = deps.search ?? searchScryfall;
  return {
    get_cube: async () =>
      JSON.stringify(
        cubeRows(db, cubeId).map((r) => ({
          name: r.card.name,
          mv: r.card.manaValue,
          colors: r.card.colors.join('') || 'C',
          type: r.card.typeLine,
          rarity: r.card.rarity,
          board: r.board,
          tags: r.tags
        }))
      ),
    lookup_card: async ({ name }: { name: string }) => {
      const row = await resolveCard(db, name, fetcher);
      if (!row) return `No card found for "${name}".`;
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
    },
    search_scryfall: async ({ query }: { query: string }) => JSON.stringify(await search(query)),
    propose_add: async ({ cards: proposed }: { cards: ProposalCard[] }) => {
      proposals.push({ kind: 'add', cards: proposed });
      return PROPOSAL_ACK;
    },
    propose_cut: async ({ cards: proposed }: { cards: ProposalCard[] }) => {
      proposals.push({ kind: 'cut', cards: proposed });
      return PROPOSAL_ACK;
    },
    propose_package: async ({ theme, cards: proposed }: { theme: string; cards: ProposalCard[] }) => {
      proposals.push({ kind: 'package', theme, cards: proposed });
      return `Package ${PROPOSAL_ACK.toLowerCase()}`;
    },
    propose_tags: async ({ cards: names, tags }: { cards: string[]; tags: string[] }) => {
      proposals.push({ kind: 'tag', tags, cards: names });
      return `Tag ${PROPOSAL_ACK.toLowerCase()}`;
    }
  };
}

export type ToolHandlers = ReturnType<typeof createToolHandlers>;

const cardListShape = z.array(
  z.object({ name: z.string(), reason: z.string().optional() })
);

const asText = (text: string) => ({ content: [{ type: 'text' as const, text }] });

export function createCubeMcpServer(handlers: ToolHandlers) {
  return createSdkMcpServer({
    name: 'cube',
    version: '0.0.0',
    tools: [
      tool(
        'get_cube',
        'Read the full cube list: every card with mana value, colors, type, rarity, board, and tags.',
        {},
        async () => asText(await handlers.get_cube())
      ),
      tool(
        'lookup_card',
        'Look up a single Magic card by (fuzzy) name. Returns its details or "not found".',
        { name: z.string() },
        async (args) => asText(await handlers.lookup_card(args))
      ),
      tool(
        'search_scryfall',
        'Search Scryfall with full search syntax (e.g. "o:storm cmc<=3"). Returns up to 8 compact results.',
        { query: z.string() },
        async (args) => asText(await handlers.search_scryfall(args))
      ),
      tool(
        'propose_add',
        'Propose adding cards to the cube. The user reviews and accepts or rejects; you never change the cube directly.',
        { cards: cardListShape },
        async (args) => asText(await handlers.propose_add(args))
      ),
      tool(
        'propose_cut',
        'Propose cutting cards from the cube. The user reviews and accepts or rejects.',
        { cards: cardListShape },
        async (args) => asText(await handlers.propose_cut(args))
      ),
      tool(
        'propose_package',
        'Propose a themed package of cards. Accepted packages land on the maybeboard tagged with the theme.',
        { theme: z.string(), cards: cardListShape },
        async (args) => asText(await handlers.propose_package(args))
      ),
      tool(
        'propose_tags',
        'Propose adding tags to existing cube cards. The user reviews and accepts or rejects.',
        { cards: z.array(z.string()), tags: z.array(z.string()) },
        async (args) => asText(await handlers.propose_tags(args))
      )
    ]
  });
}

export const CUBE_TOOL_NAMES = [
  'get_cube',
  'lookup_card',
  'search_scryfall',
  'propose_add',
  'propose_cut',
  'propose_package',
  'propose_tags'
].map((n) => `mcp__cube__${n}`);
```

Note: if the installed SDK's `tool()` rejects a plain object shape and wants zod raw shapes only, the shapes above already are raw shapes (`{ name: z.string() }`) — do not wrap them in `z.object()`.

- [ ] **Step 4: Run tests to verify they pass**

Run from `server/`: `npx vitest run src/agent/tools.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```powershell
git add server/src/agent/tools.ts server/src/agent/tools.test.ts
git commit -m "feat: cube tools as in-process MCP server for Agent SDK"
```

---

### Task 3: Server rewire — agent core, route, settings, app deps

These files change together (one signature ripples through all of them), so this is one task with one commit.

**Files:**
- Rewrite: `server/src/agent/agent.ts`
- Delete: `server/src/agent/anthropic.ts`
- Rewrite: `server/src/agent/agent.test.ts`
- Modify: `server/src/routes/agent.ts`
- Modify: `server/src/routes/settings.ts`
- Modify: `server/src/app.ts`
- Rewrite: `server/src/routes/agent.test.ts`

**Interfaces:**
- Consumes: `createToolHandlers`, `createCubeMcpServer`, `CUBE_TOOL_NAMES`, `ToolDeps`, `cubeRows` from `./tools` (Task 2).
- Produces:
  - `type RunQuery = (args: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>`
  - `interface AgentDeps extends ToolDeps { token: string; runQuery?: RunQuery }`
  - `runAgentTurn(db, cubeId, message: string, sessionId: string | undefined, deps: AgentDeps): Promise<{ reply: string; proposals: AgentProposal[]; sessionId: string | null }>`
  - `AGENT_TOKEN_SETTING = 'claude_oauth_token'` from `routes/settings.ts`
  - Settings API: `GET /api/settings/agent` → `{ hasToken: boolean }`; `PUT` body `{ token: string }`
  - Agent API: `POST /api/cubes/:cubeId/agent` body `{ message: string, sessionId?: string }` → `{ reply, proposals, sessionId }`
  - `AppDeps.runQuery?: RunQuery` (replaces `AppDeps.callModel`)

- [ ] **Step 1: Rewrite `server/src/agent/agent.test.ts` (failing tests first)**

```typescript
import { describe, expect, it, vi } from 'vitest';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { createDb } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { runAgentTurn, type RunQuery } from './agent';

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

const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;
const init = (sessionId: string) => msg({ type: 'system', subtype: 'init', session_id: sessionId });
const success = (result: string) => msg({ type: 'result', subtype: 'success', result });
const assistantText = (text: string) =>
  msg({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

function fakeQuery(...messages: SDKMessage[]) {
  const calls: { prompt: string; options: Options }[] = [];
  const runQuery: RunQuery = (args) => {
    calls.push(args);
    return (async function* () {
      for (const m of messages) yield m;
    })();
  };
  return { runQuery, calls };
}

describe('runAgentTurn', () => {
  it('runs a locked-down opus query grounded in the cube', async () => {
    const { db, cubeId } = seedDb();
    const { runQuery, calls } = fakeQuery(init('s1'), success('Hello!'));

    const result = await runAgentTurn(db, cubeId, 'hi', undefined, { token: 'tok', runQuery });

    expect(result).toEqual({ reply: 'Hello!', proposals: [], sessionId: 's1' });
    const { prompt, options } = calls[0];
    expect(prompt).toBe('hi');
    expect(options.systemPrompt).toContain('Test Cube');
    expect(options.systemPrompt).toContain('1 cards');
    expect(options.model).toBe('opus');
    expect(options.maxTurns).toBe(8);
    expect([...(options.allowedTools ?? [])].sort()).toEqual([
      'mcp__cube__get_cube',
      'mcp__cube__lookup_card',
      'mcp__cube__propose_add',
      'mcp__cube__propose_cut',
      'mcp__cube__propose_package',
      'mcp__cube__propose_tags',
      'mcp__cube__search_scryfall'
    ]);
    expect(options.disallowedTools).toEqual(
      expect.arrayContaining(['Bash', 'Read', 'Write', 'Edit', 'WebFetch', 'WebSearch'])
    );
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe('tok');
    expect(options.env?.ANTHROPIC_API_KEY).toBeUndefined();
    expect(options.resume).toBeUndefined();
    expect(options.mcpServers).toHaveProperty('cube');
  });

  it('resumes an existing session', async () => {
    const { db, cubeId } = seedDb();
    const { runQuery, calls } = fakeQuery(init('s2'), success('ok'));

    const result = await runAgentTurn(db, cubeId, 'more', 'prev-session', {
      token: 'tok',
      runQuery
    });

    expect(calls[0].options.resume).toBe('prev-session');
    expect(result.sessionId).toBe('s2');
  });

  it('falls back to the last assistant text when the result is not success', async () => {
    const { db, cubeId } = seedDb();
    const { runQuery } = fakeQuery(
      init('s3'),
      assistantText('Partial answer.'),
      msg({ type: 'result', subtype: 'error_max_turns' })
    );

    const result = await runAgentTurn(db, cubeId, 'hi', undefined, { token: 'tok', runQuery });
    expect(result.reply).toBe('Partial answer.');
  });

  it('throws when the query fails with no text at all', async () => {
    const { db, cubeId } = seedDb();
    const { runQuery } = fakeQuery(init('s4'), msg({ type: 'result', subtype: 'error_during_execution' }));

    await expect(
      runAgentTurn(db, cubeId, 'hi', undefined, { token: 'tok', runQuery })
    ).rejects.toThrow(/error_during_execution/);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run from `server/`: `npx vitest run src/agent/agent.test.ts`
Expected: FAIL — `runAgentTurn` signature mismatch / `RunQuery` not exported.

- [ ] **Step 3: Rewrite `server/src/agent/agent.ts`**

```typescript
import { eq } from 'drizzle-orm';
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { colorBalance, manaCurve, type AgentProposal, type AnalysisRow } from '@cube/shared';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';
import { createCubeMcpServer, createToolHandlers, cubeRows, CUBE_TOOL_NAMES, type ToolDeps } from './tools';

export const AGENT_MODEL = 'opus';
const MAX_TURNS = 8;

const DISALLOWED_BUILTINS = [
  'Bash',
  'BashOutput',
  'Edit',
  'ExitPlanMode',
  'Glob',
  'Grep',
  'KillShell',
  'NotebookEdit',
  'Read',
  'SlashCommand',
  'Task',
  'TodoWrite',
  'WebFetch',
  'WebSearch',
  'Write'
];

export type RunQuery = (args: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

export interface AgentDeps extends ToolDeps {
  token: string;
  runQuery?: RunQuery;
}

export interface AgentTurnResult {
  reply: string;
  proposals: AgentProposal[];
  sessionId: string | null;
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
  message: string,
  sessionId: string | undefined,
  deps: AgentDeps
): Promise<AgentTurnResult> {
  const runQuery = deps.runQuery ?? ((args: { prompt: string; options: Options }) => query(args));
  const proposals: AgentProposal[] = [];
  const handlers = createToolHandlers(db, cubeId, proposals, deps);

  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string')
  );
  delete env.ANTHROPIC_API_KEY;
  env.CLAUDE_CODE_OAUTH_TOKEN = deps.token;

  const options: Options = {
    systemPrompt: buildSystemPrompt(db, cubeId),
    model: AGENT_MODEL,
    maxTurns: MAX_TURNS,
    mcpServers: { cube: createCubeMcpServer(handlers) },
    allowedTools: [...CUBE_TOOL_NAMES],
    disallowedTools: [...DISALLOWED_BUILTINS],
    settingSources: [],
    env,
    ...(sessionId ? { resume: sessionId } : {})
  };

  let newSessionId: string | null = sessionId ?? null;
  let lastText = '';
  let reply = '';

  for await (const m of runQuery({ prompt: message, options })) {
    if (m.type === 'system' && m.subtype === 'init') {
      newSessionId = m.session_id;
    } else if (m.type === 'assistant') {
      const text = m.message.content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => b.text)
        .join('\n');
      if (text) lastText = text;
    } else if (m.type === 'result') {
      if (m.subtype === 'success') {
        reply = m.result;
      } else if (lastText) {
        reply = lastText;
      } else {
        throw new Error(`agent failed: ${m.subtype}`);
      }
    }
  }

  return { reply, proposals, sessionId: newSessionId };
}
```

Then delete the old client: `git rm server/src/agent/anthropic.ts`

Note on types: if the installed SDK's `SDKMessage` union narrows differently (field names like `session_id` vs `sessionId`, or `m.message.content` typing), follow the compiler — the wire shapes above match the SDK's documented `SDKSystemMessage` (`session_id`), `SDKAssistantMessage` (`.message.content`), and `SDKResultMessage` (`.subtype`, `.result`). Do not invent new field names; check `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` if unsure.

- [ ] **Step 4: Update `server/src/routes/settings.ts`**

```typescript
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { settings } from '../db/schema';

export const AGENT_TOKEN_SETTING = 'claude_oauth_token';

export function getSetting(db: Db, key: string): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
}

export function settingsRoutes(db: Db) {
  const app = new Hono();

  app.get('/agent', (c) => c.json({ hasToken: getSetting(db, AGENT_TOKEN_SETTING) !== null }));

  app.put('/agent', async (c) => {
    const body = await c.req.json<{ token?: string }>();
    const token = body.token?.trim();
    if (!token) return c.json({ error: 'token is required' }, 400);
    db.insert(settings)
      .values({ key: AGENT_TOKEN_SETTING, value: token })
      .onConflictDoUpdate({ target: settings.key, set: { value: token } })
      .run();
    return c.json({ hasToken: true });
  });

  return app;
}
```

(The old `anthropic_api_key` row becomes orphaned — `hasToken` reads false until the user pastes a setup-token. That is the intended first-run behavior.)

- [ ] **Step 5: Update `server/src/routes/agent.ts`**

```typescript
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { runAgentTurn, type AgentDeps } from '../agent/agent';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';
import { fetchCardByName, searchScryfall } from '../scryfall/client';
import { AGENT_TOKEN_SETTING, getSetting } from './settings';

export function agentRoutes(
  db: Db,
  deps: {
    runQuery?: AgentDeps['runQuery'];
    fetcher?: typeof fetchCardByName;
    search?: typeof searchScryfall;
  } = {}
) {
  const app = new Hono();

  app.post('/:cubeId/agent', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const token = getSetting(db, AGENT_TOKEN_SETTING);
    if (!token)
      return c.json({ error: 'No Claude token configured. Set one in agent settings.' }, 400);
    const body = await c.req.json<{ message?: string; sessionId?: string }>();
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) return c.json({ error: 'message is required' }, 400);
    try {
      const result = await runAgentTurn(db, cubeId, message, body.sessionId, {
        token,
        runQuery: deps.runQuery,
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

- [ ] **Step 6: Update `server/src/app.ts`**

Replace the `callModel` dep with `runQuery`:

```typescript
import type { AgentDeps } from './agent/agent';

export interface AppDeps {
  fetchCard?: typeof fetchCardByName;
  autocomplete?: typeof autocompleteNames;
  runQuery?: AgentDeps['runQuery'];
  fetchImage?: ImageFetcher;
}
```

and in `createApp`:

```typescript
app.route('/api/cubes', agentRoutes(db, { runQuery: deps.runQuery, fetcher: deps.fetchCard }));
```

- [ ] **Step 7: Rewrite `server/src/routes/agent.test.ts`**

```typescript
import { describe, expect, it, vi } from 'vitest';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AgentDeps } from '../agent/agent';
import { createApp } from '../app';
import { createDb } from '../db/index';

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;

function successQuery(reply: string, sessionId = 'sess-1'): AgentDeps['runQuery'] {
  return () =>
    (async function* () {
      yield msg({ type: 'system', subtype: 'init', session_id: sessionId });
      yield msg({ type: 'result', subtype: 'success', result: reply });
    })();
}

function setup(runQuery: AgentDeps['runQuery'] = successQuery('ok')) {
  const app = createApp(createDb(':memory:'), {
    fetchCard: vi.fn(),
    autocomplete: vi.fn(),
    runQuery
  });
  return { app };
}

async function seed(app: ReturnType<typeof setup>['app'], withToken = true) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  if (withToken) {
    await app.request('/api/settings/agent', json({ token: 'sk-ant-oat-test' }, 'PUT'));
  }
  return cube.id as number;
}

describe('agent route', () => {
  it('400s when no token is configured', async () => {
    const { app } = setup();
    const cubeId = await seed(app, false);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'hi' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/token/i);
  });

  it('400s when message is missing', async () => {
    const { app } = setup();
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({}));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/message/i);
  });

  it('runs a turn and returns reply, proposals, and sessionId', async () => {
    const { app } = setup(successQuery('Consider more removal.', 'sess-42'));
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'advice?' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      reply: 'Consider more removal.',
      proposals: [],
      sessionId: 'sess-42'
    });
  });

  it('502s with an error payload when the query fails', async () => {
    const failing: AgentDeps['runQuery'] = () =>
      (async function* () {
        throw new Error('Claude usage limit reached');
        yield msg({});
      })();
    const { app } = setup(failing);
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'hi' }));
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/usage limit/i);
  });

  it('404s on unknown cube', async () => {
    const { app } = setup();
    expect((await app.request('/api/cubes/9/agent', json({ message: 'hi' }))).status).toBe(404);
  });
});
```

- [ ] **Step 8: Run the full server suite and typecheck**

Run from `server/`:

```powershell
npx vitest run
npx tsc --noEmit
```

Expected: all tests PASS; typecheck clean. If `Options` fields (`settingSources`, `env`, `resume`) or `SDKMessage` narrowing produce type errors, fix against `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts` — keep the same runtime behavior.

- [ ] **Step 9: Commit**

```powershell
git add -A server/src
git commit -m "feat: run cube agent through Claude Agent SDK with session resume"
```

---

### Task 4: Client — API contract + ChatSidebar

**Files:**
- Modify: `client/src/api.ts:96-103`
- Modify: `client/src/components/ChatSidebar.tsx`

**Interfaces:**
- Consumes: `GET /api/settings/agent` → `{ hasToken }`; `PUT` body `{ token }`; `POST /api/cubes/:cubeId/agent` body `{ message, sessionId? }` → `{ reply, proposals, sessionId }` (Task 3).
- Produces: `getAgentSettings()`, `setAgentToken(token)`, `agentChat(cubeId, message, sessionId?)` in `client/src/api.ts`.

- [ ] **Step 1: Update `client/src/api.ts`**

Replace the three agent functions:

```typescript
export const getAgentSettings = () => req<{ hasToken: boolean }>('/api/settings/agent');
export const setAgentToken = (token: string) =>
  req<{ hasToken: boolean }>('/api/settings/agent', {
    method: 'PUT',
    body: JSON.stringify({ token })
  });
export const agentChat = (cubeId: number, message: string, sessionId?: string | null) =>
  req<{ reply: string; proposals: AgentProposal[]; sessionId: string | null }>(
    `/api/cubes/${cubeId}/agent`,
    { method: 'POST', body: JSON.stringify({ message, sessionId: sessionId ?? undefined }) }
  );
```

- [ ] **Step 2: Update `ChatSidebar.tsx`**

Changes (keep everything else as-is):

1. Import `setAgentToken` instead of `setAgentKey`.
2. Add session state next to the existing history state:

```typescript
const [sessionId, setSessionId] = useState<string | null>(null);
```

3. Replace the `saveKey` mutation (rename to `saveToken`; update the two usages in the form):

```typescript
const saveToken = useMutation({
  mutationFn: (token: string) => setAgentToken(token),
  onSuccess: () => queryClient.invalidateQueries({ queryKey: ['agent-settings'] })
});
```

4. Replace the `send` mutation and `submit`:

```typescript
const send = useMutation({
  mutationFn: (message: string) => agentChat(cubeId, message, sessionId),
  onSuccess: (result) => {
    setSessionId(result.sessionId);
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
  setHistory((h) => [...h, { role: 'user', content }]);
  setInput('');
  send.mutate(content);
};
```

5. Gate on `!agentSettings.hasToken` (was `hasKey`) and update the first-run form copy:

```tsx
<p>
  Run <code>claude setup-token</code> in a terminal (requires Claude Code and a Pro/Max
  subscription), then paste the token here. It is stored on the local server and never
  sent to the browser again.
</p>
<input
  value={keyInput}
  onChange={(e) => setKeyInput(e.target.value)}
  type="password"
  placeholder="sk-ant-oat…"
  className="w-full rounded border px-2 py-1"
/>
<button type="submit" className="rounded bg-blue-600 px-3 py-1 text-white">
  Save token
</button>
{saveToken.isError && <p className="text-red-600">{saveToken.error.message}</p>}
```

(The form's `onSubmit` calls `saveToken.mutate(keyInput.trim())`.)

- [ ] **Step 3: Typecheck and test the client**

Run from `client/`:

```powershell
npx tsc --noEmit
npx vitest run
```

Expected: clean / PASS. If `ChatMessage` is now unused in either file, remove the unused import.

- [ ] **Step 4: Commit**

```powershell
git add client/src/api.ts client/src/components/ChatSidebar.tsx
git commit -m "feat: session-based agent chat and setup-token settings in client"
```

---

### Task 5: Full verification

**Files:** none (verification only; fix-ups as needed)

- [ ] **Step 1: Full test suites + typechecks**

From repo root:

```powershell
npm test --workspaces --if-present
npm run typecheck --workspaces --if-present
```

Expected: all green.

- [ ] **Step 2: End-to-end with the real SDK**

1. Start the app (`npm run dev` in `server/`, and the client dev server if separate).
2. In the ChatSidebar: confirm the first-run form asks for a setup-token. Paste the user's real `claude setup-token` value (the user runs `claude setup-token` themselves — never log or echo the token).
3. Send "What's in my cube?" — expect a grounded reply (tool use of `get_cube`), no filesystem/shell activity.
4. Send a follow-up referencing the first answer — expect continuity (session resume working).
5. Ask for suggestions — expect proposals rendered with accept/reject buttons.

Expected: replies arrive; proposals work; server log shows no errors. This step requires the user at the keyboard for the token — coordinate with them.

- [ ] **Step 3: Commit any verification fixes**

```powershell
git add -A
git commit -m "fix: post-verification adjustments for Agent SDK integration"
```

(Skip if nothing changed.)
