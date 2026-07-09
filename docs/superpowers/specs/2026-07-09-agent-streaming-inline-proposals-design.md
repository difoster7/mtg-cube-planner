# Agent Streaming + Inline Proposals — Design

**Date:** 2026-07-09
**Extends:** `2026-07-07-agent-sdk-refactor-design.md` (implemented on `feat/agent-sdk`)

## Goals

1. **Live feedback while the agent works** (Claude-Code-like): streaming reply text, a status line per tool call, and the model's thinking shown dimmed while it reasons. Replaces the static "Thinking…" placeholder.
2. **Proposals stay inline in the chat timeline** where they were proposed, instead of always rendering after all messages (current bug: accepted packages pin to the bottom forever).

## Server

- `runAgentTurn` gains optional `onEvent?: (e: AgentStreamEvent) => void` in `AgentDeps` and sets `includePartialMessages: true` on the SDK query.
- `AgentStreamEvent` = `{type:'thinking', text}` | `{type:'text', text}` | `{type:'tool', name}` — mapped from SDK `stream_event` messages (`content_block_delta` thinking/text deltas; `content_block_start` of a `tool_use` block).
- Final-result handling (reply from `result` message, proposals, sessionId) is unchanged and remains authoritative.
- `POST /api/cubes/:cubeId/agent` becomes an SSE response (Hono `streamSSE`):
  - Validation failures still return plain JSON 400/404 **before** streaming starts (missing token, missing message, unknown cube).
  - Stream frames: `event: thinking|text|tool` with the JSON event as data; terminal `event: done` with `{reply, proposals, sessionId}`; on thrown error a terminal `event: error` with `{error}` (HTTP status is already 200 by then — the error travels in-band).
  - Writes are serialized through a promise chain so events can't interleave.

## Client

- `agentChat(cubeId, message, sessionId, handlers)` performs the POST with `fetch`, reads the SSE body via `ReadableStream`, invokes `handlers.onThinking/onText/onTool` per frame, resolves with the `done` payload, throws on `error` frames or non-OK JSON responses.
- ChatSidebar replaces the `history` + `proposals` arrays with one ordered `items: ChatItem[]` timeline: `{type:'user'|'assistant', content}` and `{type:'proposal', proposal, status}` entries interleaved in arrival order. Accept/reject updates the item's status in place. This fixes the pinned-proposal bug.
- While a turn runs, a transient `live` block renders after the timeline: tool status lines (friendly labels for the 7 cube tools, e.g. `get_cube` → "Reading cube…"), dimmed thinking text, and the streaming reply text. On `done` it is replaced by the final assistant item plus inline proposal items.
- Chat state is still per-mount (reload clears it), matching existing behavior.

## Out of scope

- Markdown rendering of replies (literal `**` in bubbles today — separate issue).
- Persisting chat/timeline server-side.
- Streaming for anything other than the agent chat route.

## Testing

- Server: fake `runQuery` yields `stream_event` messages → assert the exact `onEvent` sequence and `includePartialMessages: true`; route tests parse SSE frames (done payload, in-band error frame, pre-stream 400/404 unchanged).
- Client: ChatSidebar tests adapt to the streaming `agentChat` mock; new test asserts a message sent after a proposal renders below it (inline ordering).
