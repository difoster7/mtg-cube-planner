import { eq } from 'drizzle-orm';
import type { ChangelogEntry, ChangelogEvent } from '@cube/shared';
import type { Db } from './db/index';
import { changelog } from './db/schema';

export function logEvent(db: Db, cubeId: number, event: ChangelogEvent): ChangelogEntry {
  const row = db
    .insert(changelog)
    .values({ cubeId, type: event.kind, payload: JSON.stringify(event) })
    .returning()
    .get();
  return { id: row.id, cubeId: row.cubeId, createdAt: row.createdAt, event };
}

export function listEvents(db: Db, cubeId: number): ChangelogEntry[] {
  return db
    .select()
    .from(changelog)
    .where(eq(changelog.cubeId, cubeId))
    .all()
    .map((row) => ({
      id: row.id,
      cubeId: row.cubeId,
      createdAt: row.createdAt,
      event: JSON.parse(row.payload) as ChangelogEvent
    }));
}
