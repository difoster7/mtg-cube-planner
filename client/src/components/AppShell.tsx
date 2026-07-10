import type { ReactNode } from 'react';
import { Link, NavLink, useMatch } from 'react-router-dom';

const CUBE_TABS = [
  { to: '', label: 'Cards', end: true },
  { to: '/notes', label: 'Notes' },
  { to: '/analysis', label: 'Analysis' },
  { to: '/draft', label: 'Draft' },
  { to: '/import', label: 'Import' },
  { to: '/history', label: 'History' },
  { to: '/print', label: 'Print' }
];

export function AppShell({ children }: { children: ReactNode }) {
  const match = useMatch('/cubes/:id/*');
  const exact = useMatch('/cubes/:id');
  const cubeId = match?.params.id ?? exact?.params.id;
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-edge bg-base/90 backdrop-blur">
        <div className="mx-auto flex h-12 max-w-[96rem] items-center justify-between px-6">
          <Link to="/" className="text-sm font-bold uppercase tracking-[0.25em] text-ink">
            Cube<span className="text-accent">Planner</span>
          </Link>
          <Link
            to="/"
            className="text-sm text-ink-muted transition-colors duration-150 hover:text-ink"
          >
            All cubes
          </Link>
        </div>
        {cubeId && (
          <nav className="mx-auto flex max-w-[96rem] gap-1 px-6">
            {CUBE_TABS.map((tab) => (
              <NavLink
                key={tab.label}
                to={`/cubes/${cubeId}${tab.to}`}
                end={tab.end}
                className={({ isActive }) =>
                  `border-b-2 px-3 pb-2 pt-1 text-sm transition-colors duration-150 ${
                    isActive
                      ? 'border-accent font-semibold text-ink'
                      : 'border-transparent text-ink-muted hover:text-ink'
                  }`
                }
              >
                {tab.label}
              </NavLink>
            ))}
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-[96rem] p-6">{children}</main>
    </div>
  );
}
