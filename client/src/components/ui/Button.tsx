import type { ButtonHTMLAttributes } from 'react';

const VARIANTS = {
  primary: 'bg-accent font-semibold text-slate-950 hover:bg-amber-300',
  secondary: 'border border-edge bg-raised text-ink hover:border-slate-500',
  ghost: 'text-ink-muted hover:bg-raised hover:text-ink',
  danger: 'text-red-400 hover:bg-red-950/40 hover:text-red-300'
} as const;

export type ButtonVariant = keyof typeof VARIANTS;

export function Button({
  variant = 'secondary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return (
    <button
      type={type}
      className={`rounded-lg px-3 py-1.5 text-sm transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:pointer-events-none disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}
