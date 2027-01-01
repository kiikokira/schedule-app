# Japan Flight LIVE BOARD Phase 5 Implementation Plan

Spec: `docs/superpowers/specs/2027-01-01-japan-flight-live-board-phase5-design.md`
Prior plan/spec: `docs/superpowers/plans/2027-01-01-japan-flight-live-board.md`

## Global Constraints
- Do NOT run git commit/reset/clean/checkout/stash/push. Keep all changes uncommitted.
- Preserve existing app files; only touch `src/flightBoard/` files needed for Phase 5, new `workers/flight-board-proxy/`, `docs/flight-board-proxy.md`, `.env.example` (comments only if needed). Do NOT change `vite.config.ts`, `src/App.tsx`, or existing app screens.
- No new dependencies. No API keys anywhere. No new external service accounts.
- Never fabricate data; `—` for missing; DEMO/LIVE/STALE/ERROR semantics preserved.
- Default auto-refresh stays OFF; 10-minute interval option preserved.
- Server hard limit = 80/month based on Aviationstack free plan 100/month; client is NOT the authority when server quota is available.

## Task 6: Server-side quota proxy (`workers/flight-board-proxy/`)
Create:
- `workers/flight-board-proxy/wrangler.toml` (Worker + Durable Object binding `QUOTA`, class `QuotaCounter`, migration v1, ALLOWED_ORIGIN var).
- `workers/flight-board-proxy/src/quotaCore.js`: pure functions for UTC period key (`YYYY-MM`), resetAt (next month start ISO),
  state `{ period, used }`, `HARD_MONTHLY_LIMIT=80`, `applyConsume(state, now, limit=80)` -> `{ allowed, state, quota }`,
  `quotaFromState(state, now, limit=80)` -> `{ limit, used, remaining, resetAt, period }`, `isQuotaExhausted`.
  Handle invalid/corrupt state conservatively (fail closed? or reset only on period change; define).
- `workers/flight-board-proxy/src/index.js`: default export Worker `fetch(request, env)` plus exported `QuotaCounter` Durable Object class.
  - OPTIONS CORS; GET only; path ending `/flights` or `/quota`; validate direction in departure|arrival; iata must be HND; else 400/404/405.
  - `/quota`: no upstream call; read DO state only; return quota JSON (`quota` object directly or `{quota}` consistent; document).
  - `/flights`: get DO stub via `env.QUOTA.idFromName('global')`; call DO to atomically consume 1 request BEFORE upstream fetch.
    If denied (>=80 used): return 429 JSON `{ error:'monthly_quota_exceeded', quota }` and DO NOT call upstream.
    If allowed: no retries; single `fetch` to `https://api.aviationstack.com/v1/flights` with `access_key` from env,
    `dep_iata` or `arr_iata` = HND, `limit=100`, Accept json. No auto-pagination.
    200 -> `{ data: payload.data, quota }`; upstream non-2xx/invalid -> 502 JSON with error and current quota (fetch failure still counts, conservative).
    Missing `AVIATIONSTACK_API_KEY` -> 500 without consuming upstream (should it consume? Decide: check config before consume; document).
    CORS headers + no-store.
  - `QuotaCounter` DO: storage transaction/increment so concurrent requests cannot exceed 80; returns `{ allowed, quota }`.
    Implement with `state.storage.transaction` (or blockConcurrencyWhile) and test with an in-memory storage fake.
- Tests `workers/flight-board-proxy/src/quotaCore.test.ts` and `workers/flight-board-proxy/src/worker.test.ts` (vitest; mock DO state; verify:
  80 hard cap, 81st returns 429 with no upstream fetch call, month reset resets count, resetAt is next month UTC, each /flights counts 1,
  departure and arrival each count separately, /quota does not consume or call upstream, concurrency via Promise.all with our fake DO transaction
  sequentializes / never exceeds 80, no retry on upstream failure, validation errors don't consume).
  Note: tests run under vitest jsdom by default; use plain JS globals available or mock Request/Response if needed. Ensure `npx vitest run workers/flight-board-proxy` passes.
- Rewrite `docs/flight-board-proxy.md` to document the actual worker implementation, response contract with `quota`,
  `/quota` endpoint, where the 80 hard limit lives, deployment steps (secret/ALLOWED_ORIGIN), reset schedule (UTC month, displayed JST by client),
  free plan facts from Phase 5 spec, data coverage/limitations, no scraping. `.env.example` comments may mention proxy enforces 80/month (no secrets).
Write report to `.superpowers/sdd/flight-board-phase5/reports/task-6-report.md`.

## Task 7: Client integration, server quota display, source update time, tests
Build on Task 6 contract.
- `src/flightBoard/types/flight.ts`: add `ServerQuota { limit:number; used:number; remaining:number; resetAt:string|null; period:string|null }` and optional
  `getQuota?(signal?: AbortSignal): Promise<ServerQuota | null>` on `FlightDataProvider`.
- `src/flightBoard/services/rateLimit.ts`: set `MONTHLY_LIMIT = 80` (match hard limit), export `nextResetAt(now)` (UTC next month start ISO)
  and/or format helper; keep storage key/behavior; update tests accordingly.
- `src/flightBoard/providers/aviationstackProvider.ts`:
  - add `buildQuotaUrl(baseUrl)` (if base ends `/flights` replace with `/quota`, else append `/quota`, preserve query? simple clean).
  - `createAviationstackProvider` adds `getQuota(signal)` calling GET quota URL; non-OK/404/invalid -> null (no throw); parse quota object
    (support direct `{limit,used,remaining,resetAt,period}` or `{quota:{...}}`), clamp/sanitize.
  - parse `quota` from `/flights` JSON if present: expose via a provider-level callback? Simpler: provider instance object includes a mutable
    `lastQuota` property or `consume`? Design cleanly: add optional `onQuota?: (q: ServerQuota) => void` to provider options, or add
    `lastQuota?: ServerQuota | null` on provider interface. Choose `lastQuota` property on the provider (optional on interface) set after each `/flights` response;
    hook reads `provider.lastQuota` after fetch and/or calls `getQuota`. Document.
  - Keep one fetch per call, no retries; handle 429 error message (include status). Add tests for quota URL, parsing, getQuota null-on-error, 429 error, lastQuota extraction.
- `src/flightBoard/providers/demoProvider.ts`: set `sourceUpdatedAt: null` (do not fabricate provider update time); update tests.
- `src/flightBoard/hooks/useFlightBoard.ts`:
  - state adds `serverQuota: ServerQuota | null` and `quotaResetAt: string | null` (derived). Call `getQuota` when provider live on mount and after refresh
    (non-counting). If `/flights` set provider.lastQuota use it. Prefer serverQuota.remaining for refresh gating when present? Keep local guard `MONTHLY_LIMIT=80` and
    server authoritative; if serverQuota && remaining<2 block before request. On 429 or error keep previous data/status stale/error. Update quotaRemaining to use server remaining when available (else local).
  - tests: live mount calls /quota without consuming; serverQuota overrides local display; quota exhausted blocks refresh without /flights call; 429 error retains cache; no retry (fetch count exact).
- `src/flightBoard/components/FlightBoardHeader.tsx` + `FlightBoardScreen.tsx`:
  - Header props add `sourceUpdatedAt`, `quotaResetAt` / `serverQuota`. Display `最終取得` and `データ提供元更新` separately (`—` when null), and
    `月間残り X/80回` (label server-backed when serverQuota present, e.g. `サーバー管理` note), `リセット: YYYY/MM/DD` (JST formatted from resetAt or computed next month).
  - Demo keeps `DEMO（通信なし）`; source update `—`.
  - Update screen tests for 80 limit, reset date, sourceUpdatedAt display, server quota display.
- Ensure `npx vitest run src/flightBoard` and `npx tsc --noEmit` pass; run `npm run build` and `npx vitest run src/App.test.tsx`.
Write report to `.superpowers/sdd/flight-board-phase5/reports/task-7-report.md`.
