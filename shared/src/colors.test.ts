import { describe, expect, it } from 'vitest';
import { colorCategory } from './colors';

describe('colorCategory', () => {
  it('returns the color for mono-colored cards', () => {
    expect(colorCategory(['W'])).toBe('W');
    expect(colorCategory(['G'])).toBe('G');
  });

  it('returns multi for multicolored cards', () => {
    expect(colorCategory(['U', 'B'])).toBe('multi');
  });

  it('returns colorless for empty colors', () => {
    expect(colorCategory([])).toBe('colorless');
  });
});
