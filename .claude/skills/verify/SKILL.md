---
name: verify
description: Build, launch, and drive mtg-cube-planner to verify changes at the running app
---

# Verifying mtg-cube-planner changes

## Launch

```bash
npm run dev   # from repo root; concurrently starts server (:3000) + vite client (:5173)
```

Run it in the background; it prints little/nothing to the captured log. Poll readiness with:

```bash
curl -s -o /dev/null -w "%{http_code}" http://localhost:5173/   # 200 when up
curl -s http://localhost:5173/api/cubes                          # JSON list of cubes (dev DB has real data)
```

Vite proxies `/api` → `http://localhost:3000`.

## Drive

- UI: Chrome automation against `http://localhost:5173/cubes/<id>`. Clicking a card row opens the detail panel (left aside); scroll inside the aside to reach Tags/Notes.
- API probes: curl through the proxy (`:5173/api/...`) or direct (`:3000/api/...`) both work.

## Gotchas

- **Native `<datalist>` popups cannot be driven** by the extension (CDP keys/clicks don't reach browser-process UI), and while the popup is open `Page.captureScreenshot` times out ("renderer frozen"). Press Escape won't always recover screenshots, but `javascript_tool` keeps working — verify via DOM queries instead. To simulate a datalist pick, set the value via the native value setter and dispatch `new Event('input', { bubbles: true })` — recorded real-Chrome picks fire a plain Event with **no inputType** (typing fires InputEvents with `inputType: 'insertText'`).
- **The extension's network log misreports 204 No Content responses as 503.** The app actually receives 204 — confirm with a page-context `fetch(...)` via javascript_tool before treating it as a failure.
- Dev DB is the real user's data — clean up any cards/tags you add during verification.
