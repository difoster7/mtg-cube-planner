import { Hono } from 'hono';
import { autocompleteNames } from '../scryfall/client';

export function scryfallRoutes(autocomplete: typeof autocompleteNames = autocompleteNames) {
  const app = new Hono();

  app.get('/autocomplete', async (c) => {
    const q = c.req.query('q') ?? '';
    if (q.trim().length < 2) return c.json([]);
    return c.json(await autocomplete(q.trim()));
  });

  return app;
}
