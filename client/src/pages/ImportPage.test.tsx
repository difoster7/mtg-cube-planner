import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportPage } from './ImportPage';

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
      <MemoryRouter initialEntries={['/cubes/1/import']}>
        <Routes>
          <Route path="/cubes/:id/import" element={<ImportPage />} />
          <Route path="/cubes/:id" element={<div>cube page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const bolt = {
  scryfallId: 'abc-123',
  name: 'Lightning Bolt',
  manaCost: '{R}',
  manaValue: 1,
  colors: ['R'],
  colorIdentity: ['R'],
  typeLine: 'Instant',
  oracleText: '',
  rarity: 'common',
  set: 'lea',
  imageSmall: '',
  imageNormal: '',
  priceUsd: null
};

afterEach(() => vi.unstubAllGlobals());

describe('ImportPage', () => {
  it('previews, flags unresolved, imports resolved entries', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ resolved: { 'Lightning Bolt': bolt }, unresolved: ['Xyzzy'] })
      )
      .mockResolvedValueOnce(jsonResponse({ added: 2 }));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await userEvent.type(screen.getByRole('textbox', { name: /card list/i }), '2x Lightning Bolt\nXyzzy');
    await userEvent.click(screen.getByRole('button', { name: /preview/i }));

    await waitFor(() => expect(screen.getByText(/1 not found: Xyzzy/)).toBeInTheDocument());
    expect(screen.getByText('not found')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/tags for all/i), 'imported');
    await userEvent.click(screen.getByRole('button', { name: /import 1 entr/i }));

    await waitFor(() => expect(screen.getByText('cube page')).toBeInTheDocument());
    const importCall = fetchMock.mock.calls[1];
    expect(importCall[0]).toBe('/api/cubes/1/import');
    expect(JSON.parse(importCall[1].body)).toEqual({
      entries: [{ scryfallId: 'abc-123', count: 2, maybeboard: false, tags: [] }],
      tags: ['imported']
    });
  });
});
