import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Board, CubeCard, Tag } from '@cube/shared';
import { resolveCard, toCardData } from '../cards';
import { logEvent } from '../changelog';
import type { Db } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { fetchCardByName } from '../scryfall/client';
import { cardTagsForCube, tagsForCubeCard } from '../tags';

type JoinRow = { cube_cards: typeof cubeCards.$inferSelect; cards: typeof cards.$inferSelect };

function toCubeCard(row: JoinRow, tags: Tag[] = []): CubeCard {
  return {
    id: row.cube_cards.id,
    cubeId: row.cube_cards.cubeId,
    board: row.cube_cards.board as Board,
    notes: row.cube_cards.notes,
    addedAt: row.cube_cards.addedAt,
    tags,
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
    const tagMap = cardTagsForCube(db, cubeId);
    return c.json(rows.map((row) => toCubeCard(row, tagMap.get(row.cube_cards.id) ?? [])));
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
    logEvent(db, cubeId, {
      kind: 'add',
      scryfallId: card.scryfallId,
      name: card.name,
      board: 'main'
    });
    return c.json(toCubeCard({ cube_cards: row, cards: card }), 201);
  });

  app.patch('/:cubeId/cards/:cardRowId', async (c) => {
    const cardRowId = Number(c.req.param('cardRowId'));
    const existing = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.id, cardRowId))
      .get();
    if (!existing) return c.json({ error: 'card not found' }, 404);
    const body = await c.req.json<{ notes?: string; board?: Board }>();
    const updates: { notes?: string; board?: string } = {};
    if (body.notes !== undefined) updates.notes = body.notes;
    if (body.board === 'main' || body.board === 'maybe') updates.board = body.board;
    if (!Object.keys(updates).length) return c.json({ error: 'nothing to update' }, 400);
    db.update(cubeCards).set(updates).where(eq(cubeCards.id, cardRowId)).run();
    const oldBoard = existing.cube_cards.board as Board;
    if (updates.board && updates.board !== oldBoard) {
      logEvent(db, existing.cube_cards.cubeId, {
        kind: 'move',
        scryfallId: existing.cards.scryfallId,
        name: existing.cards.name,
        from: oldBoard,
        to: updates.board as Board
      });
    }
    const row = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.id, cardRowId))
      .get()!;
    return c.json(toCubeCard(row, tagsForCubeCard(db, cardRowId)));
  });

  app.delete('/:cubeId/cards/:cardRowId', (c) => {
    const cardRowId = Number(c.req.param('cardRowId'));
    const existing = db
      .select()
      .from(cubeCards)
      .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
      .where(eq(cubeCards.id, cardRowId))
      .get();
    if (!existing) return c.json({ error: 'card not found' }, 404);
    db.delete(cubeCards).where(eq(cubeCards.id, cardRowId)).run();
    logEvent(db, existing.cube_cards.cubeId, {
      kind: 'cut',
      scryfallId: existing.cards.scryfallId,
      name: existing.cards.name,
      board: existing.cube_cards.board as Board
    });
    return c.body(null, 204);
  });

  return app;
}
