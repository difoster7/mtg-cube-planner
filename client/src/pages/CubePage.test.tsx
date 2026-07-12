import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CubePage } from './CubePage';

const card = (id: string, name: string) => ({
  scryfallId: id,
  name,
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
  priceUsd: null
});

const cubeCards = [
  { id: 1, cubeId: 1, board: 'main', notes: '', addedAt: '', tags: [], card: card('a', 'Main Card') },
  { id: 2, cubeId: 1, board: 'maybe', notes: '', addedAt: '', tags: [], card: card('m', 'Maybe Card') }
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
      <MemoryRouter initialEntries={['/cubes/1']}>
        <Routes>
          <Route path="/cubes/:id" element={<CubePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('CubePage board scope', () => {
  it('filters the views and count by the selected board', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/cubes/1') return jsonResponse({ id: 1, name: 'Test Cube', notes: '' });
        if (url === '/api/cubes/1/cards') return jsonResponse(cubeCards);
        if (url === '/api/cubes/1/tags') return jsonResponse([]);
        return jsonResponse({ error: `unexpected ${url}` });
      })
    );
    renderPage();

    // default: all boards visible
    await waitFor(() => expect(screen.getByText('Main Card')).toBeInTheDocument());
    expect(screen.getByText('Maybe Card')).toBeInTheDocument();
    expect(screen.getByText(/2 cards/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Maybe' }));
    expect(screen.queryByText('Main Card')).not.toBeInTheDocument();
    expect(screen.getByText('Maybe Card')).toBeInTheDocument();
    expect(screen.getByText(/1 cards/i)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Main' }));
    expect(screen.getByText('Main Card')).toBeInTheDocument();
    expect(screen.queryByText('Maybe Card')).not.toBeInTheDocument();
  });
});
