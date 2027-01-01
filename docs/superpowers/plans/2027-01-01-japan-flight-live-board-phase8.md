# Phase 8 Plan — Flight board time-order sort

## Global Constraints
- No git commit/push/reset/clean/checkout/stash/add. Preserve all existing uncommitted changes and unrelated dirty files.
- No API calls / quota consumption; no new dependencies; no map/position features; preserve design/codeshare/airline/flight displays.
- Time basis Asia/Tokyo semantics; use full timestamps (date+time), not HH:mm string comparison.
- Do not mutate input arrays.

## Task 16: Sort service + screen integration + tests
Create `src/flightBoard/services/sort.ts`:
- Export `sortFlightsByTime(flights: readonly FlightRecord[], direction: FlightDirection, nowMs: number): FlightRecord[]` (returns new array).
- Effective sort time: use `estimatedTime` if valid/parsable, else `scheduledTime` if valid; never use only HH:mm lexical compare. Parse ISO timestamps with `Date.parse`; timestamps lacking timezone (`YYYY-MM-DDTHH:mm[:ss]`) interpreted as JST (+09:00); time-only `HH:mm[:ss]` combined with `flightDate` (YYYY-MM-DD) at +09:00 JST. Invalid/missing both -> null.
- Classification:
  - Unknown time (no valid effective time) -> bottom group (rank 2), preserve original relative order (stable).
  - Completed/past -> rank 1 below upcoming:
    - valid `actualTime` (direction actual) counts as completed.
    - terminal status per direction: departure {Departed, Active, Landed, Arrived, Cancelled, Diverted}; arrival {Landed, Arrived, Cancelled, Diverted}.
    - effective time < nowMs (past) counts completed/past.
  - Otherwise upcoming rank 0.
- Sort: rank ascending (upcoming first, completed second, unknown last), then effective timestamp ascending, then original index ascending for stable ties. For completed group also effective timestamp ascending.
- Handles date rollover 23:50 -> next day 00:20, year rollover, delayed flight uses estimated time (moves position), no mutation.
- Unit tests `src/flightBoard/services/sort.test.ts` covering all 15 required items: 08/09/10 ascending, reversed input, departure order, arrival order, scheduled vs estimated selection, delayed reposition, departed bottom, arrived bottom, unknown time bottom, 23:50 vs next day 00:20, year rollover, domestic/international filter retains order (filterFlights + sort), search retains order, re-sort after data update (new array/delayed), input array unchanged/stable ties.
Integrate in `src/flightBoard/FlightBoardScreen.tsx`:
- Keep `filteredFlights` from existing search/filter; compute `sortedFlights = useMemo(() => sortFlightsByTime(filteredFlights, direction, nowMs), [filteredFlights, direction, nowMs])` using the 1s clock; render sorted list (and empty checks use sorted length). Re-sorts automatically after new data/estimated updates/status changes without extra API calls.
- Add screen-level tests in `FlightBoardScreen.test.tsx` for visible order (upcoming sorted, past below, unknown last), filter/search keep order, and refresh data re-sorts (mock provider, no real API).
Run `npx vitest run src/flightBoard`, `npx tsc --noEmit`, `npm run build`. Report `.superpowers/sdd/flight-board-phase8/reports/task-16-report.md`.
