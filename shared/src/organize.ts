import type { CubeCard } from './card';
import { colorCategory, type ColorCategory } from './colors';

export type GroupDimension = 'none' | 'color' | 'type' | 'mv' | 'tag' | 'rarity' | 'set';
export type SortKey = 'name' | 'mv' | 'color' | 'type' | 'rarity' | 'set';
export type ViewMode = 'table' | 'grid' | 'columns';

export interface CardGroup {
  key: string;
  rows: CubeCard[];
}

const TYPE_ORDER = [
  'Creature',
  'Planeswalker',
  'Instant',
  'Sorcery',
  'Artifact',
  'Enchantment',
  'Battle',
  'Land'
];

const COLOR_ORDER: ColorCategory[] = ['W', 'U', 'B', 'R', 'G', 'multi', 'colorless'];

const COLOR_LABELS: Record<ColorCategory, string> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
  multi: 'Multicolor',
  colorless: 'Colorless'
};

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'mythic'];

export function primaryType(typeLine: string): string {
  const front = typeLine.split('//')[0];
  for (const t of TYPE_ORDER) {
    if (front.includes(t)) return t;
  }
  return 'Other';
}

function rankIn(list: string[], value: string): number {
  const i = list.indexOf(value);
  return i === -1 ? list.length : i;
}

function sortRank(row: CubeCard, key: SortKey): string | number {
  switch (key) {
    case 'name':
      return row.card.name;
    case 'mv':
      return row.card.manaValue;
    case 'color':
      return COLOR_ORDER.indexOf(colorCategory(row.card.colors));
    case 'type':
      return rankIn(TYPE_ORDER, primaryType(row.card.typeLine));
    case 'rarity':
      return rankIn(RARITY_ORDER, row.card.rarity);
    case 'set':
      return row.card.set;
  }
}

export function sortCards(rows: CubeCard[], key: SortKey): CubeCard[] {
  return [...rows].sort((a, b) => {
    const ra = sortRank(a, key);
    const rb = sortRank(b, key);
    const cmp =
      typeof ra === 'string' && typeof rb === 'string'
        ? ra.localeCompare(rb)
        : (ra as number) - (rb as number);
    return cmp !== 0 ? cmp : a.card.name.localeCompare(b.card.name);
  });
}

export function groupCards(rows: CubeCard[], dim: GroupDimension): CardGroup[] {
  if (dim === 'none') return [{ key: 'All', rows }];

  if (dim === 'tag') {
    const byTag = new Map<string, CubeCard[]>();
    const untagged: CubeCard[] = [];
    for (const row of rows) {
      if (!row.tags.length) {
        untagged.push(row);
        continue;
      }
      for (const tag of row.tags) {
        const list = byTag.get(tag.name) ?? [];
        list.push(row);
        byTag.set(tag.name, list);
      }
    }
    const groups = [...byTag.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, groupRows]) => ({ key, rows: groupRows }));
    if (untagged.length) groups.push({ key: 'Untagged', rows: untagged });
    return groups;
  }

  const keyFor = (row: CubeCard): string => {
    switch (dim) {
      case 'color':
        return COLOR_LABELS[colorCategory(row.card.colors)];
      case 'type':
        return primaryType(row.card.typeLine);
      case 'mv':
        return row.card.manaValue >= 7 ? '7+' : String(Math.floor(row.card.manaValue));
      case 'rarity':
        return row.card.rarity || 'unknown';
      case 'set':
        return row.card.set;
      default:
        return 'All';
    }
  };

  const orderFor = (key: string): number => {
    switch (dim) {
      case 'color':
        return COLOR_ORDER.findIndex((c) => COLOR_LABELS[c] === key);
      case 'type':
        return rankIn(TYPE_ORDER, key);
      case 'mv':
        return key === '7+' ? 7 : Number(key);
      case 'rarity':
        return rankIn(RARITY_ORDER, key);
      default:
        return 0;
    }
  };

  const map = new Map<string, CubeCard[]>();
  for (const row of rows) {
    const key = keyFor(row);
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return [...map.entries()]
    .sort(([a], [b]) => orderFor(a) - orderFor(b) || a.localeCompare(b))
    .map(([key, groupRows]) => ({ key, rows: groupRows }));
}
