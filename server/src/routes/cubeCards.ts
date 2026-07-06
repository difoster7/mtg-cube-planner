import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Board, CubeCard } from '@cube/shared';
import { resolveCard, toCardData } from '../cards';
import type { Db } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { fetchCardByName } from '../scryfall/client';

type JoinRow = { cube_cards: typeof cubeCards.$inferSelect; cards: typeof cards.$inferSelect };

function toCubeCard(row: JoinRow): CubeCard {
  return {
    id: row.cube_cards.id,
    cubeId: row.cube_cards.cubeId,
    board: row.cube_cards.board as Board,
    notes: row.cube_cards.notes,
    addedAt: row.cube_cards.addedAt,
    card: toCardData(row.cards)
  };
}

export function cubeCardsRoutes(db: Db, fetcher: typeof fetchCardByName = fetchCardByName) {
  const app = new Hono();

  app.get('/:cubeId/cards', (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const rows = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.cubeId, cubeId))
      .all();
    return c.json(rows.map(toCubeCard));
  });

  app.post('/:cubeId/cards', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);

    const body = await c.req.json<{ name?: string }>();
    if (!body.name?.trim()) return c.json({ error: 'name is required' }, 400);

    const card = await resolveCard(db, body.name.trim(), fetcher);
    if (!card) return c.json({ error: `no card found for "${body.name}"` }, 404);

    const row = db
      .insert(cubeCards)
      .values({ cubeId, scryfallId: card.scryfallId })
      .returning()
      .get();
    return c.json(toCubeCard({ cube_cards: row, cards: card }), 201);
  });

  app.delete('/:cubeId/cards/:cardRowId', (c) => {
    const result = db
      .delete(cubeCards)
      .where(eq(cubeCards.id, Number(c.req.param('cardRowId'))))
      .run();
    return result.changes > 0 ? c.body(null, 204) : c.json({ error: 'card not found' }, 404);
  });

  return app;
}
