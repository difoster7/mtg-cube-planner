import { and, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { cardTags, cubeCards, tags } from '../db/schema';
import { findOrCreateTag } from '../tags';

export function tagsRoutes(db: Db) {
  const app = new Hono();

  app.get('/:cubeId/tags', (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    return c.json(db.select().from(tags).where(eq(tags.cubeId, cubeId)).all());
  });

  app.patch('/:cubeId/tags/:tagId', async (c) => {
    const body = await c.req.json<{ name?: string; color?: string }>();
    const updates: { name?: string; color?: string } = {};
    if (body.name?.trim()) updates.name = body.name.trim();
    if (body.color) updates.color = body.color;
    if (!Object.keys(updates).length) return c.json({ error: 'nothing to update' }, 400);
    const row = db
      .update(tags)
      .set(updates)
      .where(eq(tags.id, Number(c.req.param('tagId'))))
      .returning()
      .get();
    return row ? c.json(row) : c.json({ error: 'tag not found' }, 404);
  });

  app.delete('/:cubeId/tags/:tagId', (c) => {
    const result = db
      .delete(tags)
      .where(eq(tags.id, Number(c.req.param('tagId'))))
      .run();
    return result.changes > 0 ? c.body(null, 204) : c.json({ error: 'tag not found' }, 404);
  });

  app.post('/:cubeId/cards/:cardRowId/tags', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cardRowId = Number(c.req.param('cardRowId'));
    const row = db
      .select()
      .from(cubeCards)
      .where(and(eq(cubeCards.id, cardRowId), eq(cubeCards.cubeId, cubeId)))
      .get();
    if (!row) return c.json({ error: 'card not found' }, 404);
    const body = await c.req.json<{ name?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);
    const tag = findOrCreateTag(db, cubeId, body.name.trim());
    db.insert(cardTags)
      .values({ cubeCardId: cardRowId, tagId: tag.id })
      .onConflictDoNothing()
      .run();
    return c.json(tag, 201);
  });

  app.delete('/:cubeId/cards/:cardRowId/tags/:tagId', (c) => {
    const result = db
      .delete(cardTags)
      .where(
        and(
          eq(cardTags.cubeCardId, Number(c.req.param('cardRowId'))),
          eq(cardTags.tagId, Number(c.req.param('tagId')))
        )
      )
      .run();
    return result.changes > 0 ? c.body(null, 204) : c.json({ error: 'tag not attached' }, 404);
  });

  return app;
}
