// Pure monthly quota logic for the flight-board proxy.
//
// Quota resets on the 1st day of every calendar month at 00:00 Asia/Tokyo
// (JST, UTC+9, no daylight saving).
//
// State (v3): `{ version: 3, month: 'YYYY-MM', used: number }` (JST month key).
// At most HARD_REQUEST_LIMIT (80) requests are allowed per JST calendar month.
//
// Migration:
// - v2 `{ version: 2, requests: number[] }`: only timestamps whose JST month
//   equals the current JST month are counted (older months are ignored).
// - Legacy `{ period, used }`: usage is conservatively carried into the
//   current JST month (never reset/increased).
// - Corrupt state fails closed forever (never auto-resets); recovery is a
//   manual operation on the Durable Object storage key `quotaState`.

export const HARD_REQUEST_LIMIT = 80
/** @deprecated Compatibility alias; use HARD_REQUEST_LIMIT. */
export const HARD_MONTHLY_LIMIT = HARD_REQUEST_LIMIT
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000

// Small clock-skew tolerance for stored timestamps in the future.
const FUTURE_SKEW_MS = 5 * 60 * 1000
const STATE_VERSION = 3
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

function jstDate(ms) {
  return new Date(ms + JST_OFFSET_MS)
}

/** JST calendar month key for `now`, e.g. `2027-01`. */
export function jstPeriodKey(now = new Date()) {
  const date = jstDate(toMs(now))
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

/** Compatibility export: the quota period is the JST calendar month. */
export const periodKey = jstPeriodKey

/** ISO timestamp of the next JST month start (1st day 00:00 Asia/Tokyo). */
export function nextJstResetAt(now = new Date()) {
  const shifted = jstDate(toMs(now))
  const year = shifted.getUTCFullYear()
  const monthIndex = shifted.getUTCMonth()
  const nextMonthStartUtcMs = Date.UTC(year, monthIndex + 1, 1, 0, 0, 0, 0) - JST_OFFSET_MS
  return new Date(nextMonthStartUtcMs).toISOString()
}

/** Compatibility export: same as nextJstResetAt. */
export const resetAt = nextJstResetAt

export function isValidPeriod(period) {
  return typeof period === 'string' && PERIOD_PATTERN.test(period)
}

function corruptState(now, limit) {
  return {
    version: STATE_VERSION,
    month: jstPeriodKey(now),
    used: Math.max(0, Math.floor(limit)),
    corrupted: true,
  }
}

function normalizeLimit(limit) {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit < 0) {
    return 0
  }
  return Math.floor(limit)
}

/**
 * Normalizes stored state for the JST calendar month containing `now`.
 *
 * - `undefined` / `null`: fresh empty v3 state for the current JST month.
 * - Any `{ corrupted: true }`: stays corrupt forever (fail closed, never
 *   auto-resets, even across month boundaries).
 * - v3 `{ version: 3, month, used }`: valid month key and finite `used >= 0`.
 *   Same month keeps usage (`floor(used)` clamped to `limit`); a different
 *   month is a monthly reset to `used: 0`.
 * - v2 `{ version: 2, requests: number[] }`: timestamps must be finite
 *   non-negative numbers not more than the clock-skew tolerance in the future.
 *   Only timestamps whose JST month equals the current JST month are counted
 *   (capped at `limit`) and migrated to v3.
 * - Legacy `{ period, used }` (version undefined, valid month period, finite
 *   `used >= 0`): conservatively carried into the current JST month as
 *   `min(ceil(used), limit)` regardless of the stored period.
 * - Anything else is corrupt and becomes the persistable corrupt marker.
 */
export function normalizeState(state, now = new Date(), limit = HARD_REQUEST_LIMIT) {
  const nowMs = toMs(now)
  const currentMonth = jstPeriodKey(now)
  const max = normalizeLimit(limit)

  if (state === undefined || state === null) {
    return { version: STATE_VERSION, month: currentMonth, used: 0 }
  }
  if (typeof state !== 'object' || Array.isArray(state)) {
    return corruptState(now, max)
  }

  const record = state

  // A persisted corrupt marker never heals automatically (not even in a new month).
  if (record.corrupted === true) {
    return corruptState(now, max)
  }

  if (record.version === STATE_VERSION) {
    if (
      !isValidPeriod(record.month) ||
      typeof record.used !== 'number' ||
      !Number.isFinite(record.used) ||
      record.used < 0
    ) {
      return corruptState(now, max)
    }
    if (record.month !== currentMonth) {
      return { version: STATE_VERSION, month: currentMonth, used: 0 }
    }
    return {
      version: STATE_VERSION,
      month: currentMonth,
      used: Math.min(Math.floor(record.used), max),
    }
  }

  if (record.version === 2) {
    if (!Array.isArray(record.requests)) {
      return corruptState(now, max)
    }
    let count = 0
    for (const value of record.requests) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return corruptState(now, max)
      }
      if (value > nowMs + FUTURE_SKEW_MS) {
        return corruptState(now, max)
      }
      if (jstPeriodKey(new Date(value)) === currentMonth) {
        count += 1
      }
    }
    return {
      version: STATE_VERSION,
      month: currentMonth,
      used: Math.min(count, max),
    }
  }

  // Legacy monthly state: preserve usage conservatively, never reset/increase.
  if (
    record.version === undefined &&
    isValidPeriod(record.period) &&
    typeof record.used === 'number' &&
    Number.isFinite(record.used) &&
    record.used >= 0
  ) {
    return {
      version: STATE_VERSION,
      month: currentMonth,
      used: Math.min(Math.ceil(record.used), max),
    }
  }

  return corruptState(now, max)
}

/**
 * Builds the public quota object for `now`'s JST month.
 *
 * - `used`: requests consumed in the current JST month (clamped to `limit`).
 * - `remaining`: `max(0, limit - used)` (0 for corrupt state).
 * - `resetAt`: ISO timestamp of the next JST month start (1st 00:00 JST),
 *   or `null` when corrupt.
 * - `period`: current JST month key (`YYYY-MM`).
 * - `corrupted`: true when stored state is corrupt (fail closed).
 */
export function quotaFromState(state, now = new Date(), limit = HARD_REQUEST_LIMIT) {
  const normalized = normalizeState(state, now, limit)
  const period = jstPeriodKey(now)
  if (normalized.corrupted) {
    return {
      limit,
      used: limit,
      remaining: 0,
      resetAt: null,
      period,
      corrupted: true,
    }
  }
  const used = Math.min(normalized.used, limit)
  return {
    limit,
    used,
    remaining: Math.max(0, limit - used),
    resetAt: nextJstResetAt(now),
    period,
    corrupted: false,
  }
}

/**
 * Atomically (as a pure step) consumes one request from `state`.
 * - Corrupt state is denied and stays the persisted corrupt marker.
 * - When `limit` requests are already used in the current JST month the
 *   request is denied and the normalized state is left unchanged.
 * - A new JST month starts from 0 (via normalize) and then increments to 1.
 */
export function applyConsume(state, now = new Date(), limit = HARD_REQUEST_LIMIT) {
  const normalized = normalizeState(state, now, limit)

  if (normalized.corrupted || normalized.used >= limit) {
    return {
      allowed: false,
      state: normalized,
      quota: quotaFromState(normalized, now, limit),
    }
  }

  const next = {
    version: STATE_VERSION,
    month: jstPeriodKey(now),
    used: normalized.used + 1,
  }
  return {
    allowed: true,
    state: next,
    quota: quotaFromState(next, now, limit),
  }
}

/**
 * True when no requests remain (or the input is invalid/corrupt, conservatively).
 * Accepts either a state (`{ used }` / legacy `requests`) or a public quota object.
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
