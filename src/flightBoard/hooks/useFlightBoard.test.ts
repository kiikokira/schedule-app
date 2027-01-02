import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CACHE_KEY, CACHE_TTL_MS, loadCache, saveCache } from '../services/cache'
import {
  AUTO_REFRESH_INTERVAL_MS,
  MANUAL_COOLDOWN_MS,
  RATE_LIMIT_STORAGE_KEY,
  getRateLimitState,
  recordFetch,
  remainingQuota,
} from '../services/rateLimit'
import type {
  FlightDataProvider,
  FlightDirection,
  FlightRecord,
  ServerQuota,
} from '../types/flight'
import { useClock } from './useClock'
import {
  REQUESTS_PER_REFRESH,
  canFetchRefreshPair,
  latestSourceUpdatedAt,
  resolveFlightBoardStatus,
  useFlightBoard,
} from './useFlightBoard'

const T0 = '2027-01-15T09:00:00.000Z'
const T0_MS = Date.parse(T0)

let visibility: DocumentVisibilityState = 'visible'

function setDocumentVisibility(next: DocumentVisibilityState): void {
  visibility = next
  document.dispatchEvent(new Event('visibilitychange'))
}

function makeRecord(
  direction: FlightDirection,
  overrides: Partial<FlightRecord> = {},
): FlightRecord {
  const isDeparture = direction === 'departure'
  return {
    flightId: `${direction}-1`,
    flightDate: '2027-01-15',
    direction,
    flightNumber: isDeparture ? 'NH001' : 'NH002',
    airlineName: 'ALL NIPPON AIRWAYS',
    airlineCode: 'NH',
    codeshareText: null,
    origin: isDeparture ? 'HND' : 'ITM',
    destination: isDeparture ? 'ITM' : 'HND',
    domesticOrInternational: 'domestic',
    scheduledTime: '2027-01-15T10:00:00.000Z',
    estimatedTime: null,
    actualTime: null,
    terminal: '1',
    gate: isDeparture ? 'A1' : 'B2',
    status: 'Scheduled',
    remarks: null,
    aircraftType: null,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'aviationstack',
    sourceUpdatedAt: '2027-01-15T08:55:00.000Z',
    fetchedAt: '2027-01-15T08:59:00.000Z',
    ...overrides,
  }
}

function makeDemoRecord(
  direction: FlightDirection,
  overrides: Partial<FlightRecord> = {},
): FlightRecord {
  return makeRecord(direction, {
    flightId: `demo-${direction}`,
    flightNumber: direction === 'departure' ? 'DM101' : 'DM201',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    source: 'demo',
    remarks: 'DEMO DATA',
    ...overrides,
  })
}

interface MockProviderOptions {
  isLive: boolean
  departures?: FlightRecord[]
  arrivals?: FlightRecord[]
}

function mockProvider(options: MockProviderOptions) {
  const fetchFlights = vi.fn(
    (direction: FlightDirection, signal?: AbortSignal): Promise<FlightRecord[]> => {
      if (signal?.aborted) {
        return Promise.reject(new DOMException('Aborted', 'AbortError'))
      }
      const records =
        direction === 'departure' ? options.departures ?? [] : options.arrivals ?? []
      return Promise.resolve(records)
    },
  )
  const provider: FlightDataProvider = {
    id: options.isLive ? 'mock-live' : 'mock-demo',
    name: options.isLive ? 'MOCK LIVE' : 'MOCK DEMO',
    isLive: options.isLive,
    fetchFlights,
  }
  return { provider, fetchFlights }
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flushPromises(rounds = 20): Promise<void> {
  await act(async () => {
    for (let i = 0; i < rounds; i += 1) {
      await Promise.resolve()
    }
  })
}

function seedRateLimit(count: number, lastManualFetchAt: number | null): void {
  localStorage.setItem(
    RATE_LIMIT_STORAGE_KEY,
    JSON.stringify({ month: '2027-01', count, lastManualFetchAt }),
  )
}

function seedLiveCache(
  direction: FlightDirection,
  records: FlightRecord[],
  fetchedAt: string,
): void {
  saveCache(direction, records, fetchedAt)
}

beforeEach(() => {
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  })
  localStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(new Date(T0))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('demo mode', () => {
  it('loads demo data for both directions with zero network calls', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const departures = [makeDemoRecord('departure')]
    const arrivals = [makeDemoRecord('arrival')]
    const { provider, fetchFlights } = mockProvider({
      isLive: false,
      departures,
      arrivals,
    })

    const { result, unmount } = renderHook(() =>
      useFlightBoard({ provider }),
    )
    await flushPromises()

    expect(fetchSpy).not.toHaveBeenCalled()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(fetchFlights.mock.calls.map((call) => call[0]).sort()).toEqual([
      'arrival',
      'departure',
    ])
    expect(result.current.mode).toBe('demo')
    expect(result.current.status).toBe('live')
    expect(result.current.departures).toEqual(departures)
    expect(result.current.arrivals).toEqual(arrivals)
    expect(result.current.error).toBeNull()
    expect(result.current.isRefreshing).toBe(false)
    expect(result.current.quotaRemaining).toBe(80)
    // Demo data never touches the live cache or the quota counter.
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
    expect(localStorage.getItem(RATE_LIMIT_STORAGE_KEY)).toBeNull()
    expect(vi.getTimerCount()).toBe(0)
    unmount()
  })

  it('shows empty when the demo provider returns no records', async () => {
    const { provider } = mockProvider({ isLive: false })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(result.current.mode).toBe('demo')
    expect(result.current.status).toBe('empty')
    expect(result.current.error).toBeNull()
  })

  it('never mixes live records into demo mode', async () => {
    const { provider } = mockProvider({
      isLive: false,
      departures: [makeDemoRecord('departure'), makeRecord('departure')],
      arrivals: [makeDemoRecord('arrival')],
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(result.current.departures).toHaveLength(1)
    expect(result.current.departures.every((r) => r.source === 'demo')).toBe(true)
  })

  it('refresh() in demo mode reloads locally without network or quota usage', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { provider, fetchFlights } = mockProvider({
      isLive: false,
      departures: [makeDemoRecord('departure')],
      arrivals: [makeDemoRecord('arrival')],
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await act(async () => {
      await result.current.refresh()
    })
    expect(fetchFlights).toHaveBeenCalledTimes(4)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(localStorage.getItem(RATE_LIMIT_STORAGE_KEY)).toBeNull()
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
    expect(result.current.mode).toBe('demo')
    expect(result.current.status).toBe('live')
  })

  it('refresh(direction) in demo mode refetches only that direction', async () => {
    const departures = [makeDemoRecord('departure')]
    const arrivals = [makeDemoRecord('arrival')]
    const { provider, fetchFlights } = mockProvider({
      isLive: false,
      departures,
      arrivals,
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await act(async () => {
      await result.current.refresh('arrival')
    })
    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('arrival')
    expect(result.current.departures).toEqual(departures)
    expect(result.current.arrivals).toEqual(arrivals)
    expect(result.current.status).toBe('live')
    expect(localStorage.getItem(RATE_LIMIT_STORAGE_KEY)).toBeNull()
  })
})

describe('live mode mount refresh and quota pair', () => {
  it('fetches both directions atomically with one quota check (2 requests recorded)', async () => {
    const departures = [
      makeRecord('departure', {
        fetchedAt: T0,
        sourceUpdatedAt: '2027-01-15T08:59:30.000Z',
      }),
    ]
    const arrivals = [
      makeRecord('arrival', {
        fetchedAt: T0,
        sourceUpdatedAt: '2027-01-15T08:59:45.000Z',
      }),
    ]
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures,
      arrivals,
    })

    const { result, unmount } = renderHook(() =>
      useFlightBoard({ provider }),
    )
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(fetchFlights.mock.calls.map((call) => call[0]).sort()).toEqual([
      'arrival',
      'departure',
    ])
    for (const call of fetchFlights.mock.calls) {
      expect(call[1]).toBeInstanceOf(AbortSignal)
      expect(call[1]?.aborted).toBe(false)
    }
    expect(REQUESTS_PER_REFRESH).toBe(2)
    expect(result.current.mode).toBe('live')
    expect(result.current.status).toBe('live')
    expect(result.current.departures).toEqual(departures)
    expect(result.current.arrivals).toEqual(arrivals)
    expect(result.current.error).toBeNull()
    expect(result.current.isRefreshing).toBe(false)
    expect(result.current.lastFetchedAt).toBe(T0)
    expect(result.current.sourceUpdatedAt).toBe('2027-01-15T08:59:45.000Z')
    expect(result.current.quotaRemaining).toBe(78)

    const state = getRateLimitState(T0_MS)
    expect(state.count).toBe(2)
    expect(state.lastManualFetchAt).toBe(T0_MS)

    const cache = loadCache()
    expect(cache.departure?.records).toEqual(departures)
    expect(cache.arrival?.records).toEqual(arrivals)
    expect(cache.departure?.fetchedAt).toBe(T0)
    expect(cache.arrival?.fetchedAt).toBe(T0)
    unmount()
  })

  it('blocks refresh when only 1 request remains (needs 2) and reports quota', async () => {
    seedRateLimit(79, T0_MS - MANUAL_COOLDOWN_MS * 2)
    const { provider, fetchFlights } = mockProvider({ isLive: true })

    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(result.current.quotaRemaining).toBe(1)
    expect(result.current.status).toBe('empty')
    expect(result.current.error).toBeNull()
    expect(getRateLimitState(T0_MS).count).toBe(79)
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()

    await act(async () => {
      await result.current.refresh()
    })
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(getRateLimitState(T0_MS).count).toBe(79)
    expect(result.current.quotaRemaining).toBe(1)
  })

  it('allows refresh when exactly 2 requests remain', async () => {
    seedRateLimit(78, T0_MS - MANUAL_COOLDOWN_MS * 2)
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })

    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.quotaRemaining).toBe(0)
    expect(getRateLimitState(T0_MS).count).toBe(80)
    expect(result.current.status).toBe('live')
  })

  it('treats the 60s cooldown as a single pair gate, not per direction', async () => {
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { result } = renderHook(() =>
      useFlightBoard({ provider, autoRefresh: false }),
    )
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(getRateLimitState(T0_MS).count).toBe(2)

    // Second refresh inside the cooldown is blocked entirely.
    await act(async () => {
      await result.current.refresh()
    })
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(getRateLimitState(T0_MS).count).toBe(2)

    // After 59.999s still blocked.
    vi.advanceTimersByTime(59_999)
    await act(async () => {
      await result.current.refresh()
    })
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    // After the full cooldown both directions are fetched again (count +2).
    vi.advanceTimersByTime(1)
    await act(async () => {
      await result.current.refresh()
    })
    expect(fetchFlights).toHaveBeenCalledTimes(4)
    expect(getRateLimitState(T0_MS + 60_000).count).toBe(4)
    expect(result.current.quotaRemaining).toBe(76)
  })

  it('does not fetch on mount during cooldown and keeps remaining quota', async () => {
    recordFetch(T0_MS - 30_000)
    const { provider, fetchFlights } = mockProvider({ isLive: true })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(result.current.quotaRemaining).toBe(79)
    expect(result.current.status).toBe('empty')
    expect(getRateLimitState(T0_MS).count).toBe(1)
  })

  it('canFetchRefreshPair requires quota >= 2 and cooldown elapsed', () => {
    expect(canFetchRefreshPair(T0_MS)).toBe(true)
    seedRateLimit(78, T0_MS - 10_000)
    expect(canFetchRefreshPair(T0_MS)).toBe(false)
    expect(canFetchRefreshPair(T0_MS + 50_000)).toBe(true)
    seedRateLimit(79, T0_MS - 120_000)
    expect(canFetchRefreshPair(T0_MS)).toBe(false)
    seedRateLimit(80, T0_MS - 120_000)
    expect(canFetchRefreshPair(T0_MS)).toBe(false)
    expect(remainingQuota(T0_MS)).toBe(0)
  })

  it('filters out demo records and keeps state/cache consistent on partial data', async () => {
    const { provider } = mockProvider({
      isLive: true,
      departures: [makeDemoRecord('departure')],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(result.current.departures).toEqual([])
    expect(result.current.arrivals).toHaveLength(1)
    // Partial snapshot (missing departures) must not report LIVE.
    expect(result.current.status).toBe('stale')
    expect(result.current.expiresAt).toBeNull()
    const cache = loadCache()
    expect(cache.departure?.records).toEqual([])
    expect(cache.arrival?.records).toHaveLength(1)
  })

  it('filters wrong-direction records in state and cache identically', async () => {
    const depOk = makeRecord('departure', { flightId: 'dep-ok', fetchedAt: T0 })
    const arrOk = makeRecord('arrival', { flightId: 'arr-ok', fetchedAt: T0 })
    const wrongInDep = makeRecord('arrival', { flightId: 'wrong-in-dep', fetchedAt: T0 })
    const wrongInArr = makeRecord('departure', { flightId: 'wrong-in-arr', fetchedAt: T0 })
    const { provider } = mockProvider({
      isLive: true,
      departures: [depOk, wrongInDep, makeDemoRecord('departure')],
      arrivals: [arrOk, wrongInArr],
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(result.current.departures).toEqual([depOk])
    expect(result.current.arrivals).toEqual([arrOk])
    expect(result.current.status).toBe('live')
    const cache = loadCache()
    expect(cache.departure?.records).toEqual(result.current.departures)
    expect(cache.arrival?.records).toEqual(result.current.arrivals)
  })

  it('reports stale when only one direction returns data in a successful fetch', async () => {
    const { provider } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [],
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(result.current.departures).toHaveLength(1)
    expect(result.current.arrivals).toEqual([])
    expect(result.current.status).toBe('stale')
    expect(result.current.error).toBeNull()
    expect(result.current.expiresAt).toBeNull()
  })

  it('shows empty status when both live directions succeed with no records', async () => {
    const { provider } = mockProvider({ isLive: true })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(result.current.status).toBe('empty')
    expect(result.current.error).toBeNull()
    expect(result.current.quotaRemaining).toBe(78)
    expect(result.current.lastFetchedAt).toBe(T0)
  })
})

describe('live mode cache and errors', () => {
  it('shows fresh cached data immediately and skips fetch when quota is exhausted', async () => {
    const cachedDep = [
      makeRecord('departure', {
        flightId: 'cached-dep',
        fetchedAt: '2027-01-15T08:50:00.000Z',
      }),
    ]
    const cachedArr = [
      makeRecord('arrival', {
        flightId: 'cached-arr',
        fetchedAt: '2027-01-15T08:51:00.000Z',
      }),
    ]
    seedLiveCache('departure', cachedDep, '2027-01-15T08:50:00.000Z')
    seedLiveCache('arrival', cachedArr, '2027-01-15T08:51:00.000Z')
    seedRateLimit(80, T0_MS - MANUAL_COOLDOWN_MS * 2)

    const { provider, fetchFlights } = mockProvider({ isLive: true })
    const { result } = renderHook(() => useFlightBoard({ provider }))

    // Cache is available synchronously on first render.
    expect(result.current.departures).toEqual(cachedDep)
    expect(result.current.arrivals).toEqual(cachedArr)
    expect(result.current.status).toBe('live')
    expect(result.current.quotaRemaining).toBe(0)
    expect(result.current.expiresAt).toBe(
      Date.parse('2027-01-15T08:50:00.000Z') + CACHE_TTL_MS,
    )

    await flushPromises()
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(result.current.lastFetchedAt).toBe('2027-01-15T08:51:00.000Z')
  })

  it('marks stale cache as stale and refreshes when allowed', async () => {
    const oldDep = [
      makeRecord('departure', {
        flightId: 'old-dep',
        fetchedAt: '2027-01-15T08:00:00.000Z',
      }),
    ]
    seedLiveCache('departure', oldDep, '2027-01-15T08:00:00.000Z')
    seedRateLimit(30, T0_MS - MANUAL_COOLDOWN_MS * 2)

    const freshDep = [
      makeRecord('departure', {
        flightId: 'new-dep',
        fetchedAt: T0,
        sourceUpdatedAt: '2027-01-15T09:00:00.000Z',
      }),
    ]
    const freshArr = [makeRecord('arrival', { fetchedAt: T0 })]
    const { provider } = mockProvider({
      isLive: true,
      departures: freshDep,
      arrivals: freshArr,
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))

    expect(result.current.status).toBe('stale')
    expect(result.current.departures).toEqual(oldDep)
    expect(result.current.quotaRemaining).toBe(50)

    await flushPromises()
    expect(result.current.status).toBe('live')
    expect(result.current.departures).toEqual(freshDep)
    expect(result.current.arrivals).toEqual(freshArr)
    expect(result.current.error).toBeNull()
    expect(result.current.quotaRemaining).toBe(48)
  })

  it('keeps cached data when refresh fails and sets stale + error', async () => {
    const cachedDep = [
      makeRecord('departure', {
        flightId: 'cached-dep',
        fetchedAt: '2027-01-15T08:00:00.000Z',
      }),
    ]
    const cachedArr = [
      makeRecord('arrival', {
        flightId: 'cached-arr',
        fetchedAt: '2027-01-15T08:00:00.000Z',
      }),
    ]
    seedLiveCache('departure', cachedDep, '2027-01-15T08:00:00.000Z')
    seedLiveCache('arrival', cachedArr, '2027-01-15T08:00:00.000Z')

    const fetchFlights = vi.fn(() =>
      Promise.reject(new Error('proxy unavailable')),
    )
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }

    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.status).toBe('stale')
    expect(result.current.error).toContain('proxy unavailable')
    expect(result.current.departures).toEqual(cachedDep)
    expect(result.current.arrivals).toEqual(cachedArr)
    expect(result.current.isRefreshing).toBe(false)
    expect(result.current.quotaRemaining).toBe(78)
    // Last known snapshot is preserved in storage.
    const cache = loadCache()
    expect(cache.departure?.records).toEqual(cachedDep)
    expect(cache.arrival?.records).toEqual(cachedArr)
    expect(cache.departure?.fetchedAt).toBe('2027-01-15T08:00:00.000Z')
  })

  it('sets error status when refresh fails with no cached data', async () => {
    const fetchFlights = vi.fn(() => Promise.reject(new Error('network down')))
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(result.current.status).toBe('error')
    expect(result.current.error).toContain('network down')
    expect(result.current.departures).toEqual([])
    expect(result.current.arrivals).toEqual([])
    expect(result.current.isRefreshing).toBe(false)
  })

  it('partial failure keeps the failed direction cache and updates the successful one', async () => {
    const cachedArr = [
      makeRecord('arrival', {
        flightId: 'cached-arr',
        fetchedAt: '2027-01-15T08:00:00.000Z',
      }),
    ]
    seedLiveCache('arrival', cachedArr, '2027-01-15T08:00:00.000Z')

    const freshDep = [
      makeRecord('departure', {
        flightId: 'fresh-dep',
        fetchedAt: T0,
        sourceUpdatedAt: '2027-01-15T08:59:59.000Z',
      }),
    ]
    const fetchFlights = vi.fn((direction: FlightDirection) => {
      if (direction === 'departure') return Promise.resolve(freshDep)
      return Promise.reject(new Error('arrivals failed'))
    })
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }

    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(result.current.departures).toEqual(freshDep)
    expect(result.current.arrivals).toEqual(cachedArr)
    expect(result.current.status).toBe('stale')
    expect(result.current.error).toContain('arrivals failed')
    expect(result.current.lastFetchedAt).toBe(T0)
    expect(result.current.sourceUpdatedAt).toBe('2027-01-15T08:59:59.000Z')
    const cache = loadCache()
    expect(cache.departure?.records).toEqual(freshDep)
    expect(cache.arrival?.records).toEqual(cachedArr)
  })

  it('keeps displaying data on later error after a successful refresh', async () => {
    let fail = false
    const dep = [makeRecord('departure', { fetchedAt: T0 })]
    const arr = [makeRecord('arrival', { fetchedAt: T0 })]
    const fetchFlights = vi.fn((direction: FlightDirection) => {
      if (fail) return Promise.reject(new Error('later failure'))
      return Promise.resolve(direction === 'departure' ? dep : arr)
    })
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(result.current.status).toBe('live')

    fail = true
    vi.advanceTimersByTime(MANUAL_COOLDOWN_MS)
    await act(async () => {
      await result.current.refresh()
    })
    expect(result.current.status).toBe('stale')
    expect(result.current.error).toContain('later failure')
    expect(result.current.departures).toEqual(dep)
    expect(result.current.arrivals).toEqual(arr)
    expect(result.current.quotaRemaining).toBe(76)
  })

  it('sets gateChangedFrom from the previous live snapshot when a refresh changes the gate', async () => {
    const depV1 = makeRecord('departure', {
      flightId: 'gate-dep',
      gate: 'A',
      fetchedAt: T0,
    })
    const arrV1 = makeRecord('arrival', {
      flightId: 'gate-arr',
      gate: 'C',
      fetchedAt: T0,
    })
    const options = {
      isLive: true,
      departures: [depV1],
      arrivals: [arrV1],
    }
    const { provider } = mockProvider(options)
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(result.current.departures[0].gateChangedFrom).toBeUndefined()
    expect(result.current.arrivals[0].gateChangedFrom).toBeUndefined()

    vi.advanceTimersByTime(MANUAL_COOLDOWN_MS)
    const nextFetchedAt = new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString()
    options.departures = [{ ...depV1, gate: 'B', fetchedAt: nextFetchedAt }]
    options.arrivals = [{ ...arrV1, gate: 'D', fetchedAt: nextFetchedAt }]
    await act(async () => {
      await result.current.refresh()
    })
    await flushPromises()

    expect(result.current.departures[0].gate).toBe('B')
    expect(result.current.departures[0].gateChangedFrom).toBe('A')
    expect(result.current.arrivals[0].gate).toBe('D')
    expect(result.current.arrivals[0].gateChangedFrom).toBe('C')
    const cache = loadCache()
    expect(cache.departure?.records[0].gateChangedFrom).toBe('A')
    expect(cache.arrival?.records[0].gateChangedFrom).toBe('C')
  })

  it('does not set gateChangedFrom when the previous or next gate is missing', async () => {
    const depV1 = makeRecord('departure', {
      flightId: 'gate-dep',
      gate: null,
      fetchedAt: T0,
    })
    const arrV1 = makeRecord('arrival', {
      flightId: 'gate-arr',
      gate: 'C',
      fetchedAt: T0,
    })
    const options = {
      isLive: true,
      departures: [depV1],
      arrivals: [arrV1],
    }
    const { provider } = mockProvider(options)
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    vi.advanceTimersByTime(MANUAL_COOLDOWN_MS)
    const nextFetchedAt = new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString()
    options.departures = [{ ...depV1, gate: 'B14', fetchedAt: nextFetchedAt }]
    options.arrivals = [{ ...arrV1, gate: null, fetchedAt: nextFetchedAt }]
    await act(async () => {
      await result.current.refresh()
    })
    await flushPromises()

    expect(result.current.departures[0].gate).toBe('B14')
    expect(result.current.departures[0].gateChangedFrom).toBeUndefined()
    expect(result.current.arrivals[0].gate).toBeNull()
    expect(result.current.arrivals[0].gateChangedFrom).toBeUndefined()
    expect(loadCache().departure?.records[0].gateChangedFrom).toBeUndefined()
    expect(loadCache().arrival?.records[0].gateChangedFrom).toBeUndefined()
  })
})

describe('single in-flight guard and cancellation', () => {
  it('ignores overlapping refresh calls while a fetch is in flight', async () => {
    const depGate = deferred<FlightRecord[]>()
    const arrGate = deferred<FlightRecord[]>()
    let calls = 0
    const fetchFlights = vi.fn((direction: FlightDirection) => {
      calls += 1
      return direction === 'departure' ? depGate.promise : arrGate.promise
    })
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }

    const { result } = renderHook(() => useFlightBoard({ provider }))
    expect(result.current.isRefreshing).toBe(true)
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    // Manual refresh while the mount fetch is still pending is ignored.
    let secondRefresh: Promise<void> = Promise.resolve()
    act(() => {
      secondRefresh = result.current.refresh()
    })
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(calls).toBe(2)

    await act(async () => {
      depGate.resolve([makeRecord('departure', { fetchedAt: T0 })])
      arrGate.resolve([makeRecord('arrival', { fetchedAt: T0 })])
      await secondRefresh
    })
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.isRefreshing).toBe(false)
    expect(result.current.status).toBe('live')
    expect(getRateLimitState(T0_MS).count).toBe(2)
  })

  it('blocks a second manual refresh while the first manual refresh is pending', async () => {
    const depGate = deferred<FlightRecord[]>()
    const arrGate = deferred<FlightRecord[]>()
    let first = true
    const fetchFlights = vi.fn((direction: FlightDirection) => {
      if (first) {
        // Mount fetch resolves immediately.
        return Promise.resolve([
          makeRecord(direction, { fetchedAt: T0 }),
        ])
      }
      return direction === 'departure' ? depGate.promise : arrGate.promise
    })
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }

    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    first = false

    vi.advanceTimersByTime(MANUAL_COOLDOWN_MS)
    let p1: Promise<void> = Promise.resolve()
    let p2: Promise<void> = Promise.resolve()
    act(() => {
      p1 = result.current.refresh()
      p2 = result.current.refresh()
    })
    expect(fetchFlights).toHaveBeenCalledTimes(4)
    expect(result.current.isRefreshing).toBe(true)

    await act(async () => {
      depGate.resolve([makeRecord('departure', { fetchedAt: new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString() })])
      arrGate.resolve([makeRecord('arrival', { fetchedAt: new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString() })])
      await Promise.all([p1, p2])
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(4)
    expect(getRateLimitState(T0_MS + MANUAL_COOLDOWN_MS).count).toBe(4)
    expect(result.current.isRefreshing).toBe(false)
    expect(result.current.status).toBe('live')
  })

  it('aborts in-flight requests on unmount and does not save cache or update state', async () => {
    const depGate = deferred<FlightRecord[]>()
    const arrGate = deferred<FlightRecord[]>()
    const signals: Array<AbortSignal | undefined> = []
    const fetchFlights = vi.fn(
      (direction: FlightDirection, signal?: AbortSignal) => {
        signals.push(signal)
        return direction === 'departure' ? depGate.promise : arrGate.promise
      },
    )
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }

    const { result, unmount } = renderHook(() =>
      useFlightBoard({ provider, autoRefresh: true }),
    )
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(signals).toHaveLength(2)
    expect(signals.every((signal) => signal?.aborted === false)).toBe(true)

    unmount()
    expect(signals.every((signal) => signal?.aborted === true)).toBe(true)

    // Settling after unmount must not persist data or throw.
    await act(async () => {
      depGate.resolve([makeRecord('departure', { fetchedAt: T0 })])
      arrGate.reject(new DOMException('Aborted', 'AbortError'))
      await Promise.resolve()
    })
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
    expect(result.current).toBeDefined()

    // A leaked auto-refresh interval would fetch again after unmount.
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 2)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
  })
})

describe('visibility and auto refresh', () => {
  it('does not auto refresh by default and clears timers on unmount', async () => {
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { unmount } = renderHook(() =>
      useFlightBoard({ provider, autoRefresh: false }),
    )
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 3)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    unmount()
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 2)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
  })

  it('auto refreshes every 10 minutes only while visible when enabled', async () => {
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { result, unmount } = renderHook(() =>
      useFlightBoard({ provider, autoRefresh: true }),
    )
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(4)
    expect(getRateLimitState(T0_MS + AUTO_REFRESH_INTERVAL_MS).count).toBe(4)
    expect(result.current.quotaRemaining).toBe(76)

    // Hide the document: timer stops and time passes without any fetch.
    act(() => {
      setDocumentVisibility('hidden')
    })
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 3)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(4)

    // Visible again: interval restarts and fires after another 10 minutes.
    act(() => {
      setDocumentVisibility('visible')
    })
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(6)

    unmount()
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 2)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(6)
  })

  it('defers the initial live fetch while hidden and runs it once visible', async () => {
    visibility = 'hidden'
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { result, unmount } = renderHook(() =>
      useFlightBoard({ provider, autoRefresh: true }),
    )
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(result.current.status).toBe('empty')

    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 2)
    })
    await flushPromises()
    expect(fetchFlights).not.toHaveBeenCalled()

    await act(async () => {
      visibility = 'visible'
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.status).toBe('live')

    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(4)
    unmount()
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 2)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(4)
  })

  it('enables auto refresh from VITE_FLIGHT_AUTO_REFRESH=1 and not from other values', async () => {
    vi.stubEnv('VITE_FLIGHT_AUTO_REFRESH', 'true')
    const first = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const rendered = renderHook(() =>
      useFlightBoard({ provider: first.provider }),
    )
    await flushPromises()
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 2)
    })
    await flushPromises()
    expect(first.fetchFlights).toHaveBeenCalledTimes(2)
    rendered.unmount()

    vi.stubEnv('VITE_FLIGHT_AUTO_REFRESH', '1')
    const second = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const enabled = renderHook(() =>
      useFlightBoard({ provider: second.provider }),
    )
    await flushPromises()
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS)
    })
    await flushPromises()
    expect(second.fetchFlights).toHaveBeenCalledTimes(4)
    enabled.unmount()
    await act(async () => {
      vi.advanceTimersByTime(AUTO_REFRESH_INTERVAL_MS * 2)
    })
    await flushPromises()
    expect(second.fetchFlights).toHaveBeenCalledTimes(4)
  })

  it('respects an injected isVisible override', async () => {
    let visible = false
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { result } = renderHook(() =>
      useFlightBoard({ provider, isVisible: () => visible }),
    )
    await flushPromises()
    expect(fetchFlights).not.toHaveBeenCalled()

    visible = true
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.status).toBe('live')
  })
})

class MemoryStorage implements Storage {
  private data = new Map<string, string>()
  get length(): number {
    return this.data.size
  }
  clear(): void {
    this.data.clear()
  }
  getItem(key: string): string | null {
    return this.data.has(key) ? (this.data.get(key) as string) : null
  }
  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null
  }
  removeItem(key: string): void {
    this.data.delete(key)
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value))
  }
}

describe('live freshness over time and complete-snapshot rules', () => {
  it('exposes expiresAt for a complete live snapshot and resolves to stale after 30 min', async () => {
    const dep = [makeRecord('departure', { fetchedAt: T0 })]
    const arr = [makeRecord('arrival', { fetchedAt: T0 })]
    const { provider } = mockProvider({ isLive: true, departures: dep, arrivals: arr })
    const { result } = renderHook(() =>
      useFlightBoard({ provider, autoRefresh: false }),
    )
    await flushPromises()

    expect(result.current.status).toBe('live')
    expect(result.current.expiresAt).toBe(T0_MS + CACHE_TTL_MS)
    expect(result.current.departuresFetchedAt).toBe(T0)
    expect(result.current.arrivalsFetchedAt).toBe(T0)

    expect(resolveFlightBoardStatus(result.current, T0_MS)).toBe('live')
    expect(
      resolveFlightBoardStatus(result.current, T0_MS + CACHE_TTL_MS - 1),
    ).toBe('live')
    expect(
      resolveFlightBoardStatus(result.current, T0_MS + CACHE_TTL_MS),
    ).toBe('stale')
    expect(
      resolveFlightBoardStatus(result.current, T0_MS + CACHE_TTL_MS + 60_000),
    ).toBe('stale')
    // The hook state itself stays clock-independent (no timer re-render).
    expect(result.current.status).toBe('live')

    // Time passes with auto-refresh off: no fetch occurs, helper reports stale.
    await act(async () => {
      vi.advanceTimersByTime(CACHE_TTL_MS + 60_000)
    })
    await flushPromises()
    expect(result.current.status).toBe('live')
    expect(
      resolveFlightBoardStatus(result.current, Date.now()),
    ).toBe('stale')
  })

  it('uses the earliest direction expiry when cached directions differ', async () => {
    const dep = [makeRecord('departure', { fetchedAt: '2027-01-15T08:40:00.000Z' })]
    const arr = [makeRecord('arrival', { fetchedAt: '2027-01-15T08:55:00.000Z' })]
    seedLiveCache('departure', dep, '2027-01-15T08:40:00.000Z')
    seedLiveCache('arrival', arr, '2027-01-15T08:55:00.000Z')
    seedRateLimit(80, T0_MS - MANUAL_COOLDOWN_MS * 2)

    const { provider } = mockProvider({ isLive: true })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    expect(result.current.status).toBe('live')
    expect(result.current.expiresAt).toBe(
      Date.parse('2027-01-15T08:40:00.000Z') + CACHE_TTL_MS,
    )
    expect(
      resolveFlightBoardStatus(
        result.current,
        Date.parse('2027-01-15T09:10:00.000Z'),
      ),
    ).toBe('stale')
    expect(
      resolveFlightBoardStatus(
        result.current,
        Date.parse('2027-01-15T09:09:59.000Z'),
      ),
    ).toBe('live')
  })

  it('manual refresh after expiry renews expiresAt', async () => {
    let currentFetchedAt = T0
    const fetchFlights = vi.fn((direction: FlightDirection) =>
      Promise.resolve([
        makeRecord(direction, { fetchedAt: currentFetchedAt }),
      ]),
    )
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }
    const { result } = renderHook(() =>
      useFlightBoard({ provider, autoRefresh: false }),
    )
    await flushPromises()
    expect(result.current.expiresAt).toBe(T0_MS + CACHE_TTL_MS)

    // 20 minutes later the snapshot is still fresh; manual refresh renews it.
    await act(async () => {
      vi.advanceTimersByTime(20 * 60 * 1000)
    })
    currentFetchedAt = new Date(T0_MS + 20 * 60 * 1000).toISOString()
    await act(async () => {
      await result.current.refresh()
    })
    await flushPromises()
    expect(result.current.status).toBe('live')
    expect(result.current.expiresAt).toBe(
      T0_MS + 20 * 60 * 1000 + CACHE_TTL_MS,
    )
    // At the old expiry the renewed snapshot is still live.
    expect(
      resolveFlightBoardStatus(result.current, T0_MS + CACHE_TTL_MS),
    ).toBe('live')
  })

  it('treats partial cache (one direction missing) as stale, not live', () => {
    const dep = [makeRecord('departure', { fetchedAt: '2027-01-15T08:55:00.000Z' })]
    seedLiveCache('departure', dep, '2027-01-15T08:55:00.000Z')
    seedRateLimit(80, T0_MS - MANUAL_COOLDOWN_MS * 2)

    const { provider } = mockProvider({ isLive: true })
    const { result } = renderHook(() => useFlightBoard({ provider }))

    expect(result.current.departures).toEqual(dep)
    expect(result.current.arrivals).toEqual([])
    expect(result.current.status).toBe('stale')
    expect(result.current.expiresAt).toBeNull()
    expect(result.current.arrivalsFetchedAt).toBeNull()
  })

  it('treats a cached direction with zero records as partial and stale', () => {
    const dep = [makeRecord('departure', { fetchedAt: '2027-01-15T08:55:00.000Z' })]
    seedLiveCache('departure', dep, '2027-01-15T08:55:00.000Z')
    seedLiveCache('arrival', [], '2027-01-15T08:56:00.000Z')
    seedRateLimit(80, T0_MS - MANUAL_COOLDOWN_MS * 2)

    const { provider } = mockProvider({ isLive: true })
    const { result } = renderHook(() => useFlightBoard({ provider }))

    expect(result.current.departures).toEqual(dep)
    expect(result.current.arrivals).toEqual([])
    expect(result.current.arrivalsFetchedAt).toBe('2027-01-15T08:56:00.000Z')
    expect(result.current.status).toBe('stale')
    expect(result.current.expiresAt).toBeNull()
  })

  it('treats both cached directions empty as empty, not live', () => {
    seedLiveCache('departure', [], '2027-01-15T08:55:00.000Z')
    seedLiveCache('arrival', [], '2027-01-15T08:56:00.000Z')
    seedRateLimit(80, T0_MS - MANUAL_COOLDOWN_MS * 2)

    const { provider } = mockProvider({ isLive: true })
    const { result } = renderHook(() => useFlightBoard({ provider }))

    expect(result.current.departures).toEqual([])
    expect(result.current.arrivals).toEqual([])
    expect(result.current.status).toBe('empty')
    expect(result.current.expiresAt).toBeNull()
    expect(result.current.error).toBeNull()
  })

  it('resolveFlightBoardStatus passes through non-live statuses and keeps demo live', () => {
    const base = {
      status: 'live' as const,
      mode: 'live' as const,
      expiresAt: T0_MS + CACHE_TTL_MS,
    }
    expect(resolveFlightBoardStatus({ ...base, status: 'stale' }, T0_MS)).toBe('stale')
    expect(resolveFlightBoardStatus({ ...base, status: 'error' }, T0_MS)).toBe('error')
    expect(resolveFlightBoardStatus({ ...base, status: 'empty' }, T0_MS)).toBe('empty')
    expect(resolveFlightBoardStatus({ ...base, status: 'loading' }, T0_MS)).toBe('loading')
    expect(
      resolveFlightBoardStatus({ ...base, mode: 'demo', expiresAt: null }, T0_MS + CACHE_TTL_MS * 10),
    ).toBe('live')
    expect(
      resolveFlightBoardStatus({ ...base, expiresAt: null }, T0_MS),
    ).toBe('stale')
    expect(
      resolveFlightBoardStatus({ ...base }, Number.NaN),
    ).toBe('stale')
  })

  it('demo mode stays live past the TTL when evaluated with a later clock', async () => {
    const { provider } = mockProvider({
      isLive: false,
      departures: [makeDemoRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeDemoRecord('arrival', { fetchedAt: T0 })],
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(result.current.mode).toBe('demo')
    expect(result.current.status).toBe('live')
    expect(result.current.expiresAt).toBeNull()
    expect(
      resolveFlightBoardStatus(result.current, T0_MS + CACHE_TTL_MS * 10),
    ).toBe('live')
  })
})

describe('dependency injection', () => {
  it('uses injected storage and clock instead of localStorage', async () => {
    const storage = new MemoryStorage()
    const { provider } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { result } = renderHook(() =>
      useFlightBoard({
        provider,
        storage,
        now: () => T0_MS,
        autoRefresh: false,
      }),
    )
    await flushPromises()

    expect(result.current.status).toBe('live')
    expect(storage.getItem(CACHE_KEY)).not.toBeNull()
    expect(storage.getItem(RATE_LIMIT_STORAGE_KEY)).not.toBeNull()
    expect(JSON.parse(storage.getItem(RATE_LIMIT_STORAGE_KEY) ?? '{}').count).toBe(2)
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
    expect(localStorage.getItem(RATE_LIMIT_STORAGE_KEY)).toBeNull()
  })
})

describe('server quota integration', () => {
  // Next JST month start for January 2027: 2027-02-01 00:00 JST.
  const RESET_AT = '2027-01-31T15:00:00.000Z'

  function makeQuota(overrides: Partial<ServerQuota> = {}): ServerQuota {
    return {
      limit: 80,
      used: 12,
      remaining: 68,
      resetAt: RESET_AT,
      period: '2027-01',
      ...overrides,
    }
  }

  it('reads /quota on mount without consuming local quota and prefers server remaining for display', async () => {
    const departures = [makeRecord('departure', { fetchedAt: T0 })]
    const arrivals = [makeRecord('arrival', { fetchedAt: T0 })]
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures,
      arrivals,
    })
    const quota = makeQuota({ used: 12, remaining: 68 })
    const getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<ServerQuota | null> => quota,
    )
    provider.getQuota = getQuota

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    // One read before the mount fetch (for gating) and one after it.
    expect(getQuota).toHaveBeenCalledTimes(2)
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.serverQuota).toEqual(quota)
    expect(result.current.quotaRemaining).toBe(68)
    expect(result.current.quotaResetAt).toBe(RESET_AT)
    expect(result.current.status).toBe('live')
    // The non-consuming /quota reads did not add to the local request count.
    expect(getRateLimitState(T0_MS).count).toBe(2)
    unmount()
  })

  it('prefers server quota over the local counter for display and gating', async () => {
    // Local counter is exhausted (80/80) but the server says 20 remain.
    seedRateLimit(80, T0_MS - MANUAL_COOLDOWN_MS * 2)
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const quota = makeQuota({ used: 60, remaining: 20 })
    const getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<ServerQuota | null> => quota,
    )
    provider.getQuota = getQuota

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.serverQuota).toEqual(quota)
    expect(result.current.quotaRemaining).toBe(20)
    expect(getRateLimitState(T0_MS).count).toBe(82)
    unmount()
  })

  it('blocks refresh without calling /flights when the server quota is exhausted', async () => {
    const { provider, fetchFlights } = mockProvider({ isLive: true })
    const exhausted = makeQuota({ used: 80, remaining: 0 })
    const getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<ServerQuota | null> => exhausted,
    )
    provider.getQuota = getQuota

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(getQuota).toHaveBeenCalledTimes(1)
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(result.current.serverQuota).toEqual(exhausted)
    expect(result.current.quotaRemaining).toBe(0)
    expect(result.current.status).toBe('empty')
    expect(getRateLimitState(T0_MS).count).toBe(0)

    await act(async () => {
      await result.current.refresh()
    })
    await flushPromises()

    expect(fetchFlights).not.toHaveBeenCalled()
    expect(getQuota).toHaveBeenCalledTimes(1)
    expect(result.current.quotaRemaining).toBe(0)
    unmount()
  })

  it('uses lastQuota from /flights when getQuota returns null', async () => {
    const quota = makeQuota({ used: 2, remaining: 78 })
    const fetchFlights = vi.fn(
      (direction: FlightDirection): Promise<FlightRecord[]> => {
        provider.lastQuota = quota
        return Promise.resolve([makeRecord(direction, { fetchedAt: T0 })])
      },
    )
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      lastQuota: null,
      fetchFlights,
      getQuota: vi.fn(
        async (_signal?: AbortSignal): Promise<ServerQuota | null> => null,
      ),
    }

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.serverQuota).toEqual(quota)
    expect(result.current.quotaRemaining).toBe(78)
    expect(result.current.quotaResetAt).toBe(RESET_AT)
    unmount()
  })

  it('refreshes server quota after a manual refresh', async () => {
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    let quota = makeQuota({ used: 2, remaining: 78 })
    const getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<ServerQuota | null> => quota,
    )
    provider.getQuota = getQuota

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(getQuota).toHaveBeenCalledTimes(2)
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.quotaRemaining).toBe(78)

    vi.advanceTimersByTime(MANUAL_COOLDOWN_MS)
    quota = makeQuota({ used: 4, remaining: 76 })
    await act(async () => {
      await result.current.refresh()
    })
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(4)
    expect(getQuota).toHaveBeenCalledTimes(3)
    expect(result.current.serverQuota).toEqual(quota)
    expect(result.current.quotaRemaining).toBe(76)
    unmount()
  })

  it('retains cached data on a 429 refresh failure and does not retry', async () => {
    const cachedDep = [
      makeRecord('departure', {
        flightId: 'cached-dep-429',
        fetchedAt: '2027-01-15T08:00:00.000Z',
      }),
    ]
    const cachedArr = [
      makeRecord('arrival', {
        flightId: 'cached-arr-429',
        fetchedAt: '2027-01-15T08:00:00.000Z',
      }),
    ]
    seedLiveCache('departure', cachedDep, '2027-01-15T08:00:00.000Z')
    seedLiveCache('arrival', cachedArr, '2027-01-15T08:00:00.000Z')

    const fetchFlights = vi.fn(() =>
      Promise.reject(
        new Error(
          'Flight proxy request failed: 429 Too Many Requests (monthly quota exceeded)',
        ),
      ),
    )
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
    }

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.status).toBe('stale')
    expect(result.current.error).toContain('429')
    expect(result.current.departures).toEqual(cachedDep)
    expect(result.current.arrivals).toEqual(cachedArr)
    expect(result.current.isRefreshing).toBe(false)
    const cache = loadCache()
    expect(cache.departure?.records).toEqual(cachedDep)
    expect(cache.arrival?.records).toEqual(cachedArr)
    unmount()
  })

  it('refreshes only the requested direction with 1 provider call, 1 recordFetch, and preserves the other snapshot', async () => {
    const depV1 = [
      makeRecord('departure', {
        flightId: 'dep-1',
        gate: 'A1',
        fetchedAt: T0,
      }),
    ]
    const arrV1 = [
      makeRecord('arrival', {
        flightId: 'arr-1',
        gate: 'B1',
        fetchedAt: T0,
      }),
    ]
    const nextFetchedAt = new Date(T0_MS + MANUAL_COOLDOWN_MS).toISOString()
    const depV2 = [
      makeRecord('departure', {
        flightId: 'dep-1',
        gate: 'A9',
        fetchedAt: nextFetchedAt,
      }),
    ]
    const arrV2 = [
      makeRecord('arrival', {
        flightId: 'arr-1',
        gate: 'B9',
        fetchedAt: nextFetchedAt,
      }),
    ]

    let quota = makeQuota({ used: 10, remaining: 70 })
    let phase = 0
    const fetchFlights = vi.fn((direction: FlightDirection) =>
      Promise.resolve(
        direction === 'departure'
          ? phase === 0
            ? depV1
            : depV2
          : phase === 0
            ? arrV1
            : arrV2,
      ),
    )
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
      getQuota: vi.fn(
        async (_signal?: AbortSignal): Promise<ServerQuota | null> => quota,
      ),
    }

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(getRateLimitState(T0_MS).count).toBe(2)
    expect(result.current.departures).toEqual(depV1)
    expect(result.current.arrivals).toEqual(arrV1)

    vi.advanceTimersByTime(MANUAL_COOLDOWN_MS)
    phase = 1
    quota = makeQuota({ used: 11, remaining: 69 })
    await act(async () => {
      await result.current.refresh('departure')
    })
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('departure')
    // Exactly one recordFetch for the single-direction refresh.
    expect(getRateLimitState(T0_MS + MANUAL_COOLDOWN_MS).count).toBe(3)
    expect(result.current.departures[0].gate).toBe('A9')
    // Arrival snapshot (records + fetchedAt) is preserved untouched.
    expect(result.current.arrivals).toEqual(arrV1)
    expect(result.current.arrivalsFetchedAt).toBe(T0)
    // Server quota decrement from /quota is reflected for display/gating.
    expect(result.current.serverQuota).toEqual(quota)
    expect(result.current.quotaRemaining).toBe(69)
    expect(result.current.quotaResetAt).toBe(RESET_AT)

    const cache = loadCache()
    expect(cache.departure?.records[0].gate).toBe('A9')
    expect(cache.arrival?.records).toEqual(arrV1)
    expect(cache.arrival?.fetchedAt).toBe(T0)
    unmount()
  })

  it('blocks a per-direction refresh when server remaining is below 1', async () => {
    const exhausted = makeQuota({ used: 80, remaining: 0 })
    const fetchFlights = vi.fn(() => Promise.resolve<FlightRecord[]>([]))
    const provider: FlightDataProvider = {
      id: 'mock-live',
      name: 'MOCK LIVE',
      isLive: true,
      fetchFlights,
      getQuota: vi.fn(
        async (_signal?: AbortSignal): Promise<ServerQuota | null> => exhausted,
      ),
    }

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(getRateLimitState(T0_MS).count).toBe(0)

    await act(async () => {
      await result.current.refresh('arrival')
    })
    await flushPromises()
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(getRateLimitState(T0_MS).count).toBe(0)
    expect(result.current.quotaRemaining).toBe(0)
    expect(result.current.serverQuota).toEqual(exhausted)
    unmount()
  })

  it('allows a per-direction refresh with only 1 local request remaining', async () => {
    seedRateLimit(79, T0_MS - MANUAL_COOLDOWN_MS * 2)
    const freshDep = [makeRecord('departure', { fetchedAt: T0 })]
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: freshDep,
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    // Pair mount needs 2 requests: blocked.
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(result.current.quotaRemaining).toBe(1)

    await act(async () => {
      await result.current.refresh('departure')
    })
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(result.current.departures).toEqual(freshDep)
    expect(result.current.arrivals).toEqual([])
    expect(result.current.quotaRemaining).toBe(0)
    expect(getRateLimitState(T0_MS).count).toBe(80)
    unmount()
  })

  it('keeps the 60s cooldown global across per-direction refreshes', async () => {
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    vi.advanceTimersByTime(MANUAL_COOLDOWN_MS)
    await act(async () => {
      await result.current.refresh('departure')
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('departure')

    // Another direction immediately after is still blocked by the global cooldown.
    await act(async () => {
      await result.current.refresh('arrival')
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(3)

    vi.advanceTimersByTime(MANUAL_COOLDOWN_MS)
    await act(async () => {
      await result.current.refresh('arrival')
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(4)
    expect(fetchFlights.mock.calls[3][0]).toBe('arrival')
    unmount()
  })

  it('keeps quotaResetAt null when server resetAt is null (header renders —)', async () => {
    const quota = makeQuota({ used: 0, remaining: 80, resetAt: null })
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    provider.getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<ServerQuota | null> => quota,
    )

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.serverQuota).toEqual(quota)
    expect(result.current.quotaResetAt).toBeNull()
    expect(result.current.quotaRemaining).toBe(80)
    unmount()
  })

  it('falls back to local quota for gating once server resetAt has passed', async () => {
    const expired = makeQuota({
      used: 80,
      remaining: 0,
      resetAt: new Date(T0_MS + 5000).toISOString(),
    })
    const freshDep = [makeRecord('departure', { fetchedAt: T0 })]
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: freshDep,
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<ServerQuota | null> => expired,
    )
    provider.getQuota = getQuota

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(getQuota).toHaveBeenCalledTimes(1)
    expect(result.current.quotaRemaining).toBe(0)

    vi.advanceTimersByTime(5000)
    await act(async () => {
      await result.current.refresh('departure')
    })
    await flushPromises()

    // Expired server snapshot is not authoritative; local quota allows 1 request.
    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(result.current.departures).toEqual(freshDep)
    expect(result.current.serverQuota).toBeNull()
    expect(result.current.quotaResetAt).toBeNull()
    expect(result.current.quotaRemaining).toBe(79)
    unmount()
  })

  it('rolls over to the new JST month when the server resetAt passes and uses the local fallback', async () => {
    // 2027-01-31 23:59 JST; server snapshot expires at 2027-02-01 00:00 JST.
    vi.setSystemTime(new Date('2027-01-31T14:59:00.000Z'))
    const expired = makeQuota({
      used: 80,
      remaining: 0,
      resetAt: '2027-01-31T15:00:00.000Z',
      period: '2027-01',
    })
    const freshDep = [makeRecord('departure', { fetchedAt: T0 })]
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: freshDep,
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const getQuota = vi.fn(
      async (_signal?: AbortSignal): Promise<ServerQuota | null> => expired,
    )
    provider.getQuota = getQuota

    const { result, unmount } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(fetchFlights).not.toHaveBeenCalled()
    expect(result.current.serverQuota).toEqual(expired)
    expect(result.current.quotaRemaining).toBe(0)
    expect(getQuota).toHaveBeenCalledTimes(1)

    // Cross 2027-02-01 00:00 JST: the old snapshot is inactive and the local
    // fallback starts the new JST month at 0 used / 80 remaining.
    vi.advanceTimersByTime(60_000)
    await act(async () => {
      await result.current.refresh('departure')
    })
    await flushPromises()

    const febMs = Date.parse('2027-01-31T15:00:00.000Z')
    expect(fetchFlights).toHaveBeenCalledTimes(1)
    expect(fetchFlights.mock.calls[0][0]).toBe('departure')
    expect(getRateLimitState(febMs).month).toBe('2027-02')
    expect(getRateLimitState(febMs).count).toBe(1)
    expect(result.current.serverQuota).toBeNull()
    expect(result.current.quotaResetAt).toBeNull()
    expect(result.current.quotaRemaining).toBe(79)
    unmount()
  })
})

describe('official Haneda source (unmetered)', () => {
  it('mounts and refreshes official records without local quota consumption or cooldown gating', async () => {
    // Exhausted local quota and active cooldown must not block the official source.
    seedRateLimit(80, T0_MS - 1_000)
    const before = getRateLimitState(T0_MS)

    const departures = [
      makeRecord('departure', {
        flightId: 'official-dep-1',
        source: 'haneda-official',
        fetchedAt: T0,
        sourceUpdatedAt: '2027-01-15T08:59:00.000Z',
        destinationNameJa: '大阪（伊丹）',
        destinationNameEn: 'Osaka (Itami)',
      }),
    ]
    const arrivals = [
      makeRecord('arrival', {
        flightId: 'official-arr-1',
        source: 'haneda-official',
        fetchedAt: T0,
        originNameJa: '大阪（伊丹）',
        originNameEn: 'Osaka (Itami)',
      }),
    ]
    const fetchFlights = vi.fn((direction: FlightDirection) =>
      Promise.resolve(direction === 'departure' ? departures : arrivals),
    )
    const getQuota = vi.fn()
    const provider: FlightDataProvider = {
      id: 'haneda-official',
      name: 'HANEDA OFFICIAL',
      isLive: true,
      unmetered: true,
      fetchFlights,
      getQuota,
    }

    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()

    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(getQuota).not.toHaveBeenCalled()
    expect(result.current.mode).toBe('live')
    expect(result.current.providerId).toBe('haneda-official')
    expect(result.current.isOfficialSource).toBe(true)
    expect(result.current.status).toBe('live')
    expect(result.current.departures).toEqual(departures)
    expect(result.current.arrivals).toEqual(arrivals)
    expect(result.current.error).toBeNull()

    // Official records are cached and label fields are preserved.
    const cache = loadCache()
    expect(cache.departure?.records).toEqual(departures)
    expect(cache.departure?.records[0].destinationNameJa).toBe('大阪（伊丹）')
    expect(cache.arrival?.records).toEqual(arrivals)

    // Local quota counter/cooldown stamp were not touched by the mount fetch.
    const afterMount = getRateLimitState(T0_MS)
    expect(afterMount.count).toBe(before.count)
    expect(afterMount.count).toBe(80)
    expect(afterMount.lastManualFetchAt).toBe(before.lastManualFetchAt)

    // Manual per-direction refresh is not blocked by cooldown or zero quota.
    await act(async () => {
      await result.current.refresh('departure')
    })
    expect(fetchFlights).toHaveBeenCalledTimes(3)
    expect(fetchFlights.mock.calls[2][0]).toBe('departure')
    const afterRefresh = getRateLimitState(T0_MS)
    expect(afterRefresh.count).toBe(80)
    expect(afterRefresh.lastManualFetchAt).toBe(before.lastManualFetchAt)
    expect(result.current.departures).toEqual(departures)
    expect(result.current.status).toBe('live')
  })

  it('keeps cached official records on refresh error and does not touch local quota', async () => {
    const cachedDep = [
      makeRecord('departure', {
        flightId: 'official-cached-dep',
        source: 'haneda-official',
        fetchedAt: '2027-01-15T08:00:00.000Z',
      }),
    ]
    const cachedArr = [
      makeRecord('arrival', {
        flightId: 'official-cached-arr',
        source: 'haneda-official',
        fetchedAt: '2027-01-15T08:01:00.000Z',
      }),
    ]
    seedLiveCache('departure', cachedDep, '2027-01-15T08:00:00.000Z')
    seedLiveCache('arrival', cachedArr, '2027-01-15T08:01:00.000Z')
    seedRateLimit(80, T0_MS)

    const fetchFlights = vi.fn(() =>
      Promise.reject(
        new Error(
          '羽田空港公式サイトのデータを取得できませんでした。暫くしてから再度お試しください。',
        ),
      ),
    )
    const provider: FlightDataProvider = {
      id: 'haneda-official',
      name: 'HANEDA OFFICIAL',
      isLive: true,
      unmetered: true,
      fetchFlights,
    }

    const { result } = renderHook(() => useFlightBoard({ provider }))
    expect(result.current.departures).toEqual(cachedDep)
    expect(result.current.arrivals).toEqual(cachedArr)
    expect(result.current.isOfficialSource).toBe(true)

    await flushPromises()

    // Unmetered source still attempted the refresh despite exhausted quota/cooldown.
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.status).toBe('stale')
    expect(result.current.error).toContain('羽田空港公式サイト')
    expect(result.current.departures).toEqual(cachedDep)
    expect(result.current.arrivals).toEqual(cachedArr)
    expect(result.current.isRefreshing).toBe(false)

    const cache = loadCache()
    expect(cache.departure?.records).toEqual(cachedDep)
    expect(cache.arrival?.records).toEqual(cachedArr)
    expect(cache.departure?.fetchedAt).toBe('2027-01-15T08:00:00.000Z')
    expect(getRateLimitState(T0_MS).count).toBe(80)
    expect(getRateLimitState(T0_MS).lastManualFetchAt).toBe(T0_MS)
  })

  it('exposes non-official provider metadata for metered providers', async () => {
    const { provider } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { result } = renderHook(() => useFlightBoard({ provider }))
    await flushPromises()
    expect(result.current.providerId).toBe('mock-live')
    expect(result.current.isOfficialSource).toBe(false)
  })
})

describe('clock separation', () => {
  it('1s clock ticks never trigger provider fetches', async () => {
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })

    const { result, unmount } = renderHook(() => ({
      clock: useClock(),
      board: useFlightBoard({ provider }),
    }))
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    const firstClock = result.current.clock.toISOString()

    act(() => {
      vi.advanceTimersByTime(5000)
    })
    await flushPromises()
    expect(result.current.clock.toISOString()).not.toBe(firstClock)
    expect(result.current.clock.toISOString()).toBe(
      new Date(T0_MS + 5000).toISOString(),
    )
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    expect(result.current.board.status).toBe('live')

    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('re-renders of the clock do not duplicate the mount fetch', async () => {
    const { provider, fetchFlights } = mockProvider({
      isLive: true,
      departures: [makeRecord('departure', { fetchedAt: T0 })],
      arrivals: [makeRecord('arrival', { fetchedAt: T0 })],
    })
    const { unmount } = renderHook(() => {
      useClock()
      return useFlightBoard({ provider, autoRefresh: false })
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)

    await act(async () => {
      vi.advanceTimersByTime(10_000)
    })
    await flushPromises()
    expect(fetchFlights).toHaveBeenCalledTimes(2)
    unmount()
  })
})

describe('helpers', () => {
  it('latestSourceUpdatedAt picks the newest valid timestamp', () => {
    expect(latestSourceUpdatedAt([])).toBeNull()
    expect(
      latestSourceUpdatedAt([
        makeRecord('departure', { sourceUpdatedAt: null }),
        makeRecord('arrival', { sourceUpdatedAt: 'bad-date' }),
      ]),
    ).toBeNull()
    expect(
      latestSourceUpdatedAt([
        makeRecord('departure', { sourceUpdatedAt: '2027-01-15T08:00:00.000Z' }),
        makeRecord('arrival', { sourceUpdatedAt: '2027-01-15T08:30:00.000Z' }),
        makeRecord('departure', { sourceUpdatedAt: '2027-01-15T08:15:00.000Z' }),
      ]),
    ).toBe('2027-01-15T08:30:00.000Z')
  })
})
