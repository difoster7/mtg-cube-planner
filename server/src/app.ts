import { Hono } from 'hono';
import type { Db } from './db/index';
import { cubesRoutes } from './routes/cubes';

export function createApp(db: Db) {
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/cubes', cubesRoutes(db));
  return app;
}
