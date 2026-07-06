import { mapScryfallCard, type CardRow } from './map';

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
