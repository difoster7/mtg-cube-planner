# Agent Instructions + Oracle Filter (2026-07-11)

Two small features approved 2026-07-11.

## 1. Per-cube agent instructions (CLAUDE.md analog)

**Problem:** The agent only sees the cube notes when it chooses to call
`get_notes`. There is no way to give the agent standing, always-loaded
guidance ("evaluate for 2HG", "prefer budget cards").

### Data

- New column on `cubes`: `agent_instructions` text, not-null, default `''`
  (same pattern as `notes`). Added via a drizzle-kit migration (0006).
- `Cube` interface (`shared/src/card.ts`) gains `agentInstructions: string`.

### API

- `PATCH /api/cubes/:id` generalizes from notes-only to a partial update:
  body may contain `notes` and/or `agentInstructions`.
  - 400 if neither field is present, or if a provided field is not a string.
  - Existing notes-only callers are unaffected.
- Client `api.ts`: add
  `updateCube(id: number, patch: { notes?: string; agentInstructions?: string })`;
  the existing `updateCubeNotes(id, notes)` becomes a one-line delegate to it.

### Prompt injection

In `buildSystemPrompt` (`server/src/agent/agent.ts`): when
`cube.agentInstructions` is non-blank after trimming, append as the final
prompt line:

```
Cube owner instructions — follow these:
<agentInstructions>
```

Blank/whitespace instructions leave the prompt exactly as today. The
injection happens every turn, so the instructions are always in context.

### UI (Notes page)

Below the existing notes section on `NotesPage`, a second, smaller section:

- Heading "Agent instructions" with explainer text: "Always included in the
  cube agent's context — like a CLAUDE.md for this cube."
- Same interaction pattern as notes: read view (or dashed empty-state with a
  "Write instructions" button) → Edit → textarea (~10 rows, monospace) →
  Save/Cancel. Save calls `updateCube(cubeId, { agentInstructions })` and
  updates the `['cube', cubeId]` query cache.
- Read view renders the instructions as plain pre-wrapped text (not
  markdown) — it is prompt text, not a document.
- Human-edited only: `propose_notes` and all other agent tools do NOT touch
  this field.

## 2. Oracle text filter (`o:myriad`)

**Problem:** The Cards-page filter can't search rules text.

### Design

`shared/src/filter.ts` is clause-based; add one clause:

- `FilterClause` union gains `{ kind: 'oracle'; value: string }`.
- `parseFilter` maps keys `o` and `oracle` to it (the existing tokenizer
  already handles quoted values, so `o:"draw a card"` works).
- `matchesFilter` matches case-insensitive substring against
  `card.oracleText`.
- `FilterBar` placeholder hint gains an `o:myriad` example.

No other changes: every `matchesFilter` consumer (Cards page, Print page)
picks it up automatically.

## Testing

TDD for each behavior:

- **shared:** `filter.test.ts` — `o:myriad` parses to an oracle clause;
  matches a card whose oracle text contains "Myriad" (case-insensitive);
  non-matching card excluded; quoted multi-word value works.
- **server:** `cubes.test.ts` — PATCH with `agentInstructions` persists and
  returns the updated row; PATCH with neither field 400s; notes-only PATCH
  still works. `agent.test.ts` — system prompt contains the instructions
  when set; unchanged when blank.
- **client:** new/extended Notes page test — the agent-instructions section
  saves via PATCH with the right body. (No markdown rendering to test — the
  read view is plain text.)

Migration is verified by the server test suite running on `:memory:` with
migrations applied.
