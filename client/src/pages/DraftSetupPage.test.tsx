import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DraftSetupPage } from './DraftSetupPage';

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

const cubeCards = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  cubeId: 1,
  board: 'main',
  notes: '',
  addedAt: '',
  tags: [],
  card: {
    scryfallId: `s${i}`,
    name: `Card ${i}`,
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

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/cubes/1/draft']}>
        <Routes>
          <Route path="/cubes/:id/draft" element={<DraftSetupPage />} />
          <Route path="/drafts/:id" element={<div>draft page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('DraftSetupPage', () => {
  it('blocks start when the cube is too small, starts when valid', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/cubes/1/cards') return jsonResponse(cubeCards);
      if (url === '/api/cubes/1/drafts' && init?.method === 'POST')
        return jsonResponse({ id: 5, cubeId: 1, status: 'active', state: {}, createdAt: '' });
      if (url === '/api/cubes/1/drafts') return jsonResponse([]);
      return jsonResponse({ error: 'unexpected' });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await waitFor(() =>
      expect(screen.getByText(/8 main-board cards available/i)).toBeInTheDocument()
    );
    // defaults 8×3×15 need 360 cards
    expect(screen.getByRole('button', { name: /start draft/i })).toBeDisabled();

    await userEvent.clear(screen.getByLabelText(/players/i));
    await userEvent.type(screen.getByLabelText(/players/i), '2');
    await userEvent.clear(screen.getByLabelText(/packs per player/i));
    await userEvent.type(screen.getByLabelText(/packs per player/i), '2');
    await userEvent.clear(screen.getByLabelText(/cards per pack/i));
    await userEvent.type(screen.getByLabelText(/cards per pack/i), '2');
    await userEvent.type(screen.getByLabelText(/seed/i), '7');

    const start = screen.getByRole('button', { name: /start draft/i });
    expect(start).toBeEnabled();
    await userEvent.click(start);

    await waitFor(() => expect(screen.getByText('draft page')).toBeInTheDocument());
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    const sent = JSON.parse(post![1]!.body as string);
    expect(sent.state.config).toMatchObject({
      players: 2,
      packsPerPlayer: 2,
      cardsPerPack: 2,
      picksPerRound: 1,
      seed: 7
    });
    // bots pre-picked for seats 1..n-1; user seat still waiting
    expect(sent.state.pools[1]).toHaveLength(1);
    expect(sent.state.pools[0]).toHaveLength(0);
  });
});
