# MTG Cube Planner — Design

**Date:** 2026-07-05
**Status:** Approved

## Purpose

A full-GUI app for building, organizing, and playtesting a Magic: The Gathering cube. Runs locally as a web app. Core loop: build and tag a cube list, analyze its shape, playtest-draft it against bots, and refine it with help from an AI agent.

## Architecture

**Stack:** TypeScript full-stack monorepo (npm workspaces).

```
mtg-cube-planner/
├── client/    React + Vite + TypeScript SPA (Tailwind, TanStack Query, React Router)
├── server/    Node + Hono, SQLite via Drizzle ORM (better-sqlite3)
└── shared/    Types + pure logic used by both sides (Card, Cube, DraftState,
               draft engine, bot pickers, analytics, import/export parsers)
```

- `npm run dev` starts client and server together (Vite proxies `/api`).
- `npm start` runs the production server, which serves the built SPA at `localhost:3000`.

**Key decisions:**

1. **Card data via Scryfall, cached server-side.** The server proxies Scryfall (autocomplete, search, card lookup) and caches every card it sees in SQLite. The cube works offline once populated. Card images are hotlinked from Scryfall's CDN per their guidelines. Rate limiting (≤10 req/s) enforced in the server proxy only.
2. **Secrets stay server-side.** The Anthropic API key lives in local server config, never in the browser. Agent responses stream through the server.
3. **Draft engine is a pure, shared state machine.** `applyPick(draftState, seat, cardId) → newDraftState` — no I/O. Solo playtest runs it client-side with bots. The future remote-draft extension runs the same engine server-side over WebSockets.
4. **SQLite is the single source of truth** — one file (`data/cube.db`), trivially backed up or inspected.

## Data model

SQLite tables (Drizzle schema in `server/`, row types exported to `shared/`):

- **`cards`** — Scryfall cache: `scryfall_id`, name, mana cost, mana value, colors, color identity, type line, oracle text, rarity, set, image URIs, prices, raw JSON blob.
- **`cubes`** — id, name, description, timestamps. Multiple cubes supported.
- **`cube_cards`** — cube_id + scryfall_id, **board** (`main` / `maybe`), notes, added_at. Cards can appear in multiple cubes independently. The maybeboard is where agent suggestions land.
- **`tags`** + **`card_tags`** — free-form per-cube tags ("storm", "multiplayer", "WU Blink") on cube_cards, many-to-many. Created on the fly by the user (UI) or the agent (tools). Tag chips have colors and act as filter/sort/group dimensions everywhere.
- **`changelog`** — append-only event log per cube: every add/cut/board-move/tag-change with timestamp. Named versions are labeled points in the log; diffs and history are computed from events. Nothing is ever hard-deleted.
- **`drafts`** — saved playtest drafts: config, full pick history (all seats), status.
- **`decks`** — decks built from draft pools: main/sideboard lists, basic land counts.
- **`settings`** — key/value (API key, display preferences).

## Features

### Card management & views

- **Quick-add bar:** omnipresent, Scryfall-powered fuzzy autocomplete, ↵ to add, stays focused for rapid entry. Card detail flyout: printing/art selection, oracle text, price, tags, notes. Bulk paste supported.
- **Three view modes:** table (dense sortable rows), card grid (full images), stacked columns (CubeCobra-style overlapping columns by color/type/mv). View/sort/group settings persist per cube.
- **Sort/group/filter:** group by color, type, mana value, tag, rarity, set; filter bar with quick chips (color pips, type buttons, tag chips) plus search syntax (`t:creature mv<=2 c:w`, `tag:storm`).

### Import / export

- **Import:** plain text (optional `2x` counts and set codes), CubeCobra CSV, MTGO/.dek text. Import preview resolves cards, flags unrecognized names for fixing, and offers **apply-tags-to-all-imported** (supports the "import an agent-built themed package, pre-tagged" workflow).
- **Export:** plain text, CubeCobra-compatible CSV (round-trips tags), deck exports in Cockatrice/MTGO/Arena formats.

### Playtest draft + deckbuild

- **Setup:** players (default 8), packs per player (default 3), cards per pack (default 15), picks per round (default 1, configurable for 2-pick formats), optional seed for reproducibility. Validates cube size against config.
- **Draft:** user in seat 1, bots elsewhere. Pack display reuses the card-grid component; picks accumulate in a side panel grouped by color/mv. Bots use a pluggable rating heuristic (color commitment + curve + card-quality signals).
- **Pick history:** every pick by every seat is recorded; drafts are reviewable pack-by-pack afterward.
- **Deckbuild:** two-pane builder (pool/deck), drag or click to move, basic-land stepper, live curve/color stats. Decks saved and exportable.

### Analysis & statistics

Computed client-side from pure functions in `shared/`:

- Mana curve histogram (overall + per color), color balance, type breakdown, creature ratio per color.
- **Archetype coverage:** per-tag counts, color-pair support matrix, starved-archetype flags.
- Composition checks: duplicates, singleton violations, untagged cards, mana-fixing count vs. guidelines.
- Any stat viewable at any changelog version ("how has my curve shifted since v1?").
- **Draft-informed stats (later phase):** aggregate saved drafts — first-pick rates, average pick position, wheel rates.

### AI agent

Collapsible chat sidebar available anywhere, backed by Claude (user's API key) with tool use:

- **Tools:** read cube (cards/tags/stats), search Scryfall, card lookup, `propose_package(theme, cards[])`, propose add/cut, add tags.
- **Grounded context:** conversations are seeded with a cube summary (size, color balance, curve, tags).
- **Card references:** card names render as hoverable image-preview chips; right-click any card → "discuss with agent" pre-loads the chat with it.
- **Proposals, never mutations:** suggestions render as accept/reject cards or reviewable packages. Accepted package cards are inserted (cube or maybeboard) already tagged with the theme; the changelog records the agent-assisted change. The agent never writes to the cube directly.

### History & changelog UI

Timeline view of the event log, named versions, side-by-side diff of any two versions (added/cut lists), one-click revert implemented as new changelog events (history never rewritten).

### Proxy printing

Select cards (by filter, tag, or "added since version X") → print-ready PDF, 9 cards/page at 63×88mm, generated server-side with `pdf-lib`.

## Remote draft (future extension — designed for, not built)

The draft engine's purity is the enabling decision. The extension adds: WebSocket transport, lobby with shareable join link, name-based seats (no accounts), server-authoritative picks with timers, bots backfilling empty/disconnected seats. Deployment/exposure concerns belong to the extension, not the core app.

## Error handling

- Scryfall failures degrade gracefully: cached data keeps working; unresolvable imports queue for retry.
- Agent errors never block the app — chat is an overlay, not a dependency.
- All cube mutations are transactional in SQLite.

## Testing

Vitest throughout. Heavy unit coverage on `shared/` (draft engine, analytics, import/export parsers). API-level tests for server routes. Light component tests for critical UI flows. Draft engine purity enables property-style tests (e.g., no card ever appears in two pools).

## Phasing

1. Foundation — monorepo scaffold, Scryfall integration, cube CRUD, quick-add, table view
2. Views & organization — grid/stacked views, sort/group/filter, tags
3. Import/export + changelog
4. Draft + deckbuild
5. Analysis
6. AI agent (chat, tools, packages)
7. Proxy printing, draft-informed stats
8. (Extension) Remote draft
