import { serve } from '@hono/node-server';
import { createApp } from './app';
import { createDb } from './db/index';

const app = createApp(createDb());

serve({ fetch: app.fetch, port: 3000 }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`);
});
