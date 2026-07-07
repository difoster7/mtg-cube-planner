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
  {
    id: 2,
    cubeId: 1,
    board: 'main',
    notes: '',
    addedAt: '',
    tags: [],
    card: card('b', 'Bear', 'Creature — Bear')
  },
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

    await waitFor(() => expect(screen.getByText(/2 of 2 selected/i)).toBeInTheDocument());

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
