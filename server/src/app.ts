import { Hono } from 'hono';
import { serveStatic } from '@hono/node-server/serve-static';
import type { AgentDeps } from './agent/agent';
import type { Db } from './db/index';
import type { ImageFetcher } from './pdf/proxies';
import { agentRoutes } from './routes/agent';
import { changelogRoutes } from './routes/changelog';
import { cubeCardsRoutes } from './routes/cubeCards';
import { cubesRoutes } from './routes/cubes';
import { draftsRoutes } from './routes/drafts';
import { importRoutes } from './routes/import';
import { proxiesRoutes } from './routes/proxies';
import { scryfallRoutes } from './routes/scryfall';
import { settingsRoutes } from './routes/settings';
import { tagsRoutes } from './routes/tags';
import { autocompleteNames, fetchCardByName, fetchRulings } from './scryfall/client';

export interface AppDeps {
  fetchCard?: typeof fetchCardByName;
  autocomplete?: typeof autocompleteNames;
  fetchRulings?: typeof fetchRulings;
  runQuery?: AgentDeps['runQuery'];
  fetchImage?: ImageFetcher;
}

export function createApp(db: Db, deps: AppDeps = {}) {
  const app = new Hono();
  app.get('/api/health', (c) => c.json({ ok: true }));
  app.route('/api/cubes', cubesRoutes(db));
  app.route('/api/cubes', cubeCardsRoutes(db, deps.fetchCard));
  app.route('/api/cubes', tagsRoutes(db));
  app.route('/api/cubes', changelogRoutes(db));
  app.route('/api', importRoutes(db, deps.fetchCard));
  app.route('/api', draftsRoutes(db));
  app.route('/api/settings', settingsRoutes(db));
  app.route('/api/cubes', agentRoutes(db, { runQuery: deps.runQuery, fetcher: deps.fetchCard }));
  app.route('/api/cubes', proxiesRoutes(db, deps.fetchImage));
  app.route('/api/scryfall', scryfallRoutes(deps.autocomplete, deps.fetchCard, deps.fetchRulings));
  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404));
  app.use('*', serveStatic({ root: '../client/dist' }));
  app.get('*', serveStatic({ path: '../client/dist/index.html' }));
  return app;
}
