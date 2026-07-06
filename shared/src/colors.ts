export type ColorCategory = 'W' | 'U' | 'B' | 'R' | 'G' | 'multi' | 'colorless';

export function colorCategory(colors: string[]): ColorCategory {
  if (colors.length === 0) return 'colorless';
  if (colors.length > 1) return 'multi';
  return colors[0] as ColorCategory;
}
