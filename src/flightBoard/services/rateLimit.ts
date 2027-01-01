export const RATE_LIMIT_STORAGE_KEY = 'flightBoard.rateLimit.v1'
/**
 * Monthly server hard cap (80; free tier is 100/month). Usage resets at the
 * start of each calendar month in Asia/Tokyo (JST). Kept under the legacy
 * `MONTHLY_LIMIT` name for compatibility with existing callers/tests.
 */
export const MONTHLY_LIMIT = 80
/** UTC offset for Asia/Tokyo (no DST): JST = UTC + 9 hours. */
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000
export const MANUAL_COOLDOWN_MS = 60_000
export const DEFAULT_AUTO_REFRESH = false
export const AUTO_REFRESH_INTERVAL_MS = 10 * 60 * 1000
export const AUTO_REFRESH_ENV_KEY = 'VITE_FLIGHT_AUTO_REFRESH'

export type TimeInput = number | Date | string

export interface RateLimitState {
  /** JST (Asia/Tokyo) year-month (`YYYY-MM`) of the local fallback counter. */
  month: string
  /** Number of recorded local requests in that local counter month. */
  count: number
  /**
   * Epoch milliseconds of the last recorded fetch (any refresh: mount, auto,
   * or manual), or null. The 60 s cooldown follows this timestamp.
   */
  lastManualFetchAt: number | null
}

function resolveStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

function toEpochMs(value: TimeInput): number {
  if (typeof value === 'number') return value
  if (value instanceof Date) return value.getTime()
  return new Date(value).getTime()
}

function safeNowMs(now: TimeInput): number {
  const ms = toEpochMs(now)
  return Number.isFinite(ms) ? ms : Date.now()
}

/**
 * JST calendar month key (`YYYY-MM`) for `now`. Shifts UTC by +9 hours and
 * reads UTC getters, so `2027-01-31T15:00:00Z` (2027-02-01 00:00 JST) is
 * `2027-02`.
 */
export function getMonthKey(now: TimeInput = Date.now()): string {
  const shifted = new Date(safeNowMs(now) + JST_OFFSET_MS)
  const year = shifted.getUTCFullYear()
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

/**
 * ISO timestamp of the start of the next JST calendar month (day 1 00:00
 * Asia/Tokyo). E.g. any time in Jan 2027 JST -> `2027-01-31T15:00:00.000Z`.
 */
export function nextResetAt(now: TimeInput = Date.now()): string {
  const shifted = new Date(safeNowMs(now) + JST_OFFSET_MS)
  const nextMonthStartJstMs =
    Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, 1) -
    JST_OFFSET_MS
  return new Date(nextMonthStartJstMs).toISOString()
}

interface StoredRateLimitState {
  month: string
  count: number
  lastManualFetchAt: number | null
}

function readStored(storage?: Storage | null): StoredRateLimitState | null {
  const store = resolveStorage(storage)
  if (!store) return null
  let raw: string | null
  try {
    raw = store.getItem(RATE_LIMIT_STORAGE_KEY)
  } catch {
    return null
  }
  if (!raw) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null
  }
  const record = parsed as Record<string, unknown>
  const month = record.month
  const count = record.count
  let lastManualFetchAt: number | null = null

  if (typeof record.lastManualFetchAt === 'number') {
    lastManualFetchAt = Number.isFinite(record.lastManualFetchAt)
      ? record.lastManualFetchAt
      : null
  } else if (typeof record.lastManualFetchAt === 'string') {
    const parsedMs = new Date(record.lastManualFetchAt).getTime()
    lastManualFetchAt = Number.isFinite(parsedMs) ? parsedMs : null
  }

  if (typeof month !== 'string' || !/^\d{4}-\d{2}$/.test(month)) return null
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
    return null
  }

  return { month, count: Math.floor(count), lastManualFetchAt }
}

/**
 * Returns the local fallback counter state for the JST calendar month
 * containing `now`. The server monthly quota is authoritative when active;
 * this counter has no per-request timestamps. A new JST month starts from zero
 * while keeping the last fetch timestamp so the short cooldown still applies
 * across a month boundary.
 */
export function getRateLimitState(
  now: TimeInput = Date.now(),
  storage?: Storage | null,
): RateLimitState {
  const month = getMonthKey(now)
  const stored = readStored(storage)
  if (!stored) {
    return { month, count: 0, lastManualFetchAt: null }
  }
  if (stored.month !== month) {
    return { month, count: 0, lastManualFetchAt: stored.lastManualFetchAt }
  }
  return {
    month,
    count: stored.count,
    lastManualFetchAt: stored.lastManualFetchAt,
  }
}

export function isInCooldown(
  now: TimeInput = Date.now(),
  storage?: Storage | null,
): boolean {
  const state = getRateLimitState(now, storage)
  if (state.lastManualFetchAt === null) return false
  const elapsed = safeNowMs(now) - state.lastManualFetchAt
  return elapsed < MANUAL_COOLDOWN_MS
}

export function cooldownRemainingMs(
  now: TimeInput = Date.now(),
  storage?: Storage | null,
): number {
  const state = getRateLimitState(now, storage)
  if (state.lastManualFetchAt === null) return 0
  const elapsed = safeNowMs(now) - state.lastManualFetchAt
  return Math.max(0, MANUAL_COOLDOWN_MS - elapsed)
}

export function remainingQuota(
  now: TimeInput = Date.now(),
  monthlyLimit: number = MONTHLY_LIMIT,
  storage?: Storage | null,
): number {
  const state = getRateLimitState(now, storage)
  return Math.max(0, monthlyLimit - state.count)
}

/**
 * True when a request may be sent: local quota remains and the cooldown (60s)
 * has elapsed since the last recorded fetch (any refresh).
 */
export function canFetch(
  now: TimeInput = Date.now(),
  monthlyLimit: number = MONTHLY_LIMIT,
  storage?: Storage | null,
): boolean {
  if (!(monthlyLimit > 0)) return false
  const state = getRateLimitState(now, storage)
  if (state.count >= monthlyLimit) return false
  if (isInCooldown(now, storage)) return false
  return true
}

/**
 * Records one proxy request in the local counter and stamps the fetch time
 * (`lastManualFetchAt`, despite the legacy name, records every fetch: mount,
 * auto refresh, and manual refresh). The 60 s cooldown follows the last fetch.
 * Callers should invoke this for each direction fetched (one request each).
 */
export function recordFetch(
  now: TimeInput = Date.now(),
  storage?: Storage | null,
): RateLimitState {
  const store = resolveStorage(storage)
  const ms = safeNowMs(now)
  const state = getRateLimitState(now, store)
  const next: StoredRateLimitState = {
    month: state.month,
    count: state.count + 1,
    // Last fetch time for the cooldown (stamped on every refresh, not only manual).
    lastManualFetchAt: ms,
  }
  if (store) {
    try {
      store.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage unavailable; quota tracking degrades gracefully.
    }
  }
  return next
}

export function clearRateLimit(storage?: Storage | null): void {
  const store = resolveStorage(storage)
  if (!store) return
  try {
    store.removeItem(RATE_LIMIT_STORAGE_KEY)
  } catch {
    // Ignore storage access errors.
  }
}

/** Auto-refresh is opt-in only; enabled when VITE_FLIGHT_AUTO_REFRESH === '1'. */
export function isAutoRefreshEnabled(
  flag: string | undefined = import.meta.env.VITE_FLIGHT_AUTO_REFRESH,
): boolean {
  return flag === '1'
}
