import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';

export function cubesRoutes(db: Db) {
  const app = new Hono();

  app.get('/', (c) => c.json(db.select().from(cubes).all()));

  app.post('/', async (c) => {
    const body = await c.req.json<{ name?: string; description?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);
    const row = db
      .insert(cubes)
      .values({ name: body.name.trim(), description: body.description ?? '' })
      .returning()
      .get();
    return c.json(row, 201);
  });

  app.get('/:id', (c) => {
    const row = db
      .select()
      .from(cubes)
      .where(eq(cubes.id, Number(c.req.param('id'))))
      .get();
    return row ? c.json(row) : c.json({ error: 'cube not found' }, 404);
  });

  app.patch('/:id', async (c) => {
    const body = await c.req.json<{ notes?: string }>();
    if (typeof body.notes !== 'string') return c.json({ error: 'notes must be a string' }, 400);
    const row = db
      .update(cubes)
      .set({ notes: body.notes })
      .where(eq(cubes.id, Number(c.req.param('id'))))
      .returning()
      .get();
    return row ? c.json(row) : c.json({ error: 'cube not found' }, 404);
  });

  app.delete('/:id', (c) => {
    const result = db
      .delete(cubes)
      .where(eq(cubes.id, Number(c.req.param('id'))))
      .run();
    return result.changes > 0 ? c.body(null, 204) : c.json({ error: 'cube not found' }, 404);
  });

  return app;
}
