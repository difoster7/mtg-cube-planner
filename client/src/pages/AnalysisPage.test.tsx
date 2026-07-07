import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnalysisPage } from './AnalysisPage';

const card = (id: string, over: Record<string, unknown> = {}) => ({
  scryfallId: id,
  name: `Card ${id.toUpperCase()}`,
  manaCost: '{R}',
  manaValue: 2,
  colors: ['R'],
  colorIdentity: ['R'],
  typeLine: 'Creature — Goblin',
  oracleText: '',
  rarity: 'common',
  set: 'tst',
  imageSmall: '',
  imageNormal: '',
  priceUsd: null,
  ...over
});

const cubeCards = [
  {
    id: 1,
    cubeId: 1,
    board: 'main',
    notes: '',
    addedAt: '',
    tags: [{ id: 1, cubeId: 1, name: 'aggro', color: '#f00' }],
    card: card('a')
  },
  {
    id: 2,
    cubeId: 1,
    board: 'main',
    notes: '',
    addedAt: '',
    tags: [],
    card: card('b', { name: 'Card B', typeLine: 'Instant', manaValue: 1 })
  },
  {
    id: 3,
    cubeId: 1,
    board: 'main',
    notes: '',
    addedAt: '',
    tags: [],
    card: card('b2', { name: 'Card B' })
  },
  { id: 4, cubeId: 1, board: 'maybe', notes: '', addedAt: '', tags: [], card: card('m') }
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
      <MemoryRouter initialEntries={['/cubes/1/analysis']}>
        <Routes>
          <Route path="/cubes/:id/analysis" element={<AnalysisPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('AnalysisPage', () => {
  it('shows stats for the current main board', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/cubes/1/cards') return jsonResponse(cubeCards);
        if (url === '/api/cubes/1/changelog') return jsonResponse([]);
        return jsonResponse({ error: `unexpected ${url}` });
      })
    );
    renderPage();

    // 3 main-board cards (maybeboard excluded)
    await waitFor(() => expect(screen.getByText(/3 cards/i)).toBeInTheDocument());
    // starved tag chip (1 < default threshold 8)
    expect(screen.getByText(/aggro \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/aggro \(1\)/).className).toMatch(/red/);
    // duplicate detected
    expect(screen.getByText(/Card B ×2/)).toBeInTheDocument();
    // untagged count (Card B is the only untagged name)
    expect(screen.getByText(/1 untagged/i)).toBeInTheDocument();
    // mana fixing guideline line
    expect(screen.getByText(/mana fixing: 0 \/ 0 recommended/i)).toBeInTheDocument();
  });
});

describe('AnalysisPage at a version', () => {
  it('computes stats from the changelog, resolving cut cards by name', async () => {
    const entries = [
      { id: 1, cubeId: 1, createdAt: '', event: { kind: 'add', scryfallId: 'x', name: 'Card X', board: 'main' } },
      { id: 2, cubeId: 1, createdAt: '', event: { kind: 'add', scryfallId: 'a', name: 'Card A', board: 'main' } },
      { id: 3, cubeId: 1, createdAt: '', event: { kind: 'version', name: 'v1' } },
      { id: 4, cubeId: 1, createdAt: '', event: { kind: 'cut', scryfallId: 'x', name: 'Card X', board: 'main' } }
    ];
    const current = [cubeCards[0]]; // only Card A remains
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === '/api/cubes/1/cards') return jsonResponse(current);
        if (url === '/api/cubes/1/changelog') return jsonResponse(entries);
        if (url === '/api/cards/resolve' && init?.method === 'POST') {
          expect(JSON.parse(init.body as string)).toEqual({ names: ['Card X'] });
          return jsonResponse({ resolved: { 'Card X': card('x', { name: 'Card X' }) }, unresolved: [] });
        }
        return jsonResponse({ error: `unexpected ${url}` });
      })
    );
    renderPage();

    await waitFor(() => expect(screen.getByText(/1 cards/i)).toBeInTheDocument());
    await userEvent.selectOptions(screen.getByLabelText(/as of/i), '3');
    await waitFor(() => expect(screen.getByText(/2 cards/i)).toBeInTheDocument());
  });
});
