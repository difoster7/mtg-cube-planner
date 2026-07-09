# Dark UI Overhaul Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle the client to the approved "dark command center" theme (spec: `docs/superpowers/specs/2026-07-09-ui-overhaul-design.md`) with semantic tokens, an app shell, and five UI primitives — zero behavior changes.

**Architecture:** Semantic color tokens declared via Tailwind v4 `@theme` in `client/src/index.css` generate utility classes (`bg-base`, `bg-surface`, `bg-raised`, `border-edge`, `text-ink`, `text-ink-muted`, `bg-accent`, …). Five primitives in `client/src/components/ui/` encapsulate control styling. A new `AppShell` provides the sticky header + cube tab nav. Every page then becomes a mechanical restyle consuming tokens/primitives.

**Tech Stack:** React 19, Tailwind CSS v4 (`@tailwindcss/vite`), react-router-dom 7, vitest + @testing-library/react.

## Global Constraints

- No new dependencies (spec: "No new dependencies (no shadcn/Radix/fonts)").
- Root font size stays `17px` (spec: "Root font size stays at the 17px set previously").
- Behavior unchanged: edit only classNames, small wrapper markup, and swap raw controls for primitives. Never touch handlers, queries, state, or exported logic.
- Chrome colors come only from the semantic tokens. Allowed literal exceptions: mana-color chips in FilterBar, tag colors (inline style), status colors `text-emerald-400`/`text-red-400` (+ hover shades), `text-slate-950`/`text-emerald-950` on filled buttons, black shadow tints, `bg-amber-300`/`bg-emerald-400` hover states, `accent-amber-400` checkboxes, `hover:border-slate-500` on secondary/stepper controls (neutral hover border one step lighter than `edge`).
- All commands run from repo root. Tests: `npm run test -w client`. Build: `npm run build -w client`.
- Work happens on the existing `feat/ui-overhaul` branch.
- Intermediate commits may leave later pages visually stale (dark page behind light controls) — acceptable mid-branch; tests and build must be green at every commit.
- Existing tests select by role/text; the only class-sensitive assertion is `AnalysisPage.test.tsx:95` (`className` must match `/red/` on the starved-archetype chip) — Task 9 keeps a `red` class there.

---

### Task 0: Commit the pending sizing changes

The working tree already has uncommitted size tweaks (17px root font, wider layout, bigger cards) from the previous session.

**Files:**
- Already modified: `client/src/index.css`, `client/src/App.tsx`, `client/src/components/CardGrid.tsx`, `client/src/components/CardColumns.tsx`, `client/src/components/CardDetail.tsx`, `client/src/components/ChatSidebar.tsx`, `client/src/pages/DraftPage.tsx`

- [ ] **Step 1: Verify tests and build pass**

Run: `npm run test -w client` then `npm run build -w client`
Expected: all tests pass; build succeeds.

- [ ] **Step 2: Commit**

```bash
git add client/src
git commit -m "feat: larger card images, wider layout, 17px base font"
```

---

### Task 1: Design tokens + global dark base

**Files:**
- Modify: `client/src/index.css` (replace entire file)

**Interfaces:**
- Produces: utility classes used by every later task: `bg-base`, `bg-surface`, `bg-raised`, `border-edge`, `text-edge`, `text-ink`, `text-ink-muted`, `bg-accent`, `text-accent`, `border-accent`, `ring-accent` (Tailwind v4 derives all of these from the `--color-*` tokens below, including opacity variants like `bg-accent/10`).

- [ ] **Step 1: Replace `client/src/index.css` with:**

```css
@import "tailwindcss";

@theme {
  --color-base: #0b0f17;
  --color-surface: #121826;
  --color-raised: #1c2534;
  --color-edge: #2a3648;
  --color-ink: #e2e8f0;
  --color-ink-muted: #8fa0b5;
  --color-accent: #fbbf24;
}

html {
  font-size: 17px;
  color-scheme: dark;
}

body {
  background-color: var(--color-base);
  color: var(--color-ink);
}
```

`color-scheme: dark` makes native selects, scrollbars, and form controls render dark.

- [ ] **Step 2: Verify build and tests**

Run: `npm run build -w client` then `npm run test -w client`
Expected: both green. (The app now has a dark page behind mostly-light components; later tasks fix each area.)

- [ ] **Step 3: Commit**

```bash
git add client/src/index.css
git commit -m "feat: dark theme tokens and global base styles"
```

---

### Task 2: UI primitives

**Files:**
- Create: `client/src/components/ui/Button.tsx`
- Create: `client/src/components/ui/Input.tsx`
- Create: `client/src/components/ui/Select.tsx`
- Create: `client/src/components/ui/Panel.tsx`
- Create: `client/src/components/ui/SegmentedControl.tsx`
- Test: `client/src/components/ui/ui.test.tsx`

**Interfaces:**
- Consumes: token utilities from Task 1.
- Produces (used by Tasks 3–9):
  - `Button({ variant?: 'primary' | 'secondary' | 'ghost' | 'danger', ...ButtonHTMLAttributes })` — defaults `variant="secondary"`, `type="button"`; `className` is appended.
  - `Input(props: InputHTMLAttributes<HTMLInputElement>)` — `className` appended.
  - `Select(props: SelectHTMLAttributes<HTMLSelectElement>)` — options passed as children; `className` appended.
  - `Panel(props: HTMLAttributes<HTMLDivElement>)` — surface container; `className` appended.
  - `SegmentedControl<T extends string>({ options: { id: T; label: string }[], value: T, onChange: (id: T) => void })` — active button has `aria-pressed="true"`.

- [ ] **Step 1: Write the failing test — `client/src/components/ui/ui.test.tsx`:**

```tsx
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { SegmentedControl } from './SegmentedControl';

describe('Button', () => {
  it('renders and fires onClick', async () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" onClick={onClick}>
        Save
      </Button>
    );
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('defaults to type=button', () => {
    render(<Button>Go</Button>);
    expect(screen.getByRole('button', { name: 'Go' }).getAttribute('type')).toBe('button');
  });
});

describe('SegmentedControl', () => {
  it('marks the active option and reports selection', async () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        options={[
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' }
        ]}
        value="a"
        onChange={onChange}
      />
    );
    expect(screen.getByRole('button', { name: 'A' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'B' }).getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'B' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test -w client -- ui.test`
Expected: FAIL — cannot resolve `./Button`.

- [ ] **Step 3: Create the five primitives**

`client/src/components/ui/Button.tsx`:

```tsx
import type { ButtonHTMLAttributes } from 'react';

const VARIANTS = {
  primary: 'bg-accent font-semibold text-slate-950 hover:bg-amber-300',
  secondary: 'border border-edge bg-raised text-ink hover:border-slate-500',
  ghost: 'text-ink-muted hover:bg-raised hover:text-ink',
  danger: 'text-red-400 hover:bg-red-950/40 hover:text-red-300'
} as const;

export type ButtonVariant = keyof typeof VARIANTS;

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type={type}
      className={`rounded-lg px-3 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}
```

`client/src/components/ui/Input.tsx`:

```tsx
import type { InputHTMLAttributes } from 'react';

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`rounded-lg border border-edge bg-surface px-3 py-1.5 text-sm text-ink transition-colors duration-150 placeholder:text-ink-muted/60 focus:border-accent focus:outline-none ${className}`}
      {...props}
    />
  );
}
```

`client/src/components/ui/Select.tsx`:

```tsx
import type { SelectHTMLAttributes } from 'react';

export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`rounded-lg border border-edge bg-surface px-2 py-1 text-sm text-ink transition-colors duration-150 focus:border-accent focus:outline-none ${className}`}
      {...props}
    />
  );
}
```

`client/src/components/ui/Panel.tsx`:

```tsx
import type { HTMLAttributes } from 'react';

export function Panel({ className = '', ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`rounded-xl border border-edge bg-surface p-4 ${className}`} {...props} />;
}
```

`client/src/components/ui/SegmentedControl.tsx`:

```tsx
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex rounded-lg border border-edge bg-surface p-0.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
          className={`rounded-md px-3 py-1 text-sm transition-colors duration-150 ${
            option.id === value
              ? 'bg-raised font-semibold text-ink'
              : 'text-ink-muted hover:text-ink'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm run test -w client -- ui.test`
Expected: PASS (3 tests).

- [ ] **Step 5: Commit**

```bash
git add client/src/components/ui
git commit -m "feat: dark UI primitives (Button, Input, Select, Panel, SegmentedControl)"
```

---

### Task 3: App shell

**Files:**
- Create: `client/src/components/AppShell.tsx`
- Test: `client/src/components/AppShell.test.tsx`
- Modify: `client/src/App.tsx`

**Interfaces:**
- Consumes: token utilities (Task 1).
- Produces: `AppShell({ children: ReactNode })` — sticky header with wordmark, plus a cube tab bar (Cards/Analysis/Draft/Import/History/Print) whenever the URL matches `/cubes/:id`; wraps children in the `max-w-[96rem]` padded main container (which moves here from `App.tsx`). Cube-scoped pages may therefore DROP their own nav link rows (Tasks 5, 9) since tabs cover navigation.

- [ ] **Step 1: Write the failing test — `client/src/components/AppShell.test.tsx`:**

```tsx
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppShell } from './AppShell';

describe('AppShell', () => {
  it('shows cube tabs on cube routes', () => {
    render(
      <MemoryRouter initialEntries={['/cubes/1/analysis']}>
        <AppShell>content</AppShell>
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Analysis' }).getAttribute('href')).toBe(
      '/cubes/1/analysis'
    );
    expect(screen.getByRole('link', { name: 'Cards' }).getAttribute('href')).toBe('/cubes/1');
    expect(screen.getByText('content')).toBeDefined();
  });

  it('hides cube tabs on non-cube routes', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppShell>content</AppShell>
      </MemoryRouter>
    );
    expect(screen.queryByRole('link', { name: 'Analysis' })).toBeNull();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test -w client -- AppShell`
Expected: FAIL — cannot resolve `./AppShell`.

- [ ] **Step 3: Create `client/src/components/AppShell.tsx`:**

```tsx
import type { ReactNode } from 'react';
import { Link, NavLink, useMatch } from 'react-router-dom';

const CUBE_TABS = [
  { to: '', label: 'Cards', end: true },
  { to: '/analysis', label: 'Analysis' },
  { to: '/draft', label: 'Draft' },
  { to: '/import', label: 'Import' },
  { to: '/history', label: 'History' },
  { to: '/print', label: 'Print' }
];

export function AppShell({ children }: { children: ReactNode }) {
  const match = useMatch('/cubes/:id/*');
  const exact = useMatch('/cubes/:id');
  const cubeId = match?.params.id ?? exact?.params.id;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-edge bg-base/90 backdrop-blur">
        <div className="mx-auto flex h-12 max-w-[96rem] items-center justify-between px-6">
          <Link to="/" className="text-sm font-bold uppercase tracking-[0.25em] text-ink">
            Cube<span className="text-accent">Planner</span>
          </Link>
          <Link
            to="/"
            className="text-sm text-ink-muted transition-colors duration-150 hover:text-ink"
          >
            All cubes
          </Link>
        </div>
        {cubeId && (
          <nav className="mx-auto flex max-w-[96rem] gap-1 px-6">
            {CUBE_TABS.map((tab) => (
              <NavLink
                key={tab.label}
                to={`/cubes/${cubeId}${tab.to}`}
                end={tab.end}
                className={({ isActive }) =>
                  `border-b-2 px-3 pb-2 pt-1 text-sm transition-colors duration-150 ${
                    isActive
                      ? 'border-accent font-semibold text-ink'
                      : 'border-transparent text-ink-muted hover:text-ink'
                  }`
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-[96rem] p-6">{children}</main>
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm run test -w client -- AppShell`
Expected: PASS (2 tests).

- [ ] **Step 5: Wrap the app — in `client/src/App.tsx`:**

Add import:

```tsx
import { AppShell } from './components/AppShell';
```

Replace the return of `App` (the outer `div` disappears; `AppShell` now owns the container):

```tsx
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<CubeListPage />} />
        <Route path="/cubes/:id" element={<CubePage />} />
        <Route path="/cubes/:id/import" element={<ImportPage />} />
        <Route path="/cubes/:id/history" element={<HistoryPage />} />
        <Route path="/cubes/:id/analysis" element={<AnalysisPage />} />
        <Route path="/cubes/:id/print" element={<PrintPage />} />
        <Route path="/cubes/:id/draft" element={<DraftSetupPage />} />
        <Route path="/drafts/:id" element={<DraftPage />} />
        <Route path="/decks/:id" element={<DeckPage />} />
      </Routes>
      {!Number.isNaN(cubeId) && <CubeAgent key={cubeId} cubeId={cubeId} />}
    </AppShell>
  );
```

- [ ] **Step 6: Verify tests and build**

Run: `npm run test -w client` then `npm run build -w client`
Expected: all green.

- [ ] **Step 7: Commit**

```bash
git add client/src/components/AppShell.tsx client/src/components/AppShell.test.tsx client/src/App.tsx
git commit -m "feat: app shell with sticky header and cube tab navigation"
```

---

### Task 4: Cube list page

**Files:**
- Modify: `client/src/pages/CubeListPage.tsx` (replace entire file)

**Interfaces:**
- Consumes: `Input`, `Button` (Task 2); tokens (Task 1).

- [ ] **Step 1: Replace `client/src/pages/CubeListPage.tsx` with:**

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createCube, listCubes } from '../api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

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
      <h1 className="mb-6 text-2xl font-bold tracking-tight">My Cubes</h1>
      <form
        className="mb-8 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) create.mutate(name.trim());
        }}
      >
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="New cube name..."
          className="w-64"
        />
        <Button type="submit" variant="primary">
          Create
        </Button>
      </form>
      {isLoading && <p className="text-sm text-ink-muted">Loading...</p>}
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {cubes?.map((cube) => (
          <li key={cube.id}>
            <Link
              to={`/cubes/${cube.id}`}
              className="block rounded-xl border border-edge bg-surface p-5 transition-colors duration-150 hover:border-accent/60 hover:bg-raised"
            >
              <span className="text-lg font-semibold">{cube.name}</span>
              <span className="mt-1 block text-xs text-ink-muted">
                Created {new Date(cube.createdAt).toLocaleDateString()}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

- [ ] **Step 2: Verify tests and build**

Run: `npm run test -w client` then `npm run build -w client`
Expected: all green.

- [ ] **Step 3: Commit**

```bash
git add client/src/pages/CubeListPage.tsx
git commit -m "feat: cube list as dark panel cards"
```

---

### Task 5: Cube page toolbar + filter components

**Files:**
- Modify: `client/src/pages/CubePage.tsx` (replace file)
- Modify: `client/src/components/FilterBar.tsx`
- Modify: `client/src/components/QuickAdd.tsx`
- Modify: `client/src/components/TagChip.tsx`

**Interfaces:**
- Consumes: `Button`, `Select`, `SegmentedControl`, `Input` (Task 2); shell tabs (Task 3) replace the old nav-link row.

- [ ] **Step 1: Replace `client/src/pages/CubePage.tsx` with:**

Keep ALL existing logic (hooks, mutations, memos — lines 33–72 of the current file) untouched; only imports and returned JSX change. The nav links (Analysis/Draft/Import/History/Print/All cubes) are gone — the shell tabs cover them. `pr-80` becomes `pr-96` to match the widened CardDetail.

```tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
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
import { addCardByName, getCube, listCubeCards, listTags, removeCubeCard } from '../api';
import { CardColumns } from '../components/CardColumns';
import { CardDetail } from '../components/CardDetail';
import { CardGrid } from '../components/CardGrid';
import { CardTable } from '../components/CardTable';
import { FilterBar } from '../components/FilterBar';
import { QuickAdd } from '../components/QuickAdd';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { download } from '../download';
import { useViewSettings } from '../hooks/useViewSettings';

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'table', label: 'Table' },
  { id: 'grid', label: 'Grid' },
  { id: 'columns', label: 'Columns' }
];
const SORTS: SortKey[] = ['name', 'mv', 'color', 'type', 'rarity', 'set'];
const GROUPS: GroupDimension[] = ['none', 'color', 'type', 'mv', 'tag', 'rarity', 'set'];

export function CubePage() {
  const cubeId = Number(useParams().id);
  const queryClient = useQueryClient();
  const cardsKey = ['cube-cards', cubeId];
  const { settings, update } = useViewSettings(cubeId);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');

  const { data: cube } = useQuery({ queryKey: ['cube', cubeId], queryFn: () => getCube(cubeId) });
  const { data: cards } = useQuery({ queryKey: cardsKey, queryFn: () => listCubeCards(cubeId) });
  const { data: cubeTags } = useQuery({
    queryKey: ['tags', cubeId],
    queryFn: () => listTags(cubeId)
  });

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
  const selected = cards?.find((r) => r.id === selectedId) ?? null;

  return (
    <div className={selected ? 'pr-96' : ''}>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold tracking-tight">{cube?.name ?? '...'}</h1>
        <div className="flex items-baseline gap-2">
          <span className="text-sm text-ink-muted">
            {filterText.trim()
              ? `${filtered.length} / ${cards?.length ?? 0} cards`
              : `${cards?.length ?? 0} cards`}
          </span>
          <Button
            variant="ghost"
            onClick={() =>
              download(`${cube?.name ?? 'cube'}.txt`, exportPlainText(cards ?? []), 'text/plain')
            }
          >
            Export .txt
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              download(`${cube?.name ?? 'cube'}.csv`, exportCubeCobraCsv(cards ?? []), 'text/csv')
            }
          >
            Export .csv
          </Button>
        </div>
      </div>
      <div className="mb-4">
        <QuickAdd onAdd={(name) => add.mutateAsync(name)} />
        {add.isError && <p className="mt-1 text-sm text-red-400">{add.error.message}</p>}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <SegmentedControl
          options={VIEWS}
          value={settings.view}
          onChange={(view) => update({ view })}
        />
        <label className="flex items-center gap-1.5 text-ink-muted">
          Sort
          <Select
            value={settings.sort}
            onChange={(e) => update({ sort: e.target.value as SortKey })}
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-1.5 text-ink-muted">
          Group
          <Select
            value={settings.group}
            onChange={(e) => update({ group: e.target.value as GroupDimension })}
          >
            {GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <FilterBar query={filterText} onChange={setFilterText} tags={cubeTags ?? []} />
      {settings.view === 'grid' ? (
        <CardGrid groups={groups} onSelect={(row) => setSelectedId(row.id)} />
      ) : settings.view === 'columns' ? (
        <CardColumns groups={groups} onSelect={(row) => setSelectedId(row.id)} />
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

- [ ] **Step 2: Restyle `client/src/components/FilterBar.tsx`**

Add import `import { Input } from './ui/Input';` and apply these exact replacements:

- The `<input …className="w-full rounded border px-3 py-1.5 text-sm" />` becomes `<Input …className="w-full" />` (same props otherwise).
- Color chip active ring: `ring-2 ring-blue-600` → `ring-2 ring-accent`
- Both separator spans: `mx-1 text-gray-300` → `mx-1 text-edge`
- Type chip active: `border-blue-600 bg-blue-50` → `border-accent bg-accent/10 text-accent`
- Type chip inactive: `border-gray-300` → `border-edge text-ink-muted hover:text-ink`
- Type chip base: add `transition-colors duration-150` after `capitalize`

- [ ] **Step 3: Restyle `client/src/components/QuickAdd.tsx`** (raw classes — its paddings differ from the primitives):

- Input: `w-full rounded border px-3 py-2` → `w-full rounded-lg border border-edge bg-surface px-3 py-2 text-ink transition-colors duration-150 placeholder:text-ink-muted/60 focus:border-accent focus:outline-none`
- Suggestions `<ul>`: `absolute z-10 mt-1 w-full rounded border bg-white shadow` → `absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-edge bg-raised shadow-xl shadow-black/50`
- Highlighted item: `bg-blue-100` → `bg-accent/20`

- [ ] **Step 4: Restyle `client/src/components/TagChip.tsx`**

- Active ring: `ring-2 ring-blue-600 ring-offset-1` → `ring-2 ring-accent ring-offset-1 ring-offset-base`

- [ ] **Step 5: Run the affected tests**

Run: `npm run test -w client -- FilterBar QuickAdd`
Expected: PASS — they assert roles/text/handlers only.

- [ ] **Step 6: Verify full tests and build**

Run: `npm run test -w client` then `npm run build -w client`
Expected: all green (unused-import errors here mean a missed edit in CubePage — `Link` must be gone).

- [ ] **Step 7: Commit**

```bash
git add client/src/pages/CubePage.tsx client/src/components/FilterBar.tsx client/src/components/QuickAdd.tsx client/src/components/TagChip.tsx
git commit -m "feat: dark cube page toolbar, filter bar, quick add"
```

---

### Task 6: Card displays (grid, columns, table, detail)

**Files:**
- Modify: `client/src/components/CardGrid.tsx` (replace file)
- Modify: `client/src/components/CardColumns.tsx` (replace file)
- Modify: `client/src/components/CardTable.tsx`
- Modify: `client/src/components/CardDetail.tsx`

**Interfaces:**
- Consumes: tokens only (these components stay primitive-free; their controls are bespoke).

- [ ] **Step 1: Replace `client/src/components/CardGrid.tsx` with:**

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
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              {group.key}{' '}
              <span className="font-normal text-ink-muted/70">({group.rows.length})</span>
            </h2>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {group.rows.map((row) => (
              <button
                key={`${group.key}-${row.id}`}
                type="button"
                onClick={() => onSelect(row)}
                className="group text-left"
                title={row.card.name}
              >
                {row.card.imageNormal ? (
                  <img
                    src={row.card.imageNormal}
                    alt={row.card.name}
                    loading="lazy"
                    className={`w-full rounded-xl transition duration-150 group-hover:scale-[1.02] group-hover:shadow-lg group-hover:shadow-black/50 group-hover:ring-2 group-hover:ring-accent ${row.board === 'maybe' ? 'opacity-50' : ''}`}
                  />
                ) : (
                  <div className="flex aspect-[63/88] w-full items-center justify-center rounded-xl border border-edge bg-surface p-2 text-center text-xs text-ink-muted">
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

- [ ] **Step 2: Replace `client/src/components/CardColumns.tsx` with:**

(No hover scale here — cards overlap vertically, scaling would clip under neighbors. Ring only.)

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
        <div key={group.key} className="w-56 shrink-0">
          <h2 className="mb-2 text-center text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {group.key}{' '}
            <span className="font-normal text-ink-muted/70">({group.rows.length})</span>
          </h2>
          <div>
            {group.rows.map((row, i) => (
              <button
                key={`${group.key}-${row.id}`}
                type="button"
                onClick={() => onSelect(row)}
                className={`group relative block w-full ${i > 0 ? '-mt-[121%]' : ''}`}
                style={{ zIndex: i }}
                title={row.card.name}
              >
                {row.card.imageNormal ? (
                  <img
                    src={row.card.imageNormal}
                    alt={row.card.name}
                    loading="lazy"
                    className={`w-full rounded-lg shadow transition duration-150 group-hover:ring-2 group-hover:ring-accent ${row.board === 'maybe' ? 'opacity-50' : ''}`}
                  />
                ) : (
                  <div className="flex aspect-[63/88] w-full items-center justify-center rounded-lg border border-edge bg-surface p-2 text-center text-xs text-ink-muted">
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

- [ ] **Step 3: Restyle `client/src/components/CardTable.tsx`** — exact replacements:

- Header row `<tr className="border-b text-left">` → `<tr className="border-b border-edge text-left text-xs uppercase tracking-wider text-ink-muted">`
- Group row `border-b bg-gray-100` → `border-b border-edge bg-surface`
- Group count span `font-normal text-gray-500` → `font-normal text-ink-muted`
- Body row `cursor-pointer border-b hover:bg-gray-50` → `cursor-pointer border-b border-edge/60 transition-colors duration-150 hover:bg-raised/60`
- Maybe badge `ml-2 rounded bg-amber-100 px-1 text-xs text-amber-800` → `ml-2 rounded bg-accent/15 px-1.5 text-xs text-accent`
- Remove button `px-2 text-red-600 hover:text-red-800` → `px-2 text-ink-muted transition-colors duration-150 hover:text-red-400`

- [ ] **Step 4: Restyle `client/src/components/CardDetail.tsx`** — exact replacements:

- `<aside>`: `…w-96 overflow-y-auto border-l bg-white p-4 shadow-lg` → `…w-96 overflow-y-auto border-l border-edge bg-surface p-4 shadow-xl shadow-black/50` (keep the `fixed right-0 top-0 z-10 h-full w-96` prefix)
- Close button `px-2 text-gray-500 hover:text-black` → `px-2 text-ink-muted transition-colors duration-150 hover:text-ink`
- Type line `text-sm text-gray-700` → `text-sm text-ink-muted`
- Price `mt-2 text-sm text-gray-600` → `mt-2 text-sm text-ink-muted`
- Board buttons base `rounded border px-3 py-1 text-sm capitalize` → `rounded-lg border px-3 py-1 text-sm capitalize transition-colors duration-150`; active `border-blue-600 bg-blue-50 font-semibold` → `border-accent bg-accent/10 font-semibold text-accent`; inactive `border-gray-300` → `border-edge text-ink-muted hover:text-ink`
- Discuss button `mt-2 text-sm text-blue-700 underline` → `mt-2 text-sm font-medium text-accent hover:underline`
- Both `<h3 className="mb-1 text-sm font-semibold">` → `<h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-muted">`
- Tag input `w-full rounded border px-2 py-1 text-sm` → `w-full rounded-lg border border-edge bg-base px-2 py-1 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none`
- Notes textarea `w-full rounded border px-2 py-1 text-sm` → `w-full rounded-lg border border-edge bg-base px-2 py-1 text-sm text-ink focus:border-accent focus:outline-none`

- [ ] **Step 5: Verify tests and build**

Run: `npm run test -w client` then `npm run build -w client`
Expected: all green (CardDetail.test asserts text/roles only).

- [ ] **Step 6: Commit**

```bash
git add client/src/components/CardGrid.tsx client/src/components/CardColumns.tsx client/src/components/CardTable.tsx client/src/components/CardDetail.tsx
git commit -m "feat: dark card grid, columns, table, and detail panel"
```

---

### Task 7: Chat sidebar

**Files:**
- Modify: `client/src/components/ChatSidebar.tsx`

**Interfaces:**
- Consumes: tokens only (raw classes — this file is complex; no primitive churn).

- [ ] **Step 1: Apply these exact replacements in `client/src/components/ChatSidebar.tsx`:**

- CardRefText highlight span: `group relative font-semibold text-blue-800` → `group relative font-semibold text-accent`
- Floating open button: `fixed bottom-4 right-4 z-20 rounded-full bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-lg` → `fixed bottom-4 right-4 z-20 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-slate-950 shadow-lg shadow-black/50 transition-colors duration-150 hover:bg-amber-300`
- `<aside>`: `…flex-col border-l bg-white shadow-xl` → `…flex-col border-l border-edge bg-surface shadow-xl shadow-black/50`
- Header div `flex items-center justify-between border-b p-3` → `flex items-center justify-between border-b border-edge p-3`
- Header close button `px-2 text-gray-500 hover:text-black` → `px-2 text-ink-muted transition-colors duration-150 hover:text-ink`
- Token input `w-full rounded border px-2 py-1` → `w-full rounded-lg border border-edge bg-base px-2 py-1 text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none`
- Save token button `rounded bg-blue-600 px-3 py-1 text-white` → `rounded-lg bg-accent px-3 py-1 font-semibold text-slate-950 transition-colors duration-150 hover:bg-amber-300`
- Both error `<p>`s: `text-red-600` → `text-red-400`
- Empty-state `<p className="text-gray-500">` → `<p className="text-ink-muted">`
- Proposal card `mr-6 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2` → `mr-6 rounded-lg border border-accent/40 bg-accent/10 px-3 py-2`
- Proposal reason span `text-gray-600` → `text-ink-muted`
- Accept button `rounded bg-green-600 px-3 py-0.5 text-white` → `rounded-lg bg-emerald-500 px-3 py-0.5 font-medium text-emerald-950 transition-colors duration-150 hover:bg-emerald-400`
- Reject button `rounded border px-3 py-0.5` → `rounded-lg border border-edge px-3 py-0.5 text-ink-muted transition-colors duration-150 hover:text-ink`
- Resolved status `<p>` `mt-1 text-xs font-semibold uppercase text-gray-500` → `mt-1 text-xs font-semibold uppercase text-ink-muted`
- Message bubbles: `ml-6 bg-blue-50` → `ml-6 bg-raised` and `mr-6 bg-gray-100` → `mr-6 border border-edge bg-base/60`
- Live turn container `mr-6 space-y-1 rounded-lg bg-gray-100 px-3 py-2` → `mr-6 space-y-1 rounded-lg border border-edge bg-base/60 px-3 py-2`
- Tool label `<p>` `text-xs text-gray-500` → `text-xs text-ink-muted`
- Thinking `<p>` `whitespace-pre-wrap text-xs italic text-gray-400` → `whitespace-pre-wrap text-xs italic text-ink-muted/80`
- "Thinking…" `<p className="text-gray-400">` → `<p className="text-ink-muted">`
- Composer wrap `border-t p-3` → `border-t border-edge p-3`
- Composer input `w-full rounded border px-2 py-1.5 text-sm` → `w-full rounded-lg border border-edge bg-base px-2 py-1.5 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none`

- [ ] **Step 2: Run its tests**

Run: `npm run test -w client -- ChatSidebar`
Expected: PASS.

- [ ] **Step 3: Verify full tests and build, then commit**

Run: `npm run test -w client` then `npm run build -w client` — all green.

```bash
git add client/src/components/ChatSidebar.tsx
git commit -m "feat: dark chat sidebar with amber agent accents"
```

---

### Task 8: Draft flow pages (setup, draft, deck)

**Files:**
- Modify: `client/src/pages/DraftSetupPage.tsx`
- Modify: `client/src/pages/DraftPage.tsx`
- Modify: `client/src/pages/DeckPage.tsx`

**Interfaces:**
- Consumes: `Button`, `Input`, `Select`, `Panel` (Task 2).

- [ ] **Step 1: Restyle `client/src/pages/DraftSetupPage.tsx`:**

Add imports:

```tsx
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Panel } from '../components/ui/Panel';
```

Replacements:

- `NumField` input: replace the raw `<input …className="w-20 rounded border px-2 py-1" />` with `<Input type="number" value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-20" />`
- Remove the header's `Back to cube` `<Link>` (shell tabs cover it); keep the `<h1>`; `Link` import stays (used by Past drafts).
- `<h1>`: `text-2xl font-bold` → `text-2xl font-bold tracking-tight`
- Wrap the settings block: `<div className="max-w-xs space-y-2">` → `<Panel className="max-w-sm space-y-3">` (closing tag `</Panel>`)
- Seed input: `<input …className="w-20 rounded border px-2 py-1" />` → `<Input value={seedText} onChange={(e) => setSeedText(e.target.value)} className="w-20" />`
- Cards-needed `<p className="text-sm text-gray-600">` → `<p className="text-sm text-ink-muted">`
- Start button: `<button …className="rounded bg-blue-600 px-4 py-1.5 text-sm text-white disabled:opacity-50">` → `<Button variant="primary" className="px-4" onClick={() => start.mutate()} disabled={!valid || start.isPending}>Start draft</Button>`
- Error `<p className="text-sm text-red-600">` → `<p className="text-sm text-red-400">`
- Past drafts `<h2 className="mb-2 text-sm font-semibold">` → `<h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">`
- Past draft links `text-blue-700 underline` → `font-medium text-accent hover:underline`

- [ ] **Step 2: Restyle `client/src/pages/DraftPage.tsx`:**

Add imports:

```tsx
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
```

Replacements:

- PackGrid pick button: add `group` — `<button key={id} type="button" onClick={() => onPick(id)} title={…}>` → `<button key={id} type="button" onClick={() => onPick(id)} className="group" title={…}>`
- PackGrid img: `w-full rounded-xl hover:ring-2 hover:ring-blue-500` → `w-full rounded-xl transition duration-150 group-hover:scale-[1.02] group-hover:shadow-lg group-hover:shadow-black/50 group-hover:ring-2 group-hover:ring-accent`
- PackGrid fallback span: `…rounded-xl border p-2 text-center text-xs hover:ring-2 hover:ring-blue-500` → `…rounded-xl border border-edge bg-surface p-2 text-center text-xs text-ink-muted group-hover:ring-2 group-hover:ring-accent`
- PoolPanel `<aside className="w-56 shrink-0 text-sm">` → `<aside className="w-64 shrink-0 self-start rounded-xl border border-edge bg-surface p-4 text-sm">`
- PoolPanel `<h3 className="text-xs font-semibold text-gray-600">` → `<h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">`
- PoolPanel mana value span `text-gray-400` → `text-ink-muted/70`
- Loading `<p className="text-sm text-gray-600">` → `<p className="text-sm text-ink-muted">`
- `<h1>`: `text-2xl font-bold` → `text-2xl font-bold tracking-tight`
- Back link `text-sm text-blue-700 underline` → `text-sm font-medium text-accent hover:underline` (kept: `/drafts/:id` has no shell tabs)
- Pack heading + `Pick history` heading: `mb-2 text-sm font-semibold` → `mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted`
- Complete `<p className="mb-3 text-sm font-semibold text-green-700">` → `…text-emerald-400`
- Build deck button: `<button …className="mb-6 rounded bg-blue-600 px-4 py-1.5 text-sm text-white disabled:opacity-50">` → `<Button variant="primary" className="mb-6 px-4" onClick={…} disabled={buildDeck.isPending}>Build deck</Button>` (same onClick)
- Both review `<select …className="rounded border px-1 py-0.5">` → `<Select …>` with identical value/onChange/options (drop the className)

- [ ] **Step 3: Restyle `client/src/pages/DeckPage.tsx`:**

Add import: `import { Button } from '../components/ui/Button';`

Replacements:

- CardList row button `w-full rounded px-1 text-left hover:bg-blue-50` → `w-full rounded px-1 text-left transition-colors duration-150 hover:bg-raised`
- CardList mana value span `text-gray-400` → `text-ink-muted/70`
- Loading `<p className="text-sm text-gray-600">` → `<p className="text-sm text-ink-muted">`
- Deck name input `rounded border px-2 py-1 text-lg font-bold` → `rounded-lg border border-edge bg-surface px-2 py-1 text-lg font-bold text-ink focus:border-accent focus:outline-none`
- Back link `text-sm text-blue-700 underline` → `text-sm font-medium text-accent hover:underline`
- Save button: `<button …className="rounded bg-blue-600 px-4 py-1 text-white disabled:opacity-50">` → `<Button variant="primary" className="px-4" onClick={() => save.mutate()} disabled={save.isPending}>Save</Button>`
- `Saved.` span `text-green-700` → `text-emerald-400`
- Export buttons: `<button key={label} …className="text-blue-700 underline">` → `<Button key={label} variant="ghost" onClick={…}>` (same onClick/children)
- Land − / + buttons: `rounded border px-1.5` → `rounded border border-edge px-1.5 text-ink-muted transition-colors duration-150 hover:border-slate-500 hover:text-ink`
- Curve/colors summary `mb-4 text-sm text-gray-700` → `mb-4 text-sm text-ink-muted`
- Both section `<h2 className="mb-2 text-sm font-semibold">` → `<h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">`

- [ ] **Step 4: Run affected tests**

Run: `npm run test -w client -- DraftPage DraftSetupPage DeckPage`
Expected: PASS.

- [ ] **Step 5: Full tests + build, then commit**

Run: `npm run test -w client` then `npm run build -w client` — all green.

```bash
git add client/src/pages/DraftSetupPage.tsx client/src/pages/DraftPage.tsx client/src/pages/DeckPage.tsx
git commit -m "feat: dark draft setup, draft, and deck pages"
```

---

### Task 9: Utility pages (analysis, history, import, print)

**Files:**
- Modify: `client/src/pages/AnalysisPage.tsx`
- Modify: `client/src/pages/HistoryPage.tsx`
- Modify: `client/src/pages/ImportPage.tsx`
- Modify: `client/src/pages/PrintPage.tsx`

**Interfaces:**
- Consumes: `Button`, `Input`, `Select` (Task 2); shell tabs (Task 3) replace all `Back to cube` links on these four cube-scoped pages.

- [ ] **Step 1: Restyle `client/src/pages/AnalysisPage.tsx`:**

Add import: `import { Select } from '../components/ui/Select';` — and remove the `Link` import (its only use, `Back to cube`, is deleted below); change `import { Link, useParams } from 'react-router-dom';` → `import { useParams } from 'react-router-dom';`

Replacements:

- `CurveBars` count span `text-xs text-gray-600` → `text-xs text-ink-muted`
- `CurveBars` bar `w-full rounded-t bg-blue-500` → `w-full rounded-t bg-accent`
- `CurveBars` mv label `text-xs text-gray-500` → `text-xs text-ink-muted`
- `Section` component: `<section className="mb-6">` → `<section className="mb-6 rounded-xl border border-edge bg-surface p-4">` and `<h2 className="mb-2 text-sm font-semibold">` → `<h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-muted">`
- `<h1>`: `text-2xl font-bold` → `text-2xl font-bold tracking-tight`
- Header `As of` label: `flex items-center gap-1 text-sm` → `flex items-center gap-1.5 text-sm text-ink-muted`; its `<select …className="rounded border px-1 py-0.5">` → `<Select …>` (same value/onChange/options)
- Card count span `text-sm text-gray-600` → `text-sm text-ink-muted`
- Delete the `Back to cube` `<Link>` element
- Curve table cells `w-8 text-center text-gray-600` → `w-8 text-center text-ink-muted`
- `No tags yet.` / `No completed drafts yet.` `<p className="text-sm text-gray-600">` → `text-sm text-ink-muted`
- Coverage chip normal: `border-gray-300 text-gray-800` → `border-edge text-ink`; starved: `border-red-400 text-red-700` → `border-red-400/60 text-red-400` (KEEPS `red` in className for `AnalysisPage.test.tsx:95`)
- Pair rows `text-red-700` → `text-red-400`
- Composition-check muted spans (`text-gray-600`, two places) → `text-ink-muted`

- [ ] **Step 2: Restyle `client/src/pages/HistoryPage.tsx`:**

Add imports:

```tsx
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
```

Remove `Link` from the react-router-dom import (only used by the deleted back link): `import { useParams } from 'react-router-dom';`

Replacements:

- `DiffColumn` call sites: `color="text-green-700"` → `color="text-emerald-400"` and `color="text-red-700"` → `color="text-red-400"`
- `<h1>`: `text-2xl font-bold` → `text-2xl font-bold tracking-tight`; delete the `Back to cube` `<Link>`
- Version input: `<input …className="rounded border px-2 py-1 text-sm" />` → `<Input value={versionName} onChange={(e) => setVersionName(e.target.value)} placeholder="Version name (e.g. v1)" />`
- Save button: `<button type="submit" className="rounded bg-blue-600 px-3 py-1 text-sm text-white">` → `<Button type="submit" variant="primary">Save version</Button>`
- `Compare` + `Timeline` `<h2 className="mb-2 text-sm font-semibold">` → `<h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">`
- Both compare labels: `flex items-center gap-1` → `flex items-center gap-1.5 text-ink-muted`; both `<select …className="rounded border px-1 py-0.5">` → `<Select …>` (same props/options)
- `No changes recorded yet.` `text-sm text-gray-600` → `text-sm text-ink-muted`
- Version timeline row highlight `bg-blue-50 font-semibold` → `bg-raised/70 font-semibold`
- Timestamp span `text-xs font-normal text-gray-500` → `text-xs font-normal text-ink-muted`
- Revert button `text-xs text-blue-700 underline` → `text-xs font-medium text-accent hover:underline`

- [ ] **Step 3: Restyle `client/src/pages/ImportPage.tsx`:**

Add imports:

```tsx
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
```

Remove `Link` from the react-router-dom import (back link deleted; `useNavigate, useParams` stay).

Replacements:

- `<h1>`: `text-2xl font-bold` → `text-2xl font-bold tracking-tight`; delete the `Back to cube` `<Link>`
- Textarea `w-full rounded border p-2 font-mono text-sm` → `w-full rounded-lg border border-edge bg-surface p-3 font-mono text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none`
- Preview button: `<button …className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">` → `<Button variant="primary" onClick={() => preview.mutate()} disabled={!entries.length || preview.isPending}>` (same children)
- `Tags for all:` label `flex items-center gap-1 text-sm` → `flex items-center gap-1.5 text-sm text-ink-muted`; its input → `<Input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="theme, package" />`
- All three error/unresolved `<p>`s: `text-red-600` → `text-red-400`
- Preview table header `<tr className="border-b text-left">` → `<tr className="border-b border-edge text-left text-xs uppercase tracking-wider text-ink-muted">`
- Preview rows `border-b` → `border-b border-edge/60`
- `ok` span `text-green-700` → `text-emerald-400`; `not found` span `text-red-600` → `text-red-400`
- Import button: `<button …className="mt-3 rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">` → `<Button variant="primary" className="mt-3" onClick={() => doImport.mutate()} disabled={!resolvedEntries.length || doImport.isPending}>` (same children)

- [ ] **Step 4: Restyle `client/src/pages/PrintPage.tsx`:**

Add imports:

```tsx
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
```

Remove `Link` from the react-router-dom import (back link deleted; `useParams` stays).

Replacements:

- `<h1>`: `text-2xl font-bold` → `text-2xl font-bold tracking-tight`; delete the `Back to cube` `<Link>`
- Filter input: `<input …className="w-64 rounded border px-2 py-1" />` → `<Input value={filterText} onChange={(e) => setFilterText(e.target.value)} placeholder="Filter: t:creature c:w tag:new" className="w-64" />`
- `Added since` label `flex items-center gap-1` → `flex items-center gap-1.5 text-ink-muted`; its `<select …className="rounded border px-1 py-0.5">` → `<Select …>` (same props/options)
- Selected-count span `text-gray-600` → `text-ink-muted`
- `All` / `None` buttons: `<button …className="text-blue-700 underline">` → `<Button variant="ghost" onClick={…}>` (same onClick/children)
- Generate button: `<button …className="rounded bg-blue-600 px-4 py-1 text-white disabled:opacity-50">` → `<Button variant="primary" className="px-4" onClick={generate} disabled={!selectedRows.length || busy}>` (same children)
- Error `<p className="mb-2 text-sm text-red-600">` → `mb-2 text-sm text-red-400`
- Checkbox: `<input type="checkbox" …/>` gets `className="accent-amber-400"`

- [ ] **Step 5: Run affected tests**

Run: `npm run test -w client -- AnalysisPage HistoryPage ImportPage PrintPage`
Expected: PASS — including the `/red/` class assertion in AnalysisPage.test.

- [ ] **Step 6: Full tests + build, then commit**

Run: `npm run test -w client` then `npm run build -w client` — all green (build catches any leftover unused `Link` imports).

```bash
git add client/src/pages/AnalysisPage.tsx client/src/pages/HistoryPage.tsx client/src/pages/ImportPage.tsx client/src/pages/PrintPage.tsx
git commit -m "feat: dark analysis, history, import, and print pages"
```

---

### Task 10: Full verification + browser walkthrough

**Files:** none (verification only)

- [ ] **Step 1: Full suite + lint + build**

Run: `npm run test -w client` → all pass.
Run: `npm run lint -w client` → no errors (catches unused imports).
Run: `npm run build -w client` → succeeds.

- [ ] **Step 2: Browser walkthrough**

Run `npm run dev` (starts server + client; client on the Vite port it prints, normally http://localhost:5173). Visit and eyeball every page against the spec:

1. `/` cube list — panel cards, hover border glows amber
2. `/cubes/:id` — shell tabs, segmented view control (all three views), filter chips, QuickAdd dropdown
3. Card detail sidebar (click a card) — dark panel, board toggle, tags, notes
4. `/cubes/:id/analysis` — gold curve bars, panel sections
5. `/cubes/:id/history` — compare selects, timeline
6. `/cubes/:id/import` — textarea, preview table
7. `/cubes/:id/print` — checklist, generate button
8. `/cubes/:id/draft` → start a draft → `/drafts/:id` — pack hover rings, pool panel
9. Build deck → `/decks/:id` — pool/deck lists, land steppers, exports
10. Chat sidebar (Agent button) — bubbles, proposal cards, card-name hover previews

Checks on every page: no white/light patches, no unreadable gray-on-dark text, focus ring visible when tabbing, native selects render dark.

- [ ] **Step 3: Fix anything found, re-run tests, commit fixes**

```bash
git add -A client/src
git commit -m "fix: dark theme polish from browser walkthrough"
```

(Skip the commit if the walkthrough is clean.)
