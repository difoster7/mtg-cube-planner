import { eq } from 'drizzle-orm';
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk';
import { colorBalance, manaCurve, type AgentProposal, type AnalysisRow } from '@cube/shared';
import type { Db } from '../db/index';
import { cubes } from '../db/schema';
import { createCubeMcpServer, createToolHandlers, cubeRows, CUBE_TOOL_NAMES, type ToolDeps } from './tools';

export const AGENT_MODEL = 'opus';
const MAX_TURNS = 8;

const DISALLOWED_BUILTINS = [
  'Bash',
  'BashOutput',
  'Edit',
  'ExitPlanMode',
  'Glob',
  'Grep',
  'KillShell',
  'NotebookEdit',
  'Read',
  'SlashCommand',
  'Task',
  'TodoWrite',
  'WebFetch',
  'WebSearch',
  'Write'
];

export type RunQuery = (args: { prompt: string; options: Options }) => AsyncIterable<SDKMessage>;

export type AgentStreamEvent =
  | { type: 'thinking'; text: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; name: string };

export interface AgentDeps extends ToolDeps {
  token: string;
  runQuery?: RunQuery;
  onEvent?: (event: AgentStreamEvent) => void;
}

export interface AgentTurnResult {
  reply: string;
  proposals: AgentProposal[];
  sessionId: string | null;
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
  const lines = [
    `You are a Magic: The Gathering cube design assistant for the cube "${cube?.name ?? 'Unknown'}".`,
    `Cube summary: ${rows.length} cards main board. Color balance: ${balance || 'empty'}. Curve (0-7+): ${curve}. Tags: ${topTags}.`,
    'Use the read tools (get_cube, get_notes, lookup_card, search_scryfall) to ground every claim about card pools.',
    'The cube has a markdown notes document (primer, draft rules, design goals). Read it with get_notes; to change it, call propose_notes with the FULL replacement document.',
    'You can NEVER modify the cube or its notes directly. To suggest changes, call propose_add, propose_cut, propose_package, propose_tags, or propose_notes — the user reviews each proposal.',
    'After making proposals, summarize them briefly. Keep replies concise.',
    'Replies render as markdown. Whenever you mention a specific card by name, wrap it in double brackets like [[Lightning Bolt]] so the UI can show a card preview.'
  ];
  const instructions = cube?.agentInstructions.trim();
  if (instructions) lines.push(`Cube owner instructions — follow these:\n${instructions}`);
  return lines.join('\n');
}

export async function runAgentTurn(
  db: Db,
  cubeId: number,
  message: string,
  sessionId: string | undefined,
  deps: AgentDeps
): Promise<AgentTurnResult> {
  const runQuery = deps.runQuery ?? ((args: { prompt: string; options: Options }) => query(args));
  const proposals: AgentProposal[] = [];
  const handlers = createToolHandlers(db, cubeId, proposals, deps);

  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => typeof e[1] === 'string')
  );
  delete env.ANTHROPIC_API_KEY;
  env.CLAUDE_CODE_OAUTH_TOKEN = deps.token;

  const options: Options = {
    systemPrompt: buildSystemPrompt(db, cubeId),
    model: AGENT_MODEL,
    maxTurns: MAX_TURNS,
    mcpServers: { cube: createCubeMcpServer(handlers) },
    allowedTools: [...CUBE_TOOL_NAMES],
    disallowedTools: [...DISALLOWED_BUILTINS],
    settingSources: [],
    includePartialMessages: true,
    env,
    ...(sessionId ? { resume: sessionId } : {})
  };

  let newSessionId: string | null = sessionId ?? null;
  let lastText = '';
  let reply = '';

  for await (const m of runQuery({ prompt: message, options })) {
    if (m.type === 'system' && m.subtype === 'init') {
      newSessionId = m.session_id;
    } else if (m.type === 'assistant') {
      const text = m.message.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join('\n');
      if (text) lastText = text;
    } else if (m.type === 'result') {
      if (m.subtype === 'success') {
        reply = m.result;
      } else if (lastText) {
        reply = lastText;
      } else {
        throw new Error(`agent failed: ${m.subtype}`);
      }
    } else if (m.type === 'stream_event') {
      const ev = m.event;
      if (ev.type === 'content_block_start' && ev.content_block.type === 'tool_use') {
        deps.onEvent?.({ type: 'tool', name: ev.content_block.name });
      } else if (ev.type === 'content_block_delta') {
        if (ev.delta.type === 'text_delta') {
          deps.onEvent?.({ type: 'text', text: ev.delta.text });
        } else if (ev.delta.type === 'thinking_delta') {
          deps.onEvent?.({ type: 'thinking', text: ev.delta.thinking });
        }
      }
    }
  }

  return { reply, proposals, sessionId: newSessionId };
}
