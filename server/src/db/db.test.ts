import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createDb } from './index';
import { cardTags, cards, cubeCards, cubes, decks, drafts, settings, tags } from './schema';

describe('createDb', () => {
  it('creates a working in-memory database', () => {
    const db = createDb(':memory:');
    const row = db.insert(cubes).values({ name: 'Test Cube' }).returning().get();
    expect(row.id).toBe(1);
    expect(row.name).toBe('Test Cube');
    expect(row.createdAt).toBeTruthy();
  });

  it('enforces foreign keys on cube_cards', () => {
    const db = createDb(':memory:');
    expect(() =>
      db.insert(cubeCards).values({ cubeId: 999, scryfallId: 'nope' }).run()
    ).toThrow();
  });
});

describe('tags schema', () => {
  it('enforces unique tag names per cube', () => {
    const db = createDb(':memory:');
    const cube = db.insert(cubes).values({ name: 'C' }).returning().get();
    db.insert(tags).values({ cubeId: cube.id, name: 'removal' }).run();
    expect(() => db.insert(tags).values({ cubeId: cube.id, name: 'removal' }).run()).toThrow();
  });

  it('cascades card_tags when a cube card is deleted', () => {
    const db = createDb(':memory:');
    const cube = db.insert(cubes).values({ name: 'C' }).returning().get();
    db.insert(cards).values({ scryfallId: 's1', name: 'Bolt', json: '{}' }).run();
    const cc = db.insert(cubeCards).values({ cubeId: cube.id, scryfallId: 's1' }).returning().get();
    const tag = db.insert(tags).values({ cubeId: cube.id, name: 'burn' }).returning().get();
    db.insert(cardTags).values({ cubeCardId: cc.id, tagId: tag.id }).run();
    db.delete(cubeCards).where(eq(cubeCards.id, cc.id)).run();
    expect(db.select().from(cardTags).all()).toHaveLength(0);
  });
});

describe('settings schema', () => {
  it('upserts key/value pairs', () => {
    const db = createDb(':memory:');
    db.insert(settings).values({ key: 'k', value: 'v1' }).run();
    db.insert(settings)
      .values({ key: 'k', value: 'v2' })
      .onConflictDoUpdate({ target: settings.key, set: { value: 'v2' } })
      .run();
    expect(db.select().from(settings).all()).toEqual([{ key: 'k', value: 'v2' }]);
  });
});

describe('drafts and decks schema', () => {
  it('stores drafts and cascades decks on draft delete', () => {
    const db = createDb(':memory:');
    const cube = db.insert(cubes).values({ name: 'C' }).returning().get();
    const draft = db
      .insert(drafts)
      .values({ cubeId: cube.id, state: '{}' })
      .returning()
      .get();
    expect(draft.status).toBe('active');
    const deck = db.insert(decks).values({ draftId: draft.id }).returning().get();
    expect(JSON.parse(deck.lands)).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0 });
    db.delete(drafts).where(eq(drafts.id, draft.id)).run();
    expect(db.select().from(decks).all()).toHaveLength(0);
  });
});
