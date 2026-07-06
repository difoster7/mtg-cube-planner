import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Deck, DeckLands, DraftRecord, DraftState } from '@cube/shared';
import type { Db } from '../db/index';
import { cubes, decks, drafts } from '../db/schema';

type DraftRow = typeof drafts.$inferSelect;
type DeckRow = typeof decks.$inferSelect;

const toDraft = (row: DraftRow): DraftRecord => ({
  id: row.id,
  cubeId: row.cubeId,
  status: row.status as 'active' | 'complete',
  state: JSON.parse(row.state) as DraftState,
  createdAt: row.createdAt
});

const toDeck = (row: DeckRow): Deck => ({
  id: row.id,
  draftId: row.draftId,
  name: row.name,
  main: JSON.parse(row.main) as string[],
  side: JSON.parse(row.side) as string[],
  lands: JSON.parse(row.lands) as DeckLands,
  createdAt: row.createdAt
});

interface DeckPatch {
  name?: string;
  main?: string[];
  side?: string[];
  lands?: DeckLands;
}

export function draftsRoutes(db: Db) {
  const app = new Hono();

  app.post('/cubes/:cubeId/drafts', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const body = await c.req.json<{ state?: DraftState }>();
    if (!body.state) return c.json({ error: 'state is required' }, 400);
    const row = db
      .insert(drafts)
      .values({
        cubeId,
        state: JSON.stringify(body.state),
        status: body.state.complete ? 'complete' : 'active'
      })
      .returning()
      .get();
    return c.json(toDraft(row), 201);
  });

  app.get('/cubes/:cubeId/drafts', (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    return c.json(db.select().from(drafts).where(eq(drafts.cubeId, cubeId)).all().map(toDraft));
  });

  app.get('/drafts/:draftId', (c) => {
    const row = db
      .select()
      .from(drafts)
      .where(eq(drafts.id, Number(c.req.param('draftId'))))
      .get();
    return row ? c.json(toDraft(row)) : c.json({ error: 'draft not found' }, 404);
  });

  app.patch('/drafts/:draftId', async (c) => {
    const draftId = Number(c.req.param('draftId'));
    const body = await c.req.json<{ state?: DraftState }>();
    if (!body.state) return c.json({ error: 'state is required' }, 400);
    const row = db
      .update(drafts)
      .set({
        state: JSON.stringify(body.state),
        status: body.state.complete ? 'complete' : 'active'
      })
      .where(eq(drafts.id, draftId))
      .returning()
      .get();
    return row ? c.json(toDraft(row)) : c.json({ error: 'draft not found' }, 404);
  });

  app.post('/drafts/:draftId/decks', async (c) => {
    const draftId = Number(c.req.param('draftId'));
    const draft = db.select().from(drafts).where(eq(drafts.id, draftId)).get();
    if (!draft) return c.json({ error: 'draft not found' }, 404);
    const body = await c.req.json<DeckPatch>();
    const row = db
      .insert(decks)
      .values({
        draftId,
        ...(body.name ? { name: body.name } : {}),
        ...(body.main ? { main: JSON.stringify(body.main) } : {}),
        ...(body.side ? { side: JSON.stringify(body.side) } : {}),
        ...(body.lands ? { lands: JSON.stringify(body.lands) } : {})
      })
      .returning()
      .get();
    return c.json(toDeck(row), 201);
  });

  app.get('/drafts/:draftId/decks', (c) => {
    const draftId = Number(c.req.param('draftId'));
    return c.json(db.select().from(decks).where(eq(decks.draftId, draftId)).all().map(toDeck));
  });

  app.get('/decks/:deckId', (c) => {
    const row = db
      .select()
      .from(decks)
      .where(eq(decks.id, Number(c.req.param('deckId'))))
      .get();
    return row ? c.json(toDeck(row)) : c.json({ error: 'deck not found' }, 404);
  });

  app.patch('/decks/:deckId', async (c) => {
    const deckId = Number(c.req.param('deckId'));
    const body = await c.req.json<DeckPatch>();
    const updates: Partial<Record<'name' | 'main' | 'side' | 'lands', string>> = {};
    if (body.name?.trim()) updates.name = body.name.trim();
    if (body.main) updates.main = JSON.stringify(body.main);
    if (body.side) updates.side = JSON.stringify(body.side);
    if (body.lands) updates.lands = JSON.stringify(body.lands);
    if (!Object.keys(updates).length) return c.json({ error: 'nothing to update' }, 400);
    const row = db.update(decks).set(updates).where(eq(decks.id, deckId)).returning().get();
    return row ? c.json(toDeck(row)) : c.json({ error: 'deck not found' }, 404);
  });

  return app;
}
