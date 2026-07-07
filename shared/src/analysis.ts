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

export function archetypeCoverage(
  rows: AnalysisRow[],
  minCards = 8
): { name: string; count: number; starved: boolean }[] {
  const counts = new Map<string, number>();
  for (const { tags } of rows) for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count, starved: count < minCards }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export const COLOR_PAIRS = ['WU', 'UB', 'BR', 'RG', 'GW', 'WB', 'UR', 'BG', 'RW', 'GU'];

export function colorPairSupport(
  rows: AnalysisRow[]
): { pair: string; exact: number; playable: number }[] {
  return COLOR_PAIRS.map((pair) => {
    let exact = 0;
    let playable = 0;
    for (const { card } of rows) {
      const identity = [...new Set(card.colorIdentity)];
      if (!identity.length) continue;
      if (!identity.every((c) => pair.includes(c))) continue;
      playable++;
      if (identity.length === 2) exact++;
    }
    return { pair, exact, playable };
  });
}

export function duplicateCards(rows: AnalysisRow[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const { card } of rows) counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function untaggedCards(rows: AnalysisRow[]): string[] {
  return [...new Set(rows.filter((r) => r.tags.length === 0).map((r) => r.card.name))].sort();
}

function isManaFixing(card: CardData): boolean {
  if (/\bLand\b/.test(card.typeLine) && new Set(card.colorIdentity).size >= 2) return true;
  if (/any color/i.test(card.oracleText)) return true;
  if (/search your library/i.test(card.oracleText) && /land/i.test(card.oracleText)) return true;
  return false;
}

export function manaFixing(rows: AnalysisRow[]): {
  names: string[];
  count: number;
  recommended: number;
} {
  const names = [...new Set(rows.filter((r) => isManaFixing(r.card)).map((r) => r.card.name))];
  return { names, count: names.length, recommended: Math.round(rows.length * 0.1) };
}
