import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FilterBar, toggleToken } from './FilterBar';

describe('toggleToken', () => {
  it('appends a missing token', () => {
    expect(toggleToken('t:creature', 'c:w')).toBe('t:creature c:w');
  });

  it('removes a present token', () => {
    expect(toggleToken('t:creature c:w bolt', 'c:w')).toBe('t:creature bolt');
  });

  it('handles quoted tag tokens', () => {
    const q = toggleToken('', 'tag:"wu blink"');
    expect(q).toBe('tag:"wu blink"');
    expect(toggleToken(q, 'tag:"wu blink"')).toBe('');
  });
});

describe('FilterBar', () => {
  it('toggles a color chip into the query', async () => {
    const onChange = vi.fn();
    render(<FilterBar query="" onChange={onChange} tags={[]} />);
    await userEvent.click(screen.getByRole('button', { name: 'W' }));
    expect(onChange).toHaveBeenCalledWith('c:w');
  });

  it('toggles a tag chip', async () => {
    const onChange = vi.fn();
    render(
      <FilterBar
        query=""
        onChange={onChange}
        tags={[{ id: 1, cubeId: 1, name: 'removal', color: '#f00' }]}
      />
    );
    await userEvent.click(screen.getByText('removal'));
    expect(onChange).toHaveBeenCalledWith('tag:removal');
  });
});
