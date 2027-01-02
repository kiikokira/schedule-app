import { useCallback, useEffect, useRef, useState } from 'react'
import { createProvider } from '../providers/aviationstackProvider'
import { HANEDA_OFFICIAL_PROVIDER_ID } from '../providers/hanedaOfficialProvider'
import {
  CACHE_TTL_MS,
  isCacheFresh,
  loadCache,
  saveCache,
} from '../services/cache'
import {
  AUTO_REFRESH_INTERVAL_MS,
  MONTHLY_LIMIT,
  isAutoRefreshEnabled,
  isInCooldown,
  recordFetch,
  remainingQuota,
} from '../services/rateLimit'
import { diffFlights } from '../services/diff'
import type {
  FlightDataProvider,
  FlightDirection,
  FlightRecord,
  ServerQuota,
} from '../types/flight'

export type FlightBoardMode = 'demo' | 'live'

export type FlightBoardStatus = 'loading' | 'live' | 'stale' | 'error' | 'empty'

/** One full refresh (both directions) hits the proxy twice. */
export const REQUESTS_PER_REFRESH = 2
/** A per-direction manual refresh hits the proxy once. */
export const REQUESTS_PER_DIRECTION = 1

export interface UseFlightBoardOptions {
  /** Provider injection for tests; defaults to `createProvider()` (demo unless proxy URL is set). */
  provider?: FlightDataProvider
  /** Storage injection for tests; `undefined` uses localStorage, `null` disables persistence. */
  storage?: Storage | null
  /** Millisecond clock injection for tests; defaults to `Date.now`. */
  now?: () => number
  /** Overrides `import.meta.env.VITE_FLIGHT_AUTO_REFRESH === '1'` (opt-in 10 min auto refresh). */
  autoRefresh?: boolean
  /** Visibility injection for tests; defaults to `document.visibilityState !== 'hidden'`. */
  isVisible?: () => boolean
}

export interface FlightBoardState {
  departures: FlightRecord[]
  arrivals: FlightRecord[]
  mode: FlightBoardMode
  /** Active provider id (e.g. `haneda-official`, `aviationstack`, `demo`). */
  providerId: string
  /** True when the active live provider is the official Haneda source. */
  isOfficialSource: boolean
  /**
   * Status computed at the last state update (clock-independent).
   * For live mode, use `resolveFlightBoardStatus(state, nowMs)` to get the
   * effective status as time passes (e.g. `live` -> `stale` after `expiresAt`).
   */
  status: FlightBoardStatus
  /** Newest successful fetchedAt among displayed snapshots (ISO) or null. */
  lastFetchedAt: string | null
  /** Newest non-null sourceUpdatedAt among displayed records (ISO) or null. */
  sourceUpdatedAt: string | null
  /** Per-direction snapshot fetchedAt (ISO) or null when that direction has no snapshot. */
  departuresFetchedAt: string | null
  arrivalsFetchedAt: string | null
  /**
   * Epoch ms when the complete live snapshot expires (min of both directions'
   * fetchedAt + 30 min TTL). Null unless both directions are present and non-empty.
   * Use `resolveFlightBoardStatus` with a ticking clock to display STALE on time.
   */
  expiresAt: number | null
  error: string | null
  isRefreshing: boolean
  /** Remaining requests for display/gating: server quota when known, else local counter. */
  quotaRemaining: number
  /** Latest server-authoritative quota, or null when unavailable (e.g. DEMO / old proxy). */
  serverQuota: ServerQuota | null
  /**
   * Server reset timestamp (`ServerQuota.resetAt`: next JST month start ISO),
   * or null when unknown/unavailable/corrupt. The local fallback computes its
   * own next JST month start for display.
   */
  quotaResetAt: string | null
}

export interface UseFlightBoardResult extends FlightBoardState {
  /**
   * Manual refresh. With a direction, fetches only that direction (1 request,
   * 1 recordFetch) and preserves the other direction's snapshot. Without a
   * direction, fetches both directions atomically as a 2-request pair
   * (compatibility / auto-refresh / mount behavior).
   */
  refresh: (direction?: FlightDirection) => Promise<void>
}

interface Snapshot {
  records: FlightRecord[]
  fetchedAt: string | null
  present: boolean
}

type FlightBoardStatusInput = Pick<FlightBoardState, 'status' | 'mode' | 'expiresAt'>

/**
 * Computes the effective status for a given clock value.
 * `state.status` is only recomputed on state changes (fetch/mount), so a board
 * left open past the 30 min cache TTL would keep `'live'`. Task 4 should call
 * this with the ticking `useClock()` time so the display transitions to
 * `'stale'` at `expiresAt` without any fetch or hook re-render on ticks.
 * Demo mode never expires. Non-live statuses pass through unchanged.
 */
export function resolveFlightBoardStatus(
  state: FlightBoardStatusInput,
  nowMs: number = Date.now(),
): FlightBoardStatus {
  if (state.status !== 'live') return state.status
  if (state.mode !== 'live') return 'live'
  if (state.expiresAt === null || !Number.isFinite(nowMs)) return 'stale'
  return nowMs < state.expiresAt ? 'live' : 'stale'
}

function latestIso(
  values: ReadonlyArray<string | null | undefined>,
): string | null {
  let latest: string | null = null
  let latestMs = -Infinity
  for (const value of values) {
    if (!value) continue
    const ms = Date.parse(value)
    if (!Number.isFinite(ms)) continue
    if (ms > latestMs) {
      latestMs = ms
      latest = value
    }
  }
  return latest
}

export function latestSourceUpdatedAt(records: readonly FlightRecord[]): string | null {
  return latestIso(records.map((record) => record.sourceUpdatedAt))
}

export function latestFetchedAt(records: readonly FlightRecord[]): string | null {
  return latestIso(records.map((record) => record.fetchedAt))
}

/**
 * Quota gate for a refresh that needs `requestsNeeded` proxy requests.
 * Quota is checked once before any request: at least `requestsNeeded` requests
 * must remain (server remaining when active, else local counter) and the 60s
 * global cooldown must have elapsed. Requests for the same refresh are then
 * sent without calling `canFetch` again in between.
 */
export function canFetchRequests(
  now: number,
  requestsNeeded: number,
  storage?: Storage | null,
  monthlyLimit: number = MONTHLY_LIMIT,
  serverRemaining?: number | null,
): boolean {
  if (!(requestsNeeded > 0)) return false
  const remaining =
    serverRemaining === null || serverRemaining === undefined
      ? remainingQuota(now, monthlyLimit, storage)
      : serverRemaining
  if (remaining < requestsNeeded) return false
  if (isInCooldown(now, storage)) return false
  return true
}

/** Quota gate for a full two-direction refresh pair (needs 2 requests). */
export function canFetchRefreshPair(
  now: number,
  storage?: Storage | null,
  monthlyLimit: number = MONTHLY_LIMIT,
  serverRemaining?: number | null,
): boolean {
  return canFetchRequests(
    now,
    REQUESTS_PER_REFRESH,
    storage,
    monthlyLimit,
    serverRemaining,
  )
}

/** Quota gate for a single-direction refresh (needs 1 request). */
export function canFetchDirection(
  now: number,
  storage?: Storage | null,
  monthlyLimit: number = MONTHLY_LIMIT,
  serverRemaining?: number | null,
): boolean {
  return canFetchRequests(
    now,
    REQUESTS_PER_DIRECTION,
    storage,
    monthlyLimit,
    serverRemaining,
  )
}

/**
 * True when a server quota snapshot is still current at `nowMs`.
 * A snapshot whose resetAt (next JST month start) has already passed is
 * inactive: the server's monthly window has rolled over since the snapshot
 * was taken, so the client must not keep treating it as authoritative.
 */
export function isServerQuotaActive(
  quota: ServerQuota | null,
  nowMs: number,
): boolean {
  if (!quota) return false
  if (quota.resetAt) {
    const resetMs = Date.parse(quota.resetAt)
    if (Number.isFinite(resetMs) && nowMs >= resetMs) return false
  }
  return true
}

/** Returns the server quota only while its resetAt has not passed. */
export function activeServerQuota(
  quota: ServerQuota | null,
  nowMs: number,
): ServerQuota | null {
  return isServerQuotaActive(quota, nowMs) ? quota : null
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}

function isAbortError(error: unknown): boolean {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) {
    return error.name === 'AbortError'
  }
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'AbortError'
  )
}

function emptySnapshot(): Snapshot {
  return { records: [], fetchedAt: null, present: false }
}

/**
 * Marks gate changes only when both the previous displayed snapshot and the
 * next snapshot contain a confirmed (non-empty) gate for the same flight and
 * the gates differ. Missing gates on either side never produce a change.
 */
function applyGateChanges(
  previousRecords: readonly FlightRecord[],
  nextRecords: FlightRecord[],
): FlightRecord[] {
  if (previousRecords.length === 0 || nextRecords.length === 0) return nextRecords
  const { gateChanges } = diffFlights(previousRecords, nextRecords)
  if (gateChanges.length === 0) return nextRecords
  const fromById = new Map<string, string>()
  for (const change of gateChanges) {
    fromById.set(change.flightId, change.from)
  }
  return nextRecords.map((record) => {
    const from = fromById.get(record.flightId)
    return from === undefined ? record : { ...record, gateChangedFrom: from }
  })
}

function snapshotExpiry(fetchedAt: string | null): number | null {
  if (!fetchedAt) return null
  const ms = Date.parse(fetchedAt)
  return Number.isFinite(ms) ? ms + CACHE_TTL_MS : null
}

function combinedExpiry(departures: Snapshot, arrivals: Snapshot): number | null {
  const dep = snapshotExpiry(departures.fetchedAt)
  const arr = snapshotExpiry(arrivals.fetchedAt)
  if (dep === null || arr === null) return null
  return Math.min(dep, arr)
}

/**
 * Base status rules shared by cache init, live refresh, and demo load:
 * - error: `stale` when any records are kept, otherwise `error`
 * - both directions present but both empty: `empty`
 * - partial snapshot (missing direction or an empty direction alongside data):
 *   `stale` when records exist, otherwise `empty`
 * - complete snapshot (both directions present and non-empty): `live` only when
 *   fresh (TTL applies to live mode) or when TTL does not apply (demo), else `stale`
 */
function evaluateStatus(params: {
  departures: Snapshot
  arrivals: Snapshot
  hasError: boolean
  nowMs: number
  ttlApplies: boolean
}): { status: FlightBoardStatus; expiresAt: number | null } {
  const { departures, arrivals, hasError, nowMs, ttlApplies } = params
  const depHasData = departures.records.length > 0
  const arrHasData = arrivals.records.length > 0
  const hasData = depHasData || arrHasData
  const bothPresent = departures.present && arrivals.present
  const complete = bothPresent && depHasData && arrHasData

  if (hasError) {
    return { status: hasData ? 'stale' : 'error', expiresAt: null }
  }
  if (bothPresent && !hasData) {
    return { status: 'empty', expiresAt: null }
  }
  if (!complete) {
    return { status: hasData ? 'stale' : 'empty', expiresAt: null }
  }
  if (!ttlApplies) {
    return { status: 'live', expiresAt: null }
  }
  const expiresAt = combinedExpiry(departures, arrivals)
  const fresh =
    departures.fetchedAt !== null &&
    arrivals.fetchedAt !== null &&
    isCacheFresh(departures.fetchedAt, nowMs) &&
    isCacheFresh(arrivals.fetchedAt, nowMs)
  return { status: fresh ? 'live' : 'stale', expiresAt }
}

function initialLiveState(
  base: FlightBoardState,
  storage: Storage | null | undefined,
  nowMs: number,
): FlightBoardState {
  const cache = loadCache(storage)
  if (cache.departure === null && cache.arrival === null) return base

  const departures: Snapshot = cache.departure
    ? { records: cache.departure.records, fetchedAt: cache.departure.fetchedAt, present: true }
    : emptySnapshot()
  const arrivals: Snapshot = cache.arrival
    ? { records: cache.arrival.records, fetchedAt: cache.arrival.fetchedAt, present: true }
    : emptySnapshot()
  const { status, expiresAt } = evaluateStatus({
    departures,
    arrivals,
    hasError: false,
    nowMs,
    ttlApplies: true,
  })
  return {
    ...base,
    departures: departures.records,
    arrivals: arrivals.records,
    departuresFetchedAt: departures.fetchedAt,
    arrivalsFetchedAt: arrivals.fetchedAt,
    lastFetchedAt: latestIso([departures.fetchedAt, arrivals.fetchedAt]),
    sourceUpdatedAt: latestSourceUpdatedAt([
      ...departures.records,
      ...arrivals.records,
    ]),
    status,
    expiresAt,
  }
}

function retainOrUpdateSnapshot(
  previousRecords: FlightRecord[],
  previousFetchedAt: string | null,
  update: { records: FlightRecord[]; fetchedAt: string } | undefined,
): Snapshot {
  if (update) {
    return { records: update.records, fetchedAt: update.fetchedAt, present: true }
  }
  return {
    records: previousRecords,
    fetchedAt: previousFetchedAt,
    present: previousFetchedAt !== null,
  }
}

/**
 * Flight board data hook.
 * Clock-independent: it never re-renders by itself on a 1s tick.
 * - DEMO provider: loads local demo data for both directions, zero network.
 * - LIVE provider: loads cache immediately, fetches both directions on mount
 *   when visible and the quota allows (>= 2 requests), optionally auto-refreshes
 *   every 10 minutes only while the document is visible and only when enabled.
 */
export function useFlightBoard(
  options: UseFlightBoardOptions = {},
): UseFlightBoardResult {
  const optionsRef = useRef(options)
  optionsRef.current = options

  const providerRef = useRef<FlightDataProvider | null>(null)
  if (providerRef.current === null) {
    providerRef.current = options.provider ?? createProvider()
  }
  const provider = providerRef.current
  const isUnmetered = provider.unmetered === true
  const isOfficialSource = provider.id === HANEDA_OFFICIAL_PROVIDER_ID

  const nowMs = useCallback((): number => {
    const injected = optionsRef.current.now
    const value = injected ? injected() : Date.now()
    return Number.isFinite(value) ? value : Date.now()
  }, [])

  const getStorage = useCallback((): Storage | null | undefined => {
    return optionsRef.current.storage
  }, [])

  const isVisible = useCallback((): boolean => {
    const injected = optionsRef.current.isVisible
    if (injected) return injected()
    if (typeof document === 'undefined') return true
    return document.visibilityState !== 'hidden'
  }, [])

  const [state, setState] = useState<FlightBoardState>(() => {
    const mode: FlightBoardMode = provider.isLive ? 'live' : 'demo'
    const base: FlightBoardState = {
      departures: [],
      arrivals: [],
      mode,
      providerId: provider.id,
      isOfficialSource,
      status: 'loading',
      lastFetchedAt: null,
      sourceUpdatedAt: null,
      departuresFetchedAt: null,
      arrivalsFetchedAt: null,
      expiresAt: null,
      error: null,
      isRefreshing: false,
      quotaRemaining: remainingQuota(nowMs(), MONTHLY_LIMIT, getStorage()),
      serverQuota: null,
      quotaResetAt: null,
    }
    if (!provider.isLive) return base
    return initialLiveState(base, getStorage(), nowMs())
  })

  const mountedRef = useRef(false)
  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  }, [state])

  const inFlightRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const quotaAbortRef = useRef<AbortController | null>(null)
  const pendingVisibilityFetchRef = useRef(false)
  const serverQuotaRef = useRef<ServerQuota | null>(null)

  const applyServerQuota = useCallback(
    (quota: ServerQuota): void => {
      serverQuotaRef.current = quota
      if (!mountedRef.current) return
      setState((prev) => ({
        ...prev,
        serverQuota: quota,
        quotaRemaining: quota.remaining,
        quotaResetAt: quota.resetAt,
      }))
    },
    [],
  )

  /**
   * Reads `/quota` (non-consuming). Returns null when the provider has no
   * quota endpoint or the read fails; never throws.
   */
  const requestServerQuota = useCallback(
    async (signal?: AbortSignal): Promise<ServerQuota | null> => {
      if (
        !provider.isLive ||
        provider.unmetered === true ||
        typeof provider.getQuota !== 'function'
      ) {
        return null
      }
      try {
        const quota = await provider.getQuota(signal)
        if (!quota || signal?.aborted) return null
        applyServerQuota(quota)
        return quota
      } catch {
        return null
      }
    },
    [provider, applyServerQuota],
  )

  const loadDemo = useCallback(
    async (onlyDirection?: FlightDirection): Promise<void> => {
      if (!provider.isLive && inFlightRef.current) return
      inFlightRef.current = true
      const controller = new AbortController()
      abortRef.current = controller
      setState((prev) => ({ ...prev, isRefreshing: true }))

      const directions: FlightDirection[] = onlyDirection
        ? [onlyDirection]
        : ['departure', 'arrival']

      try {
        const results = await Promise.allSettled(
          directions.map((direction) =>
            Promise.resolve().then(() =>
              provider.fetchFlights(direction, controller.signal),
            ),
          ),
        )
        if (controller.signal.aborted || abortRef.current !== controller) return

        const timestamp = new Date(nowMs()).toISOString()
        const updates: Partial<
          Record<FlightDirection, { records: FlightRecord[]; fetchedAt: string }>
        > = {}
        const errors: string[] = []

        const handleDemoResult = (
          direction: FlightDirection,
          result: PromiseSettledResult<FlightRecord[]>,
        ) => {
          if (result.status === 'fulfilled') {
            const records = result.value.filter(
              (record) =>
                record.source === 'demo' && record.direction === direction,
            )
            updates[direction] = {
              records,
              fetchedAt: latestFetchedAt(records) ?? timestamp,
            }
          } else {
            errors.push(`${direction}: ${errorMessage(result.reason)}`)
          }
        }
        directions.forEach((direction, index) => {
          handleDemoResult(direction, results[index])
        })

      setState((prev) => {
        const depSnapshot = retainOrUpdateSnapshot(
          prev.departures,
          prev.departuresFetchedAt,
          updates.departure,
        )
        const arrSnapshot = retainOrUpdateSnapshot(
          prev.arrivals,
          prev.arrivalsFetchedAt,
          updates.arrival,
        )
        const { status, expiresAt } = evaluateStatus({
          departures: depSnapshot,
          arrivals: arrSnapshot,
          hasError: errors.length > 0,
          nowMs: nowMs(),
          ttlApplies: false,
        })
        return {
          ...prev,
          departures: depSnapshot.records,
          arrivals: arrSnapshot.records,
          mode: 'demo',
          status,
          expiresAt,
          error: errors.length > 0 ? errors.join('; ') : null,
          departuresFetchedAt: depSnapshot.fetchedAt,
          arrivalsFetchedAt: arrSnapshot.fetchedAt,
          lastFetchedAt: latestIso([depSnapshot.fetchedAt, arrSnapshot.fetchedAt]),
          sourceUpdatedAt: latestSourceUpdatedAt([
            ...depSnapshot.records,
            ...arrSnapshot.records,
          ]),
          isRefreshing: false,
        }
      })
    } catch (error) {
      if (controller.signal.aborted || abortRef.current !== controller) return
      if (!isAbortError(error)) {
        setState((prev) => ({
          ...prev,
          isRefreshing: false,
          error: errorMessage(error),
          status:
            prev.departures.length > 0 || prev.arrivals.length > 0
              ? 'stale'
              : 'error',
          expiresAt: null,
        }))
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        inFlightRef.current = false
      }
    }
    },
    [provider, nowMs],
  )

  const runLiveRefresh = useCallback(
    async (onlyDirection?: FlightDirection): Promise<void> => {
      if (!provider.isLive) return
      if (inFlightRef.current) return

      const directions: FlightDirection[] = onlyDirection
        ? [onlyDirection]
        : ['departure', 'arrival']
      const requestsNeeded = directions.length
      const timestampMs = nowMs()
      const store = getStorage()
      const localQuota = remainingQuota(timestampMs, MONTHLY_LIMIT, store)
      const currentServerQuota = activeServerQuota(
        serverQuotaRef.current,
        timestampMs,
      )
      const effectiveQuota = currentServerQuota
        ? currentServerQuota.remaining
        : localQuota
      // Server quota is authoritative for the gate when active; the local
      // counter remains the per-device fallback and the cooldown clock.
      // A per-direction refresh needs 1 request; a full pair needs 2.
      // Unmetered providers (official Haneda source) skip quota/cooldown gating.
      if (
        !isUnmetered &&
        !canFetchRequests(
          timestampMs,
          requestsNeeded,
          store,
          MONTHLY_LIMIT,
          currentServerQuota ? currentServerQuota.remaining : null,
        )
      ) {
        setState((prev) => ({ ...prev, quotaRemaining: effectiveQuota }))
        return
      }

      inFlightRef.current = true
      const controller = new AbortController()
      abortRef.current = controller
      setState((prev) => ({ ...prev, isRefreshing: true }))

      // Quota is checked once above. Each proxy request gets its own
      // recordFetch call, and no canFetch check runs between requests, so a
      // second direction request is never blocked by the cooldown stamped by
      // the first.
      const requestDirection = (
        direction: FlightDirection,
      ): Promise<FlightRecord[]> => {
        if (!isUnmetered) recordFetch(timestampMs, store)
        try {
          return Promise.resolve(
            provider.fetchFlights(direction, controller.signal),
          )
        } catch (error) {
          return Promise.reject(error)
        }
      }

      try {
        const results = await Promise.allSettled(
          directions.map((direction) => requestDirection(direction)),
        )
        if (controller.signal.aborted || abortRef.current !== controller) return

        // Adopt the quota included in /flights responses (provider.lastQuota),
        // then read the authoritative /quota endpoint (non-consuming, no retry).
        const providerQuota = isUnmetered ? null : provider.lastQuota ?? null
        if (providerQuota) applyServerQuota(providerQuota)
        if (!isUnmetered && typeof provider.getQuota === 'function') {
          await requestServerQuota(controller.signal)
          if (controller.signal.aborted || abortRef.current !== controller)
            return
        }

        const updates: Partial<
          Record<FlightDirection, { records: FlightRecord[]; fetchedAt: string }>
        > = {}
        const errors: string[] = []
        const fallbackFetchedAt = new Date(timestampMs).toISOString()

        directions.forEach((direction, index) => {
          const result = results[index]
          if (result.status === 'fulfilled') {
            // Filter by both source and requested direction so displayed state
            // always matches what services/cache persists for that direction.
            const fetchedRecords = result.value.filter(
              (record) =>
                record.source !== 'demo' &&
                record.direction === direction,
            )
            const previousRecords =
              direction === 'departure'
                ? stateRef.current.departures
                : stateRef.current.arrivals
            const records = applyGateChanges(previousRecords, fetchedRecords)
            const fetchedAt = latestFetchedAt(records) ?? fallbackFetchedAt
            updates[direction] = { records, fetchedAt }
            saveCache(direction, records, fetchedAt, store)
          } else {
            errors.push(`${direction}: ${errorMessage(result.reason)}`)
          }
        })

        setState((prev) => {
          const depSnapshot = retainOrUpdateSnapshot(
            prev.departures,
            prev.departuresFetchedAt,
            updates.departure,
          )
          const arrSnapshot = retainOrUpdateSnapshot(
            prev.arrivals,
            prev.arrivalsFetchedAt,
            updates.arrival,
          )
          const { status, expiresAt } = evaluateStatus({
            departures: depSnapshot,
            arrivals: arrSnapshot,
            hasError: errors.length > 0,
            nowMs: nowMs(),
            ttlApplies: true,
          })
          const latestServer = activeServerQuota(
            serverQuotaRef.current,
            nowMs(),
          )
          const localRemaining = remainingQuota(nowMs(), MONTHLY_LIMIT, store)
          return {
            ...prev,
            departures: depSnapshot.records,
            arrivals: arrSnapshot.records,
            mode: 'live',
            status,
            expiresAt,
            error: errors.length > 0 ? errors.join('; ') : null,
            departuresFetchedAt: depSnapshot.fetchedAt,
            arrivalsFetchedAt: arrSnapshot.fetchedAt,
            lastFetchedAt: latestIso([
              depSnapshot.fetchedAt,
              arrSnapshot.fetchedAt,
            ]),
            sourceUpdatedAt: latestSourceUpdatedAt([
              ...depSnapshot.records,
              ...arrSnapshot.records,
            ]),
            isRefreshing: false,
            serverQuota: latestServer,
            quotaResetAt: latestServer?.resetAt ?? null,
            quotaRemaining: latestServer
              ? latestServer.remaining
              : localRemaining,
          }
        })
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
          inFlightRef.current = false
          if (mountedRef.current) {
            setState((prev) =>
              prev.isRefreshing ? { ...prev, isRefreshing: false } : prev,
            )
          }
        }
      }
    },
    [
      provider,
      isUnmetered,
      nowMs,
      getStorage,
      applyServerQuota,
      requestServerQuota,
    ],
  )

  const refresh = useCallback(
    async (direction?: FlightDirection): Promise<void> => {
      if (!provider.isLive) {
        await loadDemo(direction)
        return
      }
      await runLiveRefresh(direction)
    },
    [provider.isLive, loadDemo, runLiveRefresh],
  )

  // Mount lifecycle: initial load (demo) or cache + first live fetch.
  useEffect(() => {
    mountedRef.current = true
    if (!provider.isLive) {
      void loadDemo()
    } else {
      const startInitialLiveFetch = (fetchedQuota: ServerQuota | null) => {
        if (!mountedRef.current) return
        const ms = nowMs()
        const store = getStorage()
        const localQuota = remainingQuota(ms, MONTHLY_LIMIT, store)
        const serverQuota = activeServerQuota(fetchedQuota, ms)
        const effectiveQuota = serverQuota
          ? serverQuota.remaining
          : localQuota
        if (!isVisible()) {
          pendingVisibilityFetchRef.current = true
          setState((prev) => ({
            ...prev,
            quotaRemaining: effectiveQuota,
            status: prev.status === 'loading' ? 'empty' : prev.status,
          }))
        } else if (
          provider.unmetered === true ||
          canFetchRefreshPair(
            ms,
            store,
            MONTHLY_LIMIT,
            serverQuota ? serverQuota.remaining : null,
          )
        ) {
          void runLiveRefresh()
        } else {
          setState((prev) => ({
            ...prev,
            quotaRemaining: effectiveQuota,
            status: prev.status === 'loading' ? 'empty' : prev.status,
          }))
        }
      }

      if (
        provider.unmetered !== true &&
        typeof provider.getQuota === 'function'
      ) {
        const quotaController = new AbortController()
        quotaAbortRef.current = quotaController
        void requestServerQuota(quotaController.signal).then((quota) => {
          if (quotaAbortRef.current === quotaController) {
            quotaAbortRef.current = null
          }
          if (quotaController.signal.aborted) return
          startInitialLiveFetch(quota)
        })
      } else {
        startInitialLiveFetch(null)
      }
    }

    return () => {
      mountedRef.current = false
      const quotaController = quotaAbortRef.current
      if (quotaController) {
        quotaController.abort()
        quotaAbortRef.current = null
      }
      const controller = abortRef.current
      if (controller) {
        controller.abort()
        abortRef.current = null
      }
      inFlightRef.current = false
    }
    // Intentionally mount-only: provider/options are read through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const autoRefreshEnabled = options.autoRefresh ?? isAutoRefreshEnabled()

  // Visibility listener + opt-in 10 minute auto-refresh interval.
  useEffect(() => {
    if (!provider.isLive) return undefined

    let timer: ReturnType<typeof setInterval> | null = null
    const stopTimer = () => {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
    }
    const startTimer = () => {
      if (!autoRefreshEnabled || timer !== null) return
      timer = setInterval(() => {
        if (!isVisible()) return
        void runLiveRefresh()
      }, AUTO_REFRESH_INTERVAL_MS)
    }
    const handleVisibilityChange = () => {
      if (isVisible()) {
        startTimer()
        if (pendingVisibilityFetchRef.current) {
          pendingVisibilityFetchRef.current = false
          void runLiveRefresh()
        }
      } else {
        stopTimer()
      }
    }

    if (isVisible()) startTimer()
    const doc = typeof document !== 'undefined' ? document : null
    doc?.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      stopTimer()
      doc?.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [provider.isLive, autoRefreshEnabled, isVisible, runLiveRefresh])

  return { ...state, refresh }
}
