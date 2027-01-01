# Japan Flight LIVE BOARD Phase 6.1 Plan — 502 diagnosis & classification

## Global Constraints
- No git commit/push/reset/clean/checkout/stash. Do not call real Aviationstack API (quota fixed at 77/80).
- Preserve existing unrelated dirty files. No new deps. No map/position features. No secret values in code/logs/messages/tests.
- Worker tests and client tests must pass; update docs.

## Task 12: Worker upstream error classification, safe diagnostics, remove redundant limit
- `workers/flight-board-proxy/src/index.js`:
  - Export `classifyAviationstackError(httpStatus, apiErrorCode)` (pure) mapping:
    - missing/invalid `access_key` (`invalid_access_key`, `missing_access_key`), no code+401 -> INVALID_API_KEY
    - `inactive_user` -> INACTIVE_ACCOUNT
    - `function_access_restricted`, `https_access_restricted`, 403 no code -> PLAN_RESTRICTED
    - `usage_limit_reached`, `rate_limit_reached`, 429 -> API_RATE_LIMIT
    - `internal_error`, HTTP >=500 -> UPSTREAM_SERVER_ERROR
    - otherwise UNKNOWN_ERROR
  - Upstream request: omit `limit=100` (default page size 100; avoids unnecessary free-plan parameter restriction risk). Keep `dep_iata`/`arr_iata`=HND and `access_key`.
  - Read body safely with timeout covering body; track `timedOut` flag. Distinguish:
    - abort/timeout -> UPSTREAM_TIMEOUT
    - fetch network throw -> UPSTREAM_NETWORK_ERROR
    - invalid JSON -> INVALID_RESPONSE
    - HTTP 200 with `error` object -> classify using its `error.code`
    - HTTP non-2xx -> parse optional error JSON, classify using code+status (never log/return full body)
    - data not array -> INVALID_RESPONSE
    - data empty array -> normal 200 `{data:[], quota}` (not an error)
    - missing env key -> 500 `{ error:'MISSING_API_KEY', message, quota? }` before consume (keep quota untouched)
  - Error JSON response: `{ error: '<CLASS>', message: '<safe Japanese message>', quota, upstreamStatus?, upstreamCode? }` status 502 for upstream failures (not 401/403/429 to avoid confusing with proxy auth/local quota); keep 429 `monthly_quota_exceeded` for local rolling quota and 500/503 config errors.
  - Safe diagnostic logs via console.warn(JSON.stringify({event:'aviationstack_upstream', direction, durationMs, upstreamStatus, contentType, timeout, jsonParsed, upstreamCode, classification, hasData})) — only allowed fields, sanitize upstreamCode to [/^[a-z0-9_]{1,64}$/i], NEVER log API key, access_key, URL/query, headers, Authorization, full body, or raw upstream message containing secret. Tests spy console.
  - Japanese messages per classification (safe; no secret):
    INVALID_API_KEY: APIキーが無効です。
    MISSING_API_KEY: APIキーが設定されていません。
    INACTIVE_ACCOUNT: APIアカウントが無効です。アカウントを確認してください。
    PLAN_RESTRICTED: 現在の契約プランではこの情報を取得できません。
    API_RATE_LIMIT: API提供元の利用制限に達しました。
    UPSTREAM_TIMEOUT: API提供元への通信がタイムアウトしました。
    UPSTREAM_NETWORK_ERROR: API提供元への通信に失敗しました。
    UPSTREAM_SERVER_ERROR: API提供元が一時的に応答していません。
    INVALID_RESPONSE: API提供元から不正な応答を受信しました。
    UNKNOWN_ERROR: API提供元で不明なエラーが発生しました。
- Tests `worker.test.ts`: mock fetch for 200 with data, 200 empty data, 401 invalid_access_key, 401 inactive_user, 403 function_access_restricted, 429 usage_limit_reached, 500, 200 with error object, timeout, network error, invalid JSON, missing key, logs contain no key/URL/body/access_key, upstream URL has no limit param, quota consumption still 1 on failures & 0 on missing config, existing quota tests updated/passing.
- Update docs/flight-board-proxy.md error handling/diagnostics/limit removal.
Run `npx vitest run workers/flight-board-proxy`. Report to `.superpowers/sdd/flight-board-phase6-1/reports/task-12-report.md`.

## Task 13: Client friendly error mapping & parsing
- `src/flightBoard/providers/aviationstackProvider.ts`: parse non-OK JSON body for `{error, message, quota, upstreamStatus, upstreamCode}`; attach error code/status; for known classification codes produce friendly Japanese message from safe map (prefer server message if safe/non-empty? Better use client map by code, fallback server message, never include key). Preserve 429 `monthly_quota_exceeded` handling/quota/adopt.
- Ensure FlightBoardScreen shows friendly message (existing board.error banner) without exposing secrets.
- Tests in `aviationstackProvider.test.ts` / `FlightBoardScreen.test.tsx`: 502 responses with each classification show expected Japanese message; fallback generic when body missing; 429 local quota unchanged; no API key/URL in error text.
Run `npx vitest run src/flightBoard`, `npx tsc --noEmit`, `npm run build`. Report to `.superpowers/sdd/flight-board-phase6-1/reports/task-13-report.md`.
