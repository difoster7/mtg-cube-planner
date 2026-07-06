import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuickAdd } from './QuickAdd';

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('QuickAdd', () => {
  it('shows suggestions and adds the highlighted one on Enter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(['Lightning Bolt', 'Lightning Helix']))
    );
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(<QuickAdd onAdd={onAdd} />);

    const input = screen.getByPlaceholderText(/add a card/i);
    await userEvent.type(input, 'light');

    await waitFor(() => expect(screen.getByText('Lightning Bolt')).toBeInTheDocument());

    await userEvent.keyboard('{Enter}');
    expect(onAdd).toHaveBeenCalledWith('Lightning Bolt');
    await waitFor(() => expect(input).toHaveValue(''));
  });

  it('adds raw input on Enter when there are no suggestions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse([])));
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(<QuickAdd onAdd={onAdd} />);

    await userEvent.type(screen.getByPlaceholderText(/add a card/i), 'bolt{Enter}');
    expect(onAdd).toHaveBeenCalledWith('bolt');
  });
});
