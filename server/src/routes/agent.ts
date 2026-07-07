import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { ChatMessage } from '@cube/shared';
import { runAgentTurn, type AgentDeps } from '../agent/agent';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';
import { fetchCardByName, searchScryfall } from '../scryfall/client';
import { AGENT_KEY_SETTING, getSetting } from './settings';

export function agentRoutes(
  db: Db,
  deps: {
    callModel?: AgentDeps['callModel'];
    fetcher?: typeof fetchCardByName;
    search?: typeof searchScryfall;
  } = {}
) {
  const app = new Hono();

  app.post('/:cubeId/agent', async (c) => {
    const cubeId = Number(c.req.param('cubeId'));
    const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
    if (!cube) return c.json({ error: 'cube not found' }, 404);
    const apiKey = getSetting(db, AGENT_KEY_SETTING);
    if (!apiKey) return c.json({ error: 'No API key configured. Set one in agent settings.' }, 400);
    const body = await c.req.json<{ messages?: ChatMessage[] }>();
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (!messages.length) return c.json({ error: 'messages is required' }, 400);
    try {
      const result = await runAgentTurn(db, cubeId, messages, {
        apiKey,
        callModel: deps.callModel,
        fetcher: deps.fetcher,
        search: deps.search
      });
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : 'agent error' }, 502);
    }
  });

  return app;
}
