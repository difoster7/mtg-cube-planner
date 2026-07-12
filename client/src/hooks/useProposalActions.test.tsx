import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { useProposalActions } from './useProposalActions';

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

afterEach(() => vi.unstubAllGlobals());

describe('useProposalActions', () => {
  it.each([
    ['Dragons', ['Dragons']],
    ['   ', []]
  ])('package with theme %j imports with tags %j', async (theme, tags) => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/cards/resolve')
        return jsonResponse({
          resolved: { Dragonstorm: { scryfallId: 'ds-1' } },
          unresolved: []
        });
      if (url === '/api/cubes/1/import' && init?.method === 'POST')
        return jsonResponse({ added: 1 });
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result } = renderHook(() => useProposalActions(1, []), { wrapper });
    await result.current({ kind: 'package', theme, cards: [{ name: 'Dragonstorm' }] });

    const importCall = fetchMock.mock.calls.find(([u]) => u === '/api/cubes/1/import');
    expect(importCall).toBeTruthy();
    const body = JSON.parse(importCall![1]!.body as string);
    expect(body.tags).toEqual(tags);
    expect(body.entries[0].maybeboard).toBe(false);
  });
});
