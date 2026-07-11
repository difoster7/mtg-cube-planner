# Cube UX Batch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Seven UX fixes — chat hover previews positioned left, previews in proposal boxes, editable package tags, card detail docked left with a remove button, chat autoscroll on reopen, multi-line chat input.

**Architecture:** All client-side React changes on the `feat/chat-markdown-card-refs` branch (requires the `CardRef` component and `Markdown` card-ref rendering already on that branch). Touched files: `ChatSidebar.tsx`, `CardDetail.tsx`, `CubePage.tsx`, `useProposalActions.ts`, plus their tests.

**Tech Stack:** React 18, TanStack Query, Tailwind, Vitest + Testing Library (jsdom), TypeScript strict.

**Spec:** `docs/superpowers/specs/2026-07-10-cube-ux-batch-design.md`

## Global Constraints

- Work on branch `feat/chat-markdown-card-refs` (this work stacks on unmerged chat markdown work).
- Run client tests from the `client/` directory: `npx vitest run src/components/ChatSidebar.test.tsx` etc.
- All commits end with `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- Do not fix the pre-existing eslint complaints in `FilterBar.tsx` / `DeckPage.tsx`.
- `ChatSidebar.test.tsx` already defines helpers `jsonResponse(body)`, `sseResponse(frames)`, and `renderSidebar(onAccept?)` (renders with `cubeId={1}`, `imageByName={new Map([['lightning bolt', 'http://img']])}`). Reuse them in new tests.

---

### Task 1: CardRef hover preview renders fixed, to the left of the name

**Files:**
- Modify: `client/src/components/ChatSidebar.tsx` (the `CardRef` component)
- Test: `client/src/components/ChatSidebar.test.tsx`

**Interfaces:**
- Produces: `CardRef({ name, imageByName }: { name: string; imageByName: Map<string, string> })` — unchanged signature, used by Task 2.

- [ ] **Step 1: Write the failing test** — append inside `describe('ChatSidebar', ...)`:

```tsx
  it('shows hover previews in a fixed popup that clears on unhover', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: { reply: 'Add [[Lightning Bolt]].', proposals: [], sessionId: 's1' }
          }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'hi{Enter}');

    const name = await screen.findByText('Lightning Bolt');
    await userEvent.hover(name);
    const img = screen.getByAltText('Lightning Bolt');
    const popup = img.parentElement!;
    expect(popup.className).toContain('fixed');
    expect(popup.style.right).toMatch(/px$/);

    await userEvent.unhover(name);
    expect(screen.queryByAltText('Lightning Bolt')).not.toBeInTheDocument();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run (from `client/`): `npx vitest run src/components/ChatSidebar.test.tsx -t "fixed popup"`
Expected: FAIL — popup class contains `absolute`, not `fixed`, and the image stays in the DOM after unhover.

- [ ] **Step 3: Replace `CardRef` in `ChatSidebar.tsx`** with:

```tsx
function CardRef({ name, imageByName }: { name: string; imageByName: Map<string, string> }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const known = imageByName.get(name.toLowerCase());
  const { data } = useQuery({
    queryKey: ['card-preview', name.toLowerCase()],
    queryFn: () => getCardPreview(name),
    enabled: !!anchor && !known,
    staleTime: Infinity,
    retry: false
  });
  const image = known ?? data?.imageNormal;
  // w-64 preview at the 63/88 card aspect is ~358px tall; keep it inside the viewport
  const top = anchor ? Math.max(8, Math.min(anchor.top, window.innerHeight - 366)) : 0;
  return (
    <span
      onMouseEnter={(e) => setAnchor(e.currentTarget.getBoundingClientRect())}
      onMouseLeave={() => setAnchor(null)}
      className="font-semibold text-accent"
    >
      {name}
      {anchor && image && (
        <span
          className="pointer-events-none fixed z-50 w-64"
          style={{ top, right: window.innerWidth - anchor.left + 8 }}
        >
          <img src={image} alt={name} className="w-64 rounded-lg shadow-xl" />
        </span>
      )}
    </span>
  );
}
```

(The old version used `group relative` on the outer span and an `absolute bottom-full left-0 ... hidden group-hover:block` inner span; both go away.)

- [ ] **Step 4: Run the ChatSidebar suite**

Run: `npx vitest run src/components/ChatSidebar.test.tsx`
Expected: all tests PASS (the existing markdown-preview test still hovers and finds the image).

- [ ] **Step 5: Commit**

```bash
git add client/src/components/ChatSidebar.tsx client/src/components/ChatSidebar.test.tsx
git commit -m "fix: chat card previews render left of the name in a fixed popup"
```

---

### Task 2: Card previews in proposal boxes

**Files:**
- Modify: `client/src/components/ChatSidebar.tsx` (proposal card list rendering)
- Test: `client/src/components/ChatSidebar.test.tsx`

**Interfaces:**
- Consumes: `CardRef` from Task 1 (same file).

- [ ] **Step 1: Write the failing test** — append:

```tsx
  it('renders proposal card names with hover previews', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'ok',
              proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt', reason: 'efficient' }] }],
              sessionId: 's1'
            }
          }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'hi{Enter}');

    await screen.findByText(/add · 1 card/i);
    await userEvent.hover(screen.getByText('Lightning Bolt'));
    expect(screen.getByAltText('Lightning Bolt')).toHaveAttribute('src', 'http://img');
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/ChatSidebar.test.tsx -t "proposal card names"`
Expected: FAIL — no image appears on hover (name is plain `<li>` text).

- [ ] **Step 3: Use `CardRef` in the proposal list.** In the proposal-card JSX inside `items.map`, change:

```tsx
                      <ul className="mt-1 list-disc pl-5">
                        {proposalCardNames(item.proposal).map((cardRef) => (
                          <li key={cardRef.name}>
                            {cardRef.name}
                            {cardRef.reason && (
                              <span className="text-ink-muted"> — {cardRef.reason}</span>
                            )}
                          </li>
                        ))}
                      </ul>
```

to:

```tsx
                      <ul className="mt-1 list-disc pl-5">
                        {proposalCardNames(item.proposal).map((cardRef) => (
                          <li key={cardRef.name}>
                            <CardRef name={cardRef.name} imageByName={imageByName} />
                            {cardRef.reason && (
                              <span className="text-ink-muted"> — {cardRef.reason}</span>
                            )}
                          </li>
                        ))}
                      </ul>
```

- [ ] **Step 4: Run the ChatSidebar suite**

Run: `npx vitest run src/components/ChatSidebar.test.tsx`
Expected: all PASS. Note: the Task 1 test finds `Lightning Bolt` via `findByText` — that test has no proposals, so no ambiguity. If any existing test now matches two `Lightning Bolt` nodes (message text + proposal), scope its query, e.g. `screen.getAllByText('Lightning Bolt')[0]`.

- [ ] **Step 5: Commit**

```bash
git add client/src/components/ChatSidebar.tsx client/src/components/ChatSidebar.test.tsx
git commit -m "feat: card hover previews in proposal boxes"
```

---

### Task 3: Editable package tag on pending package proposals

**Files:**
- Modify: `client/src/components/ChatSidebar.tsx` (ChatItem type, item append, resolve, proposal JSX)
- Modify: `client/src/hooks/useProposalActions.ts`
- Test: `client/src/components/ChatSidebar.test.tsx`
- Test: Create `client/src/hooks/useProposalActions.test.tsx`

**Interfaces:**
- Consumes: `AgentProposal` package variant: `{ kind: 'package'; theme: string; cards: { name: string; reason?: string }[] }` (from `@cube/shared`).
- Produces: accepting a package proposal calls `onAccept({ ...proposal, theme: <edited value> })`; `useProposalActions` applies `tags: [theme.trim()]` or `[]` when blank.

- [ ] **Step 1: Write the failing ChatSidebar test** — append:

```tsx
  it('lets the user edit the package tag before accepting', async () => {
    const acceptSpy = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'ok',
              proposals: [{ kind: 'package', theme: 'Dragons', cards: [{ name: 'Dragonstorm' }] }],
              sessionId: 's1'
            }
          }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar(acceptSpy);

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'hi{Enter}');

    const tagInput = await screen.findByDisplayValue('Dragons');
    await userEvent.clear(tagInput);
    await userEvent.type(tagInput, 'Storm');
    await userEvent.click(screen.getByRole('button', { name: /accept/i }));

    await waitFor(() =>
      expect(acceptSpy).toHaveBeenCalledWith({
        kind: 'package',
        theme: 'Storm',
        cards: [{ name: 'Dragonstorm' }]
      })
    );
    expect(screen.queryByDisplayValue('Storm')).not.toBeInTheDocument();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/ChatSidebar.test.tsx -t "package tag"`
Expected: FAIL — no element with display value `Dragons`.

- [ ] **Step 3: Implement in `ChatSidebar.tsx`.**

3a. Extend the proposal ChatItem with an editable tag:

```tsx
type ChatItem =
  | { type: 'user'; content: string }
  | { type: 'assistant'; content: string }
  | {
      type: 'proposal';
      proposal: AgentProposal;
      status: 'pending' | 'accepted' | 'rejected';
      tag?: string;
    };
```

3b. Initialize it when appending proposals in `send.onSuccess`:

```tsx
        ...result.proposals.map(
          (proposal) =>
            ({
              type: 'proposal',
              proposal,
              status: 'pending',
              tag: proposal.kind === 'package' ? proposal.theme : undefined
            }) as const
        )
```

3c. Apply the edited tag in `resolve`:

```tsx
  const resolve = async (index: number, accept: boolean) => {
    const item = items[index];
    if (!item || item.type !== 'proposal' || item.status !== 'pending') return;
    const proposal =
      item.proposal.kind === 'package'
        ? { ...item.proposal, theme: item.tag ?? item.proposal.theme }
        : item.proposal;
    if (accept && onAccept) await onAccept(proposal);
    setItems((list) =>
      list.map((it, i) =>
        i === index && it.type === 'proposal'
          ? { ...it, status: accept ? 'accepted' : 'rejected' }
          : it
      )
    );
  };
```

3d. Add the input to the proposal card JSX, directly above the `{item.status === 'pending' ? (` block:

```tsx
                    {item.proposal.kind === 'package' && item.status === 'pending' && (
                      <label className="mt-2 block text-xs text-ink-muted">
                        Tag to apply (leave empty for none)
                        <input
                          value={item.tag ?? ''}
                          onChange={(e) =>
                            setItems((list) =>
                              list.map((it, j) =>
                                j === i && it.type === 'proposal'
                                  ? { ...it, tag: e.target.value }
                                  : it
                              )
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-edge bg-base px-2 py-1 text-sm text-ink focus:border-accent focus:outline-none"
                        />
                      </label>
                    )}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/components/ChatSidebar.test.tsx`
Expected: all PASS.

- [ ] **Step 5: Write the failing hook test** — create `client/src/hooks/useProposalActions.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useProposalActions } from './useProposalActions';

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

afterEach(() => vi.unstubAllGlobals());

describe('useProposalActions', () => {
  it.each([
    ['Dragons', ['Dragons']],
    ['   ', []]
  ])('package with theme %j imports with tags %j', async (theme, tags) => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/cards/resolve')
        return jsonResponse({
          resolved: { Dragonstorm: { scryfallId: 'ds-1' } },
          unresolved: []
        });
      if (url === '/api/cubes/1/import') return jsonResponse({ added: 1 });
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useProposalActions(1, []), { wrapper });
    await result.current({ kind: 'package', theme, cards: [{ name: 'Dragonstorm' }] });

    const importCall = fetchMock.mock.calls.find(([u]) => u === '/api/cubes/1/import');
    expect(importCall).toBeTruthy();
    expect(JSON.parse(importCall![1]!.body as string).tags).toEqual(tags);
  });
});
```

- [ ] **Step 6: Run hook test to verify the blank-theme case fails**

Run: `npx vitest run src/hooks/useProposalActions.test.tsx`
Expected: the `'   '` case FAILS (current code sends `tags: ['   ']`); the `'Dragons'` case passes.

- [ ] **Step 7: Fix `useProposalActions.ts`** — in the add/package branch change:

```ts
        await importCards(cubeId, {
          entries,
          tags: proposal.kind === 'package' ? [proposal.theme] : []
        });
```

to:

```ts
        await importCards(cubeId, {
          entries,
          tags:
            proposal.kind === 'package' && proposal.theme.trim()
              ? [proposal.theme.trim()]
              : []
        });
```

- [ ] **Step 8: Run both test files**

Run: `npx vitest run src/hooks/useProposalActions.test.tsx src/components/ChatSidebar.test.tsx`
Expected: all PASS.

- [ ] **Step 9: Commit**

```bash
git add client/src/components/ChatSidebar.tsx client/src/components/ChatSidebar.test.tsx client/src/hooks/useProposalActions.ts client/src/hooks/useProposalActions.test.tsx
git commit -m "feat: editable package tag on pending proposals"
```

---

### Task 4: Card detail docks left with a remove button

**Files:**
- Modify: `client/src/components/CardDetail.tsx`
- Modify: `client/src/pages/CubePage.tsx`
- Test: `client/src/components/CardDetail.test.tsx`

**Interfaces:**
- Produces: `CardDetail({ row, onClose, onRemove }: { row: CubeCard; onClose: () => void; onRemove?: () => void })` — button rendered only when `onRemove` provided.

- [ ] **Step 1: Write the failing test.** `CardDetail.test.tsx` has a `row: CubeCard` fixture, a `jsonResponse` helper, and a `renderDetail()` helper that renders `<CardDetail row={row} onClose={() => {}} />` inside a `QueryClientProvider`. Extend `renderDetail` to accept an optional handler:

```tsx
function renderDetail(onRemove?: () => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CardDetail row={row} onClose={() => {}} onRemove={onRemove} />
    </QueryClientProvider>
  );
}
```

Then append inside `describe('CardDetail', ...)`:

```tsx
  it('shows a remove button that calls onRemove', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    const onRemove = vi.fn();
    renderDetail(onRemove);
    await userEvent.click(screen.getByRole('button', { name: /remove from cube/i }));
    expect(onRemove).toHaveBeenCalled();
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/CardDetail.test.tsx`
Expected: FAIL — no button named "Remove from cube".

- [ ] **Step 3: Implement in `CardDetail.tsx`.**

3a. Props: `{ row, onClose, onRemove }: { row: CubeCard; onClose: () => void; onRemove?: () => void }`.

3b. Dock left — change the `<aside>` className from:

```
fixed right-0 top-0 z-40 h-full w-96 overflow-y-auto border-l border-edge bg-surface p-4 shadow-xl shadow-black/50
```

to:

```
fixed left-0 top-0 z-40 h-full w-96 overflow-y-auto border-r border-edge bg-surface p-4 shadow-xl shadow-black/50
```

3c. Add the button between the board toggle `div` and the "Discuss with agent" button:

```tsx
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="mt-2 block text-sm font-medium text-red-400 transition-colors duration-150 hover:text-red-300"
        >
          Remove from cube
        </button>
      )}
```

- [ ] **Step 4: Wire up `CubePage.tsx`.**

4a. Content padding — change `<div className={selected ? 'pr-96' : ''}>` to `<div className={selected ? 'pl-96' : ''}>`.

4b. Pass the handler:

```tsx
      {selected && (
        <CardDetail
          key={selected.id}
          row={selected}
          onClose={() => setSelectedId(null)}
          onRemove={() => remove.mutate(selected.id)}
        />
      )}
```

(`remove.onSuccess` already clears `selectedId` and invalidates the cards query.)

- [ ] **Step 5: Run the client suite**

Run: `npx vitest run`
Expected: all PASS.

- [ ] **Step 6: Commit**

```bash
git add client/src/components/CardDetail.tsx client/src/components/CardDetail.test.tsx client/src/pages/CubePage.tsx
git commit -m "feat: card detail docks left with remove-from-cube button"
```

---

### Task 5: Chat autoscrolls to bottom on reopen

**Files:**
- Modify: `client/src/components/ChatSidebar.tsx` (scroll effect)
- Test: `client/src/components/ChatSidebar.test.tsx`

- [ ] **Step 1: Write the failing test** — append:

```tsx
  it('scrolls to the bottom when reopened', async () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.click(screen.getByText('✕'));
    const before = scrollSpy.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await screen.findByPlaceholderText(/ask the agent/i);
    expect(scrollSpy.mock.calls.length).toBeGreaterThan(before);
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/ChatSidebar.test.tsx -t "reopened"`
Expected: FAIL — no new `scrollIntoView` call on reopen (effect deps don't include `open`).

- [ ] **Step 3: Fix the effect** — change:

```tsx
  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [items, live]);
```

to:

```tsx
  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [items, live, open]);
```

- [ ] **Step 4: Run the ChatSidebar suite**

Run: `npx vitest run src/components/ChatSidebar.test.tsx`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add client/src/components/ChatSidebar.tsx client/src/components/ChatSidebar.test.tsx
git commit -m "fix: chat autoscrolls to latest message on reopen"
```

---

### Task 6: Multi-line chat input

**Files:**
- Modify: `client/src/components/ChatSidebar.tsx` (input → textarea, submit reset, user-bubble whitespace)
- Test: `client/src/components/ChatSidebar.test.tsx`

- [ ] **Step 1: Write the failing test** — append:

```tsx
  it('Shift+Enter adds a newline, Enter sends the multi-line message', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          { event: 'done', data: { reply: 'ok', proposals: [], sessionId: 's1' } }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'line one{Shift>}{Enter}{/Shift}line two');
    expect(fetchMock.mock.calls.some(([u]) => u === '/api/cubes/1/agent')).toBe(false);

    await userEvent.type(input, '{Enter}');
    await waitFor(() => expect(screen.getByText('ok')).toBeInTheDocument());
    const post = fetchMock.mock.calls.find(
      ([u, init]) => u === '/api/cubes/1/agent' && init?.method === 'POST'
    );
    expect(JSON.parse(post![1]!.body as string).message).toBe('line one\nline two');
  });
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/components/ChatSidebar.test.tsx -t "Shift"`
Expected: FAIL — with `<input>`, Shift+Enter triggers the existing `Enter` submit, so the agent POST fires early (the first assertion fails).

- [ ] **Step 3: Implement in `ChatSidebar.tsx`.**

3a. Add a ref beside the others: `const inputRef = useRef<HTMLTextAreaElement>(null);`

3b. Reset height in `submit()` after `setInput('')`:

```tsx
    setInput('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
```

3c. Replace the `<input ... />` at the bottom of the panel with:

```tsx
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              rows={1}
              placeholder="Ask the agent…"
              className="max-h-32 w-full resize-none overflow-y-auto rounded-lg border border-edge bg-base px-2 py-1.5 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
            />
```

3d. Preserve user newlines — in `items.map`, the message bubble div className changes so the user branch gets `whitespace-pre-wrap`:

```tsx
                  className={`rounded-lg px-3 py-2 ${
                    item.type === 'user'
                      ? 'ml-6 whitespace-pre-wrap bg-raised'
                      : 'mr-6 border border-edge bg-base/60'
                  }`}
```

- [ ] **Step 4: Run the ChatSidebar suite**

Run: `npx vitest run src/components/ChatSidebar.test.tsx`
Expected: all PASS (existing tests type `...{Enter}` which still submits).

- [ ] **Step 5: Commit**

```bash
git add client/src/components/ChatSidebar.tsx client/src/components/ChatSidebar.test.tsx
git commit -m "feat: multi-line chat input with Shift+Enter newlines"
```

---

### Task 7: Full verification and in-app check

- [ ] **Step 1: Full test suites** — from repo root: `npm test`. Expected: shared, server, and client suites all pass.
- [ ] **Step 2: Typecheck** — from `client/`: `npx tsc -b`. Expected: exit 0.
- [ ] **Step 3: Lint changed files** — from `client/`: `npx eslint src/components/ChatSidebar.tsx src/components/CardDetail.tsx src/pages/CubePage.tsx src/hooks/useProposalActions.ts src/hooks/useProposalActions.test.tsx src/components/ChatSidebar.test.tsx src/components/CardDetail.test.tsx`. Expected: 0 problems.
- [ ] **Step 4: In-app verification** (`npm run dev` from root, browse http://localhost:5173):
  - Chat hover previews appear fully on-screen, to the left of the name (prose + proposal boxes).
  - Card detail opens on the left while chat is open on the right; no overlap; content padded.
  - Remove from cube works from Grid and Columns views.
  - Close and reopen chat → view is at the latest message.
  - Type a long multi-line message with Shift+Enter → box grows to ~5 rows then scrolls; Enter sends; newlines visible in the sent bubble.
- [ ] **Step 5: Fix anything found, re-run affected tests, commit.**
