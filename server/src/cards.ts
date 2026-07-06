import { eq, sql } from 'drizzle-orm';
import type { CardData } from '@cube/shared';
import type { Db } from './db/index';
import { cards } from './db/schema';
import { fetchCardByName } from './scryfall/client';

type CardSelect = typeof cards.$inferSelect;

export async function resolveCard(
  db: Db,
  name: string,
  fetcher: typeof fetchCardByName = fetchCardByName
): Promise<CardSelect | null> {
  const cached = db
    .select()
    .from(cards)
    .where(sql`lower(${cards.name}) = lower(${name})`)
    .get();
  if (cached) return cached;

  const fetched = await fetcher(name);
  if (!fetched) return null;

  db.insert(cards)
    .values(fetched)
    .onConflictDoUpdate({ target: cards.scryfallId, set: fetched })
    .run();
  return db.select().from(cards).where(eq(cards.scryfallId, fetched.scryfallId)).get() ?? null;
}

export function toCardData(row: CardSelect): CardData {
  return {
    scryfallId: row.scryfallId,
    name: row.name,
    manaCost: row.manaCost,
    manaValue: row.manaValue,
    colors: JSON.parse(row.colors),
    colorIdentity: JSON.parse(row.colorIdentity),
    typeLine: row.typeLine,
    oracleText: row.oracleText,
    rarity: row.rarity,
    set: row.set,
    imageSmall: row.imageSmall,
    imageNormal: row.imageNormal,
    priceUsd: row.priceUsd
  };
}
