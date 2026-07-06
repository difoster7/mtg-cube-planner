import type { CardData } from './card';
import { BASIC_COLORS, BASIC_LAND_NAMES, type DeckLands } from './deck';

function counted(cards: CardData[]): [string, number][] {
  const map = new Map<string, number>();
  for (const c of cards) map.set(c.name, (map.get(c.name) ?? 0) + 1);
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function landEntries(lands: DeckLands): [string, number][] {
  return BASIC_COLORS.filter((c) => lands[c] > 0).map((c) => [BASIC_LAND_NAMES[c], lands[c]]);
}

export function exportDeckArena(main: CardData[], side: CardData[], lands: DeckLands): string {
  const lines = ['Deck'];
  for (const [name, n] of [...counted(main), ...landEntries(lands)]) lines.push(`${n} ${name}`);
  if (side.length) {
    lines.push('', 'Sideboard');
    for (const [name, n] of counted(side)) lines.push(`${n} ${name}`);
  }
  return lines.join('\n') + '\n';
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportDeckDek(main: CardData[], side: CardData[], lands: DeckLands): string {
  const line = (name: string, n: number, sb: boolean) =>
    `  <Cards CatID="0" Quantity="${n}" Sideboard="${sb}" Name="${xmlEscape(name)}" />`;
  const lines = ['<?xml version="1.0" encoding="utf-8"?>', '<Deck>'];
  for (const [name, n] of [...counted(main), ...landEntries(lands)]) lines.push(line(name, n, false));
  for (const [name, n] of counted(side)) lines.push(line(name, n, true));
  lines.push('</Deck>');
  return lines.join('\n') + '\n';
}

export function exportDeckCod(
  deckName: string,
  main: CardData[],
  side: CardData[],
  lands: DeckLands
): string {
  const zone = (zoneName: string, entries: [string, number][]) => [
    `  <zone name="${zoneName}">`,
    ...entries.map(([n, q]) => `    <card number="${q}" name="${xmlEscape(n)}"/>`),
    '  </zone>'
  ];
  return (
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<cockatrice_deck version="1">',
      `  <deckname>${xmlEscape(deckName)}</deckname>`,
      ...zone('main', [...counted(main), ...landEntries(lands)]),
      ...zone('side', counted(side)),
      '</cockatrice_deck>'
    ].join('\n') + '\n'
  );
}
