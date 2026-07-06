import type { CubeCard } from './card';
import { colorCategory } from './colors';

function countByName(rows: CubeCard[], board: 'main' | 'maybe'): [string, number][] {
  const map = new Map<string, number>();
  for (const row of rows) {
    if (row.board !== board) continue;
    map.set(row.card.name, (map.get(row.card.name) ?? 0) + 1);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function exportPlainText(rows: CubeCard[]): string {
  const line = ([name, count]: [string, number]) => (count > 1 ? `${count}x ${name}` : name);
  const lines = countByName(rows, 'main').map(line);
  const maybe = countByName(rows, 'maybe').map(line);
  if (maybe.length) lines.push('', '# Maybeboard', ...maybe);
  return lines.join('\n') + '\n';
}

const CSV_HEADER =
  'name,CMC,Type,Color,Set,Collector Number,Rarity,Color Category,status,Finish,maybeboard,image URL,image Back URL,tags,Notes,MTGO ID';

function csvField(value: string): string {
  return /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function exportCubeCobraCsv(rows: CubeCard[]): string {
  const lines = [CSV_HEADER];
  for (const row of rows) {
    lines.push(
      [
        csvField(row.card.name),
        String(row.card.manaValue),
        csvField(row.card.typeLine),
        row.card.colors.join(''),
        row.card.set,
        '',
        row.card.rarity,
        colorCategory(row.card.colors),
        'Owned',
        'Non-foil',
        String(row.board === 'maybe'),
        '',
        '',
        csvField(row.tags.map((t) => t.name).join(';')),
        csvField(row.notes),
        ''
      ].join(',')
    );
  }
  return lines.join('\n') + '\n';
}
