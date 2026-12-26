---
name: ui-inspection
description: One-off visible browser inspection of this project's real local UI, including layout, spacing, interactions, and mobile viewports. Use when the user asks to inspect, test, or visually review a screen.
---

# UI inspection (BlitzDeutsch)

Use this workflow for ad-hoc user-requested UI reviews. Do not turn each request into a permanent test suite.

## Environment

- Playwright config: `frontend/playwright.config.ts`.
- It launches the real root `server.ts` (Express API + Vite) on `127.0.0.1:4173`.
- Its DB defaults to `/tmp/opencode/blitzdeutsch-e2e.db`; it must never use the user's development or production DB.
- Browser artifacts are outside the repository in `/tmp/opencode/blitzdeutsch-playwright`.
- `frontend/e2e/testSession.ts` creates a real local learner/admin session directly in the isolated DB. It does not change application authentication.
- A visible desktop is available when `$DISPLAY` is set. Use `npm run ui:show --workspace frontend -- <file>` for headed Chrome, so the user can watch. Use `ui:inspect` only when explicitly choosing headless.

## One-off procedure

1. Clarify only if the target screen or expected behavior is ambiguous. Otherwise inspect the requested route/feature.
2. Create one narrowly scoped temporary Playwright spec in `frontend/e2e/`, using a `.visual.ts` suffix so Playwright picks it up. Import `createTestSession` for authenticated screens.
3. Use the actual backend and DB. Do not intercept or mock API calls unless the requested UI case intrinsically requires simulating an external provider (Telegram, Gemini, Piper); say so when doing this.
4. Cover the requested interactions, record screenshots for desktop and relevant mobile widths (include 320px when checking responsive fit), inspect bounding boxes/overflow, and watch the visible browser using `ui:show`.
5. Run only the temporary spec. Read the resulting screenshots and report visual findings, actions attempted, and any failures.
6. Delete the temporary spec after inspection. Keep only the reusable harness/helper. Never add permanent scenario tests unless the user specifically asks.

## Safety and output

- Never connect this harness to a server DB or use its credentials.
- Never modify `.env` for this workflow.
- Do not clear the persistent test DB by default; it allows repeated testing and retains state across runs. Reset only the test-specific records needed by the requested check.
- Do not edit application code while a task is only a visual inspection. If a fix is requested, report findings first or make the narrowly requested fix, then rerun the same one-off inspection.
- Keep screenshots/traces in `/tmp/opencode`; don't commit them.
