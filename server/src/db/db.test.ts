import { describe, expect, it } from 'vitest';
import { createDb } from './index';
import { cubeCards, cubes } from './schema';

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
