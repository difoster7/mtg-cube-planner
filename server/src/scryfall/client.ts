import { mapScryfallCard, type CardRow, type ScryfallCardJson } from './map';

const BASE = 'https://api.scryfall.com';
const HEADERS = { 'User-Agent': 'mtg-cube-planner/0.1', Accept: 'application/json' };
const MIN_INTERVAL_MS = 100;

let nextAllowed = 0;

async function throttledFetch(url: string): Promise<Response> {
  const now = Date.now();
  const wait = Math.max(0, nextAllowed - now);
  nextAllowed = Math.max(now, nextAllowed) + MIN_INTERVAL_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  return fetch(url, { headers: HEADERS });
}

export async function autocompleteNames(q: string): Promise<string[]> {
  const res = await throttledFetch(`${BASE}/cards/autocomplete?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error(`Scryfall autocomplete failed: ${res.status}`);
  const body = (await res.json()) as { data: string[] };
  return body.data;
}

export async function fetchCardByName(name: string): Promise<CardRow | null> {
  const res = await throttledFetch(`${BASE}/cards/named?fuzzy=${encodeURIComponent(name)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Scryfall card lookup failed: ${res.status}`);
  return mapScryfallCard(await res.json());
}

export interface CardRuling {
  publishedAt: string;
  comment: string;
}

export async function fetchRulings(scryfallId: string): Promise<CardRuling[]> {
  const res = await throttledFetch(`${BASE}/cards/${encodeURIComponent(scryfallId)}/rulings`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Scryfall rulings lookup failed: ${res.status}`);
  const body = (await res.json()) as { data: { published_at: string; comment: string }[] };
  return body.data.map((r) => ({ publishedAt: r.published_at, comment: r.comment }));
}

export interface ScryfallSearchResult {
  name: string;
  manaCost: string;
  typeLine: string;
  oracleText: string;
  rarity: string;
}

export async function searchScryfall(query: string, limit = 8): Promise<ScryfallSearchResult[]> {
  const res = await throttledFetch(`${BASE}/cards/search?q=${encodeURIComponent(query)}`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Scryfall search failed: ${res.status}`);
  const body = (await res.json()) as { data: ScryfallCardJson[] };
  return body.data.slice(0, limit).map((sf) => {
    const face = sf.card_faces?.[0];
    return {
      name: sf.name,
      manaCost: sf.mana_cost ?? face?.mana_cost ?? '',
      typeLine: sf.type_line ?? face?.type_line ?? '',
      oracleText: sf.oracle_text ?? face?.oracle_text ?? '',
      rarity: sf.rarity ?? ''
    };
  });
}
