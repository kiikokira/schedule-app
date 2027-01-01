// Pure rolling-window quota logic for the flight-board proxy.
//
// State is a rolling window of request timestamps:
//   { version: 2, requests: number[] }  // epoch ms, sorted ascending
//
// At most HARD_REQUEST_LIMIT (80) requests are allowed inside any rolling
// ROLLING_WINDOW_MS (32 days). This guarantees that every contiguous 31-day
// span contains at most 80 requests (with a 1-day safety margin over the
// Aviationstack free-tier 100/month cap).
//
// Legacy `{ period, used }` monthly state is never reset on read: the stored
// usage is conservatively synthesized as timestamps at `now`, so the history
// keeps blocking for 32 days from migration instead of granting a fresh month.
// Corrupt state fails closed forever (never auto-resets); recovery is a manual
// operation (delete the Durable Object storage key `quotaState`).

export const ROLLING_WINDOW_MS = 32 * 24 * 60 * 60 * 1000
export const HARD_REQUEST_LIMIT = 80
/** @deprecated Compatibility alias; use HARD_REQUEST_LIMIT. */
export const HARD_MONTHLY_LIMIT = HARD_REQUEST_LIMIT

// Small clock-skew tolerance for stored timestamps in the future.
const FUTURE_SKEW_MS = 5 * 60 * 1000
const STATE_VERSION = 2
const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

function toDate(now = new Date()) {
  const date = now instanceof Date ? new Date(now.getTime()) : new Date(now)
  if (!Number.isFinite(date.getTime())) {
    throw new RangeError('Invalid date supplied to quota core')
  }
  return date
}

function toMs(now = new Date()) {
  return toDate(now).getTime()
}

function corruptState() {
  return { version: STATE_VERSION, corrupted: true, requests: [] }
}

function isValidLegacyPeriod(period) {
  return typeof period === 'string' && PERIOD_PATTERN.test(period)
}

/** UTC period key, e.g. `2027-01` (kept for compatibility; not used by v2 quota). */
export function periodKey(now = new Date()) {
  const date = toDate(now)
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

/** Next UTC month start (kept for compatibility; v2 uses per-request expiry). */
export function resetAt(now = new Date()) {
  const date = toDate(now)
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, 0, 0, 0, 0),
  ).toISOString()
}

export function isValidPeriod(period) {
  return isValidLegacyPeriod(period)
}

/**
 * Normalizes stored state for the rolling window at `now`.
 *
 * - `undefined` / `null`: fresh empty state `{ version: 2, requests: [] }`.
 * - Valid v2 state: timestamps must be finite non-negative numbers; entries
 *   more than the small clock-skew tolerance in the future are corrupt.
 *   Expired entries (`now - ts >= ROLLING_WINDOW_MS`) are dropped, and the
 *   remaining timestamps are sorted ascending.
 * - `{ version: 2, corrupted: true, ... }`: stays corrupt forever (fail closed;
 *   never auto-resets).
 * - Legacy `{ period, used }` with a valid period and finite `used >= 0`:
 *   conservatively synthesizes `ceil(used)` timestamps (capped at `limit`) at
 *   `now`, so existing usage is preserved and blocks for 32 days.
 * - Anything else corrupt -> `{ version: 2, corrupted: true, requests: [] }`.
 */
export function normalizeState(state, now = new Date(), limit = HARD_REQUEST_LIMIT) {
  const nowMs = toMs(now)

  if (state === undefined || state === null) {
    return { version: STATE_VERSION, requests: [] }
  }
  if (typeof state !== 'object' || Array.isArray(state)) {
    return corruptState()
  }

  const record = state

  // A persisted corrupt marker never heals automatically.
  if (record.corrupted === true) {
    return corruptState()
  }

  if (record.version === STATE_VERSION) {
    if (!Array.isArray(record.requests)) {
      return corruptState()
    }
    const requests = []
    for (const value of record.requests) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return corruptState()
      }
      if (value > nowMs + FUTURE_SKEW_MS) {
        return corruptState()
      }
      if (nowMs - value < ROLLING_WINDOW_MS) {
        requests.push(value)
      }
    }
    requests.sort((a, b) => a - b)
    return { version: STATE_VERSION, requests }
  }

  // Legacy monthly state: preserve usage conservatively, never reset it.
  if (
    record.version === undefined &&
    isValidLegacyPeriod(record.period) &&
    typeof record.used === 'number' &&
    Number.isFinite(record.used) &&
    record.used >= 0
  ) {
    const count = Math.min(Math.ceil(record.used), Math.max(0, limit))
    const requests = new Array(count).fill(nowMs)
    return { version: STATE_VERSION, requests }
  }

  return corruptState()
}

/**
 * Builds the public quota object.
 *
 * - `used`: number of requests in the rolling window (clamped to `limit`).
 * - `remaining`: `max(0, limit - used)` (0 for corrupt state).
 * - `resetAt`: ISO time when the oldest in-window request expires
 *   (`oldest + ROLLING_WINDOW_MS`); null when `used === 0` or corrupt.
 * - `period`: always null in v2 (no UTC-month periods).
 * - `corrupted`: true when stored state is corrupt (fail closed).
 */
export function quotaFromState(state, now = new Date(), limit = HARD_REQUEST_LIMIT) {
  const normalized = normalizeState(state, now, limit)
  if (normalized.corrupted) {
    return {
      limit,
      used: limit,
      remaining: 0,
      resetAt: null,
      period: null,
      corrupted: true,
    }
  }
  const windowCount = normalized.requests.length
  const used = Math.min(windowCount, limit)
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    resetAt:
      windowCount === 0
        ? null
        : new Date(normalized.requests[0] + ROLLING_WINDOW_MS).toISOString(),
    period: null,
    corrupted: false,
  }
}

/**
 * Atomically (as a pure step) consumes one request from `state`.
 * - Corrupt state is denied and never appended to.
 * - When `limit` requests are already in the rolling window the request is
 *   denied and the state is left unchanged (no append).
 * - Otherwise `now` is appended (sorted ascending) and the request is allowed.
 */
export function applyConsume(state, now = new Date(), limit = HARD_REQUEST_LIMIT) {
  const nowMs = toMs(now)
  const normalized = normalizeState(state, now, limit)

  if (normalized.corrupted || normalized.requests.length >= limit) {
    return {
      allowed: false,
      state: normalized,
      quota: quotaFromState(normalized, now, limit),
    }
  }

  const requests = [...normalized.requests, nowMs].sort((a, b) => a - b)
  const next = { version: STATE_VERSION, requests }
  return {
    allowed: true,
    state: next,
    quota: quotaFromState(next, now, limit),
  }
}

/**
 * True when no requests remain (or the input is invalid/corrupt, conservatively).
 * Accepts either a state (`{ used }` / v2 requests) or a public quota object.
 */
export function isQuotaExhausted(stateOrQuota, limit = HARD_REQUEST_LIMIT) {
  if (!stateOrQuota || typeof stateOrQuota !== 'object') return true
  if (stateOrQuota.corrupted === true) return true
  if (typeof stateOrQuota.remaining === 'number') {
    return !(stateOrQuota.remaining > 0)
  }
  if (typeof stateOrQuota.used === 'number' && Number.isFinite(stateOrQuota.used)) {
    return stateOrQuota.used >= limit
  }
  if (Array.isArray(stateOrQuota.requests)) {
    return stateOrQuota.requests.length >= limit
  }
  return true
}
