# Japan Flight LIVE BOARD Phase 6 Implementation Plan

Spec: user Phase 6 prompt (2027-01-01); Phase 5 docs under docs/superpowers/specs/ and plans/.

## Global Constraints
- No git commit/reset/clean/checkout/stash/push. Preserve unrelated dirty/untracked files.
- Only modify/add Japan Flight LIVE BOARD files: `workers/flight-board-proxy/**`, `src/flightBoard/**`, `docs/flight-board-proxy.md`, `.env.example`, `.github/workflows/deploy.yml` (env wiring only), docs/superpowers specs/plans.
- No new dependencies. No API keys in source/client/logs/docs. No paid plan/card changes.
- 航空機マップ/位置表示/地図ライブラリは追加しない。
- Auto refresh default OFF (10-min option stays opt-in).
- Tests/build must pass: worker tests, src/flightBoard tests, src/App.test.tsx, tsc, npm run build.

## Task 8: Server rolling 32-day quota + short cache + upstream timeout (workers/flight-board-proxy)
- Rewrite `quotaCore.js` state to rolling window: `{ version: 2, requests: number[] }` (epoch ms, sorted ascending).
  - `ROLLING_WINDOW_MS = 32 * 24 * 60 * 60 * 1000`, `HARD_REQUEST_LIMIT = 80` (keep `HARD_MONTHLY_LIMIT` alias export for compatibility).
  - `normalizeState(stored, now, limit)`: undefined/null -> empty; valid v2 -> filter finite numeric timestamps within window (keep sorted); legacy `{period, used}` with finite used>=0 -> conservatively synthesize `used` timestamps at `now` (so history is never reset; blocks for 32 days); anything corrupt (non-object, bad array, NaN, negative, future-valid? timestamps > now+small skew treat as corrupt) -> `{ version: 2, corrupted: true, requests: [] }` fail-closed (remaining 0, allowed false, resetAt null). Document how to recover manually (delete DO storage key) — never auto-reset.
  - `applyConsume(state, now, limit=80)`: normalize; if corrupted -> denied; count requests within last 32 days (`now - ts < WINDOW_MS`); if count >= limit -> denied (no append); else append now and allowed.
  - `quotaFromState`: `{ limit, used, remaining, resetAt, period: null, corrupted }` where resetAt = oldest in-window timestamp + WINDOW_MS ISO (null when used=0/corrupt); used = window count.
  - Guarantee: rolling 32-day window max 80 => any contiguous 31-day span has <=80.
- `index.js`:
  - Use rolling quota via DO transaction.
  - Add DO in-memory short cache: successful `/flights` responses cached per direction for `SHORT_CACHE_TTL_MS = 60_000`; `/flights` checks cache first via DO (or DO gate) and on hit returns `{ data, quota, cached: true }` WITHOUT consuming quota or calling upstream; after successful upstream call store raw data in DO memory cache. Cache is per DO instance memory (best effort; no persistence). Tests with fake DO/timer.
  - Upstream fetch uses timeout (`AbortSignal.timeout(8000)` or AbortController 8s) so hung request fails 502; failure still consumed (conservative), no retries.
  - Keep key checks before consume; 429 JSON; CORS; HND-only; /quota non-consuming.
  - Optionally fail-closed CORS if ALLOWED_ORIGIN missing? Keep wrangler var set; leave wildcard fallback but docs warn; not critical.
- Update worker tests with all required cases: 79th/80th/81st, concurrency, date crossing, month crossing, 32-day expiry, corrupt DO state fail-closed, legacy state preserved (not reset), upstream error consumes, multiple clients, cache hit no consume/upstream, cache expiry, timeout/abort -> 502 no retry, validation no consume, /quota no consume.
- Update docs/flight-board-proxy.md rolling quota contract, resetAt semantics, cache, timeout, deploy instructions, no reset of corrupt state. Update .env.example wording (rolling 32-day 80 cap; remove Vercel env claim). Run worker tests.
Report: `.superpowers/sdd/flight-board-phase6/reports/task-8-report.md`.

## Task 9: Client logic — rolling quota display, per-direction manual refresh, non-exhaustive notice
- `src/flightBoard/types/flight.ts`: ServerQuota stays `{limit, used, remaining, resetAt, period}` (period may be null); add optional `corrupted?: boolean`; optional `cached?: boolean` on provider maybe not needed.
- `rateLimit.ts`: keep `MONTHLY_LIMIT = 80` as 32-day cap alias; update comments; `nextResetAt` fallback still next UTC month? Better fallback label: server resetAt if available else "次回自動回復なし" or compute 32d? Client local counter has no timestamps, so fallback reset date can be null/不明. UI if no resetAt: `—` or compute from local month? Requirement reset date display; server-backed provides resetAt when used>0. Local fallback can display `次回回復: —`. Update tests.
- `aviationstackProvider.ts`: support `corrupted` field in quota parse; 429 error includes message; maybe preserve quota from error? Keep.
- `useFlightBoard.ts`: add per-direction refresh: `refresh(direction?: FlightDirection)`. No-arg remains both directions for compatibility/tests/auto-refresh. When direction given: gate requires remaining >= 1 (use server remaining when active, else local), fetch only that direction, recordFetch once, update only that direction snapshot/status (partial status rules: other direction preserved; evaluateStatus handles). Add `isRefreshingDirection` maybe not needed; `isRefreshing` works. Cooldown 60s remains global. Update local quota tracking. Keep single in-flight guard. Add tests for direction-only refresh (1 provider call, 1 recordFetch, cache update only that direction, server quota decrement display, block when remaining<1).
- `FlightBoardScreen.tsx`: refresh button calls `board.refresh(direction)`; header receives direction label e.g. `出発を更新` / `到着を更新` or label prop; blocked message uses 1 request when per-direction. Add notice "リアルタイム取得便（Aviationstackの取得範囲のみ・全便を網羅しません）" visible in LIVE; in DEMO notice remains. Reset date display from serverQuota.resetAt or fallback; `次回回復`/`リセット`. Update tests.
- Run vitest src/flightBoard + tsc.
Report: task-9-report.md.

## Task 10: UI completion (FIDS design + columns/codeshare)
- Add `codeshareText: string | null` to FlightRecord (required field; update all constructors/demo/cache validation/normalize/proxy adapter/tests).
  - normalize: from raw `flight.codeshared` object documented fields (`airline_name`, `flight_iata`, `flight_number`) -> e.g. `"ANA NH123"` / `flight_iata` trimmed; null when absent. Never fabricate. Adopt normalized proxy item `codeshareText` string|null. Demo provider sets codeshareText null or clearly DEMO text for a couple entries (e.g. `'DEMOコードシェア DM900'`), tests.
- Table columns:
  - Departures: TIME (予定/変更後), DESTINATION, AIRLINE, FLIGHT, CODESHARE (コードシェア便), TERMINAL, GATE, INFORMATION.
  - Arrivals: 定刻 (scheduled), 推定時刻 (estimated), ORIGIN, AIRLINE, FLIGHT, CODESHARE, TERMINAL, GATE (preserve earlier spec), 備考 (remarks), 到着状況 (status). Use separate scheduled & estimated columns; missing -> `—`.
- Design CSS: 濃紺・黒基調, 青系の行背景 (alternating navy/blue), white text, yellow emphasis for gate/changes, big time (larger font), green/red status, airline code badge (text-only; no logo images due to rights), Japanese+English headers/labels, mobile compact readable horizontal scroll, preserve row highlight animation and `prefers-reduced-motion`. Do not break existing class test hooks (`fb-row`, `fb-gate-highlight`, `fb-status-*`, `flight-row-updated`); update CSS only as needed.
- Update FlightDetailModal to show codeshare (コードシェア便) and keep all fields.
- Update tests: table columns/headers, codeshare rendering `—`, arrival scheduled/estimated separate, modal codeshare, demo/cache/normalize/aviationstack tests.
- Run vitest src/flightBoard, tsc, build, App tests.
Report: task-10-report.md.

## Task 11: GitHub Actions env wiring + Cloudflare deploy + final verification
- Update `.github/workflows/deploy.yml` build step env:
  `VITE_FLIGHT_PROXY_URL: ${{ vars.VITE_FLIGHT_PROXY_URL }}` and `VITE_FLIGHT_AUTO_REFRESH: '0'` (no secrets in frontend; repo variable is public URL; document manual repo variable setup).
- Deploy worker from `workers/flight-board-proxy` using `npx wrangler deploy` (already logged in, free SQLite DO config). Do NOT set API key (none available; do not fabricate). Record worker URL.
- Verify deployed `/quota` returns JSON with limit 80/used 0/remaining 80/resetAt, CORS header for origin `https://kiikokira.github.io`, invalid direction/iata returns 400 without upstream, OPTIONS 204. Do not call `/flights` upstream without key (it should return 500 server not configured; safe, no upstream call). Do NOT consume real quota (no key anyway).
- Check Cloudflare deployment uses free plan SQLite DO (wrangler output/migrations). If deploy requires paid plan, stop and report; never change plan.
- Do NOT set VITE_FLIGHT_PROXY_URL in repository build env or .env.local yet if live key absent? For final testing maybe test build with env var temporarily in shell to verify bundle contains URL and no key; do not leave .env.local. Report that GitHub repo variable + API key secret are human actions.
- Run full verification: worker tests, src/flightBoard tests, `npx tsc --noEmit`, `npm run build`, `npx vitest run` (full suite; report failures if pre-existing; verify not caused by our changes), check dist for key leakage. Check git status. Write final report in .superpowers/sdd/flight-board-phase6/reports/task-11-report.md.
