import { describe, expect, it, vi } from 'vitest';
import { createDb } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { runAgentTurn, type AnthropicResponse } from './agent';

function seedDb() {
  const db = createDb(':memory:');
  const cube = db.insert(cubes).values({ name: 'Test Cube' }).returning().get();
  db.insert(cards)
    .values({
      scryfallId: 'bolt-1',
      name: 'Lightning Bolt',
      manaCost: '{R}',
      manaValue: 1,
      colors: '["R"]',
      colorIdentity: '["R"]',
      typeLine: 'Instant',
      oracleText: 'Deals 3 damage.',
      rarity: 'common',
      set: 'lea',
      imageSmall: '',
      imageNormal: '',
      priceUsd: null,
      json: '{}'
    })
    .run();
  db.insert(cubeCards).values({ cubeId: cube.id, scryfallId: 'bolt-1' }).run();
  return { db, cubeId: cube.id };
}

const text = (t: string): AnthropicResponse => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: t }]
});

describe('runAgentTurn', () => {
  it('grounds the system prompt with a cube summary', async () => {
    const { db, cubeId } = seedDb();
    const callModel = vi.fn(
      async (_key: string, body: unknown): Promise<AnthropicResponse> => {
        const req = body as { system: string; model: string; tools: { name: string }[] };
        expect(req.system).toContain('Test Cube');
        expect(req.system).toContain('1 cards');
        expect(req.model).toBe('claude-sonnet-5');
        expect(req.tools.map((t) => t.name).sort()).toEqual([
          'get_cube',
          'lookup_card',
          'propose_add',
          'propose_cut',
          'propose_package',
          'propose_tags',
          'search_scryfall'
        ]);
        return text('Hello!');
      }
    );
    const result = await runAgentTurn(db, cubeId, [{ role: 'user', content: 'hi' }], {
      apiKey: 'k',
      callModel
    });
    expect(result.reply).toBe('Hello!');
    expect(result.proposals).toEqual([]);
  });

  it('executes read tools and feeds results back', async () => {
    const { db, cubeId } = seedDb();
    const callModel = vi
      .fn()
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'get_cube', input: {} }]
      })
      .mockResolvedValueOnce(text('Your cube has Lightning Bolt.'));
    const result = await runAgentTurn(
      db,
      cubeId,
      [{ role: 'user', content: 'what is in my cube?' }],
      { apiKey: 'k', callModel }
    );
    expect(result.reply).toBe('Your cube has Lightning Bolt.');
    const secondCall = callModel.mock.calls[1][1] as { messages: { role: string; content: unknown }[] };
    const toolResult = secondCall.messages.at(-1)!;
    expect(toolResult.role).toBe('user');
    expect(JSON.stringify(toolResult.content)).toContain('Lightning Bolt');
  });

  it('collects proposals from propose tools', async () => {
    const { db, cubeId } = seedDb();
    const callModel = vi
      .fn()
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [
          { type: 'text', text: 'How about a storm package?' },
          {
            type: 'tool_use',
            id: 't1',
            name: 'propose_package',
            input: { theme: 'storm', cards: [{ name: 'Brain Freeze', reason: 'wincon' }] }
          }
        ]
      })
      .mockResolvedValueOnce(text('Proposed a storm package for review.'));
    const result = await runAgentTurn(db, cubeId, [{ role: 'user', content: 'storm?' }], {
      apiKey: 'k',
      callModel
    });
    expect(result.proposals).toEqual([
      { kind: 'package', theme: 'storm', cards: [{ name: 'Brain Freeze', reason: 'wincon' }] }
    ]);
    expect(result.reply).toBe('Proposed a storm package for review.');
  });

  it('uses lookup and search deps', async () => {
    const { db, cubeId } = seedDb();
    const search = vi.fn().mockResolvedValue([{ name: 'Tendrils of Agony' }]);
    const callModel = vi
      .fn()
      .mockResolvedValueOnce({
        stop_reason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'search_scryfall', input: { query: 'storm' } }]
      })
      .mockResolvedValueOnce(text('found'));
    await runAgentTurn(db, cubeId, [{ role: 'user', content: 'find storm cards' }], {
      apiKey: 'k',
      callModel,
      search
    });
    expect(search).toHaveBeenCalledWith('storm');
  });
});
