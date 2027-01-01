# Japan Flight LIVE BOARD Implementation Plan

Spec: `docs/superpowers/specs/2027-01-01-japan-flight-live-board-design.md`

## Global Constraints
- Do NOT run git commit/reset/clean/checkout/stash/push. Keep all changes uncommitted in the working tree.
- Do NOT modify existing files other than `src/App.tsx` (minimal addition), `src/styles.css` (only if needed; prefer
  component-local CSS), and add new files. Do not touch unrelated dirty/untracked files.
- No API keys in source or `VITE_*` secrets. No new dependencies (use existing react/vitest only).
- All times displayed in Asia/Tokyo (JST). Missing data = `—` (null in data model), never fabricated.
- DEMO and LIVE data must never mix. Demo records have `source: 'demo'`; live records `source: 'aviationstack'`.
- Existing PWA config (`vite.config.ts`) must not be changed.
- Tests live beside source as `*.test.ts(x)` using vitest + @testing-library/react already configured in `test/setup.ts`.

## Task 1: Types, normalization, demo data, provider interface
Create under `src/flightBoard/`:
- `types/flight.ts`: `FlightDirection = 'departure' | 'arrival'`, `FlightStatus` union
  (`Scheduled|Delayed|Cancelled|Boarding|FinalBoarding|Departed|Active|Landed|Arrived|Diverted|Unknown`),
  `DomesticOrInternational = 'domestic' | 'international' | 'unknown'`,
  `FlightRecord` with fields: flightId, flightDate, direction, flightNumber, airlineName, airlineCode,
  origin, destination, domesticOrInternational, scheduledTime, estimatedTime, actualTime, terminal, gate,
  status, remarks, aircraftType, latitude, longitude, altitude, speed, source, sourceUpdatedAt, fetchedAt
  (nullable fields are `string | number | null`), plus optional `gateChangedFrom?: string | null`.
  `FlightDataProvider` interface: id, name, isLive, fetchFlights(direction, signal?): Promise<FlightRecord[]>.
- `utils/time.ts`: JST formatting `formatJstTime(iso|null)` → `HH:mm` or `—`,
  `formatJstDate(iso|null)`, `minutesBetween(a,b)`, `nowIso()`.
- `utils/status.ts`: map Aviationstack `flight_status` + times to FlightStatus; `statusLabelJa`,
  `statusTone` (`normal|warning|danger|muted`), `statusLabelEn`; delayed only when estimated - scheduled > 0
  on the direction's own time; cancelled -> Cancelled. Never infer Boarding from time.
- `utils/normalize.ts`: `normalizeAviationstackFlight(raw, direction, fetchedAt): FlightRecord | null`
  using only documented fields (flight_date, flight_status, departure/arrival.{airport,iata,terminal,gate,scheduled,estimated,actual,delay},
  airline.{name,iata}, flight.{number,iata}, flight.codeshared). Skip records where `flight.iata` empty or
  codeshared-only duplicates; stable id from direction+flightDate+flightNumber+origin+destination.
  Determine domestic/international from origin/destination IATA + terminal info conservatively (HND + other JP airport = domestic;
  HND + non-JP = international; unknown otherwise; use a small JP airport IATA set).
  Coordinates/aircraftType null unless present.
- `providers/demoProvider.ts`: ~8 departures + ~8 arrivals sample HND flights, both domestic and international,
  varied statuses (Scheduled, Delayed, Cancelled, Departed, Active, Landed), all `source: 'demo'`,
  clearly fake flight numbers/routes labeled demo; deterministic relative to a base ISO passed in or now.
- Tests `src/flightBoard/utils/*.test.ts`: normalization, status mapping (delayed/cancelled/no-boarding-inference),
  dedup, JST formatting, demo data shape/never live.

## Task 2: Services (cache, provider selection, rate limit, diff)
- `providers/aviationstackProvider.ts`: fetch via `VITE_FLIGHT_PROXY_URL` + `?direction=departure|arrival&iata=HND`
  (if base URL ends with `/flights`, append query; otherwise append `/flights?`). Parse JSON `{ data: [...] }` or demo proxy shape; normalize.
  `source: 'aviationstack'`. Handle non-2xx -> throw Error. `createProvider()` returns Aviationstack provider when
  `import.meta.env.VITE_FLIGHT_PROXY_URL` is non-empty, else demo provider.
- `services/cache.ts`: localStorage key `flightBoard.cache.v1`, stores last successful live records per direction
  with fetchedAt; TTL freshness 30 min; helpers load/save/clear. Never cache demo as live (demo not persisted as live).
- `services/rateLimit.ts`: quota policy for Aviationstack free (100 req/month). Default auto-refresh disabled.
  Track monthly count + last manual fetch timestamp in localStorage; `canFetch(now, monthlyLimit=100)`,
  `recordFetch`, `remainingQuota`. Manual cooldown 60s. Constants exported for tests.
- `services/diff.ts`: `diffFlights(prev, next)` returns updated ids (changed scheduled/estimated/actual/terminal/gate/status/remarks)
  and detects gate change only when both prev and next gate exist and differ; `mergeFlights` for appending new and keeping existing.
- `services/search.ts`: local filter by text (flightNumber, airlineName, origin/destination name/iata), status,
  direction, domesticOrInternational; no API calls.
- Tests for all above (mock fetch/localStorage).

## Task 3: Hooks
- `hooks/useClock.ts`: 1-second interval returning current Date; cleanup on unmount; no data fetching.
- `hooks/useFlightBoard.ts`: inputs none; returns clock-independent state:
  departures, arrivals, mode (`demo|live`), status (`loading|live|stale|error|empty`), lastFetchedAt, sourceUpdatedAt,
  error, isRefreshing, quotaRemaining, refresh().
  - On mount: if provider is demo, load demo data for both directions with mode 'demo', no network.
  - If live: load cache immediately if present; fetch both directions only when quota allows and visible;
    default no auto-refresh; if `VITE_FLIGHT_AUTO_REFRESH==='1'` enable interval (10min) only while document visible.
  - Single in-flight guard; cancellation via AbortController; visibilitychange listener; cleanup timers.
  - On error keep previous data, set stale/error state.
- Tests with vitest fake timers and mock provider: clock ticks don't trigger fetch; visibility hidden stops auto refresh;
  error retains cached data; demo mode makes zero fetch calls.

## Task 4: UI components + screen
- `components/FlightBoardHeader.tsx`: HANEDA AIRPORT, TOKYO INTERNATIONAL AIRPORT, HND, current clock `HH:mm:ss` (JST) updating 1s,
  mode badge (LIVE/DEMO/STALE/ERROR), last fetched time, refresh button with cooldown/quota display.
- `components/BoardFilters.tsx`: DEPARTURES/ARRIVALS toggle, ALL/DOMESTIC/INTERNATIONAL filter, search input for flight/airline/destination/status;
  selected state visually clear.
- `components/FlightBoardTable.tsx`: desktop table with columns per spec (TIME, DESTINATION/ORIGIN, AIRLINE, FLIGHT, TERMINAL, GATE, INFORMATION);
  missing values show `—`; gate highlighted yellow; status colors (green normal, yellow warning, red danger); row updated highlight animation class.
  Mobile responsive: use CSS media queries to switch to scrollable table or card layout with readable font; no over-cramming.
- `components/FlightDetailModal.tsx`: shows all available fields, close on backdrop/Escape/button, unavailable fields `—`.
- `screens/FlightBoardScreen.tsx` (or `src/flightBoard/FlightBoardScreen.tsx` re-exported): composes everything, initial DEPARTURES + ALL,
  local filtering, empty state separate from error, loading state.
- `flightBoard.css` imported by screen.
- Tests for screen: initial tab/filter, switching tabs/filters, search doesn't call provider, detail modal, clock separation,
  DEMO badge shown, empty vs error states, updated row highlight.

## Task 5: Integration, env example, docs, verification
- `src/App.tsx`: add route `'flight-board'`, import screen, header button `data-testid="open-flight-board"` labeled `羽田 LIVE BOARD`,
  render screen with onBack home; do not alter existing routes/nav behavior.
- `.env.example` at repo root with `VITE_FLIGHT_PROXY_URL=` and comment-only note that `AVIATIONSTACK_API_KEY` is server-side only (placeholder, no real values).
- `docs/flight-board-proxy.md`: Cloudflare Worker / Vercel function sample (server-side key), response contract, rate/quota math,
  current limitations (live keys/backend not set up, aircraft position requires paid plan).
- Verify: `npm run build` succeeds; run new flightBoard tests and App tests; report results.
