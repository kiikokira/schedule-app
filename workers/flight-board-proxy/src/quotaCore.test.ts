import * as quotaCore from './quotaCore.js'
import {
  HARD_MONTHLY_LIMIT,
  HARD_REQUEST_LIMIT,
  JST_OFFSET_MS,
  applyConsume,
  isQuotaExhausted,
  jstPeriodKey,
  nextJstResetAt,
  normalizeState,
  periodKey,
  quotaFromState,
  resetAt,
} from './quotaCore.js'

const T0 = new Date('2027-01-15T12:00:00.000Z') // 2027-01-15 21:00 JST
const JAN_RESET = '2027-01-31T15:00:00.000Z' // 2027-02-01 00:00 JST
const FEB_RESET = '2027-02-28T15:00:00.000Z' // 2027-03-01 00:00 JST

type QuotaState = { version: number; month: string; used: number; corrupted?: boolean }

describe('quotaCore monthly JST constants and period helpers', () => {
  it('exposes the 80 request/month limit, alias and JST offset; no rolling window', () => {
    expect(HARD_REQUEST_LIMIT).toBe(80)
    expect(HARD_MONTHLY_LIMIT).toBe(80)
    expect(JST_OFFSET_MS).toBe(9 * 60 * 60 * 1000)
    expect('ROLLING_WINDOW_MS' in quotaCore).toBe(false)
    expect(periodKey).toBe(jstPeriodKey)
    expect(resetAt).toBe(nextJstResetAt)
  })

  it('computes JST period keys and next JST month start ISO timestamps', () => {
    expect(jstPeriodKey(T0)).toBe('2027-01')
    expect(periodKey(T0)).toBe('2027-01')
    expect(nextJstResetAt(T0)).toBe(JAN_RESET)
    expect(resetAt(T0)).toBe(JAN_RESET)

    expect(jstPeriodKey(new Date('2027-01-31T14:59:59.999Z'))).toBe('2027-01')
    expect(nextJstResetAt(new Date('2027-01-31T14:59:59.999Z'))).toBe(JAN_RESET)
    expect(jstPeriodKey(new Date('2027-01-31T15:00:00.000Z'))).toBe('2027-02')
    expect(nextJstResetAt(new Date('2027-01-31T15:00:00.000Z'))).toBe(FEB_RESET)
  })
})

describe('quotaCore new month, same month and hard 80 limit', () => {
  it('starts a new month at used 0 with resetAt = next JST month start and period = current JST month', () => {
    expect(normalizeState(undefined, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 0,
    })
    expect(normalizeState(null, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 0,
    })
    const expected = {
      limit: 80,
      used: 0,
      remaining: 80,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    }
    expect(quotaFromState(undefined, T0)).toEqual(expected)
    expect(quotaFromState(null, T0)).toEqual(expected)
    expect(quotaFromState({ version: 3, month: '2026-12', used: 80 }, T0)).toEqual(expected)
  })

  it('consumes one on a new month and increments within the same JST month', () => {
    const first = applyConsume(undefined, T0)
    expect(first.allowed).toBe(true)
    expect(first.state).toEqual({ version: 3, month: '2027-01', used: 1 })
    expect(first.quota).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })

    const second = applyConsume(first.state, new Date('2027-01-16T00:00:00.000Z'))
    expect(second.allowed).toBe(true)
    expect(second.state).toEqual({ version: 3, month: '2027-01', used: 2 })
    expect(second.quota.used).toBe(2)
    expect(second.quota.remaining).toBe(78)
    expect(second.quota.resetAt).toBe(JAN_RESET)
    expect(second.quota.period).toBe('2027-01')

    // Same month as a stored v3 state preserves usage (min(floor(used), limit)).
    expect(normalizeState({ version: 3, month: '2027-01', used: 5 }, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 5,
    })
    expect(normalizeState({ version: 3, month: '2027-01', used: 5.9 }, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 5,
    })
    expect(normalizeState({ version: 3, month: '2027-01', used: 200 }, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 80,
    })
  })

  it('allows the 80th request in the month', () => {
    let state: QuotaState | undefined
    for (let i = 1; i <= 80; i += 1) {
      const result = applyConsume(state, new Date(T0.getTime() + i * 1000))
      expect(result.allowed).toBe(true)
      expect(result.quota.used).toBe(i)
      expect(result.quota.remaining).toBe(80 - i)
      expect(result.quota.resetAt).toBe(JAN_RESET)
      expect(result.quota.period).toBe('2027-01')
      state = result.state as QuotaState
    }
    expect(state).toEqual({ version: 3, month: '2027-01', used: 80 })
    const eightieth = quotaFromState(state, T0)
    expect(eightieth).toEqual({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(isQuotaExhausted(state)).toBe(true)
    expect(isQuotaExhausted(eightieth)).toBe(true)
  })

  it('denies the 81st request without changing state or remaining', () => {
    const full: QuotaState = { version: 3, month: '2027-01', used: 80 }
    const denied = applyConsume(full, new Date('2027-01-31T14:59:59.000Z'))
    expect(denied.allowed).toBe(false)
    expect(denied.state).toEqual(full)
    expect(denied.quota).toEqual({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
  })
})

describe('quotaCore JST calendar boundaries', () => {
  it('2027-01-31 23:59:59 JST is still January', () => {
    const before = new Date('2027-01-31T14:59:59.000Z')
    expect(jstPeriodKey(before)).toBe('2027-01')
    expect(nextJstResetAt(before)).toBe(JAN_RESET)
    const full: QuotaState = { version: 3, month: '2027-01', used: 80 }
    const denied = applyConsume(full, before)
    expect(denied.allowed).toBe(false)
    expect(denied.state).toEqual(full)
    expect(denied.quota).toMatchObject({
      used: 80,
      remaining: 0,
      period: '2027-01',
      resetAt: JAN_RESET,
    })
  })

  it('2027-02-01 00:00:00 JST starts February and resets usage', () => {
    const after = new Date('2027-01-31T15:00:00.000Z')
    expect(jstPeriodKey(after)).toBe('2027-02')
    expect(nextJstResetAt(after)).toBe(FEB_RESET)
    const full: QuotaState = { version: 3, month: '2027-01', used: 80 }
    expect(normalizeState(full, after)).toEqual({
      version: 3,
      month: '2027-02',
      used: 0,
    })
    const allowed = applyConsume(full, after)
    expect(allowed.allowed).toBe(true)
    expect(allowed.state).toEqual({ version: 3, month: '2027-02', used: 1 })
    expect(allowed.quota).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: FEB_RESET,
      period: '2027-02',
      corrupted: false,
    })
  })

  it('handles the Dec 31 -> Jan 1 year rollover in JST', () => {
    const decLast = new Date('2026-12-31T14:59:59.000Z') // 2026-12-31 23:59:59 JST
    const janFirst = new Date('2026-12-31T15:00:00.000Z') // 2027-01-01 00:00:00 JST
    expect(jstPeriodKey(decLast)).toBe('2026-12')
    expect(nextJstResetAt(decLast)).toBe('2026-12-31T15:00:00.000Z')
    expect(jstPeriodKey(janFirst)).toBe('2027-01')
    expect(nextJstResetAt(janFirst)).toBe(JAN_RESET)

    const decFull: QuotaState = { version: 3, month: '2026-12', used: 80 }
    expect(applyConsume(decFull, decLast).allowed).toBe(false)
    const jan = applyConsume(decFull, janFirst)
    expect(jan.allowed).toBe(true)
    expect(jan.state).toEqual({ version: 3, month: '2027-01', used: 1 })
    expect(jan.quota.period).toBe('2027-01')
    expect(jan.quota.resetAt).toBe(JAN_RESET)
  })

  it('handles leap year February 2028 (Feb 29 -> Mar 1)', () => {
    const feb29 = new Date('2028-02-29T03:00:00.000Z') // 2028-02-29 12:00 JST
    expect(jstPeriodKey(feb29)).toBe('2028-02')
    expect(nextJstResetAt(feb29)).toBe('2028-02-29T15:00:00.000Z') // 2028-03-01 00:00 JST
    const marFirst = new Date('2028-02-29T15:00:00.000Z')
    expect(jstPeriodKey(marFirst)).toBe('2028-03')
    expect(nextJstResetAt(marFirst)).toBe('2028-03-31T15:00:00.000Z')

    const febFull: QuotaState = { version: 3, month: '2028-02', used: 80 }
    expect(applyConsume(febFull, new Date('2028-02-29T14:59:59.000Z')).allowed).toBe(false)
    const mar = applyConsume(febFull, marFirst)
    expect(mar.allowed).toBe(true)
    expect(mar.state).toEqual({ version: 3, month: '2028-03', used: 1 })
  })

  it('stitches UTC and JST different-date boundaries correctly', () => {
    // 2027-01-31T15:00:00Z is 2027-02-01 00:00 JST (already February in JST,
    // even though UTC is still January 31).
    expect(jstPeriodKey(new Date('2027-01-31T15:00:00.000Z'))).toBe('2027-02')
    expect(jstPeriodKey(new Date('2027-01-31T14:59:59.000Z'))).toBe('2027-01')
    // UTC Feb 1 00:00 is JST Feb 1 09:00 -> still February.
    expect(jstPeriodKey(new Date('2027-02-01T00:00:00.000Z'))).toBe('2027-02')
    // UTC Jan 1 00:00 is JST Jan 1 09:00 -> January, not December.
    expect(jstPeriodKey(new Date('2027-01-01T00:00:00.000Z'))).toBe('2027-01')
    // UTC Dec 31 15:00 is JST Jan 1 00:00 of the NEXT year.
    expect(jstPeriodKey(new Date('2026-12-31T15:00:00.000Z'))).toBe('2027-01')
  })
})

describe('quotaCore v3 same-month edge cases and explicit limit', () => {
  it('supports an explicit limit parameter throughout', () => {
    const first = applyConsume(undefined, T0, 2)
    expect(first.allowed).toBe(true)
    expect(first.quota).toEqual({
      limit: 2,
      used: 1,
      remaining: 1,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    const second = applyConsume(first.state, new Date(T0.getTime() + 1000), 2)
    expect(second.allowed).toBe(true)
    expect(second.quota.used).toBe(2)
    expect(second.quota.remaining).toBe(0)
    const third = applyConsume(second.state, new Date(T0.getTime() + 2000), 2)
    expect(third.allowed).toBe(false)
    expect(third.state).toEqual(second.state)
    expect(third.quota).toMatchObject({ limit: 2, used: 2, remaining: 0 })
  })

  it('isQuotaExhausted reflects corrupt/remaining/used and fails closed on invalid input', () => {
    expect(isQuotaExhausted({ version: 3, month: '2027-01', used: 1 })).toBe(false)
    expect(isQuotaExhausted({ version: 3, month: '2027-01', used: 79 })).toBe(false)
    expect(isQuotaExhausted({ version: 3, month: '2027-01', used: 80 })).toBe(true)
    expect(isQuotaExhausted({ version: 3, month: '2027-01', used: 80, corrupted: true })).toBe(true)
    expect(isQuotaExhausted({ version: 3, month: '2027-01', used: 0, corrupted: true })).toBe(true)
    expect(isQuotaExhausted({ used: 79 })).toBe(false)
    expect(isQuotaExhausted({ used: 80 })).toBe(true)
    expect(isQuotaExhausted({ remaining: 1 })).toBe(false)
    expect(isQuotaExhausted({ remaining: 0 })).toBe(true)
    expect(isQuotaExhausted(undefined)).toBe(true)
    expect(isQuotaExhausted(null)).toBe(true)
    expect(isQuotaExhausted({ used: Number.NaN })).toBe(true)
  })
})

describe('quotaCore migration from v2 and legacy state', () => {
  it('migrates v2 requests: only timestamps in the current JST month are counted, prior months excluded', () => {
    const decJst = Date.parse('2026-12-31T14:59:59.999Z') // last ms of Dec JST
    const janJstStart = Date.parse('2026-12-31T15:00:00.000Z') // Jan 1 00:00 JST
    const janMid = Date.parse('2027-01-10T00:00:00.000Z')
    const febJstStart = Date.parse('2027-01-31T15:00:00.000Z')
    const v2 = {
      version: 2,
      requests: [decJst, janJstStart, janMid, janMid + 1000, T0.getTime() - 60_000],
    }
    expect(normalizeState(v2, T0)).toEqual({ version: 3, month: '2027-01', used: 4 })
    // At the JST February start, all prior timestamps are excluded.
    expect(normalizeState(v2, new Date(febJstStart))).toEqual({
      version: 3,
      month: '2027-02',
      used: 0,
    })
    const febV2 = {
      version: 2,
      requests: [janMid, febJstStart, febJstStart + 1000],
    }
    expect(normalizeState(febV2, new Date(febJstStart + 5000))).toEqual({
      version: 3,
      month: '2027-02',
      used: 2,
    })
    expect(quotaFromState(v2, T0)).toEqual({
      limit: 80,
      used: 4,
      remaining: 76,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
  })

  it('migrates the actual deployed v2 state with 7 timestamps in Jan 2027 JST to used 7 (not reset)', () => {
    const timestamps = [
      Date.parse('2027-01-01T00:00:00.000Z'),
      Date.parse('2027-01-02T03:15:00.000Z'),
      Date.parse('2027-01-05T06:30:00.000Z'),
      Date.parse('2027-01-08T09:45:00.000Z'),
      Date.parse('2027-01-10T12:00:00.000Z'),
      Date.parse('2027-01-12T15:30:00.000Z'),
      Date.parse('2027-01-14T18:00:00.000Z'),
    ]
    const deployed = { version: 2, requests: timestamps }
    expect(normalizeState(deployed, T0)).toEqual({ version: 3, month: '2027-01', used: 7 })
    const quota = quotaFromState(deployed, T0)
    expect(quota).toEqual({
      limit: 80,
      used: 7,
      remaining: 73,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    const next = applyConsume(deployed, T0)
    expect(next.allowed).toBe(true)
    expect(next.state).toEqual({ version: 3, month: '2027-01', used: 8 })
    expect(next.quota.used).toBe(8)
    expect(next.quota.remaining).toBe(72)
  })

  it('accepts v2 future timestamps within clock-skew tolerance and clamps counts above 80', () => {
    const withinSkew = T0.getTime() + 60_000
    expect(normalizeState({ version: 2, requests: [withinSkew] }, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 1,
    })
    const many = Array.from({ length: 85 }, (_, i) => T0.getTime() - i * 1000)
    expect(normalizeState({ version: 2, requests: many }, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 80,
    })
  })

  it('conservatively carries legacy { period, used } into the current JST month regardless of stored period', () => {
    for (const legacy of [
      { period: '2026-12', used: 5 },
      { period: '2027-01', used: 5 },
      { period: '2025-06', used: 5 },
    ]) {
      expect(normalizeState(legacy, T0)).toEqual({ version: 3, month: '2027-01', used: 5 })
      expect(quotaFromState(legacy, T0)).toEqual({
        limit: 80,
        used: 5,
        remaining: 75,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      })
      const next = applyConsume(legacy, T0)
      expect(next.allowed).toBe(true)
      expect(next.state).toEqual({ version: 3, month: '2027-01', used: 6 })
      expect(next.quota.used).toBe(6)
      expect(next.quota.remaining).toBe(74)
    }
  })

  it('uses ceil for fractional legacy used and clamps legacy used >= 80 to 80', () => {
    expect(normalizeState({ period: '2027-01', used: 0 }, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 0,
    })
    expect(normalizeState({ period: '2027-01', used: 1.2 }, T0)).toEqual({
      version: 3,
      month: '2027-01',
      used: 2,
    })
    for (const used of [80, 120]) {
      const legacy = { period: '2027-01', used }
      expect(quotaFromState(legacy, T0)).toMatchObject({
        limit: 80,
        used: 80,
        remaining: 0,
        period: '2027-01',
        corrupted: false,
      })
      const denied = applyConsume(legacy, T0)
      expect(denied.allowed).toBe(false)
      expect(denied.state).toEqual({ version: 3, month: '2027-01', used: 80 })
      // Still blocked later in the same month...
      expect(
        applyConsume(denied.state, new Date('2027-01-31T14:59:59.000Z')).allowed,
      ).toBe(false)
      // ...but the migrated usage resets at the JST month boundary.
      const feb = applyConsume(denied.state, new Date('2027-01-31T15:00:00.000Z'))
      expect(feb.allowed).toBe(true)
      expect(feb.state).toEqual({ version: 3, month: '2027-02', used: 1 })
    }
  })
})

describe('quotaCore corrupt state fails closed across months', () => {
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
    { version: 2, requests: [T0.getTime(), Number.NaN] },
    { version: 2, requests: [T0.getTime(), -1] },
    { version: 2, requests: [T0.getTime(), '1'] },
    { version: 2, requests: [T0.getTime() + 10 * 60 * 1000] }, // too far in the future
    { version: 2, corrupted: true, requests: [] },
    { version: 3 },
    { version: 3, month: '2027-1', used: 0 },
    { version: 3, month: '2027-13', used: 0 },
    { version: 3, month: '2027-01', used: -1 },
    { version: 3, month: '2027-01', used: Number.NaN },
    { version: 3, month: '2027-01', used: Number.POSITIVE_INFINITY },
    { version: 3, month: '2027-01', used: '3' },
    { version: 3, month: '2027-01' },
    { version: 4, month: '2027-01', used: 0 },
  ]
  const expectedCorruptMarker = {
    version: 3,
    month: '2027-01',
    used: 80,
    corrupted: true,
  }

  it('maps every corrupt state to the persistable corrupt marker and denies consumption', () => {
    for (const corrupt of corruptStates) {
      const normalized = normalizeState(corrupt, T0)
      expect(normalized).toEqual(expectedCorruptMarker)
      expect(quotaFromState(corrupt, T0)).toEqual({
        limit: 80,
        used: 80,
        remaining: 0,
        resetAt: null,
        period: '2027-01',
        corrupted: true,
      })
      const result = applyConsume(corrupt, T0)
      expect(result.allowed).toBe(false)
      expect(result.state).toEqual(expectedCorruptMarker)
      expect(result.quota.remaining).toBe(0)
      expect(result.quota.resetAt).toBeNull()
      expect(result.quota.period).toBe('2027-01')
      expect(result.quota.corrupted).toBe(true)
    }
  })

  it('never auto-resets a persisted corrupt marker, even in later JST months', () => {
    const marker = { version: 3, month: '2027-01', used: 80, corrupted: true }
    const feb = new Date('2027-01-31T15:00:00.000Z')
    const mar = new Date('2027-02-28T15:00:00.000Z')
    for (const when of [T0, feb, mar, new Date('2028-01-01T00:00:00.000Z')]) {
      const month = jstPeriodKey(when)
      expect(normalizeState(marker, when)).toEqual({
        version: 3,
        month,
        used: 80,
        corrupted: true,
      })
      const result = applyConsume(marker, when)
      expect(result.allowed).toBe(false)
      expect(result.state).toEqual({ version: 3, month, used: 80, corrupted: true })
      expect(result.quota).toEqual({
        limit: 80,
        used: 80,
        remaining: 0,
        resetAt: null,
        period: month,
        corrupted: true,
      })
    }
    // Corrupt state without explicit month still fails closed.
    expect(applyConsume({ corrupted: true }, feb).allowed).toBe(false)
  })
})
