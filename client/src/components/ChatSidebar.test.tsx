import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentProposal } from '@cube/shared';
import { ChatSidebar } from './ChatSidebar';

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

function renderSidebar(onAccept?: (p: AgentProposal) => Promise<void>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ChatSidebar
        cubeId={1}
        cardNames={['Lightning Bolt']}
        imageByName={new Map([['lightning bolt', 'http://img']])}
        onAccept={onAccept}
      />
    </QueryClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('ChatSidebar', () => {
  it('prompts for a token and saves it', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent' && init?.method === 'PUT')
        return jsonResponse({ hasToken: true });
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: false });
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/sk-ant/i)).toBeInTheDocument());
    await userEvent.type(screen.getByPlaceholderText(/sk-ant/i), 'sk-ant-oat-xyz');
    await userEvent.click(screen.getByRole('button', { name: /save token/i }));
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT');
    expect(JSON.parse(put![1]!.body as string)).toEqual({ token: 'sk-ant-oat-xyz' });
  });

  it('sends a message and renders reply plus proposal card', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return jsonResponse({
          reply: 'Try adding Lightning Bolt.',
          proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt', reason: 'efficient' }] }],
          sessionId: 'session-1'
        });
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/ask the agent/i)).toBeInTheDocument());
    await userEvent.type(screen.getByPlaceholderText(/ask the agent/i), 'what should I add?{Enter}');

    await waitFor(() => expect(screen.getByText(/try adding/i)).toBeInTheDocument());
    expect(screen.getByText(/add · 1 card/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /accept/i })).toBeInTheDocument();
    const post = fetchMock.mock.calls.find(
      ([u, init]) => u === '/api/cubes/1/agent' && init?.method === 'POST'
    );
    expect(JSON.parse(post![1]!.body as string)).toEqual({
      message: 'what should I add?',
      sessionId: undefined
    });
  });

  it('accept invokes the handler and marks the proposal', async () => {
    const acceptSpy = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return jsonResponse({
          reply: 'ok',
          proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt' }] }],
          sessionId: null
        });
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar(acceptSpy);

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await waitFor(() => expect(screen.getByPlaceholderText(/ask the agent/i)).toBeInTheDocument());
    await userEvent.type(screen.getByPlaceholderText(/ask the agent/i), 'add bolt{Enter}');
    await waitFor(() => expect(screen.getByRole('button', { name: /accept/i })).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /accept/i }));
    await waitFor(() => expect(screen.getByText(/accepted/i)).toBeInTheDocument());
    expect(acceptSpy).toHaveBeenCalledWith({ kind: 'add', cards: [{ name: 'Lightning Bolt' }] });
  });
});
