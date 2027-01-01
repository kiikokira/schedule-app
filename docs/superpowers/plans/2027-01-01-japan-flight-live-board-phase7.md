# Japan Flight LIVE BOARD Phase 7 Plan — Monthly (JST) 80-request reset

## Global Constraints
- No git commit/push/reset/clean/checkout/stash/add. Preserve unrelated dirty/untracked files.
- NEVER call real Aviationstack `/flights` (quota state must remain; only `/quota` GET allowed, no consume).
- Do not delete/initialize/reset Durable Object storage; state key stays `quotaState`.
- No new dependencies. No map/position features. Keep existing error classification/logging/cache/timeout.
- Existing state on deployed DO: rolling v2 with 7 timestamps all in Jan 2027 JST -> must migrate to used 7 (do not reset to 0/80).

## Task 14: Worker monthly JST quota + v2/legacy migration + tests/docs
- Rewrite `workers/flight-board-proxy/src/quotaCore.js`:
  - Constants: `HARD_REQUEST_LIMIT = 80`, alias `HARD_MONTHLY_LIMIT`, `JST_OFFSET_MS = 9*60*60*1000`, remove `ROLLING_WINDOW_MS` and all rolling semantics.
  - `jstPeriodKey(now)` -> `'YYYY-MM'` in Asia/Tokyo (shift UTC ms +9h then UTC getters). Export as `periodKey`/`jstPeriodKey` as needed.
  - `nextJstResetAt(now)` / `resetAt(now)` -> ISO timestamp of next JST month start 00:00 JST (UTC ms = Date.UTC(nextYear, nextMonthIndex, 1) - JST_OFFSET_MS). Verify Jan resetAt = `2027-01-31T15:00:00.000Z` (2027-02-01 00:00 JST).
  - State v3: `{ version: 3, month: 'YYYY-MM', used: number }` (or `corrupted:true` marker `{version:3, month, used:limit, corrupted:true}` persisted). Same key `quotaState`.
  - `normalizeState(state, now, limit=80)`:
    - undefined/null -> `{version:3, month: currentJstMonth, used:0}`
    - any `corrupted:true` -> corrupt state for current month (never heals automatically)
    - v3 valid same month: used must be finite number >=0; store `{version:3, month, used: Math.min(Math.floor(used), limit?)}` — preserve usage, never increase remaining; if month != currentJstMonth -> `{version:3, month: current, used:0}` (monthly reset). Reject non-object/invalid/NaN/negative as corrupt.
    - v2 `{version:2, requests:number[]}`: validate timestamps finite >=0 and not > now+5min (else corrupt); count timestamps whose JST month equals current JST month; store `{version:3, month: current, used: Math.min(count, limit)}` (timestamps from other months are not counted; existing history in current month preserved exactly).
    - legacy `{period, used}` (version undefined, valid YYYY-MM period, finite used>=0): conservative carry into current month `used = Math.min(Math.ceil(used), limit)` regardless of stored period (no reset/increase).
    - anything else -> corrupt.
  - `quotaFromState(state, now, limit=80)`: returns `{ limit, used, remaining: Math.max(0, limit-used), resetAt: ISO next JST month start, period: currentJstMonth, corrupted: false }`; corrupt -> `{limit, used: limit, remaining:0, resetAt:null, period:currentJstMonth, corrupted:true}`.
  - `applyConsume(state, now, limit=80)`: normalize; corrupt or used>=limit -> allowed false, state normalized unchanged; else state `{version:3, month:current, used:used+1}`, allowed true. New month automatically starts from 0 then +1.
  - `isQuotaExhausted` updated (corrupt true/exhausted, remaining<=0/used>=limit).
- `workers/flight-board-proxy/src/index.js`: keep DO key and endpoints; it uses these functions (normalize/consume/read persist). Ensure migration persists v3 via transaction on consume/read; no storage deletion. Existing cache/60s behavior and error classification/logging preserved.
- Update `workers/flight-board-proxy/src/quotaCore.test.ts` and `worker.test.ts` mocks/tests. Required coverage:
  1 new month used 0; 2 same month increments; 3 80th allowed; 4 81st denied 429 no upstream; 5 2027-01-31 23:59:59 JST still Jan; 6 2027-02-01 00:00:00 JST Feb; 7 Dec31→Jan1 year rollover; 8 leap year 2028-02-29/03-01; 9 UTC/JST different-date boundary (e.g. 2027-01-31T15:00:00Z = 2027-02-01 00:00 JST; 2027-01-31T14:59:59Z = Jan); 10 concurrent access 100 parallel -> exactly 80 allowed; 11 DO existing data migration: v2 timestamps only current JST month counted, prior month excluded, legacy `{period,used}` carried, corrupted persisted; 12 corrupt fail-closed persisted across months; 13 cache hit no consume; 14 upstream API error still consumes 1; plus resetAt/period output shape.
- Rewrite `docs/flight-board-proxy.md`: monthly reset on 1st 00:00 JST (not daily, not rolling), state v3 + migration rules, existing usage preserved, remove all "32-day rolling" wording, note Aviationstack FAQ/pricing do not document reset day so app reset may not match Aviationstack account quota reset; no paid plan changes; update quota math (80/month, 40 full refreshes, 10-min auto refresh cap math).
Run `npx vitest run workers/flight-board-proxy`. Report `.superpowers/sdd/flight-board-phase7/reports/task-14-report.md`.

## Task 15: Client JST monthly display, copy cleanup, tests
- `src/flightBoard/services/rateLimit.ts`: local month key uses JST (`Asia/Tokyo`) calendar; remove rolling comments; `nextResetAt` returns next JST month start ISO; keep MONTHLY_LIMIT 80 and default auto-refresh OFF; local counter is fallback only.
- `src/flightBoard/types/flight.ts`: update ServerQuota comments to JST monthly reset (`period` = `YYYY-MM`, `resetAt` = next JST month start ISO). No shape break.
- `src/flightBoard/components/FlightBoardHeader.tsx` (and Screen props if needed):
  - Display actual values from serverQuota when active / local fallback otherwise:
    - `月間利用回数: X/80回`
    - `残り: Y/80回`
    - `次回リセット: YYYY年M月D日 HH:mm` formatted from resetAt ISO in Asia/Tokyo (or computed next JST month start); `—` if unavailable
    - `リセット基準: 毎月1日・日本時間`
    - Caveat: `Aviationstack側の利用枠リセット日とは一致しない場合があります`
  - DEMO keeps `DEMO（通信なし）`; no fixed numbers; update every time state changes and month rollover via server quota refresh/clock fallback; no "32日間ローリング" wording anywhere.
  - Preserve existing test ids (`quota-display`, etc.) and add explicit test ids if helpful.
- Update `src/flightBoard/services/rateLimit.test.ts`, `FlightBoardScreen.test.tsx`, `useFlightBoard.test.ts` and any wording fixtures. Required tests: header used/remaining values from server quota; next reset 2027-02-01 00:00 JST from `resetAt: 2027-01-31T15:00:00.000Z`; reset basis + caveat shown; no rolling/32-day text; JST month boundary local fallback; month rollover display updates.
- Update `docs`/comments anywhere still saying 32-day rolling in src/flightBoard (search).
Run `npx vitest run src/flightBoard`, `npx tsc --noEmit`, `npm run build`. Report `.superpowers/sdd/flight-board-phase7/reports/task-15-report.md`.
