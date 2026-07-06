import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { listEvents, logEvent } from '../changelog';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';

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

  return app;
}
