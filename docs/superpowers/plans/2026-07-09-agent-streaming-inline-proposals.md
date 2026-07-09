# Agent Streaming + Inline Proposals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stream agent turns (thinking, tool activity, reply text) to the ChatSidebar via SSE, and render proposals inline in the chat timeline instead of pinned at the bottom.

**Architecture:** `runAgentTurn` emits `AgentStreamEvent`s through an optional `onEvent` callback fed by the SDK's `includePartialMessages` stream events. The agent route wraps the turn in Hono's `streamSSE`. The client reads the SSE body with a fetch `ReadableStream`, updates a transient `live` view while streaming, and keeps one ordered `items` timeline (messages + proposals interleaved).

**Tech Stack:** `@anthropic-ai/claude-agent-sdk` stream events, Hono `streamSSE`, fetch ReadableStream, React state, Vitest.

**Spec:** `docs/superpowers/specs/2026-07-09-agent-streaming-inline-proposals-design.md`

## Global Constraints

- `AgentStreamEvent` = `{type:'thinking', text:string}` | `{type:'text', text:string}` | `{type:'tool', name:string}` — exactly these three, exported from `server/src/agent/agent.ts`.
- SSE frames use `event:` = the event type and `data:` = the JSON event object; terminal frames are `event: done` (data `{reply, proposals, sessionId}`) and `event: error` (data `{error: string}`).
- Pre-stream validations keep their existing JSON status responses: 404 unknown cube, 400 missing token (`/token/i`), 400 missing message (`/message/i`).
- Tool labels client-side: get_cube "Reading cube…", lookup_card "Looking up card…", search_scryfall "Searching Scryfall…", propose_add "Proposing additions…", propose_cut "Proposing cuts…", propose_package "Proposing a package…", propose_tags "Proposing tags…" (strip the `mcp__cube__` prefix; unknown names fall back to the raw name).
- Tests never spawn the real SDK subprocess.
- Known pre-existing server typecheck errors (drizzle.config.ts TS2305, routes/proxies.ts TS2769) are out of scope; the gate is NO NEW errors. Client/shared typecheck must be fully clean.
- Work on branch `feat/agent-sdk`. Commit after every task.

---

### Task 1: Server streaming — onEvent + SSE route

**Files:**
- Modify: `server/src/agent/agent.ts`
- Modify: `server/src/agent/agent.test.ts`
- Modify: `server/src/routes/agent.ts`
- Modify: `server/src/routes/agent.test.ts`

**Interfaces:**
- Consumes: existing `runAgentTurn`, `RunQuery`, `AgentDeps` from the Agent SDK refactor.
- Produces:
  - `export type AgentStreamEvent = { type: 'thinking'; text: string } | { type: 'text'; text: string } | { type: 'tool'; name: string }` (agent.ts)
  - `AgentDeps.onEvent?: (event: AgentStreamEvent) => void`
  - Agent route responds `text/event-stream` on success with `thinking|text|tool` frames then `done` `{reply, proposals, sessionId}`, or in-band `error` frame `{error}` on failure.

- [ ] **Step 1: Add failing test to `server/src/agent/agent.test.ts`**

Add to the existing describe block (reuse the existing `seedDb`, `msg`, `init`, `success`, `fakeQuery` helpers; import `AgentStreamEvent` from './agent'):

```typescript
  it('emits stream events for thinking, tool use, and text', async () => {
    const { db, cubeId } = seedDb();
    const streamEvent = (event: Record<string, unknown>) =>
      msg({ type: 'stream_event', event });
    const { runQuery, calls } = fakeQuery(
      init('s5'),
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'thinking', thinking: '' }
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: 'Let me check the cube.' }
      }),
      streamEvent({
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'tool_use', id: 't1', name: 'mcp__cube__get_cube', input: {} }
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 2,
        delta: { type: 'text_delta', text: 'Your cube has' }
      }),
      success('Your cube has 1 card.')
    );

    const events: AgentStreamEvent[] = [];
    const result = await runAgentTurn(db, cubeId, 'hi', undefined, {
      token: 'tok',
      runQuery,
      onEvent: (e) => events.push(e)
    });

    expect(events).toEqual([
      { type: 'thinking', text: 'Let me check the cube.' },
      { type: 'tool', name: 'mcp__cube__get_cube' },
      { type: 'text', text: 'Your cube has' }
    ]);
    expect(result.reply).toBe('Your cube has 1 card.');
    expect(calls[0].options.includePartialMessages).toBe(true);
  });
```

- [ ] **Step 2: Run to verify failure**

Run from `server/`: `npx vitest run src/agent/agent.test.ts`
Expected: FAIL — `AgentStreamEvent` not exported / `includePartialMessages` undefined.

- [ ] **Step 3: Implement in `server/src/agent/agent.ts`**

Add the exported type and the `onEvent` dep:

```typescript
export type AgentStreamEvent =
  | { type: 'thinking'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string };

export interface AgentDeps extends ToolDeps {
  token: string;
  runQuery?: RunQuery;
  onEvent?: (event: AgentStreamEvent) => void;
}
```

Add `includePartialMessages: true,` to the `options` object construction.

Add a `stream_event` branch to the message loop (alongside the existing `system`/`assistant`/`result` branches):

```typescript
    } else if (m.type === 'stream_event') {
      const ev = m.event;
      if (ev.type === 'content_block_start' && ev.content_block.type === 'tool_use') {
        deps.onEvent?.({ type: 'tool', name: ev.content_block.name });
      } else if (ev.type === 'content_block_delta') {
        if (ev.delta.type === 'text_delta') {
          deps.onEvent?.({ type: 'text', text: ev.delta.text });
        } else if (ev.delta.type === 'thinking_delta') {
          deps.onEvent?.({ type: 'thinking', text: ev.delta.thinking });
        }
      }
    }
```

If the installed SDK's `SDKPartialAssistantMessage`/raw-event types differ (field names, union narrowing), adapt minimally against `node_modules/@anthropic-ai/claude-agent-sdk/sdk.d.ts`, keeping identical runtime behavior — document any adaptation.

- [ ] **Step 4: Run to verify pass**

Run from `server/`: `npx vitest run src/agent/agent.test.ts`
Expected: PASS (all tests including the new one).

- [ ] **Step 5: Add failing SSE route tests to `server/src/routes/agent.test.ts`**

Add this helper near the top of the file:

```typescript
function parseSSE(text: string): { event: string; data: Record<string, unknown> }[] {
  return text
    .split(/\n\n/)
    .filter((frame) => frame.includes('data:'))
    .map((frame) => ({
      event: /event: (.+)/.exec(frame)?.[1] ?? 'message',
      data: JSON.parse(/data: (.+)/.exec(frame)![1]) as Record<string, unknown>
    }));
}
```

Replace the existing `'runs a turn and returns reply, proposals, and sessionId'` test and the 502 test with:

```typescript
  it('streams a turn as SSE ending with a done frame', async () => {
    const { app } = setup(successQuery('Consider more removal.', 'sess-42'));
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'advice?' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const frames = parseSSE(await res.text());
    expect(frames.at(-1)).toEqual({
      event: 'done',
      data: { reply: 'Consider more removal.', proposals: [], sessionId: 'sess-42' }
    });
  });

  it('forwards stream events as SSE frames before done', async () => {
    const streaming: AgentDeps['runQuery'] = () =>
      (async function* () {
        yield msg({ type: 'system', subtype: 'init', session_id: 's1' });
        yield msg({
          type: 'stream_event',
          event: {
            type: 'content_block_start',
            index: 0,
            content_block: { type: 'tool_use', id: 't1', name: 'mcp__cube__get_cube', input: {} }
          }
        });
        yield msg({
          type: 'stream_event',
          event: {
            type: 'content_block_delta',
            index: 1,
            delta: { type: 'text_delta', text: 'Hello' }
          }
        });
        yield msg({ type: 'result', subtype: 'success', result: 'Hello there.' });
      })();
    const { app } = setup(streaming);
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'hi' }));
    const frames = parseSSE(await res.text());
    expect(frames).toEqual([
      { event: 'tool', data: { type: 'tool', name: 'mcp__cube__get_cube' } },
      { event: 'text', data: { type: 'text', text: 'Hello' } },
      {
        event: 'done',
        data: { reply: 'Hello there.', proposals: [], sessionId: 's1' }
      }
    ]);
  });

  it('reports query failure as an in-band error frame', async () => {
    const failing: AgentDeps['runQuery'] = () =>
      (async function* () {
        throw new Error('Claude usage limit reached');
        yield msg({});
      })();
    const { app } = setup(failing);
    const cubeId = await seed(app);
    const res = await app.request(`/api/cubes/${cubeId}/agent`, json({ message: 'hi' }));
    expect(res.status).toBe(200);
    const frames = parseSSE(await res.text());
    expect(frames.at(-1)?.event).toBe('error');
    expect(String((frames.at(-1)?.data as { error: string }).error)).toMatch(/usage limit/i);
  });
```

Keep the 400-no-token, 400-no-message, and 404-unknown-cube tests exactly as they are — those paths still return JSON.

- [ ] **Step 6: Run to verify failure**

Run from `server/`: `npx vitest run src/routes/agent.test.ts`
Expected: FAIL — response is JSON, not `text/event-stream`.

- [ ] **Step 7: Convert the route to SSE in `server/src/routes/agent.ts`**

```typescript
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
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

    return streamSSE(c, async (stream) => {
      let chain = Promise.resolve();
      const emit = (event: string, data: unknown) => {
        chain = chain.then(() => stream.writeSSE({ event, data: JSON.stringify(data) }));
        return chain;
      };
      try {
        const result = await runAgentTurn(db, cubeId, message, body.sessionId, {
          token,
          runQuery: deps.runQuery,
          fetcher: deps.fetcher,
          search: deps.search,
          onEvent: (e) => void emit(e.type, e)
        });
        await emit('done', result);
      } catch (err) {
        await emit('error', { error: err instanceof Error ? err.message : 'agent error' });
      }
    });
  });

  return app;
}
```

- [ ] **Step 8: Run full server suite + typecheck**

Run from `server/`: `npx vitest run` then `npx tsc --noEmit`
Expected: all tests PASS; only the 2 known pre-existing typecheck errors.

- [ ] **Step 9: Commit**

```powershell
git add server/src/agent/agent.ts server/src/agent/agent.test.ts server/src/routes/agent.ts server/src/routes/agent.test.ts
git commit -m "feat: stream agent turns over SSE (thinking, tools, text)"
```

---

### Task 2: Client — streaming reader + unified timeline

**Files:**
- Modify: `client/src/api.ts`
- Modify: `client/src/components/ChatSidebar.tsx`
- Modify: `client/src/components/ChatSidebar.test.tsx`

**Interfaces:**
- Consumes: the SSE contract from Task 1 (`thinking|text|tool` frames, `done` `{reply, proposals, sessionId}`, `error` `{error}`; JSON 400/404 before streaming).
- Produces:
  - `client/src/api.ts`: `export interface AgentStreamHandlers { onThinking?: (text: string) => void; onText?: (text: string) => void; onTool?: (name: string) => void }` and `agentChat(cubeId: number, message: string, sessionId: string | null, handlers?: AgentStreamHandlers): Promise<{ reply: string; proposals: AgentProposal[]; sessionId: string | null }>`

- [ ] **Step 1: Rewrite `agentChat` in `client/src/api.ts`**

Replace the existing `agentChat` (keep `getAgentSettings`/`setAgentToken` as-is):

```typescript
export interface AgentStreamHandlers {
  onThinking?: (text: string) => void;
  onText?: (text: string) => void;
  onTool?: (name: string) => void;
}

export interface AgentTurnResult {
  reply: string;
  proposals: AgentProposal[];
  sessionId: string | null;
}

export async function agentChat(
  cubeId: number,
  message: string,
  sessionId: string | null,
  handlers: AgentStreamHandlers = {}
): Promise<AgentTurnResult> {
  const res = await fetch(`/api/cubes/${cubeId}/agent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message, sessionId: sessionId ?? undefined })
  });
  if (!res.ok || !res.body) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: AgentTurnResult | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const event = /^event: (.+)$/m.exec(frame)?.[1];
      const dataLine = /^data: (.+)$/m.exec(frame)?.[1];
      if (!dataLine) continue;
      const data = JSON.parse(dataLine);
      if (event === 'thinking') handlers.onThinking?.(data.text);
      else if (event === 'text') handlers.onText?.(data.text);
      else if (event === 'tool') handlers.onTool?.(data.name);
      else if (event === 'done') result = data as AgentTurnResult;
      else if (event === 'error') throw new Error(String(data.error ?? 'agent error'));
    }
    if (done) break;
  }
  if (!result) throw new Error('stream ended without a result');
  return result;
}
```

- [ ] **Step 2: Rework `ChatSidebar.tsx` to a unified timeline + live block**

State changes — replace the `history` and `proposals` states with:

```typescript
type ChatItem =
  | { type: 'user'; content: string }
  | { type: 'assistant'; content: string }
  | { type: 'proposal'; proposal: AgentProposal; status: 'pending' | 'accepted' | 'rejected' };

interface LiveTurn {
  thinking: string;
  text: string;
  tools: string[];
}

const [items, setItems] = useState<ChatItem[]>([]);
const [live, setLive] = useState<LiveTurn | null>(null);
```

Tool labels (module-level constants):

```typescript
const TOOL_LABELS: Record<string, string> = {
  get_cube: 'Reading cube…',
  lookup_card: 'Looking up card…',
  search_scryfall: 'Searching Scryfall…',
  propose_add: 'Proposing additions…',
  propose_cut: 'Proposing cuts…',
  propose_package: 'Proposing a package…',
  propose_tags: 'Proposing tags…'
};
const toolLabel = (name: string) => TOOL_LABELS[name.replace('mcp__cube__', '')] ?? name;
```

Send mutation and submit:

```typescript
const send = useMutation({
  mutationFn: (message: string) =>
    agentChat(cubeId, message, sessionId, {
      onThinking: (t) => setLive((l) => l && { ...l, thinking: l.thinking + t }),
      onText: (t) => setLive((l) => l && { ...l, text: l.text + t }),
      onTool: (name) => setLive((l) => l && { ...l, tools: [...l.tools, name] })
    }),
  onSuccess: (result) => {
    setSessionId(result.sessionId);
    setItems((list) => [
      ...list,
      { type: 'assistant', content: result.reply },
      ...result.proposals.map(
        (proposal) => ({ type: 'proposal', proposal, status: 'pending' }) as const
      )
    ]);
  },
  onSettled: () => setLive(null)
});

const submit = () => {
  const content = input.trim();
  if (!content || send.isPending) return;
  setItems((list) => [...list, { type: 'user', content }]);
  setLive({ thinking: '', text: '', tools: [] });
  setInput('');
  send.mutate(content);
};
```

Resolve works on timeline indices:

```typescript
const resolve = async (index: number, accept: boolean) => {
  const item = items[index];
  if (!item || item.type !== 'proposal' || item.status !== 'pending') return;
  if (accept && onAccept) await onAccept(item.proposal);
  setItems((list) =>
    list.map((it, i) =>
      i === index && it.type === 'proposal'
        ? { ...it, status: accept ? 'accepted' : 'rejected' }
        : it
    )
  );
};
```

Rendering — replace the `history.map(...)` block and the trailing `proposals.map(...)` block with one `items.map((item, i) => ...)` that renders: user/assistant items exactly as messages render today (assistant through `CardRefText`), and proposal items using the existing proposal-card JSX (bound to `item.proposal`/`item.status`, `resolve(i, ...)`). After the items list, when `send.isPending && live`, render the live block in place of the old "Thinking…" indicator:

```tsx
{send.isPending && live && (
  <div className="mr-6 space-y-1 rounded-lg bg-gray-100 px-3 py-2">
    {live.tools.map((name, i) => (
      <p key={i} className="text-xs text-gray-500">
        ⚙ {toolLabel(name)}
      </p>
    ))}
    {live.thinking && (
      <p className="whitespace-pre-wrap text-xs italic text-gray-400">{live.thinking}</p>
    )}
    {live.text ? (
      <p className="whitespace-pre-wrap">{live.text}</p>
    ) : (
      !live.tools.length && !live.thinking && <p className="text-gray-400">Thinking…</p>
    )}
  </div>
)}
```

Update anything previously derived from the old arrays: the auto-scroll effect deps become `[items, live]`; any `cardNames`/`imageByName` derivation over proposals now filters `items` for proposal entries; the send-error display stays as-is. Remove now-unused imports (e.g. `ChatMessage` if unused).

- [ ] **Step 3: Update `client/src/components/ChatSidebar.test.tsx`**

Adapt the existing mock of `agentChat` to the new signature `(cubeId, message, sessionId, handlers)`. Keep the three existing test behaviors (token save; message → reply + proposal rendered; accept flow) with assertions adjusted to the new call shape. Add one new test for inline ordering:

```typescript
it('keeps proposals inline in the timeline', async () => {
  // First turn returns a proposal, second turn returns plain text.
  // After both turns, assert the DOM order is:
  // user1, assistant1, proposal card, user2, assistant2 —
  // i.e. the proposal card appears BEFORE the second user message.
});
```

Implement it with the same render/mock utilities the file already uses: mock `agentChat` to resolve `{ reply: 'r1', proposals: [pkg], sessionId: 's1' }` on the first call and `{ reply: 'r2', proposals: [], sessionId: 's2' }` on the second, drive two submits, then compare `compareDocumentPosition` (or index order within `container.textContent`) between the proposal card text and the second message text. Also assert the second call received `sessionId: 's1'`.

- [ ] **Step 4: Run client tests + typecheck**

Run from `client/`: `npx vitest run` then `npx tsc --noEmit`
Expected: all PASS / clean.

- [ ] **Step 5: Commit**

```powershell
git add client/src/api.ts client/src/components/ChatSidebar.tsx client/src/components/ChatSidebar.test.tsx
git commit -m "feat: live streaming chat view and inline proposal timeline"
```

---

### Task 3: Full verification

- [ ] **Step 1: All suites + typechecks**

From repo root: `npm test --workspaces --if-present` (expect green) and per-workspace `npx tsc --noEmit` (client + shared clean; server only the 2 known pre-existing errors).

- [ ] **Step 2: End-to-end with the real SDK (user at keyboard)**

Start server (`npx tsx src/index.ts` from server/) and client (`npx vite` from client/). In the app: send a prompt and confirm live tool status lines, dimmed thinking text, and streaming reply text appear during the turn; confirm a proposal accepted early in the chat stays inline (send more messages after accepting; the card must not move to the bottom).

- [ ] **Step 3: Commit any verification fixes**

Only if changes were needed.
