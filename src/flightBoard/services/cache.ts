import type { FlightDirection, FlightRecord } from '../types/flight'

export const CACHE_KEY = 'flightBoard.cache.v4'
export const CACHE_TTL_MS = 30 * 60 * 1000

const CACHE_VERSION = 4

const LIVE_SOURCES: ReadonlySet<string> = new Set([
  'aviationstack',
  'haneda-official',
])

function isLiveSource(source: unknown): boolean {
  return typeof source === 'string' && LIVE_SOURCES.has(source)
}

export interface CachedFlights {
  records: FlightRecord[]
  fetchedAt: string
}

export interface FlightBoardCache {
  departure: CachedFlights | null
  arrival: CachedFlights | null
}

export type TimeInput = number | Date | string

function resolveStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage
  } catch {
    return null
  }
}

function emptyCache(): FlightBoardCache {
  return { departure: null, arrival: null }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const NULLABLE_STRING_FIELDS = [
  'flightDate',
  'flightNumber',
  'airlineName',
  'airlineCode',
  'codeshareText',
  'origin',
  'destination',
  'scheduledTime',
  'estimatedTime',
  'actualTime',
  'terminal',
  'gate',
  'remarks',
  'aircraftType',
  'sourceUpdatedAt',
] as const

const NULLABLE_NUMBER_FIELDS = [
  'latitude',
  'longitude',
  'altitude',
  'speed',
] as const

const OPTIONAL_STRING_FIELDS = [
  'originNameJa',
  'originNameEn',
  'destinationNameJa',
  'destinationNameEn',
  'airlineLogoUrl',
] as const

function isLiveRecordShape(
  value: unknown,
  direction: FlightDirection,
): value is FlightRecord {
  if (!isRecord(value)) return false
  if (!isLiveSource(value.source)) return false
  if (value.direction !== direction) return false
  if (typeof value.flightId !== 'string' || value.flightId.trim() === '') {
    return false
  }
  if (typeof value.status !== 'string') return false
  if (typeof value.fetchedAt !== 'string') return false
  if (
    value.domesticOrInternational !== 'domestic' &&
    value.domesticOrInternational !== 'international' &&
    value.domesticOrInternational !== 'unknown'
  ) {
    return false
  }
  for (const field of NULLABLE_STRING_FIELDS) {
    const fieldValue = value[field]
    if (fieldValue !== null && typeof fieldValue !== 'string') return false
  }
  for (const field of NULLABLE_NUMBER_FIELDS) {
    const fieldValue = value[field]
    if (fieldValue !== null && typeof fieldValue !== 'number') return false
  }
  for (const field of OPTIONAL_STRING_FIELDS) {
    const fieldValue = value[field]
    if (
      fieldValue !== undefined &&
      fieldValue !== null &&
      typeof fieldValue !== 'string'
    ) {
      return false
    }
  }
  if (
    value.gateChangedFrom !== undefined &&
    value.gateChangedFrom !== null &&
    typeof value.gateChangedFrom !== 'string'
  ) {
    return false
  }
  return true
}

function parseEntry(
  value: unknown,
  direction: FlightDirection,
): CachedFlights | null {
  if (!isRecord(value)) return null
  if (typeof value.fetchedAt !== 'string') return null
  if (Number.isNaN(new Date(value.fetchedAt).getTime())) return null
  if (!Array.isArray(value.records)) return null

  const records: FlightRecord[] = []
  for (const item of value.records) {
    if (isLiveRecordShape(item, direction)) {
      records.push(item)
    }
  }
  // If the stored list had records but none survived validation (e.g. demo
  // records or corrupted entries), treat the entry as absent.
  if (value.records.length > 0 && records.length === 0) return null

  return { records, fetchedAt: value.fetchedAt }
}

/**
 * Loads the cached live records for both directions.
 * No TTL filtering is applied here: callers use `isCacheFresh` to decide
 * whether to display the cache as fresh or stale.
 * Demo records are never returned.
 */
export function loadCache(storage?: Storage | null): FlightBoardCache {
  const store = resolveStorage(storage)
  if (!store) return emptyCache()

  let parsed: unknown
  try {
    const raw = store.getItem(CACHE_KEY)
    if (!raw) return emptyCache()
    parsed = JSON.parse(raw)
  } catch {
    return emptyCache()
  }

  if (!isRecord(parsed)) return emptyCache()

  return {
    departure: parseEntry(parsed.departure, 'departure'),
    arrival: parseEntry(parsed.arrival, 'arrival'),
  }
}

export function loadCachedFlights(
  direction: FlightDirection,
  storage?: Storage | null,
): CachedFlights | null {
  return loadCache(storage)[direction]
}

/**
 * Saves a successful live fetch for one direction.
 * Demo records are never persisted as live; if only demo records are passed,
 * nothing is written (existing live cache is left untouched).
 */
export function saveCache(
  direction: FlightDirection,
  records: readonly FlightRecord[],
  fetchedAt: string,
  storage?: Storage | null,
): void {
  const store = resolveStorage(storage)
  if (!store) return

  const liveRecords = records.filter(
    (record) =>
      isLiveSource(record.source) && record.direction === direction,
  )
  if (records.length > 0 && liveRecords.length === 0) return

  const current = loadCache(store)
  const next: FlightBoardCache = {
    ...current,
    [direction]: { records: liveRecords, fetchedAt },
  }

  try {
    store.setItem(
      CACHE_KEY,
      JSON.stringify({ version: CACHE_VERSION, ...next }),
    )
  } catch {
    // Storage can be unavailable or full (private mode / quota); caching is best-effort.
  }
}

export function clearCache(storage?: Storage | null): void {
  const store = resolveStorage(storage)
  if (!store) return
  try {
    store.removeItem(CACHE_KEY)
  } catch {
    // Ignore storage access errors.
  }
}

function toEpochMs(value: TimeInput): number {
  if (typeof value === 'number') return value
  if (value instanceof Date) return value.getTime()
  return new Date(value).getTime()
}

/** True when `fetchedAt` is valid and younger than the 30 minute TTL. */
export function isCacheFresh(
  fetchedAt: string | null | undefined,
  now: TimeInput = Date.now(),
): boolean {
  if (!fetchedAt) return false
  const fetchedMs = new Date(fetchedAt).getTime()
  if (!Number.isFinite(fetchedMs)) return false
  const nowMs = toEpochMs(now)
  if (!Number.isFinite(nowMs)) return false
  return nowMs - fetchedMs < CACHE_TTL_MS
}
