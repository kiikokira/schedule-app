# Phase 13 Plan — Airline logos on the board

## Global Constraints
- Preserve existing uncommitted/dirty files outside the listed flight-board/worker files; no unrelated changes.
- No new deps; no API quota calls (tests mocked); preserve sort/language/fixed Japanese controls/time handling.
- Private-use official data; use only official airline `icon_url` supplied by the response, never invent logo URLs.

## Task 22: Logo URL end-to-end + UI + tests + deploy
- Worker `workers/flight-board-proxy/src/hanedaOfficial.js`:
  - normalization extracts primary airline `icon_url`, accepts only `/site_resource/flight/img/logo/...` relative paths or https URLs on `www.tokyo-haneda.com`/`tokyo-haneda.com` with that path prefix; converts relative to `https://www.tokyo-haneda.com<path>`; invalid/other -> null. Add `airlineLogoUrl` to records.
  - Tests: relative icon_url becomes absolute official URL; invalid/missing -> null; existing normalization behavior unchanged.
- Client types `src/flightBoard/types/flight.ts`: add optional `airlineLogoUrl?: string | null` to FlightRecord with comment (official source only, null elsewhere).
- Official provider `providers/hanedaOfficialProvider.ts`: validate/preserve `airlineLogoUrl` only if parseable https URL (strip credentials/search? keep path only is acceptable: use URL origin+pathname), otherwise null; tests.
- Cache `services/cache.ts`: bump key to v4/version 4; optional airlineLogoUrl must be string|null when present; tests preserve field and ignore v3 cache.
- UI:
  - New/updated `AirlineCell` in `components/FlightBoardTable.tsx`: if valid logo URL and image loads render `<img>` inside white rounded wrap with fixed height, alt text airline name/code; on error or missing URL fallback to existing airline-code badge. Keep airline name text visible. No layout height change across languages/load states (fixed logo box height).
  - `FlightDetailModal.tsx`: show logo next to airline name when present, fallback text/code on error/missing.
  - CSS `flightBoard.css`: `.fb-airline-logo` white rounded background, padding, fixed height (e.g. 30px), object-fit contain, max-width; mobile sizes stable; do not break existing classes/tests.
- Update/extend tests: table renders img src/alt for logo records and code fallback for null/error (simulate img error), modal logo, provider preservation/invalid URL sanitization, cache roundtrip, search/sort unaffected.
Run `npx vitest run src/flightBoard workers/flight-board-proxy`, `npx tsc --noEmit`, `npm run build`. Report `.superpowers/sdd/flight-board-phase13/reports/task-22-report.md`.
After review/deploy: redeploy Worker (`npx wrangler deploy`), verify one `/haneda/flights?direction=departure` response contains absolute logo URLs, then commit/push only targeted flight-board/worker files and docs and verify GitHub Pages. Do not touch Aviationstack quota/`/flights`.
