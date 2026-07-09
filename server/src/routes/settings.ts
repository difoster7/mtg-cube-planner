import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Db } from '../db/index';
import { settings } from '../db/schema';

export const AGENT_TOKEN_SETTING = 'claude_oauth_token';

export function getSetting(db: Db, key: string): string | null {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? null;
}

export function settingsRoutes(db: Db) {
  const app = new Hono();

  app.get('/agent', (c) => c.json({ hasToken: getSetting(db, AGENT_TOKEN_SETTING) !== null }));

  app.put('/agent', async (c) => {
    const body = await c.req.json<{ token?: string }>();
    const token = body.token?.trim();
    if (!token) return c.json({ error: 'token is required' }, 400);
    db.insert(settings)
      .values({ key: AGENT_TOKEN_SETTING, value: token })
      .onConflictDoUpdate({ target: settings.key, set: { value: token } })
      .run();
    return c.json({ hasToken: true });
  });

  return app;
}
