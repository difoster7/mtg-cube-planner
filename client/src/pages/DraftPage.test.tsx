import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { advanceBots, createDraft } from '@cube/shared';
import { DraftPage } from './DraftPage';

const cards = ['a', 'b', 'c', 'd'].map((id, i) => ({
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
    manaValue: 1,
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
const cardsById = new Map(cards.map((r) => [r.card.scryfallId, r.card]));

const initialState = advanceBots(
  createDraft(
    { players: 2, packsPerPlayer: 1, cardsPerPack: 2, picksPerRound: 1, seed: 1 },
    ['a', 'b', 'c', 'd']
  ),
  0,
  cardsById
);

const draftRecord = { id: 1, cubeId: 1, status: 'active', state: initialState, createdAt: '' };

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
      <MemoryRouter initialEntries={['/drafts/1']}>
        <Routes>
          <Route path="/drafts/:id" element={<DraftPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('DraftPage', () => {
  it('lets the user pick through to completion and persists state', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/drafts/1' && init?.method === 'PATCH') {
        return jsonResponse({ ...draftRecord, state: JSON.parse(init.body as string).state });
      }
      if (url === '/api/drafts/1') return jsonResponse(draftRecord);
      if (url === '/api/cubes/1/cards') return jsonResponse(cards);
      if (url === '/api/drafts/1/decks') return jsonResponse([]);
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await waitFor(() => expect(screen.getByText(/pack 1/i)).toBeInTheDocument());
    // user hand is 2 cards; pick the first by its name button
    const firstPick = initialState.hands[0][0];
    await userEvent.click(screen.getByRole('button', { name: cardsById.get(firstPick)!.name }));

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(true)
    );

    // one card left after rotation — pick it to finish
    const remaining = await screen.findAllByRole('button', { name: /^Card [A-D]$/ });
    await userEvent.click(remaining[0]);

    await waitFor(() => expect(screen.getByText(/draft complete/i)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /build deck/i })).toBeInTheDocument();
  });
});
