import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DeckPage } from './DeckPage';

const cards = ['a', 'b'].map((id, i) => ({
  id: i + 1,
  cubeId: 1,
  board: 'main',
  notes: '',
  addedAt: '',
  tags: [],
  card: {
    scryfallId: id,
    name: `Card ${id.toUpperCase()}`,
    manaCost: '{1}',
    manaValue: i + 1,
    colors: ['R'],
    colorIdentity: ['R'],
    typeLine: 'Instant',
    oracleText: '',
    rarity: 'common',
    set: 'tst',
    imageSmall: '',
    imageNormal: '',
    priceUsd: null
  }
}));

const deck = {
  id: 3,
  draftId: 1,
  name: 'Draft deck',
  main: [],
  side: ['a', 'b'],
  lands: { W: 0, U: 0, B: 0, R: 0, G: 0 },
  createdAt: ''
};

const draft = {
  id: 1,
  cubeId: 1,
  status: 'complete',
  state: { pools: [['a', 'b']], config: { players: 2 } },
  createdAt: ''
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
      <MemoryRouter initialEntries={['/decks/3']}>
        <Routes>
          <Route path="/decks/:id" element={<DeckPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('DeckPage', () => {
  it('moves cards pool→deck, steps lands, and saves', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/decks/3' && init?.method === 'PATCH') {
        return jsonResponse({ ...deck, ...JSON.parse(init.body as string) });
      }
      if (url === '/api/decks/3') return jsonResponse(deck);
      if (url === '/api/drafts/1') return jsonResponse(draft);
      if (url === '/api/cubes/1/cards') return jsonResponse(cards);
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await waitFor(() => expect(screen.getByText(/pool \(2\)/i)).toBeInTheDocument());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Card A/ })).toBeInTheDocument()
    );
    await userEvent.click(screen.getByRole('button', { name: /^Card A/ }));
    expect(screen.getByText(/deck \(1 \+ 0 lands\)/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /add mountain/i }));
    await userEvent.click(screen.getByRole('button', { name: /add mountain/i }));
    expect(screen.getByText(/deck \(1 \+ 2 lands\)/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true)
    );
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(patch![1]!.body as string)).toEqual({
      name: 'Draft deck',
      main: ['a'],
      side: ['b'],
      lands: { W: 0, U: 0, B: 0, R: 2, G: 0 }
    });
  });
});
