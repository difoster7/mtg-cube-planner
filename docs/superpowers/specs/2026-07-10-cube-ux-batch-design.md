# Cube UX Batch — Chat Previews, Panels, Removal (2026-07-10)

Seven small fixes/features from user feedback, approved 2026-07-10. Builds on the
`feat/chat-markdown-card-refs` branch (requires `CardRef` and the `[[Card Name]]`
markdown rendering introduced there).

## 1. Chat hover previews render to the left of the name

**Problem:** `CardRef`'s image popup is `absolute bottom-full left-0` inside the
right-docked, scroll-clipped chat panel, so it renders off the right edge of the
screen.

**Design:** On mouse enter, `CardRef` captures the name span's
`getBoundingClientRect()` and renders the preview only while hovered as a
`position: fixed` element (`z-50`):

- Right edge sits 8px left of the span's left edge
  (`right: window.innerWidth - rect.left + 8`).
- Top starts at the span's top, clamped so the full image (~w-64, 63/88 aspect,
  ~360px tall) stays within the viewport.
- Fixed positioning escapes the chat panel's `overflow-y-auto` clipping.
- `onMouseLeave` clears the hover state (replaces the CSS `group-hover` show/hide).

## 2. Card previews in proposal boxes

Card names listed in proposal cards (add / cut / package / tag kinds) currently
render as plain text. Render each name through `CardRef` so they get the same
hover preview and accent styling as names in prose. The optional `— reason`
suffix stays plain text.

## 3. Editable package tag on pending package proposals

**Problem:** Accepting a package proposal always applies `proposal.theme` as a
tag. The user sometimes wants a different tag or none.

**Design (package proposals only; tag-kind proposals unchanged):**

- Pending package proposal cards show a text input prefilled with the agent's
  `theme`, labeled as the tag to apply.
- Accept passes `{ ...proposal, theme: <input value> }` to `onAccept`.
- `useProposalActions`: for packages, `tags: theme.trim() ? [theme.trim()] : []`
  — an empty field means the cards are added with no tag.
- Cards still land in the maybeboard (unchanged).
- The proposal title keeps showing the agent's original theme.
- The input disappears once the proposal is resolved.

## 4. Card detail panel docks on the left

**Problem:** `CardDetail` and `ChatSidebar` are both `fixed right-0 w-96 z-40`
and overlap; chat must be closed to read card details.

**Design:** `CardDetail` becomes `fixed left-0` with `border-r` (was `right-0`
/ `border-l`). `CubePage` pads content with `pl-96` (was `pr-96`) while a card
is selected. Chat stays right-docked; the two can never collide. `CardDetail`
is only rendered by `CubePage`, so no other page changes.

## 5. Remove-from-cube button in the card detail panel

**Problem:** Grid and Column views have no removal path (only `CardTable` has
`onRemove`).

**Design:** `CardDetail` gains an optional `onRemove?: () => void` prop and,
when provided, renders a "Remove from cube" button (danger styling, below the
main/maybe board toggle). `CubePage` passes `() => remove.mutate(selected.id)`;
the existing mutation already closes the panel and invalidates queries on
success. Works identically from all three views.

## 6. Chat autoscrolls to bottom on reopen

**Problem:** The scroll-to-bottom effect depends only on `[items, live]`, so
reopening the closed panel shows a stale scroll position.

**Design:** Add `open` to the effect's dependency array. When the panel mounts
open, `bottomRef` scrolls into view; when closed the ref is null and the
optional call is a no-op.

## 7. Multi-line chat input

**Problem:** The single-line `<input>` scrolls long messages horizontally.

**Design:** Replace with an auto-growing `<textarea>`:

- Starts at one row; grows with content to a max of ~5 rows (`max-h`), then
  scrolls internally. Height syncs to `scrollHeight` on change and resets after
  send. `resize: none`.
- **Enter** submits (preventDefault, ignored while a send is pending);
  **Shift+Enter** inserts a newline.
- User messages render with `whitespace-pre-wrap` so intentional newlines show.

## Testing

TDD for behavior changes:

- ChatSidebar: proposal card names render as `CardRef` spans with hover
  preview; package tag input edit → `onAccept` receives modified `theme`;
  cleared input → empty theme; Enter sends / Shift+Enter does not.
- useProposalActions (covered via ChatSidebar accept flow or directly): empty
  theme → `importCards` called with `tags: []`.
- CardDetail: remove button calls `onRemove`; absent when prop omitted.

CSS-only changes (items 1, 4, and autoscroll) are verified in the running app;
jsdom lacks real layout/scroll.
