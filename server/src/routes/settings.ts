import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { settings } from '../db/schema';

export const AGENT_KEY_SETTING = 'anthropic_api_key';

export function getSetting(db: Db, key: string): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
}

export function settingsRoutes(db: Db) {
  const app = new Hono();

  app.get('/agent', (c) => c.json({ hasKey: getSetting(db, AGENT_KEY_SETTING) !== null }));

  app.put('/agent', async (c) => {
    const body = await c.req.json<{ apiKey?: string }>();
    const apiKey = body.apiKey?.trim();
    if (!apiKey) return c.json({ error: 'apiKey is required' }, 400);
    db.insert(settings)
      .values({ key: AGENT_KEY_SETTING, value: apiKey })
      .onConflictDoUpdate({ target: settings.key, set: { value: apiKey } })
      .run();
    return c.json({ hasKey: true });
  });

  return app;
}
