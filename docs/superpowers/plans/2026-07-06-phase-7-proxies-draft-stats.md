# Phase 7: Proxy Printing + Draft-Informed Stats Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** A Print page that selects cards (filter syntax, or "added since version X") and downloads a print-ready PDF (9 cards/page at 63×88mm, card images with text-proxy fallback, server-generated with pdf-lib), plus draft-informed statistics (first-pick rate, average pick position, wheel rate) aggregated from saved drafts on the Analysis page.

**Architecture:** `buildProxyPdf` lives in `server/src/pdf/proxies.ts` with an injectable image fetcher (tests use a null fetcher → text-proxy fallback path). A thin route accepts `scryfallIds[]` (duplicates = multiple copies) and streams `application/pdf`. Draft stats are a pure `shared/` function over stored `DraftState.history` records (no pack reconstruction needed: pick positions come straight from `pickInRound`). The Print page reuses the shared filter language and `diffChangelog` for "added since version X".

**Tech stack:** unchanged + **pdf-lib** (new server dependency — the first new package since scaffolding, flagged and approved).

**Non-goals (deferred):**
- "Seen but not picked" metrics — initial pack contents aren't reconstructable from stored history (the original shuffled card list isn't persisted), so rates are defined over recorded picks: first-pick rate = share of a card's picks at position 1; wheel rate = share picked after a full table lap (`pickInRound >= players`).
- Cut lines / duplex back-printing on the PDF — single-sided fronts only.

## Global constraints (unchanged, still binding)

- Node >= 20; node NOT on PATH — Git Bash prefix `export PATH="/c/Program Files/Microsoft Visual Studio/2022/Community/MSBuild/Microsoft/VisualStudio/NodeJs:$PATH"`.
- All packages `"type": "module"`, strict TS; `@cube/shared` raw TS source.
- New API routes mount BEFORE the `app.all('/api/*', ...404)` guard.
- Server tests use `createDb(':memory:')`; client tests stub `fetch`.
- Branch `feat/phase-7-proxies-stats`; one commit per task minimum.

---

## Task 1: pdf-lib install + shared draft stats

**Files:**
- Modify: `server/package.json` (via npm)
- Create: `shared/src/draftStats.ts`, `shared/src/draftStats.test.ts`
- Modify: `shared/src/index.ts`

**Step 1: Install** — from repo root:

```bash
npm install pdf-lib -w server
```

Expected: `server/package.json` gains `"pdf-lib": "^1.17.1"` (or current), lockfile updated.

**Step 2: Failing tests** — `shared/src/draftStats.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import { draftStats } from './draftStats';
import type { DraftState } from './draft';

function draft(history: [seat: number, cardId: string, round: number, pickInRound: number][], players = 4): DraftState {
  return {
    config: { players, packsPerPlayer: 1, cardsPerPack: 8, picksPerRound: 1, seed: 1 },
    round: 0,
    hands: [],
    unopened: [],
    pools: [],
    pickedThisStep: [],
    history: history.map(([seat, cardId, round, pickInRound]) => ({ seat, cardId, round, pickInRound })),
    complete: true
  };
}

describe('draftStats', () => {
  it('computes first-pick rate, avg position, wheel rate per card', () => {
    const drafts = [
      draft([
        [0, 'bolt', 0, 0],   // first pick
        [1, 'snap', 0, 0],   // first pick
        [0, 'wheely', 0, 5]  // pickInRound 5 >= players 4 → wheeled
      ]),
      draft([
        [2, 'bolt', 0, 2]    // picked 3rd
      ])
    ];
    const stats = draftStats(drafts);
    const bolt = stats.find((s) => s.scryfallId === 'bolt')!;
    expect(bolt.timesDrafted).toBe(2);
    expect(bolt.firstPickRate).toBe(0.5);
    expect(bolt.avgPickPosition).toBe(2); // (1 + 3) / 2, 1-based
    expect(bolt.wheelRate).toBe(0);

    const wheely = stats.find((s) => s.scryfallId === 'wheely')!;
    expect(wheely.wheelRate).toBe(1);
    expect(wheely.firstPickRate).toBe(0);

    // sorted by avg pick position ascending (snap avg 1, bolt avg 2, wheely avg 6)
    expect(stats.map((s) => s.scryfallId)).toEqual(['snap', 'bolt', 'wheely']);
  });

  it('returns empty for no drafts', () => {
    expect(draftStats([])).toEqual([]);
  });
});
```

**Step 3: Implement** — `shared/src/draftStats.ts`:

```ts
import type { DraftState } from './draft';

export interface CardDraftStats {
  scryfallId: string;
  timesDrafted: number;
  firstPickRate: number;
  avgPickPosition: number;
  wheelRate: number;
}

export function draftStats(drafts: DraftState[]): CardDraftStats[] {
  const acc = new Map<string, { n: number; first: number; posSum: number; wheels: number }>();
  for (const draft of drafts) {
    const wheelAt = draft.config.players;
    for (const pick of draft.history) {
      const cur = acc.get(pick.cardId) ?? { n: 0, first: 0, posSum: 0, wheels: 0 };
      cur.n++;
      cur.posSum += pick.pickInRound + 1;
      if (pick.pickInRound === 0) cur.first++;
      if (pick.pickInRound >= wheelAt) cur.wheels++;
      acc.set(pick.cardId, cur);
    }
  }
  return [...acc.entries()]
    .map(([scryfallId, s]) => ({
      scryfallId,
      timesDrafted: s.n,
      firstPickRate: s.first / s.n,
      avgPickPosition: s.posSum / s.n,
      wheelRate: s.wheels / s.n
    }))
    .sort((a, b) => a.avgPickPosition - b.avgPickPosition || b.timesDrafted - a.timesDrafted);
}
```

**Step 4: Export** — add `export * from './draftStats';` to `shared/src/index.ts`.

**Step 5: Verify** `npm run test -w shared`, `npm run typecheck -w shared`. **Commit:** `feat: draft-informed stats from pick history` (includes the pdf-lib dependency).

---

## Task 2: Proxy PDF builder

**Files:**
- Create: `server/src/pdf/proxies.ts`, `server/src/pdf/proxies.test.ts`

**Interfaces produced (used by Task 3):**
- `ProxyCard { name, manaCost, typeLine, oracleText, imageNormal }`
- `ImageFetcher = (url: string) => Promise<Uint8Array | null>`, `defaultImageFetcher`
- `buildProxyPdf(cards: ProxyCard[], fetchImage?) → Promise<Uint8Array>` — A4 pages, 3×3 grid of 63×88mm slots; embeds the card image (JPG/PNG) when fetchable, else draws a bordered text proxy (name/cost/type/wrapped oracle); image bytes cached per URL within a build.

**Step 1: Failing tests** — `server/src/pdf/proxies.test.ts`:

```ts
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { buildProxyPdf, type ProxyCard } from './proxies';

const card = (name: string): ProxyCard => ({
  name,
  manaCost: '{1}{R}',
  typeLine: 'Instant',
  oracleText: 'Deal 3 damage to any target. Storm — cast a copy.',
  imageNormal: `http://img.local/${name}.jpg`
});

describe('buildProxyPdf', () => {
  it('lays out 9 cards per A4 page with text fallback', async () => {
    const cards = Array.from({ length: 10 }, (_, i) => card(`Card ${i}`));
    const bytes = await buildProxyPdf(cards, async () => null);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
    expect(Math.round(w)).toBe(Math.round(210 * 2.83465));
    expect(Math.round(h)).toBe(Math.round(297 * 2.83465));
  });

  it('fetches each unique image URL once', async () => {
    const fetchImage = vi.fn(async () => null);
    const one = card('Same');
    await buildProxyPdf([one, one, one], fetchImage);
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it('handles cards with unicode text without throwing', async () => {
    const weird = { ...card('Æther — “Test”'), oracleText: '—•’ 変' };
    await expect(buildProxyPdf([weird], async () => null)).resolves.toBeTruthy();
  });
});
```

**Step 2: Implement** — `server/src/pdf/proxies.ts`:

```ts
import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, rgb } from 'pdf-lib';

const MM = 2.83465;
const CARD_W = 63 * MM;
const CARD_H = 88 * MM;
const PAGE_W = 210 * MM;
const PAGE_H = 297 * MM;
const MARGIN_X = (PAGE_W - 3 * CARD_W) / 2;
const MARGIN_Y = (PAGE_H - 3 * CARD_H) / 2;

export interface ProxyCard {
  name: string;
  manaCost: string;
  typeLine: string;
  oracleText: string;
  imageNormal: string;
}

export type ImageFetcher = (url: string) => Promise<Uint8Array | null>;

export const defaultImageFetcher: ImageFetcher = async (url) => {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return null;
  }
};

const REPLACEMENTS: Record<string, string> = {
  '—': '-',
  '–': '-',
  '’': "'",
  '‘': "'",
  '“': '"',
  '”': '"',
  '•': '*',
  'Æ': 'AE',
  'æ': 'ae'
};

function sanitize(text: string): string {
  return text.replace(/[^\x20-\x7E\n]/g, (ch) => REPLACEMENTS[ch] ?? '?');
}

function wrap(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if ((line ? line + ' ' + word : word).length > maxChars) {
        if (line) lines.push(line);
        line = word;
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawTextProxy(
  page: PDFPage,
  card: ProxyCard,
  x: number,
  y: number,
  font: PDFFont,
  bold: PDFFont
) {
  page.drawRectangle({
    x,
    y,
    width: CARD_W,
    height: CARD_H,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1
  });
  const pad = 8;
  page.drawText(sanitize(card.name), {
    x: x + pad,
    y: y + CARD_H - 18,
    size: 10,
    font: bold,
    maxWidth: CARD_W - 2 * pad
  });
  page.drawText(sanitize(card.manaCost), {
    x: x + pad,
    y: y + CARD_H - 32,
    size: 8,
    font
  });
  page.drawText(sanitize(card.typeLine), {
    x: x + pad,
    y: y + CARD_H - 46,
    size: 8,
    font,
    maxWidth: CARD_W - 2 * pad
  });
  const lines = wrap(sanitize(card.oracleText), 42).slice(0, 20);
  lines.forEach((line, i) => {
    page.drawText(line, { x: x + pad, y: y + CARD_H - 64 - i * 9, size: 7, font });
  });
}

export async function buildProxyPdf(
  cards: ProxyCard[],
  fetchImage: ImageFetcher = defaultImageFetcher
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const imageCache = new Map<string, PDFImage | null>();

  for (let i = 0; i < cards.length; i++) {
    const slot = i % 9;
    const page = slot === 0 ? doc.addPage([PAGE_W, PAGE_H]) : doc.getPage(Math.floor(i / 9));
    const col = slot % 3;
    const rowIdx = Math.floor(slot / 3);
    const x = MARGIN_X + col * CARD_W;
    const y = PAGE_H - MARGIN_Y - (rowIdx + 1) * CARD_H;
    const card = cards[i];

    let image: PDFImage | null = null;
    if (card.imageNormal) {
      if (!imageCache.has(card.imageNormal)) {
        const bytes = await fetchImage(card.imageNormal);
        let embedded: PDFImage | null = null;
        if (bytes) {
          try {
            embedded = await doc.embedJpg(bytes);
          } catch {
            try {
              embedded = await doc.embedPng(bytes);
            } catch {
              embedded = null;
            }
          }
        }
        imageCache.set(card.imageNormal, embedded);
      }
      image = imageCache.get(card.imageNormal) ?? null;
    }

    if (image) {
      page.drawImage(image, { x, y, width: CARD_W, height: CARD_H });
    } else {
      drawTextProxy(page, card, x, y, font, bold);
    }
  }
  return doc.save();
}
```

**Step 3: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: proxy pdf builder (9-up A4, image with text fallback)`

---

## Task 3: Proxy route

**Files:**
- Create: `server/src/routes/proxies.ts`, `server/src/routes/proxies.test.ts`
- Modify: `server/src/app.ts` (mount + `AppDeps.fetchImage`)

**Interfaces produced (used by Task 4):**
- `POST /api/cubes/:cubeId/proxies` `{ scryfallIds: string[] }` → `application/pdf` bytes (duplicate ids = multiple copies); 404 unknown cube; 400 empty/unknown ids.

**Step 1: Failing tests** — `server/src/routes/proxies.test.ts`:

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
  imageNormal: 'http://img.local/bolt.jpg',
  priceUsd: '1.50',
  json: '{}'
};

const json = (body: unknown) => ({
  method: 'POST' as const,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

function setup() {
  return createApp(createDb(':memory:'), {
    fetchCard: vi.fn().mockResolvedValue(boltRow),
    autocomplete: vi.fn(),
    fetchImage: vi.fn(async () => null)
  });
}

async function seed(app: ReturnType<typeof setup>) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  await app.request(`/api/cubes/${cube.id}/cards`, json({ name: 'Bolt' }));
  return cube.id as number;
}

describe('proxies route', () => {
  it('returns a pdf for requested cards (duplicates allowed)', async () => {
    const app = setup();
    const cubeId = await seed(app);
    const res = await app.request(
      `/api/cubes/${cubeId}/proxies`,
      json({ scryfallIds: ['abc-123', 'abc-123'] })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/pdf');
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
  });

  it('400s on empty or unknown ids', async () => {
    const app = setup();
    const cubeId = await seed(app);
    expect((await app.request(`/api/cubes/${cubeId}/proxies`, json({ scryfallIds: [] }))).status).toBe(400);
    expect(
      (await app.request(`/api/cubes/${cubeId}/proxies`, json({ scryfallIds: ['nope'] }))).status
    ).toBe(400);
  });

  it('404s on unknown cube', async () => {
    const app = setup();
    expect((await app.request('/api/cubes/9/proxies', json({ scryfallIds: ['x'] }))).status).toBe(404);
  });
});
```

**Step 2: Implement** — `server/src/routes/proxies.ts`:

```ts
import { eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { cards, cubes } from '../db/schema';
import { buildProxyPdf, defaultImageFetcher, type ImageFetcher } from '../pdf/proxies';

export function proxiesRoutes(db: Db, fetchImage: ImageFetcher = defaultImageFetcher) {
  const app = new Hono();

  app.post('/:cubeId/proxies', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const body = await c.req.json<{ scryfallIds?: string[] }>();
    const ids = Array.isArray(body.scryfallIds) ? body.scryfallIds : [];
    if (!ids.length) return c.json({ error: 'scryfallIds is required' }, 400);
    const rows = db
      .select()
      .from(cards)
      .where(inArray(cards.scryfallId, [...new Set(ids)]))
      .all();
    const byId = new Map(rows.map((row) => [row.scryfallId, row]));
    const list = ids
      .map((id) => byId.get(id))
      .filter((row): row is NonNullable<typeof row> => !!row)
      .map((row) => ({
        name: row.name,
        manaCost: row.manaCost,
        typeLine: row.typeLine,
        oracleText: row.oracleText,
        imageNormal: row.imageNormal
      }));
    if (!list.length) return c.json({ error: 'no known cards in selection' }, 400);
    const pdf = await buildProxyPdf(list, fetchImage);
    return c.body(pdf, 200, { 'content-type': 'application/pdf' });
  });

  return app;
}
```

**Step 3: Mount** — in `server/src/app.ts`: extend `AppDeps` with `fetchImage?: ImageFetcher;` (import the type from `./pdf/proxies`) and mount before the 404 guard:

```ts
app.route('/api/cubes', proxiesRoutes(db, deps.fetchImage));
```

**Step 4: Verify** `npm run test -w server`, `npm run typecheck -w server`. **Commit:** `feat: proxy pdf endpoint`

---

## Task 4: Print page (selection by filter / since-version)

**Files:**
- Create: `client/src/pages/PrintPage.tsx`, `client/src/pages/PrintPage.test.tsx`
- Modify: `client/src/download.ts` (blob variant), `client/src/App.tsx` (route), `client/src/pages/CubePage.tsx` (link)

**Step 1: Blob download helper** — append to `client/src/download.ts`:

```ts
export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
```

**Step 2: Failing test** — `client/src/pages/PrintPage.test.tsx`:

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrintPage } from './PrintPage';

const card = (id: string, name: string, typeLine = 'Instant') => ({
  scryfallId: id,
  name,
  manaCost: '{R}',
  manaValue: 1,
  colors: ['R'],
  colorIdentity: ['R'],
  typeLine,
  oracleText: '',
  rarity: 'common',
  set: 'tst',
  imageSmall: '',
  imageNormal: '',
  priceUsd: null
});

const cubeCards = [
  { id: 1, cubeId: 1, board: 'main', notes: '', addedAt: '', tags: [], card: card('a', 'Bolt') },
  { id: 2, cubeId: 1, board: 'main', notes: '', addedAt: '', tags: [], card: card('b', 'Bear', 'Creature — Bear') },
  { id: 3, cubeId: 1, board: 'maybe', notes: '', addedAt: '', tags: [], card: card('m', 'Maybe Card') }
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
      <MemoryRouter initialEntries={['/cubes/1/print']}>
        <Routes>
          <Route path="/cubes/:id/print" element={<PrintPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('PrintPage', () => {
  it('filters, selects, and posts scryfallIds for the pdf', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/cubes/1/cards') return jsonResponse(cubeCards);
      if (url === '/api/cubes/1/changelog') return jsonResponse([]);
      if (url === '/api/cubes/1/proxies' && init?.method === 'POST') {
        return new Response(new Blob(['%PDF-fake']), {
          status: 200,
          headers: { 'content-type': 'application/pdf' }
        });
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    renderPage();

    // main board only: 2 candidates, all selected by default
    await waitFor(() => expect(screen.getByText(/2 of 2 selected/i)).toBeInTheDocument());

    // filter narrows the candidate list
    await userEvent.type(screen.getByPlaceholderText(/filter/i), 't:creature');
    await waitFor(() => expect(screen.getByText(/1 of 1 selected/i)).toBeInTheDocument());
    expect(screen.queryByText('Bolt')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /generate pdf/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u]) => u === '/api/cubes/1/proxies')).toBe(true)
    );
    const post = fetchMock.mock.calls.find(([u]) => u === '/api/cubes/1/proxies');
    expect(JSON.parse(post![1]!.body as string)).toEqual({ scryfallIds: ['b'] });
  });
});
```

**Step 3: Implement** — `client/src/pages/PrintPage.tsx`:

```tsx
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  diffChangelog,
  matchesFilter,
  parseFilter,
  versionsIn,
  type CubeCard
} from '@cube/shared';
import { listChangelog, listCubeCards } from '../api';
import { downloadBlob } from '../download';

async function fetchProxyPdf(cubeId: number, scryfallIds: string[]): Promise<Blob> {
  const res = await fetch(`/api/cubes/${cubeId}/proxies`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scryfallIds })
  });
  if (!res.ok) throw new Error(`PDF generation failed: ${res.status}`);
  return res.blob();
}

export function PrintPage() {
  const cubeId = Number(useParams().id);
  const [filterText, setFilterText] = useState('');
  const [sinceId, setSinceId] = useState<number | undefined>(undefined);
  const [deselected, setDeselected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });
  const { data: entries } = useQuery({
    queryKey: ['changelog', cubeId],
    queryFn: () => listChangelog(cubeId)
  });
  const versions = useMemo(() => versionsIn(entries ?? []), [entries]);

  const candidates: CubeCard[] = useMemo(() => {
    let rows = (cards ?? []).filter((r) => r.board === 'main');
    if (sinceId !== undefined) {
      const added = new Set(
        diffChangelog(entries ?? [], sinceId, undefined)
          .added.filter((l) => l.board === 'main')
          .map((l) => l.scryfallId)
      );
      rows = rows.filter((r) => added.has(r.card.scryfallId));
    }
    const clauses = parseFilter(filterText);
    if (clauses.length) {
      rows = rows.filter((r) => matchesFilter(r.card, r.tags.map((t) => t.name), clauses));
    }
    return rows;
  }, [cards, entries, sinceId, filterText]);

  const selectedRows = candidates.filter((r) => !deselected.has(r.id));

  const toggle = (rowId: number) => {
    setDeselected((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const generate = async () => {
    setBusy(true);
    setError('');
    try {
      const blob = await fetchProxyPdf(cubeId, selectedRows.map((r) => r.card.scryfallId));
      downloadBlob('proxies.pdf', blob);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Print proxies</h1>
        <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <input
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter: t:creature c:w tag:new"
          className="w-64 rounded border px-2 py-1"
        />
        <label className="flex items-center gap-1">
          Added since
          <select
            value={sinceId ?? ''}
            onChange={(e) => setSinceId(e.target.value === '' ? undefined : Number(e.target.value))}
            className="rounded border px-1 py-0.5"
          >
            <option value="">(any time)</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <span className="text-gray-600">
          {selectedRows.length} of {candidates.length} selected
        </span>
        <button
          type="button"
          onClick={() => setDeselected(new Set())}
          className="text-blue-700 underline"
        >
          All
        </button>
        <button
          type="button"
          onClick={() => setDeselected(new Set(candidates.map((r) => r.id)))}
          className="text-blue-700 underline"
        >
          None
        </button>
        <button
          type="button"
          onClick={generate}
          disabled={!selectedRows.length || busy}
          className="rounded bg-blue-600 px-4 py-1 text-white disabled:opacity-50"
        >
          {busy ? 'Generating…' : 'Generate PDF'}
        </button>
      </div>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}

      <ul className="columns-2 text-sm sm:columns-3">
        {candidates.map((row) => (
          <li key={row.id}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!deselected.has(row.id)}
                onChange={() => toggle(row.id)}
              />
              {row.card.name}
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
```

**Step 4: Route + link** — in `client/src/App.tsx` add `import { PrintPage } from './pages/PrintPage';` and:

```tsx
<Route path="/cubes/:id/print" element={<PrintPage />} />
```

In `client/src/pages/CubePage.tsx` header links, after History:

```tsx
          <Link to={`/cubes/${cubeId}/print`} className="text-sm text-blue-700 underline">
            Print
          </Link>
```

**Step 5: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: proxy print page with filter and since-version selection`

---

## Task 5: Draft stats on the Analysis page

**Files:**
- Modify: `client/src/pages/AnalysisPage.tsx`, `client/src/pages/AnalysisPage.test.tsx`

**Step 1: Failing test** — append to `client/src/pages/AnalysisPage.test.tsx` (the existing tests' fetch stubs must also gain a `/api/cubes/1/drafts` → `jsonResponse([])` branch):

```tsx
describe('AnalysisPage draft stats', () => {
  it('aggregates first-pick, avg position, wheel rates from saved drafts', async () => {
    const draftState = {
      config: { players: 2, packsPerPlayer: 1, cardsPerPack: 4, picksPerRound: 1, seed: 1 },
      round: 0,
      hands: [],
      unopened: [],
      pools: [],
      pickedThisStep: [],
      history: [
        { seat: 0, cardId: 'a', round: 0, pickInRound: 0 },
        { seat: 1, cardId: 'b', round: 0, pickInRound: 0 },
        { seat: 0, cardId: 'b2', round: 0, pickInRound: 2 }
      ],
      complete: true
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/cubes/1/cards') return jsonResponse(cubeCards);
        if (url === '/api/cubes/1/changelog') return jsonResponse([]);
        if (url === '/api/cubes/1/drafts')
          return jsonResponse([{ id: 1, cubeId: 1, status: 'complete', state: draftState, createdAt: '' }]);
        return jsonResponse({ error: `unexpected ${url}` });
      })
    );
    renderPage();

    await waitFor(() => expect(screen.getByText(/draft stats/i)).toBeInTheDocument());
    // card 'a' (Card A): 1 draft, 100% first pick, avg 1.0
    const row = screen.getByText('Card A').closest('tr')!;
    expect(row.textContent).toContain('100%');
    expect(row.textContent).toContain('1.0');
    // wheel rate for 'b2' at pick 3 with 2 players → wheeled
    const row2 = screen.getByText('Card B').closest('tr')!;
    expect(row2.textContent).toContain('100%');
  });
});
```

Note on fixture names: `cubeCards` (module fixture) has `card('a')` → name "Card A" and `card('b2', { name: 'Card B' })`. The pick of `'b'` (seat 1) has no matching cube card and must render with its raw id — assert it appears: `expect(screen.getByText('b')).toBeInTheDocument()`.

**Step 2: Implement** — in `client/src/pages/AnalysisPage.tsx`:

Extend imports with `draftStats` from `@cube/shared` and `listDrafts` from `../api`. Add the query + computation inside the component:

```tsx
  const { data: drafts } = useQuery({
    queryKey: ['drafts', cubeId],
    queryFn: () => listDrafts(cubeId)
  });
  const pickStats = useMemo(
    () => draftStats((drafts ?? []).filter((d) => d.status === 'complete').map((d) => d.state)),
    [drafts]
  );
```

Add a section after "Composition checks":

```tsx
      <Section title="Draft stats">
        {pickStats.length === 0 ? (
          <p className="text-sm text-gray-600">No completed drafts yet.</p>
        ) : (
          <table className="text-sm">
            <thead>
              <tr className="text-left">
                <th className="pr-4">Card</th>
                <th className="pr-4">Drafted</th>
                <th className="pr-4">1st pick</th>
                <th className="pr-4">Avg pick</th>
                <th>Wheeled</th>
              </tr>
            </thead>
            <tbody>
              {pickStats.slice(0, 30).map((s) => (
                <tr key={s.scryfallId}>
                  <td className="pr-4">
                    {currentByScryfallId.get(s.scryfallId)?.name ?? s.scryfallId}
                  </td>
                  <td className="pr-4">{s.timesDrafted}</td>
                  <td className="pr-4">{Math.round(s.firstPickRate * 100)}%</td>
                  <td className="pr-4">{s.avgPickPosition.toFixed(1)}</td>
                  <td>{Math.round(s.wheelRate * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
```

**Step 3: Verify** `npm run test -w client`, `npm run build -w client`. **Commit:** `feat: draft-informed stats on analysis page`

---

## Task 6: Full verification + E2E

**Step 1:** all workspace tests, typechecks, client build.

**Step 2: API-level E2E** (temp `DB_PATH`): create cube → add a real card via Scryfall → POST proxies with its scryfallId ×2 → response is `application/pdf`, starts `%PDF-`, non-trivial size (image embedded from Scryfall CDN). Save to the job tmp dir and verify page count via a quick node/tsx one-liner or byte inspection.

**Step 3:** finish with superpowers:finishing-a-development-branch (merge to main per precedent).

---

## Exit criteria

- [ ] Print page: select by filter syntax, tag (via filter), or "added since version X"; per-card checkboxes; All/None
- [ ] `POST /proxies` streams a print-ready PDF: A4, 3×3 grid, 63×88mm cards, embedded images with text-proxy fallback, duplicates supported
- [ ] Draft stats from saved drafts: first-pick rate, average pick position, wheel rate per card, on the Analysis page
- [ ] All workspace tests green; client build passes
