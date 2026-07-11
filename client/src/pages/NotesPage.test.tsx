import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NotesPage } from './NotesPage';

const cube = {
  id: 1,
  name: 'Test Cube',
  description: '',
  notes: '',
  agentInstructions: '',
  createdAt: '2026-07-11'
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
      <MemoryRouter initialEntries={['/cubes/1/notes']}>
        <Routes>
          <Route path="/cubes/:id/notes" element={<NotesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('NotesPage agent instructions', () => {
  it('writes agent instructions via PATCH and shows the saved text', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/cubes/1' && init?.method === 'PATCH')
        return jsonResponse({ ...cube, agentInstructions: 'Prefer budget cards.' });
      if (url === '/api/cubes/1') return jsonResponse(cube);
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: /write instructions/i }));
    await userEvent.type(screen.getByPlaceholderText(/standing guidance/i), 'Prefer budget cards.');
    await userEvent.click(screen.getByRole('button', { name: /^save$/i }));

    await waitFor(() => expect(screen.getByText('Prefer budget cards.')).toBeInTheDocument());
    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(patch![1]!.body as string)).toEqual({
      agentInstructions: 'Prefer budget cards.'
    });
  });
});
