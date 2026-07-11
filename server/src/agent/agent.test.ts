import { describe, expect, it, vi } from 'vitest';
import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { runAgentTurn, type AgentStreamEvent, type RunQuery } from './agent';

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

const msg = (m: Record<string, unknown>) => m as unknown as SDKMessage;
const init = (sessionId: string) => msg({ type: 'system', subtype: 'init', session_id: sessionId });
const success = (result: string) => msg({ type: 'result', subtype: 'success', result });
const assistantText = (text: string) =>
  msg({ type: 'assistant', message: { content: [{ type: 'text', text }] } });

function fakeQuery(...messages: SDKMessage[]) {
  const calls: { prompt: string; options: Options }[] = [];
  const runQuery: RunQuery = (args) => {
    calls.push(args);
    return (async function* () {
      for (const m of messages) yield m;
    })();
  };
  return { runQuery, calls };
}

describe('runAgentTurn', () => {
  it('runs a locked-down opus query grounded in the cube', async () => {
    const { db, cubeId } = seedDb();
    const { runQuery, calls } = fakeQuery(init('s1'), success('Hello!'));

    const result = await runAgentTurn(db, cubeId, 'hi', undefined, { token: 'tok', runQuery });

    expect(result).toEqual({ reply: 'Hello!', proposals: [], sessionId: 's1' });
    const { prompt, options } = calls[0];
    expect(prompt).toBe('hi');
    expect(options.systemPrompt).toContain('Test Cube');
    expect(options.systemPrompt).toContain('1 cards');
    expect(options.systemPrompt).toContain('[[Lightning Bolt]]');
    expect(options.systemPrompt).not.toContain('Cube owner instructions');
    expect(options.model).toBe('opus');
    expect(options.maxTurns).toBe(8);
    expect([...(options.allowedTools ?? [])].sort()).toEqual([
      'mcp__cube__get_cube',
      'mcp__cube__get_notes',
      'mcp__cube__lookup_card',
      'mcp__cube__propose_add',
      'mcp__cube__propose_cut',
      'mcp__cube__propose_notes',
      'mcp__cube__propose_package',
      'mcp__cube__propose_tags',
      'mcp__cube__search_scryfall'
    ]);
    expect(options.disallowedTools).toEqual(
      expect.arrayContaining(['Bash', 'Read', 'Write', 'Edit', 'WebFetch', 'WebSearch'])
    );
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe('tok');
    expect(options.env?.ANTHROPIC_API_KEY).toBeUndefined();
    expect(options.resume).toBeUndefined();
    expect(options.mcpServers).toHaveProperty('cube');
  });

  it('resumes an existing session', async () => {
    const { db, cubeId } = seedDb();
    const { runQuery, calls } = fakeQuery(init('s2'), success('ok'));

    const result = await runAgentTurn(db, cubeId, 'more', 'prev-session', {
      token: 'tok',
      runQuery
    });

    expect(calls[0].options.resume).toBe('prev-session');
    expect(result.sessionId).toBe('s2');
  });

  it('falls back to the last assistant text when the result is not success', async () => {
    const { db, cubeId } = seedDb();
    const { runQuery } = fakeQuery(
      init('s3'),
      assistantText('Partial answer.'),
      msg({ type: 'result', subtype: 'error_max_turns' })
    );

    const result = await runAgentTurn(db, cubeId, 'hi', undefined, { token: 'tok', runQuery });
    expect(result.reply).toBe('Partial answer.');
  });

  it('injects cube owner instructions into the system prompt when set', async () => {
    const { db, cubeId } = seedDb();
    db.update(cubes).set({ agentInstructions: '  Always evaluate for 2HG.  ' }).where(eq(cubes.id, cubeId)).run();
    const { runQuery, calls } = fakeQuery(init('s1'), success('Hello!'));

    await runAgentTurn(db, cubeId, 'hi', undefined, { token: 'tok', runQuery });

    expect(calls[0].options.systemPrompt).toContain(
      'Cube owner instructions — follow these:\nAlways evaluate for 2HG.'
    );
  });

  it('throws when the query fails with no text at all', async () => {
    const { db, cubeId } = seedDb();
    const { runQuery } = fakeQuery(init('s4'), msg({ type: 'result', subtype: 'error_during_execution' }));

    await expect(
      runAgentTurn(db, cubeId, 'hi', undefined, { token: 'tok', runQuery })
    ).rejects.toThrow(/error_during_execution/);
  });

  it('emits stream events for thinking, tool use, and text', async () => {
    const { db, cubeId } = seedDb();
    const streamEvent = (event: Record<string, unknown>) =>
      msg({ type: 'stream_event', event });
    const { runQuery, calls } = fakeQuery(
      init('s5'),
      streamEvent({
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'thinking', thinking: '' }
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'thinking_delta', thinking: 'Let me check the cube.' }
      }),
      streamEvent({
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'tool_use', id: 't1', name: 'mcp__cube__get_cube', input: {} }
      }),
      streamEvent({
        type: 'content_block_delta',
        index: 2,
        delta: { type: 'text_delta', text: 'Your cube has' }
      }),
      success('Your cube has 1 card.')
    );

    const events: AgentStreamEvent[] = [];
    const result = await runAgentTurn(db, cubeId, 'hi', undefined, {
      token: 'tok',
      runQuery,
      onEvent: (e) => events.push(e)
    });

    expect(events).toEqual([
      { type: 'thinking', text: 'Let me check the cube.' },
      { type: 'tool', name: 'mcp__cube__get_cube' },
      { type: 'text', text: 'Your cube has' }
    ]);
    expect(result.reply).toBe('Your cube has 1 card.');
    expect(calls[0].options.includePartialMessages).toBe(true);
  });
});
