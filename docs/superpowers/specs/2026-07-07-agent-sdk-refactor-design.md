# Agent SDK Refactor — Design

**Date:** 2026-07-07
**Goal:** Replace the hand-rolled Anthropic Messages-API loop with the Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`), authenticated with a Claude Pro subscription OAuth token from `claude setup-token`. No user-facing feature loss.

## Motivation

The app's AI features currently require an Anthropic API key (`server/src/agent/anthropic.ts` calls `POST /v1/messages` directly with `x-api-key`). The owner has a Claude Pro subscription, which does not include API credits but does license the Claude Agent SDK for personal use via a `claude setup-token` OAuth token. Personal use across the owner's own machines is in scope; distribution to other users is not.

## Architecture

### Agent core (`server/src/agent/`)

- Delete `anthropic.ts` (raw fetch client).
- `agent.ts` keeps `buildSystemPrompt`, `cubeRows`, and all 7 tool implementations unchanged in behavior:
  - Read tools: `get_cube`, `lookup_card`, `search_scryfall`
  - Proposal tools: `propose_add`, `propose_cut`, `propose_package`, `propose_tags`
- Tools are re-declared with the SDK's `tool()` helper (zod input schemas) and bundled into an in-process MCP server named `cube` via `createSdkMcpServer`.
- Each chat turn calls the SDK's `query()` with:
  - `systemPrompt`: the existing cube-aware prompt
  - `model`: `opus`
  - `maxTurns: 8` (replaces `MAX_ITERATIONS`)
  - `allowedTools`: exactly the 7 `mcp__cube__*` tools
  - `disallowedTools`: all Claude Code built-ins (Read, Write, Edit, Bash, Glob, Grep, WebFetch, WebSearch, etc.) — the model must never see filesystem/shell tools
  - `env`: `CLAUDE_CODE_OAUTH_TOKEN` set from the DB-stored token
  - No `canUseTool` callback; permissions are fully static.
- Proposals accumulate in a per-request closure (as today); the final assistant text is `reply`.

### Session continuity (API contract change)

- `POST /:cubeId/agent` body changes from `{ messages: ChatMessage[] }` to `{ message: string, sessionId?: string }`.
- First turn omits `sessionId`; the server captures the SDK session ID from the init message and returns `{ reply, proposals, sessionId }`.
- Subsequent turns pass `sessionId` back and the server resumes the SDK session (`resume` option), preserving the model's full context including prior tool calls.
- Client (`client/src/api.ts`, `ChatSidebar.tsx`) keeps chat history in component state for display only, stores `sessionId`, and sends only the newest user message. A missing/lost `sessionId` (page reload) starts a fresh session — matching today's reload behavior.

### Settings (token instead of API key)

- Same settings route (`server/src/routes/settings.ts`) and DB row; the stored value is now the `sk-ant-oat…` setup-token. Setting key renamed to reflect contents.
- ChatSidebar first-run form copy changes to: run `claude setup-token`, paste the token. Placeholder `sk-ant-oat…`.
- Missing token still returns 400 pointing at agent settings.

## Error handling

- SDK/query errors surface through the existing route `try/catch` → 502 with message, rendered in the chat sidebar (unchanged).
- Pro rate-limit exhaustion (shared account-wide, consumed faster by Opus) appears through the same path.

## Testing

- The injection seam moves from `callModel` (HTTP mock) to an injectable `runQuery` function wrapping the SDK's `query()`.
- Ported scenarios: tool call → proposal accumulation, reply extraction, error → 502, missing token → 400.
- New scenario: sessionId round-trip (returned on first turn, passed as `resume` on later turns).
- Real SDK subprocess is never spawned in tests.

## Runtime requirements

- The SDK spawns the Claude Code CLI as a subprocess. Verified on the primary dev machine (2026-07-07): Node v24.18.0 on PATH (`C:\Program Files\nodejs`), Claude Code CLI 2.1.204 installed.
- Multi-computer use: run `claude setup-token` per machine (or reuse the token); all machines share the account-wide Pro rate limit.

## Out of scope (YAGNI)

- Streaming replies
- API-key fallback / dual auth mode
- Model picker UI
- Migrating or persisting chat history server-side
