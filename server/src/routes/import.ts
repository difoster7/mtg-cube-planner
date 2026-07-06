import { eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Board, CardData } from '@cube/shared';
import { resolveCard, toCardData } from '../cards';
import { logEvent } from '../changelog';
import type { Db } from '../db/index';
import { cardTags, cards, cubeCards, cubes } from '../db/schema';
import { fetchCardByName } from '../scryfall/client';
import { findOrCreateTag } from '../tags';

interface ImportEntryPayload {
  scryfallId: string;
  count?: number;
  maybeboard?: boolean;
  tags?: string[];
}

export function importRoutes(db: Db, fetcher: typeof fetchCardByName = fetchCardByName) {
  const app = new Hono();

  app.post('/cards/resolve', async (c) => {
    const body = await c.req.json<{ names?: string[] }>();
    if (!Array.isArray(body.names)) return c.json({ error: 'names is required' }, 400);
    const resolved: Record<string, CardData> = {};
    const unresolved: string[] = [];
    for (const name of [...new Set(body.names)]) {
      const row = await resolveCard(db, name, fetcher);
      if (row) resolved[name] = toCardData(row);
      else unresolved.push(name);
    }
    return c.json({ resolved, unresolved });
  });

  app.post('/cubes/:cubeId/import', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const body = await c.req.json<{ entries?: ImportEntryPayload[]; tags?: string[] }>();
    if (!Array.isArray(body.entries) || !body.entries.length)
      return c.json({ error: 'entries is required' }, 400);

    const ids = [...new Set(body.entries.map((entry) => entry.scryfallId))];
    const known = db.select().from(cards).where(inArray(cards.scryfallId, ids)).all();
    const nameById = new Map(known.map((row) => [row.scryfallId, row.name]));
    const missing = ids.filter((id) => !nameById.has(id));
    if (missing.length) return c.json({ error: `unknown cards: ${missing.join(', ')}` }, 400);

    const globalTags = (body.tags ?? []).map((t) => t.trim()).filter(Boolean);
    let added = 0;
    db.transaction(() => {
      for (const entry of body.entries!) {
        const board: Board = entry.maybeboard ? 'maybe' : 'main';
        const name = nameById.get(entry.scryfallId)!;
        const tagNames = [
          ...new Set([...(entry.tags ?? []), ...globalTags].map((t) => t.trim()).filter(Boolean))
        ];
        const count = Math.max(1, Math.floor(entry.count ?? 1));
        for (let i = 0; i < count; i++) {
          const row = db
            .insert(cubeCards)
            .values({ cubeId, scryfallId: entry.scryfallId, board })
            .returning()
            .get();
          logEvent(db, cubeId, { kind: 'add', scryfallId: entry.scryfallId, name, board });
          for (const tagName of tagNames) {
            const tag = findOrCreateTag(db, cubeId, tagName);
            db.insert(cardTags)
              .values({ cubeCardId: row.id, tagId: tag.id })
              .onConflictDoNothing()
              .run();
            logEvent(db, cubeId, {
              kind: 'tag',
              scryfallId: entry.scryfallId,
              name,
              tag: tag.name,
              action: 'add'
            });
          }
          added++;
        }
      }
    });
    return c.json({ added }, 201);
  });

  return app;
}
