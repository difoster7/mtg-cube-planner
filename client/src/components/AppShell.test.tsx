import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppShell } from './AppShell';

describe('AppShell', () => {
  it('shows cube tabs on cube routes', () => {
    render(
      <MemoryRouter initialEntries={['/cubes/1/analysis']}>
        <AppShell>content</AppShell>
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'Analysis' }).getAttribute('href')).toBe(
      '/cubes/1/analysis'
    );
    expect(screen.getByRole('link', { name: 'Cards' }).getAttribute('href')).toBe('/cubes/1');
    expect(screen.getByText('content')).toBeDefined();
  });

  it('hides cube tabs on non-cube routes', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppShell>content</AppShell>
      </MemoryRouter>
    );
    expect(screen.queryByRole('link', { name: 'Analysis' })).toBeNull();
  });
});
