# UI Overhaul: "Dark Command Center" — Design

**Date:** 2026-07-09
**Status:** Approved by David

## Goal

Replace the bare-bones default-Tailwind look with a modern dark UI. Card art becomes the
visual centerpiece; chrome recedes. No new dependencies, no feature or layout-logic changes.

## Direction

Dark slate "command center" in the vein of Linear/Vercel (and how Moxfield/Archidekt present
cards): layered dark surfaces, one restrained gold accent, crisp typography, subtle motion.

## 1. Design tokens

Defined in `client/src/index.css` via Tailwind v4 `@theme` as semantic tokens so pages never
hardcode raw palette values.

- **Surfaces:** blue-tinted near-black base (≈ slate-950), panels one lightness step up
  (≈ slate-900), raised/interactive elements ≈ slate-800. Hairline borders ≈ slate-800/700.
  Depth comes from lightness steps, not heavy shadows. No pure black.
- **Text:** ≈ slate-100 primary, ≈ slate-400 muted.
- **Accent:** gold/amber (≈ amber-400) for primary actions, active states, and focus rings —
  a nod to MTG gold frames. All other chrome stays neutral so card art carries the color.
- **Shape & motion:** `rounded-lg` default radius; 150ms transitions on hover/focus;
  `focus-visible` amber rings on all interactive elements.
- **Type:** system font stack. Headings: heavier weight, tighter tracking.
- Root font size stays at the 17px set previously.

## 2. App shell

New shell component wrapping all routes:

- Sticky top bar: "Cube Planner" wordmark left, "All cubes" link right.
- Cube-scoped pages get the cube name plus a tab bar — Cards · Analysis · Draft · Import ·
  History · Print — with an amber active-tab underline. This replaces the current row of
  underlined blue links repeated per page.

## 3. UI primitives — `client/src/components/ui/`

Five small shared components; all pages consume them so styling stays consistent:

| Component | Notes |
|---|---|
| `Button` | variants: primary (amber), secondary (outlined), ghost, danger |
| `Input` | dark field, amber focus ring |
| `Select` | dark styled native select |
| `Panel` | surface container (border + bg + radius + padding) |
| `SegmentedControl` | toggle group; used for the view switcher |

## 4. Page passes

Every page restyled using tokens + primitives:

- **Cube list:** grid of clickable `Panel` cards (cube name + created date) replacing the
  underlined `<ul>`; create-cube form uses `Input` + `Button`.
- **Cube page:** toolbar with `SegmentedControl` view switcher, styled `Select`s for
  sort/group, dark filter input; exports and nav actions as quiet buttons (tab bar handles
  section nav).
- **Card displays:** grid/columns images get hover lift — slight scale, amber ring, shadow.
  `CardTable` becomes a dark data table with row hover and group header rows (not sticky —
  they would fight the sticky app header).
- **Draft page:** pack grid visually primary; pool panel becomes a side `Panel`; picks use
  the same hover treatment.
- **Card detail sidebar:** dark panel; tags as dark chips; board toggle + actions use
  primitives.
- **Chat sidebar:** dark panel; styled chat bubbles; proposal/timeline elements restyled to
  match.
- **Print page:** dark like the rest — it is a checklist UI that downloads a server-generated
  PDF; nothing on the page itself prints.

## 5. Verification

- Existing component tests select by role/text; run client tests + build after each phase.
- Final browser walkthrough of all nine pages plus chat sidebar.

## Non-goals

- No new dependencies (no shadcn/Radix/fonts).
- No layout or feature changes beyond those listed.
- No light mode / theme toggle.
