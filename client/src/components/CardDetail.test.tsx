import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CubeCard } from '@cube/shared';
import { CardDetail } from './CardDetail';

const row: CubeCard = {
  id: 1,
  cubeId: 2,
  board: 'main',
  notes: '',
  addedAt: '2026-07-05',
  tags: [],
  card: {
    scryfallId: 'abc',
    name: 'Lightning Bolt',
    manaCost: '{R}',
    manaValue: 1,
    colors: ['R'],
    colorIdentity: ['R'],
    typeLine: 'Instant',
    oracleText: 'Deals 3 damage.',
    rarity: 'common',
    set: 'lea',
    imageSmall: '',
    imageNormal: '',
    priceUsd: '1.50'
  }
};

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

function renderDetail(onRemove?: () => void, rowOverride: CubeCard = row) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CardDetail row={rowOverride} onClose={() => {}} onRemove={onRemove} />
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('CardDetail', () => {
  it('adds a tag via the form', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    renderDetail();
    await userEvent.type(screen.getByPlaceholderText(/add tag/i), 'storm{Enter}');
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(call?.[0]).toBe('/api/cubes/2/cards/1/tags');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ name: 'storm' });
  });

  it('applies a tag immediately when chosen from the datalist', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    renderDetail();
    // Real Chrome fires a plain Event without inputType on a datalist pick
    // (typing fires InputEvents with inputType 'insertText').
    const input = screen.getByPlaceholderText<HTMLInputElement>(/add tag/i);
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setValue.call(input, 'storm');
    fireEvent(input, new Event('input', { bubbles: true }));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(call?.[0]).toBe('/api/cubes/2/cards/1/tags');
      expect(JSON.parse(call?.[1]?.body as string)).toEqual({ name: 'storm' });
    });
  });

  it('removes a tag via its chip', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    const tagged = { ...row, tags: [{ id: 5, cubeId: 2, name: 'storm', color: '#cc0000' }] };
    renderDetail(undefined, tagged);
    await userEvent.click(screen.getByTitle('Remove storm'));
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE');
    expect(call?.[0]).toBe('/api/cubes/2/cards/1/tags/5');
  });

  it('moves the card to the maybeboard', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    renderDetail();
    await userEvent.click(screen.getByRole('button', { name: 'maybe' }));
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(call?.[0]).toBe('/api/cubes/2/cards/1');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ board: 'maybe' });
  });

  it('shows rulings fetched from the server', async () => {
    const rulings = [
      { publishedAt: '2024-01-12', comment: 'Convoke is not an alternative cost.' }
    ];
    const fetchMock = vi.fn((url: string) =>
      Promise.resolve(
        jsonResponse(url === '/api/scryfall/rulings/abc' ? rulings : [])
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    renderDetail();
    expect(await screen.findByText('Convoke is not an alternative cost.')).toBeInTheDocument();
    expect(screen.getByText('2024-01-12')).toBeInTheDocument();
  });

  it('shows a remove button that calls onRemove', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    vi.stubGlobal('fetch', fetchMock);
    const onRemove = vi.fn();
    renderDetail(onRemove);
    await userEvent.click(screen.getByRole('button', { name: /remove from cube/i }));
    expect(onRemove).toHaveBeenCalled();
  });
});
