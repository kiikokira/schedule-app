# Phase 11 Plan — Fixed Japanese controls + Aviationstack local-time fix

## Global Constraints
- No git reset/clean/checkout/stash/add .; preserve unrelated dirty files. No new deps. No API calls/quota changes.
- Keep Phase 8 sort, Phase 9 language toggle for board table/modal, design.
- Commit/push only targeted files after all tests pass (per user workflow / AGENTS.md).

## Task 19: Timezone fix + cache invalidation + fixed Japanese header/filters/summary + tests
- `src/flightBoard/utils/normalize.ts`:
  - Aviationstack scheduled/estimated/actual are LOCAL AIRPORT wall-clock times with a +00:00/Z (or no) suffix. Board only uses the HND-side times, so interpret wall-clock as Asia/Tokyo (JST) and convert to a true UTC ISO (`Date` instant) for storage/format/sort.
  - Add exported helper `normalizeAviationstackTime(value)`; e.g. `2027-01-02T08:05:00+00:00` -> `2027-01-01T23:05:00.000Z` (formatJstTime -> 08:05). Handle +00:00/Z/no offset, fractional seconds, date+time with space/T; non-UTC explicit offsets (e.g. +09:00) preserve their true instant; invalid/unparseable keep original trimmed string (formatter shows —). Apply to scheduledTime/estimatedTime/actualTime before mapFlightStatus and record output. Do not alter demo/proxy pre-normalized true-instant records.
  - Tests in normalize.test.ts: raw HND departure 08:05+00:00 normalizes and displays 08:05 JST (not 17:05), estimated/actual same, arrival uses arrival side, invalid preserved.
- `src/flightBoard/services/cache.ts`: bump cache key `flightBoard.cache.v1` -> `flightBoard.cache.v2` so old shifted-time cached records are ignored. Update affected cache tests.
- `src/flightBoard/FlightBoardScreen.tsx`:
  - Header, BoardFilters, and result summary (`表示中 X 件 / 全 Y 件`) are FIXED Japanese regardless of language cycle: pass `language="ja"` to FlightBoardHeader/BoardFilters; render result summary with Japanese labels (`getBoardLabels('ja').screen.resultSummary`); do not switch these three on timer.
  - Keep language switching for Table (column headers/status/airport names/route tags/time sublabels), Modal, footer/screen states as currently. Update any CSS/crossfade tests accordingly.
  - Tests: add/adjust FlightBoardScreen tests: header (羽田空港, 出発, 検索, 表示中...) stays Japanese at initial, +6s, +12s while table header switches TIME -> 時刻 -> TIME; sort/order works with raw Aviationstack-like 08:05+00:00 vs now 09:00 (08:05 shows past group, upcoming 09:30 top; displayed 08:05/09:30 not 17:05/18:30). Update existing tests that queried header/filter English labels.
- Run `npx vitest run src/flightBoard`, `npx tsc --noEmit`, `npm run build`. Report `.superpowers/sdd/flight-board-phase11/reports/task-19-report.md`.
