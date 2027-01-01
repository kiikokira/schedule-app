# Flight Board Proxy (LIVE mode) — Setup & Contract

The 羽田 LIVE BOARD (`src/flightBoard/`) supports two mutually exclusive modes:

- **DEMO** (default): `VITE_FLIGHT_PROXY_URL` is empty. Deterministic sample HND data
  (`source: 'demo'`), zero network requests. Never labeled LIVE.
- **LIVE**: `VITE_FLIGHT_PROXY_URL` is set to a **public** proxy URL. The proxy holds
  the Aviationstack API key server-side, enforces the rolling 32-day / max 80 requests
  hard limit, and returns Aviationstack flight data plus the current server-side quota.
  Successful `/flights` responses are briefly cached in the Durable Object (60 s per
  direction) without consuming quota.

The browser never talks to Aviationstack directly (CORS + API key exposure), and the
API key never appears in the frontend bundle.

The concrete implementation lives in `workers/flight-board-proxy/` (Cloudflare Worker +
Durable Object). See "Deployment" below.

## Why a proxy is required

- Aviationstack requires `access_key` on every request; it must stay server-side.
- Aviationstack does not allow direct browser CORS calls.
- The proxy restricts upstream queries to HND only and rejects arbitrary input.
- The proxy is the **authority** for the rolling 32-day quota (the browser counter is
  only a per-device convenience guard).

`AVIATIONSTACK_API_KEY` is the **only** secret. It is configured on the Worker
(`wrangler secret put AVIATIONSTACK_API_KEY`), never in `VITE_*`, never in `wrangler.toml`
vars, and never in git.

## Request contract (browser → proxy)

```
GET <VITE_FLIGHT_PROXY_URL>/flights?direction=departure&iata=HND
GET <VITE_FLIGHT_PROXY_URL>/flights?direction=arrival&iata=HND
GET <VITE_FLIGHT_PROXY_URL>/quota
```

- Path matching uses pathname suffixes: any path ending in `/flights` or `/quota` is
  accepted, so `https://<worker>.<subdomain>.workers.dev` and `.../api` both work.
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
| `404` | Path does not end in `/flights` or `/quota` | `{ "error": "not found" }` |
| `405` | Method other than `GET`/`OPTIONS` | `{ "error": "method not allowed" }` |
| `429` | Rolling 32-day / 80-request hard limit reached, or corrupt stored state (fail closed); upstream is **not** called | `{ "error": "monthly_quota_exceeded", "quota": { ... } }` |
| `500` | `AVIATIONSTACK_API_KEY` or quota binding missing (checked **before** consuming) | `{ "error": "server is not configured" }` |
| `502` | Upstream non-2xx / network error / timeout (8 s) / invalid JSON / unexpected shape | `{ "error": "...", "quota": { ... } }` |
| `503` | Durable Object quota service unavailable (fail closed; upstream not called) | `{ "error": "quota service unavailable" }` |

Validation errors, `404`/`405`, `OPTIONS`, missing-key `500`, `/quota`, and short-cache
hits **do not consume** quota.

Note: the 429 `error` string remains `monthly_quota_exceeded` for client compatibility,
but the limit is a rolling 32-day window (not a calendar month).

## Response contract (proxy → browser)

### `GET /flights` — `200`

```json
{
  "data": [ /* raw Aviationstack flight objects */ ],
  "quota": {
    "limit": 80,
    "used": 1,
    "remaining": 79,
    "resetAt": "2027-02-16T12:00:00.000Z",
    "period": null,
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
  "resetAt": null,
  "period": null,
  "corrupted": false
}
```

`quota` fields:

- `limit`: always `80` (`HARD_REQUEST_LIMIT`; `HARD_MONTHLY_LIMIT` is kept as a
  compatibility alias).
- `used`: number of requests in the rolling 32-day window (`0`–`80`).
- `remaining`: `max(0, limit - used)` (always `0` when corrupt).
- `resetAt`: ISO timestamp when the **oldest** in-window request expires
  (`oldest timestamp + 32 days`). `null` when `used === 0` or when state is corrupt.
- `period`: always `null` in v2 (UTC calendar months are no longer used).
- `corrupted`: `true` when stored state is corrupt (fail closed: `used: 80`,
  `remaining: 0`, `resetAt: null`, `period: null`); `false` for normal state.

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
- `src/quotaCore.js` — pure rolling-window quota logic shared by the Worker/DO and tests.
- `src/index.js` — default export Worker `{ fetch(request, env) }` and exported
  `QuotaCounter` Durable Object class.
- `src/quotaCore.test.ts` / `src/worker.test.ts` — vitest tests (in-memory DO storage
  fake with serialized transactions).

### Where the 80 hard limit lives

- `ROLLING_WINDOW_MS = 32 * 24 * 60 * 60 * 1000` (32 days) and
  `HARD_REQUEST_LIMIT = 80` are defined in `workers/flight-board-proxy/src/quotaCore.js`
  (`HARD_MONTHLY_LIMIT = 80` is kept as a compatibility alias).
- It is enforced in the `QuotaCounter` Durable Object, a **single global instance**
  (`env.QUOTA.idFromName('global')`).
- `/flights` calls the DO `/consume?direction=...` path **before** calling
  Aviationstack. The DO checks its 60 s short cache first; on a miss it runs
  read-modify-write of `{ version: 2, requests: number[] }` inside
  `state.storage.transaction`, so concurrent requests from multiple devices are
  serialized and can never exceed 80 requests in any rolling 32-day window.
- The rolling window guarantees that any contiguous 31-day span contains at most 80
  requests (a 1-day safety margin over the 100/month free tier).
- When 80 requests are already in the window (or state is corrupt), the DO returns
  `allowed: false`; the Worker returns `429` with `quota` and does **not** call upstream.
- The client-side `localStorage` counter is a per-browser guard only; the server quota
  is authoritative whenever available.

### Consumption rules

- Every `/flights` request that misses the short cache consumes exactly **1** (departure
  and arrival are separate requests and each count 1).
- A short-cache hit consumes **0** and makes no upstream call (`cached: true`).
- `/quota` consumes **0** and makes no upstream call.
- Validation errors consume **0**.
- Missing `AVIATIONSTACK_API_KEY` is checked before consuming (and before cache lookup):
  returns `500` without burning quota or calling upstream.
- Upstream is called with a single `fetch` (no retries, no automatic pagination), with
  an **8 second timeout** (`AbortController` + `UPSTREAM_TIMEOUT_MS = 8000`) that also
  covers reading/parsing the response body (timer cleared once parsing finishes):
  `https://api.aviationstack.com/v1/flights?access_key=<secret>&dep_iata|arr_iata=HND&limit=100`.
- A failed upstream call (non-2xx, network error, timeout/abort, invalid JSON,
  unexpected shape) returns `502`, is not cached, and still counts as consumed
  (conservative; no refund, no retries).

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

### State format, rolling window expiry and corrupt/legacy state

Stored DO state: `{ version: 2, requests: number[] }` in key `quotaState`, where
`requests` holds epoch-millisecond timestamps sorted ascending.

- The window is **rolling 32 days per request**, not a UTC calendar month. A request
  expires exactly 32 days after its own timestamp (`now - ts >= 32 days`). There is no
  monthly reset; crossing a day/month boundary never resets the count.
- `resetAt` is `oldest in-window timestamp + 32 days` (when `used > 0`); it is the time
  the next request slot frees up. It is `null` when `used === 0` or corrupt.
- Missing state (`undefined` / `null`) is empty (`{ version: 2, requests: [] }`).
- Legacy monthly state `{ period: "YYYY-MM", used: number }` is **never reset** on read.
  It is conservatively migrated by synthesizing `ceil(used)` timestamps (capped at 80) at
  the migration time `now`, so prior usage keeps blocking for 32 days from migration
  (if `used >= 80`, all further requests are denied until those timestamps expire). The
  migrated v2 state is persisted on the next `/quota` or `/flights` call.
- **Corrupt/invalid state fails closed forever**: non-object state, bad `version`/shape,
  non-array `requests`, NaN/negative/non-numeric timestamps, timestamps too far in the
  future (> 5 minutes clock-skew tolerance), invalid legacy shape, or an existing corrupt
  marker `{ version: 2, corrupted: true, requests: [] }` all normalize to
  `{ version: 2, corrupted: true, requests: [] }`. `/quota` and `/flights` report
  `used: 80`, `remaining: 0`, `resetAt: null`, `period: null`, `corrupted: true`, and
  `/flights` returns `429` without calling upstream.
- A corrupt marker **never auto-resets** (not after 32 days, not on any date change).
  Manual recovery requires an operator to delete the DO storage key `quotaState`
  (e.g. via a one-off DO/operator script or storage inspection); this repository
  provides no automatic or HTTP reset endpoint. Do not simply clear it to bypass a
  quota that might still be real.
- Normalization (dropping expired timestamps, legacy migration, corrupt marker) is
  persisted by `/quota` and `/flights` transactions.
- If the DO is unreachable, `/flights` fails closed with `503` and does not call
  upstream.

## Aviationstack free plan facts (as of 2027-01)

- Free tier: **100 requests/month**, non-commercial use, no credit card required.
  Overage can become chargeable automatically, so the proxy stops itself at **80**
  requests/month (20-request safety margin).
- Free endpoints include `/v1/flights` (real-time) and reference endpoints (airports
  etc.). History (`flight_date`), `flight_schedules` / `flightsFuture` (future flights /
  timetables), and `routes` require a paid plan (Basic or above).
- `/v1/flights` accepts `dep_iata=HND` or `arr_iata=HND` and `limit` up to 100;
  pagination uses `offset` and **each page is one request** (the proxy does not
  paginate).
- Terminal/gate fields are present in the response but coverage is not guaranteed;
  `null` renders as `—`.
- `live` position/altitude/speed is paid-plan only (null on free plan).
- Data updates are delayed roughly 30–60 seconds. There is no documented provider
  "source updated at" field, so the app shows `—` (`sourceUpdatedAt: null`) rather than
  fabricating one; the client's own last-fetch time is shown separately.

## Quota math and client guards

- One full board refresh = **2 proxy requests** (1 departure + 1 arrival) = 2 upstream
  requests. With the rolling 80-request / 32-day hard limit: at most **40 full
  refreshes** in any rolling 32-day window.
- The 60 s per-direction short cache means repeated refreshes within a minute can be
  served without consuming quota (best effort, in-memory only; do not rely on it for
  planning).
- Auto refresh is **off by default** (`VITE_FLIGHT_AUTO_REFRESH` unset or `0`).
  Manual-only use once a day for 30 days costs 60 requests, within both the 80
  self-limit and the 100 free tier.
- If auto refresh is enabled (`VITE_FLIGHT_AUTO_REFRESH=1`): every 10 minutes while the
  page is visible = 6 refreshes/hour × 2 = 12 requests/hour; the rolling 80-request cap
  is exhausted after about **6 hours 40 minutes** of visible auto refresh (and does not
  reset on the 1st of the month). Only enable with a paid plan.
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
never auto-resets corrupt state, and there is no reset endpoint. Redeploying the Worker
without touching DO storage preserves the fail-closed marker.

Verification note: no real API key or deployed proxy exists in this repository, so
actual Aviationstack requests have not been exercised end-to-end. The quota logic,
Worker contract, and Durable Object behavior are covered by local vitest tests
(`npx vitest run workers/flight-board-proxy`).

### Vercel / other hosts

A plain Vercel Serverless Function is **not sufficient** for the hard limit: a
serverless function has no shared atomic state, so concurrent requests across instances
could overspend. Any alternative host must provide an equivalent atomic store (e.g. a
single-instance Durable Object, a database row with conditional/atomic increment, or a
transactional queue) before enforcing the rolling 80 requests / 32 days cap. The
previous sample-style Vercel implementation without atomic storage is intentionally not
provided here; there is no Vercel deployment path or Vercel environment setup.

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
- **Free plan quota is 100 requests/month** (proxy self-caps at a rolling 80 requests
  per 32 days) and data is not real-time (30–60 s delay). Auto refresh must stay off on
  the free plan.
- **Server-side cache is short-lived and best effort**: successful `/flights` responses
  are cached per direction in Durable Object memory for 60 s (cache hits consume no
  quota). The cache is lost on DO restart, is not persisted, and is not shared beyond
  the single global DO instance. There is no long-lived cache and no automatic
  pagination (`limit=100`, single page only). A hung upstream request is aborted after
  8 s (returns `502`, still consumes quota, no retries).
- **Official Haneda Airport site**: the board does not scrape, embed, or redistribute
  the official site. Its terms of use should be reviewed before any such integration;
  they are not used here.
- **Proxy URL is public** (it is shipped in the JS bundle). It is not a secret; rely on
  origin restriction, HND-only filtering, and the server-side rolling 80 / 32-day quota.
- **Quota is global, not per user**: one shared rolling-window counter for all clients.
  Corrupt stored state fails closed (remaining 0, no upstream call) **forever until
  manually repaired** by deleting the DO storage key `quotaState`; it never auto-resets
  on a date/month boundary.

## Client-side references

- Provider & response parsing: `src/flightBoard/providers/aviationstackProvider.ts`
- Normalization: `src/flightBoard/utils/normalize.ts`
- Quota/cooldown guard: `src/flightBoard/services/rateLimit.ts`
- Default auto refresh off: `DEFAULT_AUTO_REFRESH = false`,
  `isAutoRefreshEnabled()` requires `VITE_FLIGHT_AUTO_REFRESH === '1'`.
