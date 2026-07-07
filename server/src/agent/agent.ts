import { eq } from 'drizzle-orm';
import {
  colorBalance,
  manaCurve,
  type AgentProposal,
  type AnalysisRow,
  type ChatMessage,
  type ProposalCard
} from '@cube/shared';
import { resolveCard, toCardData } from '../cards';
import type { Db } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { fetchCardByName, searchScryfall } from '../scryfall/client';
import { cardTagsForCube } from '../tags';
import { callAnthropic, type AnthropicResponse } from './anthropic';

export type { AnthropicContentBlock, AnthropicResponse } from './anthropic';

export const AGENT_MODEL = 'claude-sonnet-5';
const MAX_ITERATIONS = 8;

export interface AgentDeps {
  apiKey: string;
  callModel?: (apiKey: string, body: unknown) => Promise<AnthropicResponse>;
  fetcher?: typeof fetchCardByName;
  search?: typeof searchScryfall;
}

const cardListSchema = {
  type: 'array',
  items: {
    type: 'object',
    properties: { name: { type: 'string' }, reason: { type: 'string' } },
    required: ['name']
  }
};

const TOOLS = [
  {
    name: 'get_cube',
    description:
      'Read the full cube list: every card with mana value, colors, type, rarity, board, and tags.',
    input_schema: { type: 'object', properties: {}, additionalProperties: false }
  },
  {
    name: 'lookup_card',
    description: 'Look up a single Magic card by (fuzzy) name. Returns its details or "not found".',
    input_schema: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name']
    }
  },
  {
    name: 'search_scryfall',
    description:
      'Search Scryfall with full search syntax (e.g. "o:storm cmc<=3"). Returns up to 8 compact results.',
    input_schema: {
      type: 'object',
      properties: { query: { type: 'string' } },
      required: ['query']
    }
  },
  {
    name: 'propose_add',
    description:
      'Propose adding cards to the cube. The user reviews and accepts or rejects; you never change the cube directly.',
    input_schema: {
      type: 'object',
      properties: { cards: cardListSchema },
      required: ['cards']
    }
  },
  {
    name: 'propose_cut',
    description: 'Propose cutting cards from the cube. The user reviews and accepts or rejects.',
    input_schema: {
      type: 'object',
      properties: { cards: cardListSchema },
      required: ['cards']
    }
  },
  {
    name: 'propose_package',
    description:
      'Propose a themed package of cards. Accepted packages land on the maybeboard tagged with the theme.',
    input_schema: {
      type: 'object',
      properties: { theme: { type: 'string' }, cards: cardListSchema },
      required: ['theme', 'cards']
    }
  },
  {
    name: 'propose_tags',
    description: 'Propose adding tags to existing cube cards. The user reviews and accepts or rejects.',
    input_schema: {
      type: 'object',
      properties: {
        cards: { type: 'array', items: { type: 'string' } },
        tags: { type: 'array', items: { type: 'string' } }
      },
      required: ['cards', 'tags']
    }
  }
];

function cubeRows(db: Db, cubeId: number) {
  const rows = db
    .select()
    .from(cubeCards)
    .innerJoin(cards, eq(cubeCards.scryfallId, cards.scryfallId))
    .where(eq(cubeCards.cubeId, cubeId))
    .all();
  const tagMap = cardTagsForCube(db, cubeId);
  return rows.map((row) => ({
    card: toCardData(row.cards),
    board: row.cube_cards.board,
    tags: (tagMap.get(row.cube_cards.id) ?? []).map((t) => t.name)
  }));
}

function buildSystemPrompt(db: Db, cubeId: number): string {
  const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
  const rows = cubeRows(db, cubeId).filter((r) => r.board === 'main');
  const analysisRows: AnalysisRow[] = rows.map((r) => ({ card: r.card, tags: r.tags }));
  const balance = colorBalance(analysisRows)
    .map((b) => `${b.category}:${b.count}`)
    .join(' ');
  const curve = manaCurve(analysisRows).overall.join('/');
  const tagCounts = new Map<string, number>();
  for (const r of analysisRows)
    for (const t of r.tags) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const topTags =
    [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name, count]) => `${name}(${count})`)
      .join(', ') || 'none yet';
  return [
    `You are a Magic: The Gathering cube design assistant for the cube "${cube?.name ?? 'Unknown'}".`,
    `Cube summary: ${rows.length} cards main board. Color balance: ${balance || 'empty'}. Curve (0-7+): ${curve}. Tags: ${topTags}.`,
    'Use the read tools (get_cube, lookup_card, search_scryfall) to ground every claim about card pools.',
    'You can NEVER modify the cube. To suggest changes, call propose_add, propose_cut, propose_package, or propose_tags — the user reviews each proposal.',
    'After making proposals, summarize them briefly. Keep replies concise.'
  ].join('\n');
}

export async function runAgentTurn(
  db: Db,
  cubeId: number,
  history: ChatMessage[],
  deps: AgentDeps
): Promise<{ reply: string; proposals: AgentProposal[] }> {
  const callModel = deps.callModel ?? callAnthropic;
  const fetcher = deps.fetcher ?? fetchCardByName;
  const search = deps.search ?? searchScryfall;
  const proposals: AgentProposal[] = [];

  const runTool = async (name: string, input: Record<string, unknown>): Promise<string> => {
    switch (name) {
      case 'get_cube': {
        const rows = cubeRows(db, cubeId).map((r) => ({
          name: r.card.name,
          mv: r.card.manaValue,
          colors: r.card.colors.join('') || 'C',
          type: r.card.typeLine,
          rarity: r.card.rarity,
          board: r.board,
          tags: r.tags
        }));
        return JSON.stringify(rows);
      }
      case 'lookup_card': {
        const row = await resolveCard(db, String(input.name ?? ''), fetcher);
        if (!row) return `No card found for "${input.name}".`;
        const card = toCardData(row);
        return JSON.stringify({
          name: card.name,
          manaCost: card.manaCost,
          manaValue: card.manaValue,
          colors: card.colors,
          typeLine: card.typeLine,
          oracleText: card.oracleText,
          rarity: card.rarity
        });
      }
      case 'search_scryfall':
        return JSON.stringify(await search(String(input.query ?? '')));
      case 'propose_add':
        proposals.push({ kind: 'add', cards: (input.cards as ProposalCard[]) ?? [] });
        return 'Proposal recorded; shown to the user for review.';
      case 'propose_cut':
        proposals.push({ kind: 'cut', cards: (input.cards as ProposalCard[]) ?? [] });
        return 'Proposal recorded; shown to the user for review.';
      case 'propose_package':
        proposals.push({
          kind: 'package',
          theme: String(input.theme ?? ''),
          cards: (input.cards as ProposalCard[]) ?? []
        });
        return 'Package proposal recorded; shown to the user for review.';
      case 'propose_tags':
        proposals.push({
          kind: 'tag',
          tags: (input.tags as string[]) ?? [],
          cards: (input.cards as string[]) ?? []
        });
        return 'Tag proposal recorded; shown to the user for review.';
      default:
        return `Unknown tool: ${name}`;
    }
  };

  const messages: unknown[] = history.map((m) => ({ role: m.role, content: m.content }));
  let reply = '';
  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await callModel(deps.apiKey, {
      model: AGENT_MODEL,
      max_tokens: 2000,
      system: buildSystemPrompt(db, cubeId),
      tools: TOOLS,
      messages
    });
    const textBlocks = response.content.filter((b) => b.type === 'text' && b.text);
    reply = textBlocks.map((b) => b.text).join('\n');
    if (response.stop_reason !== 'tool_use') break;
    messages.push({ role: 'assistant', content: response.content });
    const toolUses = response.content.filter((b) => b.type === 'tool_use');
    const results = [];
    for (const use of toolUses) {
      results.push({
        type: 'tool_result',
        tool_use_id: use.id,
        content: await runTool(use.name ?? '', use.input ?? {})
      });
    }
    messages.push({ role: 'user', content: results });
  }
  return { reply, proposals };
}
