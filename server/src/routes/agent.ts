import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { runAgentTurn, type AgentDeps } from '../agent/agent';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';
import { fetchCardByName, searchScryfall } from '../scryfall/client';
import { AGENT_TOKEN_SETTING, getSetting } from './settings';

export function agentRoutes(
  db: Db,
  deps: {
    runQuery?: AgentDeps['runQuery'];
    fetcher?: typeof fetchCardByName;
    search?: typeof searchScryfall;
  } = {}
) {
  const app = new Hono();

  app.post('/:cubeId/agent', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const token = getSetting(db, AGENT_TOKEN_SETTING);
    if (!token)
      return c.json({ error: 'No Claude token configured. Set one in agent settings.' }, 400);
    const body = await c.req.json<{ message?: string; sessionId?: string }>();
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message) return c.json({ error: 'message is required' }, 400);

    return streamSSE(c, async (stream) => {
      let chain = Promise.resolve();
      const emit = (event: string, data: unknown) => {
        chain = chain.then(() => stream.writeSSE({ event, data: JSON.stringify(data) }));
        return chain;
      };
      try {
        const result = await runAgentTurn(db, cubeId, message, body.sessionId, {
          token,
          runQuery: deps.runQuery,
          fetcher: deps.fetcher,
          search: deps.search,
          onEvent: (e) => void emit(e.type, e)
        });
        await emit('done', result);
      } catch (err) {
        await emit('error', { error: err instanceof Error ? err.message : 'agent error' });
      }
    });
  });

  return app;
}
