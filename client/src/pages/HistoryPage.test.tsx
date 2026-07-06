import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HistoryPage } from './HistoryPage';

const entries = [
  {
    id: 1,
    cubeId: 1,
    createdAt: '2026-07-06 10:00:00',
    event: { kind: 'add', scryfallId: 'a', name: 'Lightning Bolt', board: 'main' }
  },
  { id: 2, cubeId: 1, createdAt: '2026-07-06 10:01:00', event: { kind: 'version', name: 'v1' } },
  {
    id: 3,
    cubeId: 1,
    createdAt: '2026-07-06 10:02:00',
    event: { kind: 'cut', scryfallId: 'a', name: 'Lightning Bolt', board: 'main' }
  }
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
      <MemoryRouter initialEntries={['/cubes/1/history']}>
        <Routes>
          <Route path="/cubes/:id/history" element={<HistoryPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('HistoryPage', () => {
  it('renders the timeline and computes the diff from a version to now', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(entries)));
    renderPage();
    await waitFor(() => expect(screen.getByText('Added Lightning Bolt')).toBeInTheDocument());
    expect(screen.getByText('Version: v1')).toBeInTheDocument();
    expect(screen.getByText('Cut Lightning Bolt')).toBeInTheDocument();

    const fromSelect = screen.getByLabelText(/from/i);
    await userEvent.selectOptions(fromSelect, '2');
    expect(screen.getByText('Cut (1)')).toBeInTheDocument();
  });

  it('saves a named version', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(entries))
      .mockResolvedValue(jsonResponse(entries[1]));
    vi.stubGlobal('fetch', fetchMock);
    renderPage();
    await waitFor(() => expect(screen.getByText('Version: v1')).toBeInTheDocument());

    await userEvent.type(screen.getByPlaceholderText(/version name/i), 'v2');
    await userEvent.click(screen.getByRole('button', { name: /save version/i }));
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(call?.[0]).toBe('/api/cubes/1/versions');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ name: 'v2' });
  });
});
