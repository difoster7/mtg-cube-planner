import { afterEach, describe, expect, it, vi } from 'vitest';
import { autocompleteNames, fetchCardByName, searchScryfall } from './client';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('autocompleteNames', () => {
  it('returns name suggestions', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ data: ['Lightning Bolt', 'Lightning Helix'] })
    );
    vi.stubGlobal('fetch', fetchMock);

    const names = await autocompleteNames('lightning');
    expect(names).toEqual(['Lightning Bolt', 'Lightning Helix']);
    const url = fetchMock.mock.calls[0][0] as string;
    expect(url).toContain('/cards/autocomplete?q=lightning');
  });
});

describe('fetchCardByName', () => {
  it('returns a mapped card row', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          id: 'abc-123',
          name: 'Lightning Bolt',
          mana_cost: '{R}',
          cmc: 1,
          colors: ['R'],
          color_identity: ['R'],
          type_line: 'Instant',
          oracle_text: 'Deals 3 damage.',
          rarity: 'common',
          set: 'lea',
          image_uris: { small: 's', normal: 'n' },
          prices: { usd: '1.50' }
        })
      )
    );

    const card = await fetchCardByName('lightning bolt');
    expect(card?.name).toBe('Lightning Bolt');
    expect(card?.colors).toBe('["R"]');
  });

  it('returns null on 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 404)));
    expect(await fetchCardByName('xyzzy no such card')).toBeNull();
  });

  it('throws on server errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 500)));
    await expect(fetchCardByName('bolt')).rejects.toThrow('500');
  });
});

describe('searchScryfall', () => {
  it('maps search results to compact entries', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse({
          data: [
            {
              id: '1',
              name: 'Lightning Bolt',
              mana_cost: '{R}',
              type_line: 'Instant',
              oracle_text: 'Deals 3 damage.',
              rarity: 'common'
            }
          ]
        })
      )
    );
    const results = await searchScryfall('bolt');
    expect(results).toEqual([
      {
        name: 'Lightning Bolt',
        manaCost: '{R}',
        typeLine: 'Instant',
        oracleText: 'Deals 3 damage.',
        rarity: 'common'
      }
    ]);
  });

  it('returns [] on 404 (no results)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 404)));
    expect(await searchScryfall('xyzzy')).toEqual([]);
  });
});
