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

function sseResponse(frames: { event: string; data: unknown }[]) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const frame of frames) {
        controller.enqueue(
          encoder.encode(`event: ${frame.event}\ndata: ${JSON.stringify(frame.data)}\n\n`)
        );
      }
      controller.close();
    }
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function renderSidebar(onAccept?: (p: AgentProposal) => Promise<void>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ChatSidebar
        cubeId={1}
        imageByName={new Map([['lightning bolt', 'http://img']])}
        onAccept={onAccept}
      />
    </QueryClientProvider>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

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
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'Try adding Lightning Bolt.',
              proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt', reason: 'efficient' }] }],
              sessionId: 'session-1'
            }
          }
        ]);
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
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'ok',
              proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt' }] }],
              sessionId: null
            }
          }
        ]);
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

  it('renders assistant replies as markdown with [[card]] previews', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'Try **splashy** finishers: [[Lightning Bolt]] or [[Dragonstorm]].',
              proposals: [],
              sessionId: 's1'
            }
          }
        ]);
      }
      if (url === '/api/scryfall/card?name=Dragonstorm')
        return jsonResponse({ name: 'Dragonstorm', imageNormal: 'http://img/dragonstorm.jpg' });
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'what to add?{Enter}');

    // markdown: ** renders as <strong>, not literal asterisks
    const strong = await screen.findByText('splashy');
    expect(strong.tagName).toBe('STRONG');
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument();

    // [[...]] renders as a card ref without the brackets
    const bolt = screen.getByText('Lightning Bolt');
    expect(screen.queryByText(/\[\[/)).not.toBeInTheDocument();

    // in-cube card: image comes from imageByName, no lookup fetch
    await userEvent.hover(bolt);
    expect(screen.getByAltText('Lightning Bolt')).toHaveAttribute('src', 'http://img');
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes('scryfall/card') && String(u).includes('Lightning'))
    ).toBe(false);

    // unknown card: hover fetches the preview from the server
    await userEvent.hover(screen.getByText('Dragonstorm'));
    await waitFor(() =>
      expect(screen.getByAltText('Dragonstorm')).toHaveAttribute('src', 'http://img/dragonstorm.jpg')
    );
  });

  it('keeps proposals inline in the timeline', async () => {
    let turn = 0;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        turn += 1;
        if (turn === 1) {
          return sseResponse([
            {
              event: 'done',
              data: {
                reply: 'r1',
                proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt' }] }],
                sessionId: 's1'
              }
            }
          ]);
        }
        return sseResponse([
          { event: 'done', data: { reply: 'r2', proposals: [], sessionId: 's2' } }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    const { container } = renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);

    await userEvent.type(input, 'first question{Enter}');
    await waitFor(() => expect(screen.getByText('r1')).toBeInTheDocument());
    expect(screen.getByText(/add · 1 card/i)).toBeInTheDocument();

    await userEvent.type(input, 'second question{Enter}');
    await waitFor(() => expect(screen.getByText('r2')).toBeInTheDocument());

    // DOM order must be: user1, assistant1, proposal card, user2, assistant2 —
    // i.e. the proposal card stays inline where it was proposed rather than
    // being pushed to the bottom of the timeline.
    const pane = container.querySelector('.overflow-y-auto');
    expect(pane).toBeTruthy();
    const itemTexts = Array.from(pane!.children)
      .map((el) => el.textContent ?? '')
      .filter((text) => text.length > 0);

    expect(itemTexts[0]).toBe('first question');
    expect(itemTexts[1]).toBe('r1');
    expect(itemTexts[2]).toContain('Add · 1 card');
    expect(itemTexts[3]).toBe('second question');
    expect(itemTexts[4]).toBe('r2');

    const posts = fetchMock.mock.calls.filter(
      ([u, init]) => u === '/api/cubes/1/agent' && init?.method === 'POST'
    );
    expect(posts).toHaveLength(2);
    expect(JSON.parse(posts[1][1]!.body as string)).toEqual({
      message: 'second question',
      sessionId: 's1'
    });
  });

  it('shows hover previews in a fixed popup that clears on unhover', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: { reply: 'Add [[Lightning Bolt]].', proposals: [], sessionId: 's1' }
          }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'hi{Enter}');

    const name = await screen.findByText('Lightning Bolt');
    await userEvent.hover(name);
    const img = screen.getByAltText('Lightning Bolt');
    const popup = img.parentElement!;
    expect(popup.className).toContain('fixed');
    expect(popup.style.right).toMatch(/px$/);

    await userEvent.unhover(name);
    expect(screen.queryByAltText('Lightning Bolt')).not.toBeInTheDocument();
  });

  it('renders proposal card names with hover previews', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'ok',
              proposals: [{ kind: 'add', cards: [{ name: 'Lightning Bolt', reason: 'efficient' }] }],
              sessionId: 's1'
            }
          }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'hi{Enter}');

    await screen.findByText(/add · 1 card/i);
    await userEvent.hover(screen.getByText('Lightning Bolt'));
    expect(screen.getByAltText('Lightning Bolt')).toHaveAttribute('src', 'http://img');
  });

  it('lets the user edit the package tag before accepting', async () => {
    const acceptSpy = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'ok',
              proposals: [{ kind: 'package', theme: 'Dragons', cards: [{ name: 'Dragonstorm' }] }],
              sessionId: 's1'
            }
          }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar(acceptSpy);

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'hi{Enter}');

    const tagInput = await screen.findByDisplayValue('Dragons');
    await userEvent.clear(tagInput);
    await userEvent.type(tagInput, 'Storm');
    await userEvent.click(screen.getByRole('button', { name: /accept/i }));

    await waitFor(() =>
      expect(acceptSpy).toHaveBeenCalledWith({
        kind: 'package',
        theme: 'Storm',
        cards: [{ name: 'Dragonstorm' }]
      })
    );
    expect(screen.queryByDisplayValue('Storm')).not.toBeInTheDocument();
  });

  it('removes individual cards from a proposal before accepting', async () => {
    const acceptSpy = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'ok',
              proposals: [
                { kind: 'add', cards: [{ name: 'Lightning Bolt' }, { name: 'Shock' }] }
              ],
              sessionId: 's1'
            }
          }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar(acceptSpy);

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'hi{Enter}');

    await screen.findByText(/add · 2 cards/i);
    await userEvent.click(screen.getByRole('button', { name: /remove shock/i }));
    expect(screen.queryByText('Shock')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /accept/i }));
    await waitFor(() =>
      expect(acceptSpy).toHaveBeenCalledWith({ kind: 'add', cards: [{ name: 'Lightning Bolt' }] })
    );
  });

  it('disables accept when every card is removed from a proposal', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          {
            event: 'done',
            data: {
              reply: 'ok',
              proposals: [{ kind: 'tag', tags: ['ramp'], cards: ['Rampant Growth'] }],
              sessionId: 's1'
            }
          }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'hi{Enter}');

    await screen.findByText(/tag \[ramp\]/i);
    await userEvent.click(screen.getByRole('button', { name: /remove rampant growth/i }));
    expect(screen.getByRole('button', { name: /accept/i })).toBeDisabled();
  });

  it('scrolls to the bottom when reopened', async () => {
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.click(screen.getByText('✕'));
    const before = scrollSpy.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    await screen.findByPlaceholderText(/ask the agent/i);
    expect(scrollSpy.mock.calls.length).toBeGreaterThan(before);
  });

  it('Shift+Enter adds a newline, Enter sends the multi-line message', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/settings/agent') return jsonResponse({ hasToken: true });
      if (url === '/api/cubes/1/agent' && init?.method === 'POST') {
        return sseResponse([
          { event: 'done', data: { reply: 'ok', proposals: [], sessionId: 's1' } }
        ]);
      }
      return jsonResponse({ error: `unexpected ${url}` });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderSidebar();

    await userEvent.click(screen.getByRole('button', { name: /agent/i }));
    const input = await screen.findByPlaceholderText(/ask the agent/i);
    await userEvent.type(input, 'line one{Shift>}{Enter}{/Shift}line two');
    expect(fetchMock.mock.calls.some(([u]) => u === '/api/cubes/1/agent')).toBe(false);

    await userEvent.type(input, '{Enter}');
    await waitFor(() => expect(screen.getByText('ok')).toBeInTheDocument());
    const post = fetchMock.mock.calls.find(
      ([u, init]) => u === '/api/cubes/1/agent' && init?.method === 'POST'
    );
    expect(JSON.parse(post![1]!.body as string).message).toBe('line one\nline two');
  });
});
