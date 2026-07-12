import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { createDb } from '../db/index';
import type { CardRow } from '../scryfall/map';

const bolt = { name: 'Lightning Bolt', imageNormal: 'http://img/bolt.jpg' } as CardRow;

describe('scryfall card lookup', () => {
  it('returns name and image for a known card', async () => {
    const fetchCard = vi.fn().mockResolvedValue(bolt);
    const app = createApp(createDb(':memory:'), { fetchCard, autocomplete: vi.fn() });
    const res = await app.request('/api/scryfall/card?name=Lightning%20Bolt');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'Lightning Bolt', imageNormal: 'http://img/bolt.jpg' });
    expect(fetchCard).toHaveBeenCalledWith('Lightning Bolt');
  });

  it('404s when the card is unknown', async () => {
    const fetchCard = vi.fn().mockResolvedValue(null);
    const app = createApp(createDb(':memory:'), { fetchCard, autocomplete: vi.fn() });
    const res = await app.request('/api/scryfall/card?name=Not%20A%20Card');
    expect(res.status).toBe(404);
  });

  it('400s when name is missing', async () => {
    const app = createApp(createDb(':memory:'), { fetchCard: vi.fn(), autocomplete: vi.fn() });
    const res = await app.request('/api/scryfall/card');
    expect(res.status).toBe(400);
  });
});

describe('scryfall rulings', () => {
  it('returns rulings for a card', async () => {
    const rulings = [{ publishedAt: '2024-01-12', comment: 'Convoke is not an alternative cost.' }];
    const fetchRulings = vi.fn().mockResolvedValue(rulings);
    const app = createApp(createDb(':memory:'), {
      fetchCard: vi.fn(),
      autocomplete: vi.fn(),
      fetchRulings
    });
    const res = await app.request('/api/scryfall/rulings/abc-123');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(rulings);
    expect(fetchRulings).toHaveBeenCalledWith('abc-123');
  });
});
