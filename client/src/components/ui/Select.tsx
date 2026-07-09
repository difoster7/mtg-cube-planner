import type { SelectHTMLAttributes } from 'react';

export function Select({ className = '', ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={`rounded-lg border border-edge bg-surface px-2 py-1 text-sm text-ink transition-colors duration-150 focus:border-accent focus:outline-none ${className}`}
      {...props}
    />
  );
}
