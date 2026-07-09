import type { InputHTMLAttributes } from 'react';

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`rounded-lg border border-edge bg-surface px-3 py-1.5 text-sm text-ink transition-colors duration-150 placeholder:text-ink-muted/60 focus:border-accent focus:outline-none ${className}`}
      {...props}
    />
  );
}
