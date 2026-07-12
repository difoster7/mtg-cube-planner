import { Hono } from 'hono';
import { autocompleteNames, fetchCardByName, fetchRulings } from '../scryfall/client';

export function scryfallRoutes(
  autocomplete: typeof autocompleteNames = autocompleteNames,
  fetchCard: typeof fetchCardByName = fetchCardByName,
  rulings: typeof fetchRulings = fetchRulings
) {
  const app = new Hono();

  app.get('/autocomplete', async (c) => {
    const q = c.req.query('q') ?? '';
    if (q.trim().length < 2) return c.json([]);
    return c.json(await autocomplete(q.trim()));
  });

  app.get('/card', async (c) => {
    const name = c.req.query('name')?.trim();
    if (!name) return c.json({ error: 'name required' }, 400);
    const card = await fetchCard(name);
    if (!card) return c.json({ error: 'card not found' }, 404);
    return c.json({ name: card.name, imageNormal: card.imageNormal });
  });

  app.get('/rulings/:id', async (c) => {
    return c.json(await rulings(c.req.param('id')));
  });

  return app;
}
