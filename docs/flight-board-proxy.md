# Flight Board Proxy (LIVE mode) — Setup & Contract

The 羽田 LIVE BOARD (`src/flightBoard/`) supports two mutually exclusive modes:

- **DEMO** (default): `VITE_FLIGHT_PROXY_URL` is empty. Deterministic sample HND data
  (`source: 'demo'`), zero network requests. Never labeled LIVE.
- **LIVE**: `VITE_FLIGHT_PROXY_URL` is set to a **public** proxy URL. The worker also
  exposes a separate official Haneda Airport endpoint (`/haneda/flights`, described
  below) that returns normalized official-site flight records without Aviationstack
  quota. The legacy `/flights` path holds the Aviationstack API key server-side,
  enforces a hard limit of 80 requests per JST calendar month (resets on day 1 at
  00:00 Asia/Tokyo), and returns Aviationstack flight data plus the current
  server-side quota. Successful `/flights` responses are briefly cached in the
  Durable Object (60 s per direction) without consuming quota.

The browser never talks to Aviationstack directly (CORS + API key exposure), and the
API key never appears in the frontend bundle.

The concrete implementation lives in `workers/flight-board-proxy/` (Cloudflare Worker +
Durable Object). See "Deployment" below.

## Why a proxy is required

- Aviationstack requires `access_key` on every request; it must stay server-side.
- Aviationstack does not allow direct browser CORS calls.
- The proxy restricts upstream queries to HND only and rejects arbitrary input.
- The proxy is the **authority** for the monthly (JST calendar month) quota (the
  browser counter is only a per-device convenience guard).

`AVIATIONSTACK_API_KEY` is the **only** secret. It is configured on the Worker
(`wrangler secret put AVIATIONSTACK_API_KEY`), never in `VITE_*`, never in `wrangler.toml`
vars, and never in git.

## Request contract (browser → proxy)

```
GET <VITE_FLIGHT_PROXY_URL>/flights?direction=departure&iata=HND
GET <VITE_FLIGHT_PROXY_URL>/flights?direction=arrival&iata=HND
GET <VITE_FLIGHT_PROXY_URL>/haneda/flights?direction=departure
GET <VITE_FLIGHT_PROXY_URL>/haneda/flights?direction=arrival
GET <VITE_FLIGHT_PROXY_URL>/quota
```

- Path matching uses pathname suffixes: any path ending in `/quota`,
  `/haneda/flights`, or `/flights` is accepted, so
  `https://<worker>.<subdomain>.workers.dev` and `.../api` both work. `/haneda/flights`
  is matched before `/flights`.
  If `VITE_FLIGHT_PROXY_URL` already ends with `/flights`, the client appends the query
  directly for flights and maps the URL to `/quota` for quota reads.
- `/flights` query parameters:
  - `direction`: required, `departure` or `arrival` (case-insensitive).
  - `iata`: optional, defaults to `HND`; only `HND` is accepted (case-insensitive).
    A non-HND or explicitly empty `iata` is rejected.
- `/quota` takes no parameters and calls neither Aviationstack nor the consume path.
- `Accept: application/json`, `GET` only. `OPTIONS` returns a CORS preflight `204`.
- Non-2xx responses are treated as errors by the client (previous snapshot is kept and
  shown as STALE with an error banner).

HTTP status contract:

| Status | Meaning | Body |
| --- | --- | --- |
| `400` | Invalid/missing `direction`, or `iata` other than `HND` | `{ "error": "invalid direction" }` / `{ "error": "only HND is supported" }` |
| `404` | Path does not end in `/flights`, `/haneda/flights`, or `/quota` | `{ "error": "not found" }` |
| `405` | Method other than `GET`/`OPTIONS` | `{ "error": "method not allowed" }` |
| `429` | Monthly (JST calendar month) 80-request hard limit reached, or corrupt stored state (fail closed); upstream is **not** called | `{ "error": "monthly_quota_exceeded", "quota": { ... } }` |
| `500` | `AVIATIONSTACK_API_KEY` missing (checked **before** consuming); quota binding missing | `{ "error": "MISSING_API_KEY", "message": "APIキーが設定されていません。" }` / `{ "error": "server is not configured" }` |
| `502` | Upstream classified failure (non-2xx, 200 with `error`, network error, timeout (8 s), invalid JSON, unexpected shape) | `{ "error": "<CLASS>", "message": "<safe Japanese>", "quota": { ... }, "upstreamStatus"?: number, "upstreamCode"?: string }` |
| `503` | Durable Object quota service unavailable (fail closed; upstream not called) | `{ "error": "quota service unavailable" }` |

Validation errors, `404`/`405`, `OPTIONS`, missing-key `500`, `/quota`, and short-cache
hits **do not consume** quota.

Note: the 429 `error` string remains `monthly_quota_exceeded` for client compatibility.
The quota is a calendar-month limit in Asia/Tokyo (JST): requests reset on day 1 at
00:00 JST. It is neither daily nor a rolling window. Aviationstack's own FAQ/pricing does
not document the reset day of its account quota, so this app reset may differ from the
Aviationstack account reset (see "Aviationstack free plan facts").

## Official Haneda Airport endpoint (`GET /haneda/flights`)

`workers/flight-board-proxy/src/hanedaOfficial.js` adds a separate official-data path
that is independent of Aviationstack, the `AVIATIONSTACK_API_KEY`, the `QUOTA` Durable
Object, and the `/quota` counter. It never calls Aviationstack and never reads/modifies
quota state.

```
GET <VITE_FLIGHT_PROXY_URL>/haneda/flights?direction=departure
GET <VITE_FLIGHT_PROXY_URL>/haneda/flights?direction=arrival
```

- Path matching: any path ending in `/haneda/flights` (checked before `/flights`).
- `direction`: required, `departure` or `arrival` (case-insensitive). Missing or
  invalid values return `400 { "error": "invalid direction" }`.
- Non-`GET` methods return the shared `405 { "error": "method not allowed" }`;
  `OPTIONS` returns the shared CORS `204` preflight. Responses use the same
  `application/json; charset=utf-8`, `Cache-Control: no-store`, and CORS headers
  (`ALLOWED_ORIGIN` / `Vary: Origin`).
- Success `200` body: `{ "data": FlightRecord[], "sourceUpdatedAt": string|null }`,
  plus `"cached": true` when served from the 60 s per-direction flight cache. Cache
  misses omit `cached`. An empty `data` array is valid.
- Failure `502` body (always this safe shape, no upstream body/status echoed):
  ```json
  {
    "error": "UPSTREAM_SERVER_ERROR",
    "message": "羽田空港公式サイトのデータを取得できませんでした。暫くしてから再度お試しください。"
  }
  ```

### Upstream source and polite usage

- Data source: the public flight-search and static lookup JSON endpoints on the
  official Tokyo Haneda Airport website (`https://www.tokyo-haneda.com`):
  - `POST https://www.tokyo-haneda.com/app/api/v2/flight/search` (once for domestic
    `flightType: 1` and once for international `flightType: 2`; body
    `{ flightType, arrivalType, searchDt, airportCodes: [], airlineCodes: [],
    flightNumber: '', status: [] }`, where `arrivalType` is `1` for departure and `2`
    for arrival and `searchDt` is today's JST `YYYYMMDD`). Headers:
    `Content-Type: application/json`, `Accept: application/json`.
  - `GET /site_resource/flight/data/{dms,int}/city_list_search.json` and
    `GET /site_resource/flight/data/{dms,int}/company_list_search.json` for bilingual
    airport/airline name lookup.
- **Private-use / attribution note**: this is an unofficial, personal-use integration
  of publicly reachable official-site endpoints, not affiliated with or endorsed by
  Tokyo Haneda Airport / Japan Airport Terminal. Data remains attributed to the
  official site. The worker makes one pair of search POSTs per direction per 60 s
  cache window, caches static lookup lists for 24 h, and does no retries/pagination to
  keep request volume low. Review the official site's terms before any broader or
  public use; the client does not scrape or embed official pages.
- **Timeout**: all upstream calls in a batch share a 10 second `AbortController`
  timeout that also covers response body parsing. No automatic retries. Any failure
  (network, non-2xx, timeout, invalid JSON, unexpected shape, or lookup-list failure)
  returns the safe `502` above and is **not** cached.
- **Caches** (module-level, in-memory in the Worker isolate; lost on isolate restart):
  - Static city/company lookup maps: 24 hours (`HANEDA_STATIC_CACHE_TTL_MS`). Built
    from the four dms/int JSON lists; a static failure is not cached.
  - Flight results: 60 seconds per direction (`HANEDA_FLIGHT_CACHE_TTL_MS`). A cache
    hit returns the same `data`/`sourceUpdatedAt` with `cached: true` and makes **no**
    upstream call. Only successful responses are cached.
  - `resetHanedaOfficialCaches()` (alias `resetHanedaCaches()`) is exported for tests.
- **Safe diagnostics**: `console.warn(JSON.stringify({ event:
  'haneda_official_upstream', direction, status, durationMs, jsonOk, errorClass }))`.
  `status` is the upstream HTTP status or `null`; `errorClass` is one of `HTTP_ERROR`,
  `TIMEOUT`, `NETWORK_ERROR`, `INVALID_RESPONSE`, or `null` on success. Logs never
  include request/response bodies, URLs, headers, city/airline data, or keys. Cached
  hits do not log an upstream diagnostic.
- **Normalization (`officialFlightToRecord`)**:
  - Primary airline `airlines[0]`: `airlineName` from company list English text
    (fallback raw code), `airlineCode` from company `value02`/IATA (fallback
    flight-number prefix); `codeshareText` = other `airlines[].flightNumber` joined
    with `, ` (or `null`). `flightNumber` from the primary entry.
  - `origin`/`destination`: `HND` + airport code from the city list keyed by Japanese
    area text (prefers `airportCode`, falls back to `value`), matched English name by
    code. Unknown areas fall back to the raw `area_name` string; translated names stay
    `null`. Optional `originNameJa/En` and `destinationNameJa/En` are populated for
    the non-HND side; the HND side is `null` (client has known HND labels).
  - `flightType` → `domesticOrInternational` (`domestic` / `international` /
    `unknown`). `flightDate` = `date.key` normalized to `YYYY-MM-DD`.
  - `scheduledTime` = `date.key` + `on_time` converted from JST to true ISO UTC
    instant; `estimatedTime` = (`date.change_date` treating `"-"` as absent, else
    `date.key`) + `change_time` when present (also JST→ISO); `actualTime` is always
    `null`.
  - `terminal` = `terminal.terminal`; `gate` = first option whose `type` is `gate` or
    `gateDep`, or whose `title` contains `ゲート`/`搭乗口`, taking `items[0].name`
    (arrivals without a gate option are `null`).
  - Status from `status.category`/`status.text`: category `canceled` → `Cancelled`,
    `arrived` → `Arrived`, `departed` → `Departed` (departure) / `Active` (arrival),
    `delayed` → `Delayed`; text `搭乗中` → `Boarding`, `搭乗終了` / `最終搭乗案内` /
    `最終搭乗` → `FinalBoarding`, `目的地変更` → `Diverted`; otherwise `Scheduled`.
    Boarding is never inferred from the scheduled time.
  - `remarks` = `[status.reason, unrecognized status.text, via_area_name]` (present
    values only) joined with ` / ` or `null`.
  - `source: 'haneda-official'`; `sourceUpdatedAt` from the response `date.date`
    (`YYYY/MM/DD HH:mm:ss` JST → ISO, latest valid of the two responses) or `null`;
    `fetchedAt` is the request time ISO. Position/speed/altitude/aircraft fields are
    `null`.
  - `flightId` = `direction|dateKey|flightNumber|on_time|origin|destination`.
    Duplicate `flightId`s across the domestic+international results are removed
    keeping the first (domestic first).

## Response contract (proxy → browser)

### `GET /flights` — `200`

```json
{
  "data": [ /* raw Aviationstack flight objects */ ],
  "quota": {
    "limit": 80,
    "used": 1,
    "remaining": 79,
    "resetAt": "2027-01-31T15:00:00.000Z",
    "period": "2027-01",
    "corrupted": false
  }
}
```

- `data` is the upstream `payload.data` array, unmodified (raw Aviationstack flight
  objects, not normalized server-side).
- `quota` always describes the state **including** the current request (the request is
  consumed before the upstream call, so `used` already counts it).
- Upstream failure still returns `quota`; the consumed request is not refunded
  (conservative, and there are no automatic retries). Failures are not cached.
- An empty upstream `data` array is a normal successful `200` response
  (`{ "data": [], "quota": { ... } }`), not an error.
- **Short cache hit** (`200`, served from the DO in-memory cache within 60 s of a
  successful request for the same direction) returns
  `{ "data": ..., "quota": { ... }, "cached": true }`. A cache hit consumes **0**
  quota, makes **no** upstream request, and does not contact Aviationstack. The
  `quota` in the hit reflects the current stored state (not a snapshot from when the
  data was cached). Cache hits are only served after validation and configuration
  checks (missing key still returns `500`).

### `GET /quota` — `200`

Returns the quota object **directly** (no `{ quota }` wrapper), without consuming or
contacting upstream:

```json
{
  "limit": 80,
  "used": 0,
  "remaining": 80,
  "resetAt": "2027-01-31T15:00:00.000Z",
  "period": "2027-01",
  "corrupted": false
}
```

`quota` fields:

- `limit`: always `80` (`HARD_REQUEST_LIMIT`; `HARD_MONTHLY_LIMIT` is kept as a
  compatibility alias).
- `used`: number of requests consumed in the current JST calendar month (`0`–`80`).
- `remaining`: `max(0, limit - used)` (always `0` when corrupt).
- `resetAt`: ISO timestamp of the next JST month start (day 1 at 00:00 Asia/Tokyo;
  e.g. `2027-01-31T15:00:00.000Z` for February 2027). Reported for normal state
  regardless of `used`; `null` only when state is corrupt.
- `period`: current JST calendar month key (`YYYY-MM`, e.g. `2027-01`). Reflects the
  server's current JST month, including for corrupt state.
- `corrupted`: `true` when stored state is corrupt (fail closed: `used: 80`,
  `remaining: 0`, `resetAt: null`, `period: <current JST month>`); `false` for normal state.

The browser client accepts quota either as a direct object (`/quota`) or nested under
`quota` (`/flights`).

### Accepted flight payload shapes (client side)

The client (`src/flightBoard/providers/aviationstackProvider.ts`) accepts
`{ "data": [...] }` (this proxy's shape), plus `[...]`, `{ "flights": [...] }`,
direction-keyed arrays, and the same nested under `data`. In addition to raw
Aviationstack flight objects, each item may be an already-normalized `FlightRecord`
keyed by `flightId`; pre-normalized items marked `source: 'demo'` are skipped so demo
data never appears as live. Any `gateChangedFrom` sent on a pre-normalized item is
ignored (forced to `null`) and gate changes are only confirmed by the client's own
two-snapshot comparison.

Fields consumed from each raw item (`src/flightBoard/utils/normalize.ts`, documented
Aviationstack fields only):

- `flight_date`, `flight_status`
- `departure` / `arrival`: `airport`, `iata`, `terminal`, `gate`, `scheduled`,
  `estimated`, `actual`, `delay`
- `airline`: `name`, `iata`
- `flight`: `number`, `iata`, `codeshared`
- `aircraft`: `iata`, `type` (optional)
- `live`: `latitude`, `longitude`, `altitude`, `speed` (only present on paid plans)

Items without `flight.iata` and codeshared-only entries are skipped client-side.
Missing values become `null` and render as `—` (U+2014, `MISSING_VALUE`); nothing is
fabricated.

All proxy responses use `Content-Type: application/json; charset=utf-8`,
`Cache-Control: no-store`, and CORS headers (`Access-Control-Allow-Origin` from
`ALLOWED_ORIGIN`, `Vary: Origin`).

## Server-side quota design (`workers/flight-board-proxy/`)

Files:

- `wrangler.toml` — Worker + Durable Object binding `QUOTA` → class `QuotaCounter`,
  migration `v1` with `new_sqlite_classes`, `ALLOWED_ORIGIN` var.
- `src/quotaCore.js` — pure monthly JST quota logic shared by the Worker/DO and tests.
- `src/hanedaOfficial.js` — official Haneda endpoint constants, normalization helpers,
  caches/timeout and upstream fetch logic (`resetHanedaOfficialCaches`).
- `src/index.js` — default export Worker `{ fetch(request, env) }` and exported
  `QuotaCounter` Durable Object class.
- `src/quotaCore.test.ts` / `src/worker.test.ts` — vitest tests (in-memory DO storage
  fake with serialized transactions).
- `src/hanedaOfficial.test.ts` / `src/hanedaEndpoint.test.ts` — mocked tests for
  normalization (no real network) and the `/haneda/flights` endpoint contract.

### Where the 80 hard limit lives

- `HARD_REQUEST_LIMIT = 80`, `HARD_MONTHLY_LIMIT = 80` (compatibility alias),
  `JST_OFFSET_MS = 9 * 60 * 60 * 1000`, and the JST period helpers
  `jstPeriodKey(now)` (`YYYY-MM` in Asia/Tokyo) and `nextJstResetAt(now)` (ISO
  timestamp of the next JST month start) are defined in
  `workers/flight-board-proxy/src/quotaCore.js`. Rolling-window semantics and
  `ROLLING_WINDOW_MS` have been removed.
- The period is computed by shifting UTC milliseconds by +9 hours and reading UTC
  getters, and the next reset is
  `Date.UTC(nextYear, nextMonthIndex, 1) - JST_OFFSET_MS`. For example, during
  January 2027 `resetAt` is `2027-01-31T15:00:00.000Z` (2027-02-01 00:00 JST).
- It is enforced in the `QuotaCounter` Durable Object, a **single global instance**
  (`env.QUOTA.idFromName('global')`).
- `/flights` calls the DO `/consume?direction=...` path **before** calling
  Aviationstack. The DO checks its 60 s short cache first; on a miss it runs
  read-modify-write of `{ version: 3, month: 'YYYY-MM', used: number }` inside
  `state.storage.transaction`, so concurrent requests from multiple devices are
  serialized and can never exceed 80 requests in the current JST calendar month.
- The quota resets on day 1 of every month at 00:00 JST (not daily, not a rolling
  window). The 80/month cap leaves a 20-request safety margin under the Aviationstack
  free tier's 100 requests/month.
- When 80 requests have already been used this JST month (or state is corrupt), the
  DO returns `allowed: false`; the Worker returns `429` with `quota` and does **not**
  call upstream.
- The client-side `localStorage` counter is a per-browser guard only; the server quota
  is authoritative whenever available.

### Consumption rules

- Every `/flights` request that misses the short cache consumes exactly **1** (departure
  and arrival are separate requests and each count 1).
- A short-cache hit consumes **0** and makes no upstream call (`cached: true`).
- `/quota` consumes **0** and makes no upstream call.
- Validation errors consume **0**.
- Missing `AVIATIONSTACK_API_KEY` is checked before consuming (and before cache lookup):
  returns `500` `{ "error": "MISSING_API_KEY", "message": "APIキーが設定されていません。" }`
  without burning quota or calling upstream (`quota` is omitted; stored quota state is
  not touched).
- Upstream is called with a single `fetch` (no retries, no automatic pagination), with
  an **8 second timeout** (`AbortController` + `UPSTREAM_TIMEOUT_MS = 8000`) that also
  covers reading/parsing the response body (timer cleared once parsing finishes):
  `https://api.apilayer.net/aviationstack/v1/flights?access_key=<secret>&dep_iata|arr_iata=HND`.
  The `limit` query parameter is intentionally **omitted** (Aviationstack's default
  page size is 100), avoiding unnecessary free-plan parameter restrictions.
- A failed upstream call (non-2xx, HTTP 200 with an `error` object, network error,
  timeout/abort, invalid JSON, unexpected shape) returns `502`, is not cached, and still
  counts as consumed (conservative; no refund, no retries). See "Upstream error
  classification and safe diagnostics" below.

### Upstream error classification and safe diagnostics

`classifyAviationstackError(httpStatus, apiErrorCode)` in
`workers/flight-board-proxy/src/index.js` is a pure exported mapper used for upstream
failures. Matching is case-insensitive on `error.code`; status fallbacks apply when no
code is present.

| Classification | Upstream condition | Safe Japanese message |
| --- | --- | --- |
| `INVALID_API_KEY` | `invalid_access_key`, `missing_access_key`, or HTTP 401 without code | APIキーが無効です。 |
| `INACTIVE_ACCOUNT` | `inactive_user` | APIアカウントが無効です。アカウントを確認してください。 |
| `PLAN_RESTRICTED` | `function_access_restricted`, `https_access_restricted`, or HTTP 403 without code | 現在の契約プランではこの情報を取得できません。 |
| `API_RATE_LIMIT` | `usage_limit_reached`, `rate_limit_reached`, or HTTP 429 | API提供元の利用制限に達しました。 |
| `UPSTREAM_SERVER_ERROR` | `internal_error`, or HTTP >= 500 | API提供元が一時的に応答していません。 |
| `UNKNOWN_ERROR` | any other upstream error response | API提供元で不明なエラーが発生しました。 |
| `UPSTREAM_TIMEOUT` | fetch/body aborted by the 8 s timeout (`timedOut`) | API提供元への通信がタイムアウトしました。 |
| `UPSTREAM_NETWORK_ERROR` | fetch threw without timeout | API提供元への通信に失敗しました。 |
| `INVALID_RESPONSE` | invalid JSON, non-array/missing `data`, or empty response | API提供元から不正な応答を受信しました。 |
| `MISSING_API_KEY` | server `AVIATIONSTACK_API_KEY` is not configured (`500`, before consume) | APIキーが設定されていません。 |

Rules:

- Upstream failures **always return HTTP `502`** with
  `{ "error": "<CLASS>", "message": "<safe Japanese>", "quota": { ... }, "upstreamStatus"?: number, "upstreamCode"?: string }`.
  Upstream `401`/`403`/`429` are never mirrored as the proxy status, so they cannot be
  confused with proxy/local errors. The local monthly-limit `429`
  `monthly_quota_exceeded` and config `500`/`503` responses are unchanged.
- `upstreamStatus` is included when an upstream HTTP response was received (including an
  HTTP 200 carrying an `error` object). `upstreamCode` is included only when the raw
  `error.code` sanitizes to `/^[a-z0-9_]{1,64}$/i`.
- HTTP 200 with an `error` object is treated as a failure classified from `error.code`.
  HTTP 200 with an empty `data` array is a normal success.
- Non-2xx bodies are parsed optionally for `error.code`; the raw body/`error.message`
  is never returned to clients or logged.
- Safe diagnostic logs are written with `console.warn(JSON.stringify(...))` using only
  `{ event: 'aviationstack_upstream', direction, durationMs, upstreamStatus, contentType, timeout, jsonParsed, upstreamCode, classification, hasData }`.
  `upstreamCode` is sanitized to the same allowlist regex (otherwise `null`).
  Logs never include the API key, `access_key`, request URL/query, headers,
  `Authorization`, raw upstream body, or raw upstream message. `contentType` is
  truncated to 128 characters.

### Short cache (DO in-memory, best effort)

- Successful `/flights` responses (`200` with a valid `payload.data` array) are stored
  in the Durable Object's **in-memory** cache keyed by direction (`departure` /
  `arrival`) for `SHORT_CACHE_TTL_MS = 60_000` (60 seconds from store time).
- The cache is per DO instance memory only: not persisted to storage, lost on DO
  restart/eviction, and shared across all clients because there is one global DO.
- On a cache hit the DO returns `{ data, quota, cached: true }` without consuming quota
  or calling upstream. Expired entries are discarded and the request consumes quota
  normally. Failures are never cached.
- The cache is a bonus optimization; the hard quota remains authoritative regardless of
  cache state.

### State format (v3), JST monthly reset and migration rules

Stored DO state: `{ version: 3, month: 'YYYY-MM', used: number }` in key `quotaState`,
where `month` is the JST calendar month key and `used` is the number of requests
consumed in that month.

- The quota is a **JST calendar month** limit. It resets on day 1 at 00:00 Asia/Tokyo
  (`nextJstResetAt(now)` / `resetAt(now)`). It is not daily and has no per-request
  rolling expiry. The UTC date/month is irrelevant at the boundary: 2027-01-31
  23:59:59 JST is still January, and 2027-02-01 00:00 JST is February even though UTC
  is still January 31 (`2027-01-31T15:00:00.000Z`).
- `normalizeState(state, now, limit = 80)`:
  - `undefined` / `null` -> `{ version: 3, month: currentJstMonth, used: 0 }`.
  - Any state with `corrupted: true` -> the persistable corrupt marker
    `{ version: 3, month: currentJstMonth, used: limit, corrupted: true }` (never
    heals automatically).
  - v3 same month: requires valid `month` and finite `used >= 0`; keeps
    `Math.min(Math.floor(used), limit)`. A valid v3 state from a different month
    resets to `{ version: 3, month: currentJstMonth, used: 0 }`.
  - v2 `{ version: 2, requests: number[] }`: validates every timestamp (finite number
    `>= 0`, not more than 5 minutes in the future), counts only timestamps whose JST
    month equals the current JST month (earlier months are excluded), and migrates to
    `{ version: 3, month: currentJstMonth, used: Math.min(count, limit) }`. Timestamps
    are discarded.
  - Legacy `{ period, used }` (no `version`, valid `YYYY-MM` period, finite
    `used >= 0`): conservatively carried into the current JST month as
    `used = Math.min(Math.ceil(used), limit)` regardless of the stored period (never
    reset or increased on migration).
  - Anything else is corrupt -> the persistable corrupt marker.
- **Existing usage is preserved on migration.** The deployed v2 state with 7
  timestamps in January 2027 JST migrates to
  `{ version: 3, month: '2027-01', used: 7 }` (`remaining: 73`), not to 0 or 80.
- `quotaFromState` returns `{ limit, used, remaining, resetAt: nextJstResetAt(now),
  period: currentJstMonth, corrupted: false }`, or for corrupt state
  `{ limit, used: limit, remaining: 0, resetAt: null, period: currentJstMonth,
  corrupted: true }`.
- `applyConsume` normalizes first; corrupt state or `used >= limit` is denied with the
  normalized state unchanged; otherwise it stores
  `{ version: 3, month: currentJstMonth, used: used + 1 }`. A new JST month
  automatically starts from 0 and then increments to 1.
- **Corrupt/invalid state fails closed forever**: non-object state, bad
  `version`/shape, invalid v3 fields (bad month, missing/NaN/negative/non-numeric
  `used`), invalid v2 `requests` (non-array, NaN/negative/non-numeric timestamps,
  timestamps > 5 minutes in the future), invalid legacy shape, or any `corrupted: true`
  marker all normalize to `{ version: 3, month: currentJstMonth, used: 80,
  corrupted: true }`. `/quota` and `/flights` report `used: 80`, `remaining: 0`,
  `resetAt: null`, `period: <current JST month>`, `corrupted: true`, and `/flights`
  returns `429` without calling upstream (even if the 60 s cache is warm).
- A corrupt marker **never auto-resets**, not on a date change and not on a JST month
  boundary. Manual recovery requires an operator to delete the DO storage key
  `quotaState` (e.g. via a one-off DO/operator script or storage inspection); this
  repository provides no automatic or HTTP reset endpoint. Do not simply clear it to
  bypass a quota that might still be real.
- Normalization (v2/legacy migration, monthly rollover to `used: 0`, corrupt marker)
  is persisted as v3 inside the `/quota` and `/flights` DO transactions, including on
  cache hits. Storage is never deleted or reset automatically, and the state key stays
  `quotaState`.
- If the DO is unreachable, `/flights` fails closed with `503` and does not call
  upstream.

## Aviationstack free plan facts (as of 2027-01)

- Free tier: **100 requests/month**, non-commercial use, no credit card required.
  Overage can become chargeable automatically, so the proxy stops itself at **80**
  requests per JST calendar month (20-request safety margin).
- **Aviationstack account reset day/time is undocumented**: Aviationstack's FAQ and
  pricing page do not document when the account's monthly quota resets. The app
  resets its own quota on the 1st at 00:00 Asia/Tokyo, which **may not match** the
  Aviationstack account quota reset (day/time or time zone). The 20-request margin
  reduces, but does not eliminate, the chance of hitting Aviationstack's cap; upstream
  `usage_limit_reached` / `rate_limit_reached` / HTTP 429 errors are still classified
  and returned as `API_RATE_LIMIT` (HTTP `502`). No Aviationstack paid plan changes are
  made or required by this proxy; paid-plan features/requirements below are unchanged.
- Free endpoints include `/v1/flights` (real-time) and reference endpoints (airports
  etc.). History (`flight_date`), `flight_schedules` / `flightsFuture` (future flights /
  timetables), and `routes` require a paid plan (Basic or above).
- `/v1/flights` accepts `dep_iata=HND` or `arr_iata=HND`, and its default page size is
  100 flights (the proxy omits `limit` and relies on that default); pagination uses
  `offset` and **each page is one request** (the proxy does not paginate).
- Terminal/gate fields are present in the response but coverage is not guaranteed;
  `null` renders as `—`.
- `live` position/altitude/speed is paid-plan only (null on free plan).
- Data updates are delayed roughly 30–60 seconds. There is no documented provider
  "source updated at" field, so the app shows `—` (`sourceUpdatedAt: null`) rather than
  fabricating one; the client's own last-fetch time is shown separately.

## Quota math and client guards

- One full board refresh = **2 proxy requests** (1 departure + 1 arrival) = 2 upstream
  requests. With the monthly (JST) 80-request hard limit: at most **40 full refreshes
  per JST calendar month** (the quota resets on day 1 at 00:00 Asia/Tokyo).
- The 60 s per-direction short cache means repeated refreshes within a minute can be
  served without consuming quota (best effort, in-memory only; do not rely on it for
  planning).
- Auto refresh is **off by default** (`VITE_FLIGHT_AUTO_REFRESH` unset or `0`).
  Manual-only use once a day for 30 days costs 60 requests, within both the 80
  self-limit and the 100 free tier.
- If auto refresh is enabled (`VITE_FLIGHT_AUTO_REFRESH=1`): every 10 minutes while the
  page is visible = 6 refreshes/hour × 2 = 12 requests/hour. The monthly 80-request cap
  is therefore reached after **6 hours 40 minutes** of cumulative visible auto refresh
  in a JST month (80 ÷ 12 = 6⅔ hours; ≈ 6 h 40 min), after which requests return `429`
  until the next JST month starts on day 1 at 00:00 Asia/Tokyo. Only enable with a
  paid plan (and keep in mind the Aviationstack reset day may differ).
- The client stores its own local counter (`flightBoard.rateLimit.v1`) and last fetch
  time (`lastManualFetchAt`) in `localStorage`; it also applies a 60 s cooldown measured
  from the last fetch (mount, auto, and manual). This is per device/browser, so the
  server-side DO is what actually enforces the cap. When `/quota` is available, the
  client displays server remaining/reset values and prefers the server count for
  refresh gating.

## Deployment (Cloudflare Worker + Durable Object)

Prerequisites: a Cloudflare account and Wrangler (`npx wrangler ...`; no Wrangler
dependency is added to this repository). No API key is stored in this repo.

1. Edit `workers/flight-board-proxy/wrangler.toml` and set `[vars] ALLOWED_ORIGIN` to
   your site origin (e.g. `https://kiikokira.github.io`); use `*` only for testing.
2. Set the secret (never commit it):

   ```sh
   cd workers/flight-board-proxy
   npx wrangler secret put AVIATIONSTACK_API_KEY
   ```

3. Deploy (runs migration `v1` creating the `QuotaCounter` SQLite-backed DO class):

   ```sh
   npx wrangler deploy
   ```

   The Worker URL is `https://flight-board-proxy.<subdomain>.workers.dev`. Any path
   ending in `/flights` or `/quota` works; a base like `https://.../api` is fine.

4. Set the public frontend variables in `.env.local` (ignored by `*.local`) or the
   build environment (for GitHub Pages, the build step must receive them):

   ```dotenv
   VITE_FLIGHT_PROXY_URL=https://flight-board-proxy.<subdomain>.workers.dev
   VITE_FLIGHT_AUTO_REFRESH=0
   ```

5. Rebuild and deploy the frontend (`npm run build`). Env vars are baked in at build
   time. Open `羽田 LIVE BOARD`: with a reachable proxy the badge shows LIVE (green)
   with quota remaining; a missing/failing proxy shows error/STALE and never presents
   DEMO data as LIVE. Remove `VITE_FLIGHT_PROXY_URL` to return to DEMO mode.

Corrupt-state recovery (manual only): if `/quota` reports `corrupted: true`, the stored
`quotaState` in the `QuotaCounter` Durable Object must be repaired by an operator
(deleting the `quotaState` storage key via a one-off DO/operator procedure). The Worker
never auto-resets corrupt state (not even on a JST month boundary), and there is no
reset endpoint. Redeploying the Worker without touching DO storage preserves the
fail-closed marker. Existing v2/legacy state is migrated automatically to v3 while
preserving current-month usage; no manual migration is needed.

Verification note: no real API key or deployed proxy exists in this repository, so
actual Aviationstack requests have not been exercised end-to-end. The quota logic,
Worker contract, and Durable Object behavior are covered by local vitest tests
(`npx vitest run workers/flight-board-proxy`).

### Vercel / other hosts

A plain Vercel Serverless Function is **not sufficient** for the hard limit: a
serverless function has no shared atomic state, so concurrent requests across instances
could overspend. Any alternative host must provide an equivalent atomic store (e.g. a
single-instance Durable Object, a database row with conditional/atomic increment, or a
transactional queue) before enforcing the monthly (JST) 80 requests per calendar month
cap. The previous sample-style Vercel implementation without atomic storage is
intentionally not provided here; there is no Vercel deployment path or Vercel
environment setup.

## Current limitations

- **No live key or backend is set up in this repository.** No real API key exists in
  the repo, `.env.example` contains placeholders only, and no proxy is deployed. Without
  configuration the board runs in DEMO mode.
- **Aircraft position / speed / altitude require a paid Aviationstack plan.** The
  `live` object is only populated on paid plans; on the free plan those fields are
  `null` and the UI shows `—` (U+2014, `MISSING_VALUE`) (no map or inferred positions).
- **Remarks (`remarks`) are not provided** by the documented Aviationstack flight
  response, so they are always `—` (U+2014, `MISSING_VALUE`).
- **Provider data freshness is not exposed** by the documented response; the app does
  not fabricate `sourceUpdatedAt` (shows `—`) and displays the last fetch time
  separately.
- **Free plan quota is 100 requests/month** (proxy self-caps at 80 requests per JST
  calendar month) and data is not real-time (30–60 s delay). Auto refresh must stay off
  on the free plan. Aviationstack's account quota reset day/time is undocumented, so the
  app's JST month-start reset may not coincide with Aviationstack's reset.
- **Server-side cache is short-lived and best effort**: successful `/flights` responses
  are cached per direction in Durable Object memory for 60 s (cache hits consume no
  quota). The cache is lost on DO restart, is not persisted, and is not shared beyond
  the single global DO instance. There is no long-lived cache and no automatic
  pagination (`limit` omitted, single page only). A hung upstream request or response
  body is aborted after 8 s (returns `502` with `UPSTREAM_TIMEOUT`, still consumes
  quota, no retries). Upstream failures are classified (`401`/`403`/`429`/`500`, etc.)
  and always returned as `502` with a safe Japanese message; see "Upstream error
  classification and safe diagnostics".
- **Official Haneda Airport site**: the separate `/haneda/flights` endpoint is an
  unofficial, personal (private-use) integration of the official site's public JSON
  endpoints with polite 60 s/24 h caching, 10 s timeout, no retries, and no quota
  consumption. It does not scrape or embed official pages; data remains attributed to
  the official site. Review the official terms before any broader/public use. Only
  today's JST service date is fetched, and position/actual-time fields are `null`.
- **Proxy URL is public** (it is shipped in the JS bundle). It is not a secret; rely on
  origin restriction, HND-only filtering, and the server-side monthly (JST) 80-request
  quota.
- **Quota is global, not per user**: one shared monthly counter for all clients (resets
  on day 1 at 00:00 Asia/Tokyo). Corrupt stored state fails closed (remaining 0, no
  upstream call) **forever until manually repaired** by deleting the DO storage key
  `quotaState`; it never auto-resets on a date or JST month boundary.

## Client-side references

- Provider & response parsing: `src/flightBoard/providers/aviationstackProvider.ts`
- Normalization: `src/flightBoard/utils/normalize.ts`
- Quota/cooldown guard: `src/flightBoard/services/rateLimit.ts`
- Default auto refresh off: `DEFAULT_AUTO_REFRESH = false`,
  `isAutoRefreshEnabled()` requires `VITE_FLIGHT_AUTO_REFRESH === '1'`.
