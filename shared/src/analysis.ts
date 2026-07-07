import type { CardData } from './card';
import { colorCategory, type ColorCategory } from './colors';
import { primaryType } from './organize';

export interface AnalysisRow {
  card: CardData;
  tags: string[];
}

const CATEGORY_ORDER: ColorCategory[] = ['W', 'U', 'B', 'R', 'G', 'multi', 'colorless'];

export function curveBucket(mv: number): number {
  return Math.min(Math.max(Math.floor(mv), 0), 7);
}

export function manaCurve(rows: AnalysisRow[]): {
  overall: number[];
  byColor: Partial<Record<ColorCategory, number[]>>;
} {
  const overall = Array(8).fill(0) as number[];
  const byColor: Partial<Record<ColorCategory, number[]>> = {};
  for (const { card } of rows) {
    const bucket = curveBucket(card.manaValue);
    overall[bucket]++;
    const cat = colorCategory(card.colors);
    (byColor[cat] ??= Array(8).fill(0) as number[])[bucket]++;
  }
  return { overall, byColor };
}

export function colorBalance(rows: AnalysisRow[]): { category: ColorCategory; count: number }[] {
  const counts = new Map<ColorCategory, number>();
  for (const { card } of rows) {
    const cat = colorCategory(card.colors);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return CATEGORY_ORDER.filter((c) => counts.has(c)).map((category) => ({
    category,
    count: counts.get(category)!
  }));
}

export function typeBreakdown(rows: AnalysisRow[]): { type: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { card } of rows) {
    const type = primaryType(card.typeLine);
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

export function creatureRatioByColor(
  rows: AnalysisRow[]
): { category: ColorCategory; creatures: number; total: number }[] {
  const map = new Map<ColorCategory, { creatures: number; total: number }>();
  for (const { card } of rows) {
    const cat = colorCategory(card.colors);
    const cur = map.get(cat) ?? { creatures: 0, total: 0 };
    cur.total++;
    if (primaryType(card.typeLine) === 'Creature') cur.creatures++;
    map.set(cat, cur);
  }
  return CATEGORY_ORDER.filter((c) => map.has(c)).map((category) => ({
    category,
    ...map.get(category)!
  }));
}
