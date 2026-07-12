import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createSdkMcpServer, tool } from '@anthropic-ai/claude-agent-sdk';
import type { AgentProposal, ProposalCard } from '@cube/shared';
import { resolveCard, toCardData } from '../cards';
import type { Db } from '../db/index';
import { cards, cubeCards, cubes } from '../db/schema';
import { fetchCardByName, searchScryfall } from '../scryfall/client';
import { cardTagsForCube } from '../tags';

export interface ToolDeps {
  fetcher?: typeof fetchCardByName;
  search?: typeof searchScryfall;
}

export function cubeRows(db: Db, cubeId: number) {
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

const PROPOSAL_ACK = 'Proposal recorded; shown to the user for review.';

export function createToolHandlers(
  db: Db,
  cubeId: number,
  proposals: AgentProposal[],
  deps: ToolDeps = {}
) {
  const fetcher = deps.fetcher ?? fetchCardByName;
  const search = deps.search ?? searchScryfall;
  return {
    get_cube: async () =>
      JSON.stringify(
        cubeRows(db, cubeId).map((r) => ({
          name: r.card.name,
          mv: r.card.manaValue,
          colors: r.card.colors.join('') || 'C',
          type: r.card.typeLine,
          rarity: r.card.rarity,
          board: r.board,
          tags: r.tags
        }))
      ),
    lookup_card: async ({ name }: { name: string }) => {
      const row = await resolveCard(db, name, fetcher);
      if (!row) return `No card found for "${name}".`;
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
    },
    search_scryfall: async ({ query }: { query: string }) => JSON.stringify(await search(query)),
    get_notes: async () => {
      const cube = db.select().from(cubes).where(eq(cubes.id, cubeId)).get();
      return cube?.notes || 'The cube has no notes yet.';
    },
    propose_notes: async ({ notes, summary }: { notes: string; summary?: string }) => {
      proposals.push({ kind: 'notes', notes, summary });
      return 'Notes proposal recorded; shown to the user for review.';
    },
    propose_add: async ({ cards: proposed }: { cards: ProposalCard[] }) => {
      proposals.push({ kind: 'add', cards: proposed });
      return PROPOSAL_ACK;
    },
    propose_cut: async ({ cards: proposed }: { cards: ProposalCard[] }) => {
      proposals.push({ kind: 'cut', cards: proposed });
      return PROPOSAL_ACK;
    },
    propose_package: async ({ theme, cards: proposed }: { theme: string; cards: ProposalCard[] }) => {
      proposals.push({ kind: 'package', theme, cards: proposed });
      return `Package ${PROPOSAL_ACK.toLowerCase()}`;
    },
    propose_tags: async ({ cards: names, tags }: { cards: string[]; tags: string[] }) => {
      proposals.push({ kind: 'tag', tags, cards: names });
      return `Tag ${PROPOSAL_ACK.toLowerCase()}`;
    }
  };
}

export type ToolHandlers = ReturnType<typeof createToolHandlers>;

const cardListShape = z.array(
  z.object({ name: z.string(), reason: z.string().optional() })
);

const asText = (text: string) => ({ content: [{ type: 'text' as const, text }] });

export function createCubeMcpServer(handlers: ToolHandlers) {
  return createSdkMcpServer({
    name: 'cube',
    version: '0.0.0',
    tools: [
      tool(
        'get_cube',
        'Read the full cube list: every card with mana value, colors, type, rarity, board, and tags.',
        {},
        async () => asText(await handlers.get_cube())
      ),
      tool(
        'lookup_card',
        'Look up a single Magic card by (fuzzy) name. Returns its details or "not found".',
        { name: z.string() },
        async (args) => asText(await handlers.lookup_card(args))
      ),
      tool(
        'search_scryfall',
        'Search Scryfall with full search syntax (e.g. "o:storm cmc<=3"). Returns up to 8 compact results.',
        { query: z.string() },
        async (args) => asText(await handlers.search_scryfall(args))
      ),
      tool(
        'get_notes',
        'Read the cube\'s notes document (markdown: primer, draft rules, design goals).',
        {},
        async () => asText(await handlers.get_notes())
      ),
      tool(
        'propose_notes',
        'Propose replacing the cube\'s notes document with new markdown content. Always pass the FULL new document (read the current notes first and preserve what should stay). The user reviews before it is saved.',
        { notes: z.string(), summary: z.string().optional() },
        async (args) => asText(await handlers.propose_notes(args))
      ),
      tool(
        'propose_add',
        'Propose adding cards to the cube. The user reviews and accepts or rejects; you never change the cube directly.',
        { cards: cardListShape },
        async (args) => asText(await handlers.propose_add(args))
      ),
      tool(
        'propose_cut',
        'Propose cutting cards from the cube. The user reviews and accepts or rejects.',
        { cards: cardListShape },
        async (args) => asText(await handlers.propose_cut(args))
      ),
      tool(
        'propose_package',
        'Propose a themed package of cards. Accepted packages are added to the mainboard tagged with the theme.',
        { theme: z.string(), cards: cardListShape },
        async (args) => asText(await handlers.propose_package(args))
      ),
      tool(
        'propose_tags',
        'Propose adding tags to existing cube cards. The user reviews and accepts or rejects.',
        { cards: z.array(z.string()), tags: z.array(z.string()) },
        async (args) => asText(await handlers.propose_tags(args))
      )
    ]
  });
}

export const CUBE_TOOL_NAMES = [
  'get_cube',
  'get_notes',
  'lookup_card',
  'search_scryfall',
  'propose_add',
  'propose_cut',
  'propose_notes',
  'propose_package',
  'propose_tags'
].map((n) => `mcp__cube__${n}`);
