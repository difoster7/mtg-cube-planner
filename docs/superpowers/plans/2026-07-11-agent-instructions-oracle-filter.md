# Agent Instructions + Oracle Filter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Per-cube always-loaded agent instructions (CLAUDE.md analog) editable on the Notes page, plus an `o:`/`oracle:` rules-text clause in the card filter.

**Architecture:** New `agent_instructions` column on `cubes` flows through the existing PATCH route into `buildSystemPrompt` every agent turn. The filter gains one new clause kind in the shared clause-based parser/matcher.

**Tech Stack:** Drizzle (SQLite) migrations via drizzle-kit, Hono routes, React + TanStack Query, Vitest.

**Spec:** `docs/superpowers/specs/2026-07-11-agent-instructions-oracle-filter-design.md`

## Global Constraints

- Work on branch `feat/agent-instructions-oracle-filter`.
- Commits end with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- Run tests from the workspace directory (`shared/`, `server/`, or `client/`) via `npx vitest run <file>`.
- Do not touch the pre-existing eslint complaints in `FilterBar.tsx` (react-refresh export rule) / `DeckPage.tsx`.
- Prompt injection line format (exact): `Cube owner instructions — follow these:\n<trimmed instructions>`; appended only when instructions are non-blank after trimming.

---

### Task 1: Oracle text filter clause (shared)

**Files:**
- Modify: `shared/src/filter.ts`
- Test: `shared/src/filter.test.ts`

**Interfaces:**
- Produces: `FilterClause` union member `{ kind: 'oracle'; value: string }`; keys `o` and `oracle`; case-insensitive substring match on `card.oracleText`.

- [ ] **Step 1: Write the failing tests.** `filter.test.ts` has a `card(over?)` fixture helper. Append:

```ts
describe('oracle clause', () => {
  it('parses o: and oracle: into oracle clauses', () => {
    expect(parseFilter('o:myriad')).toEqual([{ kind: 'oracle', value: 'myriad' }]);
    expect(parseFilter('oracle:"draw a card"')).toEqual([{ kind: 'oracle', value: 'draw a card' }]);
  });

  it('matches oracle text case-insensitively', () => {
    const myriad = card({ oracleText: 'Myriad (When this creature attacks…)' });
    expect(matchesFilter(myriad, [], parseFilter('o:myriad'))).toBe(true);
    expect(matchesFilter(card({ oracleText: 'Flying' }), [], parseFilter('o:myriad'))).toBe(false);
    expect(matchesFilter(card({ oracleText: 'You may draw a card.' }), [], parseFilter('o:"draw a card"'))).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify RED**

Run (from `shared/`): `npx vitest run src/filter.test.ts`
Expected: FAIL — `o:myriad` currently parses to `{ kind: 'name', value: 'myriad' }` (unknown key falls through to name).

- [ ] **Step 3: Implement in `filter.ts`:**

Add to the union:

```ts
  | { kind: 'oracle'; value: string }
```

Add to the `parseFilter` switch (before `default`):

```ts
      case 'o':
      case 'oracle':
        return { kind: 'oracle', value };
```

Add to the `matchesFilter` switch:

```ts
      case 'oracle':
        return card.oracleText.toLowerCase().includes(clause.value.toLowerCase());
```

- [ ] **Step 4: Run to verify GREEN** — `npx vitest run src/filter.test.ts`, all pass.

- [ ] **Step 5: Commit**

```bash
git add shared/src/filter.ts shared/src/filter.test.ts
git commit -m "feat: o:/oracle: rules-text clause in card filter"
```

---

### Task 2: agent_instructions column + PATCH generalization (server + shared type)

**Files:**
- Modify: `server/src/db/schema.ts`, `server/src/routes/cubes.ts`, `shared/src/card.ts`
- Create: `server/drizzle/0006_*.sql` (via drizzle-kit)
- Test: `server/src/routes/cubes.test.ts`

**Interfaces:**
- Produces: `cubes.agentInstructions` column (`agent_instructions` text, not-null, default `''`); `PATCH /api/cubes/:id` accepts `{ notes?, agentInstructions? }`, 400 when neither present or a provided field is not a string; `Cube` interface gains `agentInstructions: string` (Task 3 and 4 rely on these names).

- [ ] **Step 1: Write the failing tests.** Read `server/src/routes/cubes.test.ts` first and reuse its existing app-setup helper; the tests below are written against the raw `createApp(createDb(':memory:'), { fetchCard: vi.fn(), autocomplete: vi.fn() })` pattern — adapt setup to match the file. Append:

```ts
const JSON_HEADERS = { 'content-type': 'application/json' };

it('PATCH accepts agentInstructions alone and alongside notes', async () => {
  const app = setupApp(); // the file's existing helper, or createApp(...) as above
  const cube = await (
    await app.request('/api/cubes', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name: 'C' })
    })
  ).json();

  const solo = await app.request(`/api/cubes/${cube.id}`, {
    method: 'PATCH',
    headers: JSON_HEADERS,
    body: JSON.stringify({ agentInstructions: 'Prefer budget cards.' })
  });
  expect(solo.status).toBe(200);
  const soloBody = await solo.json();
  expect(soloBody.agentInstructions).toBe('Prefer budget cards.');
  expect(soloBody.notes).toBe('');

  const both = await app.request(`/api/cubes/${cube.id}`, {
    method: 'PATCH',
    headers: JSON_HEADERS,
    body: JSON.stringify({ notes: 'primer', agentInstructions: '2HG cube.' })
  });
  expect(await both.json()).toMatchObject({ notes: 'primer', agentInstructions: '2HG cube.' });
});

it('PATCH 400s when neither field is present or a field is mistyped', async () => {
  const app = setupApp();
  const cube = await (
    await app.request('/api/cubes', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ name: 'C' })
    })
  ).json();
  expect(
    (
      await app.request(`/api/cubes/${cube.id}`, {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify({})
      })
    ).status
  ).toBe(400);
  expect(
    (
      await app.request(`/api/cubes/${cube.id}`, {
        method: 'PATCH',
        headers: JSON_HEADERS,
        body: JSON.stringify({ agentInstructions: 5 })
      })
    ).status
  ).toBe(400);
});
```

- [ ] **Step 2: Run to verify RED** — from `server/`: `npx vitest run src/routes/cubes.test.ts`. Expected failures: `agentInstructions` undefined on the response (column missing) and `{}` PATCH currently 400s only via the notes check (that assertion may pass) while the mistyped-field response differs; the solo-patch test must fail.

- [ ] **Step 3: Schema column** — in `server/src/db/schema.ts` `cubes` table, after `notes`:

```ts
  agentInstructions: text('agent_instructions').notNull().default(''),
```

- [ ] **Step 4: Generate migration** — from `server/`: `npx drizzle-kit generate`. Verify the new `server/drizzle/0006_*.sql` contains exactly an `ALTER TABLE \`cubes\` ADD \`agent_instructions\` text DEFAULT '' NOT NULL;` statement. Commit the generated SQL + meta files with the rest of the task.

- [ ] **Step 5: Generalize the PATCH route** — replace the `app.patch('/:id', ...)` handler in `server/src/routes/cubes.ts` with:

```ts
  app.patch('/:id', async (c) => {
    const body = await c.req.json<{ notes?: string; agentInstructions?: string }>();
    const patch: { notes?: string; agentInstructions?: string } = {};
    if (body.notes !== undefined) {
      if (typeof body.notes !== 'string') return c.json({ error: 'notes must be a string' }, 400);
      patch.notes = body.notes;
    }
    if (body.agentInstructions !== undefined) {
      if (typeof body.agentInstructions !== 'string')
        return c.json({ error: 'agentInstructions must be a string' }, 400);
      patch.agentInstructions = body.agentInstructions;
    }
    if (Object.keys(patch).length === 0)
      return c.json({ error: 'notes or agentInstructions required' }, 400);
    const row = db
      .update(cubes)
      .set(patch)
      .where(eq(cubes.id, Number(c.req.param('id'))))
      .returning()
      .get();
    return row ? c.json(row) : c.json({ error: 'cube not found' }, 404);
  });
```

- [ ] **Step 6: Shared type** — in `shared/src/card.ts`, `Cube` interface gains `agentInstructions: string;` after `notes`.

- [ ] **Step 7: Run to verify GREEN** — `npx vitest run src/routes/cubes.test.ts` (all pass), then the full server suite `npx vitest run` (migration exercised by every `:memory:` test).

- [ ] **Step 8: Commit**

```bash
git add server/src/db/schema.ts server/drizzle server/src/routes/cubes.ts shared/src/card.ts server/src/routes/cubes.test.ts
git commit -m "feat: per-cube agent_instructions column and generalized cube PATCH"
```

---

### Task 3: Inject instructions into the agent system prompt (server)

**Files:**
- Modify: `server/src/agent/agent.ts` (`buildSystemPrompt`)
- Test: `server/src/agent/agent.test.ts`

**Interfaces:**
- Consumes: `cubes.agentInstructions` from Task 2.

- [ ] **Step 1: Write the failing test.** `agent.test.ts` has `seedDb()` and a `fakeQuery` helper; the existing first test asserts on `options.systemPrompt`. Add to that existing test (blank-instructions case):

```ts
    expect(options.systemPrompt).not.toContain('Cube owner instructions');
```

and append a new test:

```ts
  it('injects cube owner instructions into the system prompt when set', async () => {
    const { db, cubeId } = seedDb();
    db.update(cubes).set({ agentInstructions: '  Always evaluate for 2HG.  ' }).where(eq(cubes.id, cubeId)).run();
    const { runQuery, calls } = fakeQuery(init('s1'), success('Hello!'));

    await runAgentTurn(db, cubeId, 'hi', undefined, { token: 'tok', runQuery });

    expect(calls[0].options.systemPrompt).toContain(
      'Cube owner instructions — follow these:\nAlways evaluate for 2HG.'
    );
  });
```

(Import `cubes` from `../db/schema` and `eq` from `drizzle-orm` if not already imported.)

- [ ] **Step 2: Run to verify RED** — from `server/`: `npx vitest run src/agent/agent.test.ts`. Expected: the new test fails (prompt lacks the section); the added not-contains assertion passes.

- [ ] **Step 3: Implement.** In `buildSystemPrompt`, the return is currently an array literal joined with `'\n'`. Restructure:

```ts
  const lines = [
    // ...the six existing lines, unchanged...
  ];
  const instructions = cube?.agentInstructions.trim();
  if (instructions) lines.push(`Cube owner instructions — follow these:\n${instructions}`);
  return lines.join('\n');
```

- [ ] **Step 4: Run to verify GREEN** — `npx vitest run src/agent/agent.test.ts`, all pass.

- [ ] **Step 5: Commit**

```bash
git add server/src/agent/agent.ts server/src/agent/agent.test.ts
git commit -m "feat: inject cube owner instructions into agent system prompt"
```

---

### Task 4: Notes page section + client API + filter hint (client)

**Files:**
- Modify: `client/src/api.ts`, `client/src/pages/NotesPage.tsx`, `client/src/components/FilterBar.tsx`
- Create: `client/src/pages/NotesPage.test.tsx`

**Interfaces:**
- Consumes: `PATCH /api/cubes/:id` with `{ agentInstructions }` (Task 2); `Cube.agentInstructions` (Task 2).
- Produces: `updateCube(id: number, patch: { notes?: string; agentInstructions?: string }): Promise<Cube>` in `api.ts`.

- [ ] **Step 1: Write the failing test.** Create `client/src/pages/NotesPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotesPage } from './NotesPage';

const cube = {
  id: 1,
  name: 'Test Cube',
  description: '',
  notes: '',
  agentInstructions: '',
  createdAt: '2026-07-11'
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
      <MemoryRouter initialEntries={['/cubes/1/notes']}>
        <Routes>
          <Route path="/cubes/:id/notes" element={<NotesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('NotesPage agent instructions', () => {
  it('writes agent instructions via PATCH and shows the saved text', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/cubes/1' && init?.method === 'PATCH')
        return jsonResponse({ ...cube, agentInstructions: 'Prefer budget cards.' });
      if (url === '/api/cubes/1') return jsonResponse(cube);
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: /write instructions/i }));
    await userEvent.type(screen.getByPlaceholderText(/standing guidance/i), 'Prefer budget cards.');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => expect(screen.getByText('Prefer budget cards.')).toBeInTheDocument());
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(patch![1]!.body as string)).toEqual({
      agentInstructions: 'Prefer budget cards.'
    });
  });
});
```

- [ ] **Step 2: Run to verify RED** — from `client/`: `npx vitest run src/pages/NotesPage.test.tsx`. Expected: FAIL — no "Write instructions" button exists.

- [ ] **Step 3: Client API** — in `client/src/api.ts`, replace `updateCubeNotes` with:

```ts
export const updateCube = (
  id: number,
  patch: { notes?: string; agentInstructions?: string }
) => req<Cube>(`/api/cubes/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
export const updateCubeNotes = (id: number, notes: string) => updateCube(id, { notes });
```

- [ ] **Step 4: Notes page section.** In `NotesPage.tsx`, add state + mutation beside the existing ones:

```tsx
  const [instructionsDraft, setInstructionsDraft] = useState<string | null>(null);
  const saveInstructions = useMutation({
    mutationFn: (agentInstructions: string) => updateCube(cubeId, { agentInstructions }),
    onSuccess: (updated) => {
      queryClient.setQueryData(['cube', cubeId], updated);
      setInstructionsDraft(null);
    }
  });
```

(import `updateCube` from `../api`.) Then, inside the root `<div className="mx-auto max-w-3xl">`, after the existing notes block (the `{!cube ? null : editing ? ... }` expression), append:

```tsx
      {cube && (
        <div className="mt-10">
          <div className="mb-1 flex items-baseline justify-between">
            <h2 className="text-lg font-bold">Agent instructions</h2>
            {instructionsDraft === null && (
              <Button variant="ghost" onClick={() => setInstructionsDraft(cube.agentInstructions)}>
                Edit
              </Button>
            )}
          </div>
          <p className="mb-3 text-sm text-ink-muted">
            Always included in the cube agent&rsquo;s context — like a CLAUDE.md for this cube.
          </p>
          {instructionsDraft !== null ? (
            <div>
              <textarea
                value={instructionsDraft}
                onChange={(e) => setInstructionsDraft(e.target.value)}
                rows={10}
                placeholder="Standing guidance for the agent, e.g. this is a 2HG cube — evaluate cards for team play."
                className="w-full resize-y rounded-xl border border-edge bg-surface p-4 font-mono text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
              />
              <div className="mt-3 flex gap-2">
                <Button
                  variant="primary"
                  onClick={() => saveInstructions.mutate(instructionsDraft)}
                  disabled={saveInstructions.isPending}
                >
                  {saveInstructions.isPending ? 'Saving…' : 'Save'}
                </Button>
                <Button variant="ghost" onClick={() => setInstructionsDraft(null)}>
                  Cancel
                </Button>
              </div>
              {saveInstructions.isError && (
                <p className="mt-2 text-sm text-red-400">{saveInstructions.error.message}</p>
              )}
            </div>
          ) : cube.agentInstructions ? (
            <div className="whitespace-pre-wrap rounded-xl border border-edge bg-surface p-4 text-sm">
              {cube.agentInstructions}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-edge p-6 text-center text-sm text-ink-muted">
              <p>No instructions yet.</p>
              <Button variant="primary" className="mt-3" onClick={() => setInstructionsDraft('')}>
                Write instructions
              </Button>
            </div>
          )}
        </div>
      )}
```

Note: when the notes section is in edit mode it shows its own "Save" — the test only opens the instructions editor, so the `/^save$/i` query stays unambiguous.

- [ ] **Step 5: Filter hint** — in `client/src/components/FilterBar.tsx` change the input placeholder to:

```
Filter: t:creature mv<=2 c:w tag:removal o:myriad
```

- [ ] **Step 6: Run to verify GREEN** — `npx vitest run src/pages/NotesPage.test.tsx`, then the full client suite `npx vitest run` (FilterBar test must still pass — it does not assert the placeholder text, but verify).

- [ ] **Step 7: Commit**

```bash
git add client/src/api.ts client/src/pages/NotesPage.tsx client/src/pages/NotesPage.test.tsx client/src/components/FilterBar.tsx
git commit -m "feat: agent instructions editor on notes page and o: filter hint"
```

---

### Task 5: Full verification (controller)

- [ ] **Step 1:** From repo root: `npm test` — shared, server, client all green.
- [ ] **Step 2:** From `client/`: `npx tsc -b` exit 0; eslint on changed files clean.
- [ ] **Step 3:** In-app check (`npm run dev`): Notes page shows the new section; write instructions, reload, still there; Cards page filter `o:myriad` narrows to Myriad cards; agent turn's system prompt includes instructions (verify via a chat question like "what do your cube owner instructions say?" — optional, costs one agent turn).
- [ ] **Step 4:** Fix anything found, re-run affected tests, commit.
