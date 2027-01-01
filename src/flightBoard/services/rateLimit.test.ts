import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUTO_REFRESH_INTERVAL_MS,
  DEFAULT_AUTO_REFRESH,
  MANUAL_COOLDOWN_MS,
  MONTHLY_LIMIT,
  RATE_LIMIT_STORAGE_KEY,
  canFetch,
  clearRateLimit,
  cooldownRemainingMs,
  getMonthKey,
  getRateLimitState,
  isAutoRefreshEnabled,
  isInCooldown,
  nextResetAt,
  recordFetch,
  remainingQuota,
} from './rateLimit'

const T0 = '2027-01-15T00:00:00.000Z'
const T0_MS = Date.parse(T0)

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('rate limit constants', () => {
  it('matches the free Aviationstack quota policy', () => {
    expect(RATE_LIMIT_STORAGE_KEY).toBe('flightBoard.rateLimit.v1')
    expect(MONTHLY_LIMIT).toBe(80)
    expect(MANUAL_COOLDOWN_MS).toBe(60_000)
    expect(DEFAULT_AUTO_REFRESH).toBe(false)
    expect(AUTO_REFRESH_INTERVAL_MS).toBe(10 * 60 * 1000)
  })
})

describe('initial state and quota helpers', () => {
  it('allows fetching with full quota before any request', () => {
    expect(canFetch(T0)).toBe(true)
    expect(remainingQuota(T0)).toBe(80)
    expect(getRateLimitState(T0)).toEqual({
      month: '2027-01',
      count: 0,
      lastManualFetchAt: null,
    })
    expect(isInCooldown(T0)).toBe(false)
    expect(cooldownRemainingMs(T0)).toBe(0)
  })

  it('computes the month key as a JST (Asia/Tokyo) calendar month', () => {
    expect(getMonthKey('2027-01-01T00:00:00.000Z')).toBe('2027-01')
    expect(getMonthKey('2027-01-31T14:59:59.999Z')).toBe('2027-01')
    // 2027-01-31T15:00:00Z is 2027-02-01 00:00 JST even though UTC is Jan.
    expect(getMonthKey('2027-01-31T15:00:00.000Z')).toBe('2027-02')
    expect(getMonthKey('2027-02-01T00:00:00.000Z')).toBe('2027-02')
    // Year rollover happens at 2027-12-31T15:00:00Z (2028-01-01 00:00 JST).
    expect(getMonthKey('2027-12-31T14:59:59.999Z')).toBe('2027-12')
    expect(getMonthKey('2027-12-31T15:00:00.000Z')).toBe('2028-01')
    expect(getMonthKey(new Date('2027-12-31T14:59:59.999Z'))).toBe('2027-12')
    expect(getMonthKey(Date.parse('2027-03-15T12:00:00.000Z'))).toBe('2027-03')
  })

  it('computes the next reset timestamp as the start of the next JST month', () => {
    expect(nextResetAt('2027-01-15T00:00:00.000Z')).toBe(
      '2027-01-31T15:00:00.000Z',
    )
    expect(nextResetAt('2027-01-31T14:59:59.999Z')).toBe(
      '2027-01-31T15:00:00.000Z',
    )
    // Already Feb 1 00:00 JST -> next reset is Mar 1 00:00 JST.
    expect(nextResetAt('2027-01-31T15:00:00.000Z')).toBe(
      '2027-02-28T15:00:00.000Z',
    )
    expect(nextResetAt(new Date('2027-02-01T00:00:00.000Z'))).toBe(
      '2027-02-28T15:00:00.000Z',
    )
    // Year rollover: Dec 2027 JST -> Jan 1 2028 00:00 JST.
    expect(nextResetAt(Date.parse('2027-12-31T14:59:59.999Z'))).toBe(
      '2027-12-31T15:00:00.000Z',
    )
    // Leap year: Feb 2028 JST -> Mar 1 2028 00:00 JST.
    expect(nextResetAt('2028-02-29T00:00:00.000Z')).toBe(
      '2028-02-29T15:00:00.000Z',
    )
  })
})

describe('recordFetch and manual cooldown', () => {
  it('increments the count and persists state to localStorage', () => {
    const state = recordFetch(T0)
    expect(state).toEqual({
      month: '2027-01',
      count: 1,
      lastManualFetchAt: T0_MS,
    })
    expect(getRateLimitState(T0).count).toBe(1)
    expect(remainingQuota(T0)).toBe(79)

    const raw = localStorage.getItem(RATE_LIMIT_STORAGE_KEY)
    expect(raw).not.toBeNull()
    expect(JSON.parse(raw ?? '{}')).toMatchObject({
      month: '2027-01',
      count: 1,
      lastManualFetchAt: T0_MS,
    })
  })

  it('blocks fetching during the 60 second cooldown and allows it afterwards', () => {
    recordFetch(T0)

    expect(canFetch(T0)).toBe(false)
    expect(canFetch(T0_MS + 59_999)).toBe(false)
    expect(isInCooldown(T0_MS + 59_999)).toBe(true)
    expect(cooldownRemainingMs(T0_MS + 59_999)).toBe(1)

    expect(canFetch(T0_MS + 60_000)).toBe(true)
    expect(isInCooldown(T0_MS + 60_000)).toBe(false)
    expect(cooldownRemainingMs(T0_MS + 60_000)).toBe(0)
  })

  it('counts requests and refreshes the cooldown timestamp on each recordFetch', () => {
    recordFetch(T0)
    recordFetch(T0_MS + 60_000)
    recordFetch(T0_MS + 120_000)
    expect(getRateLimitState(T0_MS + 130_000).count).toBe(3)
    expect(remainingQuota(T0_MS + 130_000)).toBe(77)
    expect(canFetch(T0_MS + 130_000)).toBe(false)
    expect(canFetch(T0_MS + 180_000)).toBe(true)
  })

  it('accepts Date and ISO string inputs', () => {
    recordFetch(new Date(T0))
    expect(canFetch(new Date(T0_MS + 30_000))).toBe(false)
    expect(canFetch(new Date(T0_MS + 60_000))).toBe(true)
    expect(remainingQuota(new Date(T0_MS + 60_000))).toBe(79)
    expect(canFetch(T0)).toBe(false)
    expect(isInCooldown(T0)).toBe(true)
  })
})

describe('monthly quota', () => {
  it('blocks fetching once the monthly limit is reached even after cooldown', () => {
    for (let i = 0; i < 80; i += 1) {
      recordFetch(T0 + i * MANUAL_COOLDOWN_MS)
    }
    const afterCooldown = T0 + 80 * MANUAL_COOLDOWN_MS
    expect(getRateLimitState(afterCooldown).count).toBe(80)
    expect(remainingQuota(afterCooldown)).toBe(0)
    expect(canFetch(afterCooldown)).toBe(false)
  })

  it('respects a custom monthly limit', () => {
    recordFetch(T0)
    recordFetch(T0_MS + 60_000)
    expect(canFetch(T0_MS + 120_000, 2)).toBe(false)
    expect(canFetch(T0_MS + 120_000, 3)).toBe(true)
    expect(remainingQuota(T0_MS + 120_000, 2)).toBe(0)
    expect(remainingQuota(T0_MS + 120_000, 5)).toBe(3)
    expect(canFetch(T0_MS + 120_000, 0)).toBe(false)
  })

  it('resets the count at the JST month boundary but keeps a recent cooldown', () => {
    // 2027-01-31T14:59:30Z = 2027-01-31 23:59:30 JST.
    const janEnd = '2027-01-31T14:59:30.000Z'
    const janEndMs = Date.parse(janEnd)
    recordFetch(janEnd)

    // 40s later is 2027-02-01 00:00:10 JST (still Jan 31 in UTC).
    const febSoon = janEndMs + 40_000
    const state = getRateLimitState(febSoon)
    expect(state.month).toBe('2027-02')
    expect(state.count).toBe(0)
    expect(remainingQuota(febSoon)).toBe(80)
    expect(isInCooldown(febSoon)).toBe(true)
    expect(canFetch(febSoon)).toBe(false)

    const febAfterCooldown = janEndMs + 60_000
    expect(isInCooldown(febAfterCooldown)).toBe(false)
    expect(canFetch(febAfterCooldown)).toBe(true)
  })

  it('keeps January JST during the last UTC day before the JST month boundary', () => {
    recordFetch('2027-01-31T14:59:00.000Z') // 23:59 JST
    expect(getRateLimitState('2027-01-31T14:59:30.000Z')).toMatchObject({
      month: '2027-01',
      count: 1,
    })
    expect(remainingQuota('2027-01-31T14:59:30.000Z')).toBe(79)

    expect(getRateLimitState('2027-01-31T15:00:00.000Z')).toMatchObject({
      month: '2027-02',
      count: 0,
    })
    expect(remainingQuota('2027-01-31T15:00:00.000Z')).toBe(80)
  })

  it('starts a new JST month count from zero on the next recorded fetch', () => {
    recordFetch('2027-01-31T14:59:00.000Z') // 2027-01-31 23:59 JST
    const state = recordFetch('2027-01-31T15:00:00.000Z') // 2027-02-01 00:00 JST
    expect(state).toEqual({
      month: '2027-02',
      count: 1,
      lastManualFetchAt: Date.parse('2027-01-31T15:00:00.000Z'),
    })
    expect(remainingQuota('2027-01-31T15:05:00.000Z')).toBe(79)
  })
})

describe('storage robustness', () => {
  it('recovers from corrupt stored data', () => {
    localStorage.setItem(RATE_LIMIT_STORAGE_KEY, '{bad')
    expect(getRateLimitState(T0)).toEqual({
      month: '2027-01',
      count: 0,
      lastManualFetchAt: null,
    })
    expect(canFetch(T0)).toBe(true)

    localStorage.setItem(RATE_LIMIT_STORAGE_KEY, JSON.stringify({ month: 'oops', count: -5 }))
    expect(getRateLimitState(T0).count).toBe(0)
  })

  it('clears stored state', () => {
    recordFetch(T0)
    clearRateLimit()
    expect(localStorage.getItem(RATE_LIMIT_STORAGE_KEY)).toBeNull()
    expect(getRateLimitState(T0).count).toBe(0)
    expect(canFetch(T0)).toBe(true)
  })

  it('handles unavailable storage without throwing', () => {
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('blocked')
      }),
      setItem: vi.fn(() => {
        throw new Error('blocked')
      }),
      removeItem: vi.fn(() => {
        throw new Error('blocked')
      }),
    } as unknown as Storage

    expect(getRateLimitState(T0, throwingStorage).count).toBe(0)
    expect(canFetch(T0, 100, throwingStorage)).toBe(true)
    expect(() => recordFetch(T0, throwingStorage)).not.toThrow()
    expect(() => clearRateLimit(throwingStorage)).not.toThrow()
    expect(getRateLimitState(T0, null).count).toBe(0)
    expect(() => recordFetch(T0, null)).not.toThrow()
    expect(() => clearRateLimit(null)).not.toThrow()
  })
})

describe('auto refresh policy', () => {
  it('is disabled by default and only enabled by the exact flag 1', () => {
    vi.stubEnv('VITE_FLIGHT_AUTO_REFRESH', '')
    expect(isAutoRefreshEnabled()).toBe(false)
    expect(isAutoRefreshEnabled(undefined)).toBe(false)
    expect(isAutoRefreshEnabled('')).toBe(false)
    expect(isAutoRefreshEnabled('0')).toBe(false)
    expect(isAutoRefreshEnabled('true')).toBe(false)
    expect(isAutoRefreshEnabled('1')).toBe(true)
    expect(isAutoRefreshEnabled(' 1')).toBe(false)

    vi.stubEnv('VITE_FLIGHT_AUTO_REFRESH', '1')
    expect(isAutoRefreshEnabled()).toBe(true)
  })
})
