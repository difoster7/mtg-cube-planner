import { eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import { replayChangelog, type Board } from '@cube/shared';
import { listEvents, logEvent } from '../changelog';
import type { Db } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';

export function changelogRoutes(db: Db) {
  const app = new Hono();

  app.get('/:cubeId/changelog', (c) =>
    c.json(listEvents(db, Number(c.req.param('cubeId'))))
  );

  app.post('/:cubeId/versions', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const body = await c.req.json<{ name?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);
    return c.json(logEvent(db, cubeId, { kind: 'version', name: body.name.trim() }), 201);
  });

  app.post('/:cubeId/revert', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const body = await c.req.json<{ eventId?: number }>();
    if (typeof body.eventId !== 'number') return c.json({ error: 'eventId is required' }, 400);
    const entries = listEvents(db, cubeId);
    if (!entries.some((entry) => entry.id === body.eventId))
      return c.json({ error: 'event not found' }, 404);
    const target = replayChangelog(entries, body.eventId);

    const currentRows = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.cubeId, cubeId))
      .all();
    const current = new Map<string, { rowIds: number[]; name: string }>();
    for (const row of currentRows) {
      const key = `${row.cube_cards.scryfallId}|${row.cube_cards.board}`;
      const bucket = current.get(key) ?? { rowIds: [], name: row.cards.name };
      bucket.rowIds.push(row.cube_cards.id);
      current.set(key, bucket);
    }

    let added = 0;
    let cut = 0;
    db.transaction(() => {
      const keys = new Set([...target.counts.keys(), ...current.keys()]);
      for (const key of keys) {
        const [scryfallId, board] = key.split('|') as [string, Board];
        const want = target.counts.get(key) ?? 0;
        const have = current.get(key)?.rowIds.length ?? 0;
        const name = current.get(key)?.name ?? target.names.get(scryfallId) ?? scryfallId;
        for (let i = have; i < want; i++) {
          db.insert(cubeCards).values({ cubeId, scryfallId, board }).run();
          logEvent(db, cubeId, { kind: 'add', scryfallId, name, board });
          added++;
        }
        if (have > want) {
          const doomed = current.get(key)!.rowIds.slice(0, have - want);
          db.delete(cubeCards).where(inArray(cubeCards.id, doomed)).run();
          for (let i = 0; i < doomed.length; i++) {
            logEvent(db, cubeId, { kind: 'cut', scryfallId, name, board });
            cut++;
          }
        }
      }
    });
    return c.json({ added, cut });
  });

  return app;
}
