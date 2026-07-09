import { eq, inArray } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { cards, cubes } from '../db/schema';
import { buildProxyPdf, defaultImageFetcher, type ImageFetcher } from '../pdf/proxies';

export function proxiesRoutes(db: Db, fetchImage: ImageFetcher = defaultImageFetcher) {
  const app = new Hono();

  app.post('/:cubeId/proxies', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const body = await c.req.json<{ scryfallIds?: string[] }>();
    const ids = Array.isArray(body.scryfallIds) ? body.scryfallIds : [];
    if (!ids.length) return c.json({ error: 'scryfallIds is required' }, 400);
    const rows = db
      .select()
      .from(cards)
      .where(inArray(cards.scryfallId, [...new Set(ids)]))
      .all();
    const byId = new Map(rows.map((row) => [row.scryfallId, row]));
    const list = ids
      .map((id) => byId.get(id))
      .filter((row): row is NonNullable<typeof row> => !!row)
      .map((row) => ({
        name: row.name,
        manaCost: row.manaCost,
        typeLine: row.typeLine,
        oracleText: row.oracleText,
        imageNormal: row.imageNormal
      }));
    if (!list.length) return c.json({ error: 'no known cards in selection' }, 400);
    const pdf = await buildProxyPdf(list, fetchImage);
    return c.body(new Uint8Array(pdf), 200, { 'content-type': 'application/pdf' });
  });

  return app;
}
