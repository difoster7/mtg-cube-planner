import { and, eq } from 'drizzle-orm';
import type { Tag } from '@cube/shared';
import type { Db } from './db/index';
import { cardTags, cubeCards, tags } from './db/schema';

export const TAG_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#14b8a6',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899'
];

export function findOrCreateTag(db: Db, cubeId: number, name: string): Tag {
  const existing = db
    .select()
    .from(tags)
    .where(and(eq(tags.cubeId, cubeId), eq(tags.name, name)))
    .get();
  if (existing) return existing;
  const count = db.select().from(tags).where(eq(tags.cubeId, cubeId)).all().length;
  return db
    .insert(tags)
    .values({ cubeId, name, color: TAG_COLORS[count % TAG_COLORS.length] })
    .returning()
    .get();
}

export function cardTagsForCube(db: Db, cubeId: number): Map<number, Tag[]> {
  const rows = db
    .select({ cubeCardId: cardTags.cubeCardId, tag: tags })
    .from(cardTags)
    .innerJoin(tags, eq(cardTags.tagId, tags.id))
    .innerJoin(cubeCards, eq(cardTags.cubeCardId, cubeCards.id))
    .where(eq(cubeCards.cubeId, cubeId))
    .all();
  const map = new Map<number, Tag[]>();
  for (const row of rows) {
    const list = map.get(row.cubeCardId) ?? [];
    list.push(row.tag);
    map.set(row.cubeCardId, list);
  }
  return map;
}

export function tagsForCubeCard(db: Db, cubeCardId: number): Tag[] {
  return db
    .select({ tag: tags })
    .from(cardTags)
    .innerJoin(tags, eq(cardTags.tagId, tags.id))
    .where(eq(cardTags.cubeCardId, cubeCardId))
    .all()
    .map((row) => row.tag);
}
