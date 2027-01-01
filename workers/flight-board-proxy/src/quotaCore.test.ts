import {
  HARD_MONTHLY_LIMIT,
  HARD_REQUEST_LIMIT,
  ROLLING_WINDOW_MS,
  applyConsume,
  isQuotaExhausted,
  normalizeState,
  quotaFromState,
} from './quotaCore.js'

const DAY = 24 * 60 * 60 * 1000
const T0 = new Date('2027-01-15T12:00:00.000Z')
const T0_MS = T0.getTime()
const at = (offsetMs: number) => new Date(T0_MS + offsetMs)
const iso = (offsetMs: number) => new Date(offsetMs).toISOString()

describe('quotaCore rolling window constants and empty state', () => {
  it('exposes the rolling 32-day window and 80 request limit (with legacy alias)', () => {
    expect(ROLLING_WINDOW_MS).toBe(32 * DAY)
    expect(HARD_REQUEST_LIMIT).toBe(80)
    expect(HARD_MONTHLY_LIMIT).toBe(80)
  })

  it('treats undefined and null state as empty rolling state', () => {
    expect(normalizeState(undefined, T0)).toEqual({ version: 2, requests: [] })
    expect(normalizeState(null, T0)).toEqual({ version: 2, requests: [] })
    const quota = {
      limit: 80,
      used: 0,
      remaining: 80,
      resetAt: null,
      period: null,
      corrupted: false,
    }
    expect(quotaFromState(undefined, T0)).toEqual(quota)
    expect(quotaFromState(null, T0)).toEqual(quota)
  })

  it('consumes one request and reports resetAt as oldest timestamp + 32 days', () => {
    const first = applyConsume(undefined, T0)
    expect(first.allowed).toBe(true)
    expect(first.state).toEqual({ version: 2, requests: [T0_MS] })
    expect(first.quota).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: iso(T0_MS + ROLLING_WINDOW_MS),
      period: null,
      corrupted: false,
    })

    const oneHourLater = at(60 * 60 * 1000)
    const second = applyConsume(first.state, oneHourLater)
    expect(second.allowed).toBe(true)
    expect(second.state.requests).toEqual([T0_MS, oneHourLater.getTime()])
    expect(second.quota.used).toBe(2)
    expect(second.quota.remaining).toBe(78)
    // resetAt is governed by the oldest in-window request.
    expect(second.quota.resetAt).toBe(iso(T0_MS + ROLLING_WINDOW_MS))
  })
})

describe('quotaCore 79th / 80th / 81st request', () => {
  it('allows 79 and 80, denies 81 without appending, and keeps resetAt on oldest', () => {
    let state: { version: number; requests: number[] } | undefined
    for (let i = 1; i <= 79; i += 1) {
      const result = applyConsume(state, at(i * 1000))
      expect(result.allowed).toBe(true)
      expect(result.quota.used).toBe(i)
      state = result.state as { version: number; requests: number[] }
    }

    const eightieth = applyConsume(state, at(80 * 1000))
    expect(eightieth.allowed).toBe(true)
    expect(eightieth.quota).toEqual({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: iso(T0_MS + 1000 + ROLLING_WINDOW_MS),
      period: null,
      corrupted: false,
    })
    expect(eightieth.state.requests).toHaveLength(80)
    expect(isQuotaExhausted(eightieth.state)).toBe(true)
    expect(isQuotaExhausted(eightieth.quota)).toBe(true)

    const eightyFirst = applyConsume(eightieth.state, at(81 * 1000))
    expect(eightyFirst.allowed).toBe(false)
    expect(eightyFirst.state.requests).toEqual(eightieth.state.requests)
    expect(eightyFirst.quota).toMatchObject({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: iso(T0_MS + 1000 + ROLLING_WINDOW_MS),
      period: null,
      corrupted: false,
    })
  })
})

describe('quotaCore date/month crossing and 32-day expiry', () => {
  it('does not reset across a date or UTC month boundary', () => {
    const jan31 = new Date('2027-01-31T23:59:00.000Z')
    let state: { version: number; requests: number[] } | undefined
    for (let i = 0; i < 80; i += 1) {
      const result = applyConsume(state, new Date(jan31.getTime() + i * 1000))
      expect(result.allowed).toBe(true)
      state = result.state as { version: number; requests: number[] }
    }
    const feb1 = new Date('2027-02-01T00:00:00.000Z')
    const denied = applyConsume(state, feb1)
    expect(denied.allowed).toBe(false)
    expect(denied.quota.used).toBe(80)
    expect(denied.quota.period).toBeNull()

    // Crossing a calendar day is not a reset either.
    const dayBefore = new Date('2027-01-15T23:59:59.000Z')
    const first = applyConsume(undefined, dayBefore)
    const nextDay = applyConsume(first.state, new Date('2027-01-16T00:00:01.000Z'))
    expect(nextDay.allowed).toBe(true)
    expect(nextDay.quota.used).toBe(2)
  })

  it('expires each request exactly 32 days after its own timestamp', () => {
    const state = { version: 2, requests: [T0_MS, T0_MS + DAY] }
    // 1 ms before the first request expires: both still count.
    const justBefore = quotaFromState(state, at(ROLLING_WINDOW_MS - 1))
    expect(justBefore).toMatchObject({ used: 2, remaining: 78 })
    expect(justBefore.resetAt).toBe(iso(T0_MS + ROLLING_WINDOW_MS))

    // Exactly at the window boundary the first request has expired.
    const atBoundary = quotaFromState(state, at(ROLLING_WINDOW_MS))
    expect(atBoundary).toMatchObject({ used: 1, remaining: 79 })
    expect(atBoundary.resetAt).toBe(iso(T0_MS + DAY + ROLLING_WINDOW_MS))

    const normalized = normalizeState(state, at(ROLLING_WINDOW_MS))
    expect(normalized).toEqual({ version: 2, requests: [T0_MS + DAY] })

    const consumed = applyConsume(state, at(ROLLING_WINDOW_MS))
    expect(consumed.allowed).toBe(true)
    expect(consumed.state.requests).toEqual([T0_MS + DAY, T0_MS + ROLLING_WINDOW_MS])
    expect(consumed.quota.used).toBe(2)
  })

  it('unblocks a previously exhausted window as old requests roll off', () => {
    const requests = Array.from({ length: 80 }, (_, i) => T0_MS + i)
    const exhausted = { version: 2, requests }
    // 32 days after the first timestamp, one slot frees up.
    const freedAt = new Date(T0_MS + ROLLING_WINDOW_MS)
    const result = applyConsume(exhausted, freedAt)
    expect(result.allowed).toBe(true)
    expect(result.quota.used).toBe(80)
    expect(result.quota.remaining).toBe(0)
    // Oldest remaining is T0+1ms, so the next reset is T0+1ms+32d.
    expect(result.quota.resetAt).toBe(iso(T0_MS + 1 + ROLLING_WINDOW_MS))

    // 32 days after the last timestamp, all original 80 have expired.
    const allExpired = normalizeState(exhausted, new Date(T0_MS + 79 + ROLLING_WINDOW_MS))
    expect(allExpired).toEqual({ version: 2, requests: [] })
  })

  it('normalizes unsorted input, drops expired timestamps and never exceeds 80 in any 31-day span', () => {
    const now = at(40 * DAY)
    const normalized = normalizeState(
      {
        version: 2,
        requests: [
          now.getTime() - 30 * DAY,
          now.getTime() - 40 * DAY, // expired
          now.getTime() - 1 * DAY,
          now.getTime() - 10 * DAY,
        ],
      },
      now,
    )
    expect(normalized.requests).toEqual([
      now.getTime() - 30 * DAY,
      now.getTime() - 10 * DAY,
      now.getTime() - 1 * DAY,
    ])

    // Simulate consuming up to 5 requests per day for 90 days and verify the
    // invariant: any contiguous 31-day span has <= 80 stored requests.
    let state: { version: number; requests: number[] } | undefined
    for (let day = 0; day < 90; day += 1) {
      for (let k = 0; k < 5; k += 1) {
        const when = new Date(T0_MS + day * DAY + k * 60_000)
        const result = applyConsume(state, when)
        if (result.allowed) state = result.state as typeof state
      }
    }
    const requests = state?.requests ?? []
    for (const ts of requests) {
      const inSpan = requests.filter((other) => other >= ts && other - ts < 31 * DAY)
      expect(inSpan.length).toBeLessThanOrEqual(80)
    }
  })
})

describe('quotaCore legacy monthly state handling', () => {
  it('preserves legacy { period, used } by synthesizing timestamps at now (never resets)', () => {
    const legacy = { period: '2026-12', used: 5 }
    const normalized = normalizeState(legacy, T0)
    expect(normalized).toEqual({ version: 2, requests: Array(5).fill(T0_MS) })
    expect(quotaFromState(legacy, T0)).toEqual({
      limit: 80,
      used: 5,
      remaining: 75,
      resetAt: iso(T0_MS + ROLLING_WINDOW_MS),
      period: null,
      corrupted: false,
    })

    const next = applyConsume(legacy, T0)
    expect(next.allowed).toBe(true)
    expect(next.quota.used).toBe(6)
    expect(next.quota.remaining).toBe(74)

    // Once migrated/persisted as v2, the synthesized history expires after 32 days.
    const migrated = normalizeState(legacy, T0)
    const afterWindow = new Date(T0_MS + ROLLING_WINDOW_MS)
    expect(normalizeState(migrated, afterWindow)).toEqual({ version: 2, requests: [] })
  })

  it('treats legacy used >= 80 as blocked for 32 days from migration', () => {
    for (const used of [80, 120]) {
      const legacy = { period: '2027-01', used }
      expect(quotaFromState(legacy, T0)).toMatchObject({
        limit: 80,
        used: 80,
        remaining: 0,
        corrupted: false,
      })
      const denied = applyConsume(legacy, T0)
      expect(denied.allowed).toBe(false)
      expect(denied.state.requests).toHaveLength(80)
      // Still blocked just before 32 days (using the migrated v2 state).
      const stillBlocked = applyConsume(denied.state, at(ROLLING_WINDOW_MS - 1))
      expect(stillBlocked.allowed).toBe(false)
      // Allowed once 32 days have elapsed since migration.
      const unblocked = applyConsume(denied.state, at(ROLLING_WINDOW_MS))
      expect(unblocked.allowed).toBe(true)
      expect(unblocked.quota.used).toBe(1)
    }
  })

  it('uses ceil for fractional legacy used and handles used 0', () => {
    expect(normalizeState({ period: '2027-01', used: 0 }, T0)).toEqual({
      version: 2,
      requests: [],
    })
    expect(normalizeState({ period: '2027-01', used: 1.2 }, T0)).toEqual({
      version: 2,
      requests: [T0_MS, T0_MS],
    })
  })
})

describe('quotaCore corrupt state fails closed forever', () => {
  const corruptStates: unknown[] = [
    'garbage',
    42,
    [],
    {},
    { period: '2027-1', used: 0 },
    { period: '2027-13', used: 0 },
    { period: '2027-01', used: -1 },
    { period: '2027-01', used: Number.NaN },
    { period: '2027-01', used: '3' },
    { period: '2027-01' },
    { used: 1 },
    { version: 1, period: '2027-01', used: 0 },
    { version: 2 },
    { version: 2, requests: null },
    { version: 2, requests: 'nope' },
    { version: 2, requests: [T0_MS, Number.NaN] },
    { version: 2, requests: [T0_MS, -1] },
    { version: 2, requests: [T0_MS, '1'] },
    { version: 2, requests: [T0_MS + 10 * 60 * 1000] }, // too far in the future
    { version: 2, corrupted: true, requests: [] },
  ]

  it('maps every corrupt state to the fail-closed marker and denies consumption', () => {
    for (const corrupt of corruptStates) {
      const normalized = normalizeState(corrupt, T0)
      expect(normalized).toEqual({ version: 2, corrupted: true, requests: [] })
      expect(quotaFromState(corrupt, T0)).toEqual({
        limit: 80,
        used: 80,
        remaining: 0,
        resetAt: null,
        period: null,
        corrupted: true,
      })
      const result = applyConsume(corrupt, T0)
      expect(result.allowed).toBe(false)
      expect(result.state).toEqual({ version: 2, corrupted: true, requests: [] })
      expect(result.quota.remaining).toBe(0)
      expect(result.quota.resetAt).toBeNull()
    }
  })

  it('never auto-resets a persisted corrupt marker (even 32+ days later)', () => {
    const marker = { version: 2, corrupted: true, requests: [] }
    const farFuture = at(100 * DAY)
    expect(normalizeState(marker, farFuture)).toEqual(marker)
    expect(applyConsume(marker, farFuture).allowed).toBe(false)
    expect(quotaFromState(marker, farFuture)).toMatchObject({
      used: 80,
      remaining: 0,
      resetAt: null,
      corrupted: true,
    })
  })

  it('accepts small future clock skew within tolerance', () => {
    const futureWithinSkew = T0_MS + 60_000
    expect(normalizeState({ version: 2, requests: [futureWithinSkew] }, T0)).toEqual({
      version: 2,
      requests: [futureWithinSkew],
    })
  })
})

describe('quotaCore explicit limit and isQuotaExhausted', () => {
  it('supports an explicit limit parameter', () => {
    const first = applyConsume(undefined, T0, 2)
    expect(first.quota).toEqual({
      limit: 2,
      used: 1,
      remaining: 1,
      resetAt: iso(T0_MS + ROLLING_WINDOW_MS),
      period: null,
      corrupted: false,
    })
    const second = applyConsume(first.state, at(1000), 2)
    expect(second.allowed).toBe(true)
    expect(second.quota.used).toBe(2)
    expect(second.quota.remaining).toBe(0)
    const third = applyConsume(second.state, at(2000), 2)
    expect(third.allowed).toBe(false)
    expect(third.state).toEqual(second.state)
  })

  it('isQuotaExhausted reflects remaining/used/requests and fails closed on invalid input', () => {
    expect(isQuotaExhausted({ version: 2, requests: [T0_MS] })).toBe(false)
    expect(isQuotaExhausted({ version: 2, requests: Array(80).fill(T0_MS) })).toBe(true)
    expect(isQuotaExhausted({ version: 2, corrupted: true, requests: [] })).toBe(true)
    expect(isQuotaExhausted({ used: 79 })).toBe(false)
    expect(isQuotaExhausted({ used: 80 })).toBe(true)
    expect(isQuotaExhausted({ remaining: 1 })).toBe(false)
    expect(isQuotaExhausted({ remaining: 0 })).toBe(true)
    expect(isQuotaExhausted(undefined)).toBe(true)
    expect(isQuotaExhausted(null)).toBe(true)
    expect(isQuotaExhausted({ used: Number.NaN })).toBe(true)
  })
})
