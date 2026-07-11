import type { CardData } from './card';

export type NumOp = '<' | '<=' | '>' | '>=' | '=';

export type FilterClause =
  | { kind: 'name'; value: string }
  | { kind: 'color'; value: string }
  | { kind: 'type'; value: string }
  | { kind: 'mv'; op: NumOp; value: number }
  | { kind: 'tag'; value: string }
  | { kind: 'rarity'; value: string }
  | { kind: 'set'; value: string }
  | { kind: 'oracle'; value: string };

const TOKEN = /[A-Za-z]+(?:<=|>=|<|>|=|:)(?:"[^"]*"|[^\s"]+)|"[^"]*"|\S+/g;

export function splitFilterTokens(input: string): string[] {
  return input.match(TOKEN) ?? [];
}

function unquote(value: string): string {
  return value.startsWith('"') && value.endsWith('"') && value.length >= 2
    ? value.slice(1, -1)
    : value;
}

export function parseFilter(input: string): FilterClause[] {
  return splitFilterTokens(input).map((token): FilterClause => {
    const m = /^([A-Za-z]+)(<=|>=|<|>|=|:)(.+)$/.exec(token);
    if (!m) return { kind: 'name', value: unquote(token) };
    const [, key, opRaw, rawValue] = m;
    const value = unquote(rawValue);
    switch (key.toLowerCase()) {
      case 'c':
      case 'color':
        return { kind: 'color', value: value.toLowerCase() };
      case 't':
      case 'type':
        return { kind: 'type', value };
      case 'mv':
      case 'cmc': {
        const num = Number(value);
        if (Number.isNaN(num)) return { kind: 'name', value: token };
        return { kind: 'mv', op: opRaw === ':' ? '=' : (opRaw as NumOp), value: num };
      }
      case 'tag':
        return { kind: 'tag', value };
      case 'r':
      case 'rarity':
        return { kind: 'rarity', value };
      case 's':
      case 'set':
        return { kind: 'set', value };
      case 'o':
      case 'oracle':
        return { kind: 'oracle', value };
      default:
        return { kind: 'name', value };
    }
  });
}

function matchesColor(colors: string[], value: string): boolean {
  if (value === 'c' || value === 'colorless') return colors.length === 0;
  if (value === 'm' || value === 'multi') return colors.length >= 2;
  const wanted = value
    .toUpperCase()
    .split('')
    .filter((ch) => 'WUBRG'.includes(ch));
  if (!wanted.length) return false;
  return wanted.every((ch) => colors.includes(ch));
}

const NUM_OPS: Record<NumOp, (a: number, b: number) => boolean> = {
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
  '=': (a, b) => a === b
};

export function matchesFilter(
  card: CardData,
  tagNames: string[],
  clauses: FilterClause[]
): boolean {
  return clauses.every((clause) => {
    switch (clause.kind) {
      case 'name':
        return card.name.toLowerCase().includes(clause.value.toLowerCase());
      case 'color':
        return matchesColor(card.colors, clause.value);
      case 'type':
        return card.typeLine.toLowerCase().includes(clause.value.toLowerCase());
      case 'mv':
        return NUM_OPS[clause.op](card.manaValue, clause.value);
      case 'tag':
        return tagNames.some((t) => t.toLowerCase() === clause.value.toLowerCase());
      case 'rarity':
        return card.rarity.toLowerCase() === clause.value.toLowerCase();
      case 'set':
        return card.set.toLowerCase() === clause.value.toLowerCase();
      case 'oracle':
        return card.oracleText.toLowerCase().includes(clause.value.toLowerCase());
    }
  });
}
