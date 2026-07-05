import { serve } from '@hono/node-server';
import { createApp } from './app';

const app = createApp();

serve({ fetch: app.fetch, port: 3000 }, (info) => {
  console.log(`server listening on http://localhost:${info.port}`);
});
