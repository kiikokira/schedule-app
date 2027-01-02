import type {
  DomesticOrInternational,
  FlightDataProvider,
  FlightDirection,
  FlightRecord,
  FlightStatus,
} from '../types/flight'
import { classifyRoute } from '../utils/normalize'
import { nowIso } from '../utils/time'

export const HANEDA_OFFICIAL_PROVIDER_ID = 'haneda-official'
export const HANEDA_OFFICIAL_PROVIDER_NAME = 'HANEDA OFFICIAL'

/**
 * Friendly Japanese messages for the worker's official Haneda source error
 * classifications. Server bodies are never surfaced verbatim.
 */
export const HANEDA_OFFICIAL_ERROR_MESSAGES = Object.freeze({
  UPSTREAM_SERVER_ERROR:
    '羽田空港公式サイトのデータを取得できませんでした。暫くしてから再度お試しください。',
}) as Readonly<Record<string, string>>

export const HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE =
  '羽田空港公式サイトの運行情報を取得できませんでした。時間をおいて再度お試しください。'

function friendlyMessageForCode(code: string | null): string {
  if (!code) return HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE
  const normalized = code.trim().toUpperCase()
  return Object.prototype.hasOwnProperty.call(
    HANEDA_OFFICIAL_ERROR_MESSAGES,
    normalized,
  )
    ? HANEDA_OFFICIAL_ERROR_MESSAGES[normalized]
    : HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE
}

export interface HanedaOfficialProviderErrorInit {
  code?: string | null
  status?: number
}

/** Error raised for failed official Haneda proxy requests (safe message only). */
export class HanedaOfficialProviderError extends Error {
  readonly code: string | null
  readonly status: number

  constructor(message: string, init: HanedaOfficialProviderErrorInit = {}) {
    super(message)
    this.name = 'HanedaOfficialProviderError'
    this.code = init.code ?? null
    this.status = init.status ?? 0
  }
}

const FLIGHT_STATUSES: ReadonlySet<string> = new Set<FlightStatus>([
  'Scheduled',
  'Delayed',
  'Cancelled',
  'Boarding',
  'FinalBoarding',
  'Departed',
  'Active',
  'Landed',
  'Arrived',
  'Diverted',
  'Unknown',
])

const ROUTE_TYPES: ReadonlySet<string> = new Set<DomesticOrInternational>([
  'domestic',
  'international',
  'unknown',
])

type UnknownRecord = Record<string, unknown>

function isPlainObject(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asStringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Preserves an official `airlineLogoUrl` only when it is a parseable https
 * URL, reduced to origin+pathname (credentials, query and hash stripped).
 * Missing, non-string, relative or non-https values become null.
 */
export function sanitizeAirlineLogoUrl(value: unknown): string | null {
  const text = asStringOrNull(value)
  if (!text) return null
  try {
    const url = new URL(text)
    if (url.protocol !== 'https:') return null
    return `${url.origin}${url.pathname}`
  } catch {
    return null
  }
}

function isFlightStatus(value: unknown): value is FlightStatus {
  return typeof value === 'string' && FLIGHT_STATUSES.has(value)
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

/**
 * Builds the official Haneda proxy URL for one direction.
 * - If the base path ends with `/flights`, that suffix is replaced with
 *   `/haneda/flights`.
 * - Otherwise `/haneda/flights` is appended before any query string.
 * Existing query parameters on the base URL are preserved.
 */
export function buildHanedaFlightsUrl(
  baseUrl: string,
  direction: FlightDirection,
): string {
  const trimmed = baseUrl.trim()
  if (!trimmed) {
    throw new Error('Flight proxy URL is not configured')
  }

  const queryIndex = trimmed.indexOf('?')
  const rawPath = queryIndex >= 0 ? trimmed.slice(0, queryIndex) : trimmed
  const existingQuery = queryIndex >= 0 ? trimmed.slice(queryIndex + 1) : ''
  const path = rawPath.replace(/\/+$/, '')
  const hanedaPath = /\/flights$/i.test(path)
    ? path.replace(/\/flights$/i, '/haneda/flights')
    : `${path}/haneda/flights`

  const params = new URLSearchParams()
  params.set('direction', direction)

  const query = [existingQuery, params.toString()]
    .filter((part) => part.length > 0)
    .join('&')
  return `${hanedaPath}?${query}`
}

/**
 * Validates and adopts one pre-normalized official FlightRecord from the
 * worker. Preserves optional localized airport names, codeshare, remarks and
 * status/times; `source` is always forced to `haneda-official` and `fetchedAt`
 * is the client fetch time.
 */
export function adoptHanedaOfficialRecord(
  item: unknown,
  direction: FlightDirection,
  fetchedAt: string,
): FlightRecord | null {
  if (!isPlainObject(item)) return null

  const flightId = asStringOrNull(item.flightId)
  if (!flightId) return null

  if (
    item.direction !== undefined &&
    item.direction !== null &&
    item.direction !== direction
  ) {
    return null
  }

  const origin = asStringOrNull(item.origin)
  const destination = asStringOrNull(item.destination)
  const domesticOrInternational =
    typeof item.domesticOrInternational === 'string' &&
    ROUTE_TYPES.has(item.domesticOrInternational)
      ? (item.domesticOrInternational as DomesticOrInternational)
      : classifyRoute(origin, destination)

  return {
    flightId,
    flightDate: asStringOrNull(item.flightDate),
    direction,
    flightNumber: asStringOrNull(item.flightNumber),
    airlineName: asStringOrNull(item.airlineName),
    airlineCode: asStringOrNull(item.airlineCode),
    airlineLogoUrl: sanitizeAirlineLogoUrl(item.airlineLogoUrl),
    codeshareText: asStringOrNull(item.codeshareText),
    origin,
    destination,
    originNameJa: asStringOrNull(item.originNameJa),
    originNameEn: asStringOrNull(item.originNameEn),
    destinationNameJa: asStringOrNull(item.destinationNameJa),
    destinationNameEn: asStringOrNull(item.destinationNameEn),
    domesticOrInternational,
    scheduledTime: asStringOrNull(item.scheduledTime),
    estimatedTime: asStringOrNull(item.estimatedTime),
    actualTime: asStringOrNull(item.actualTime),
    terminal: asStringOrNull(item.terminal),
    gate: asStringOrNull(item.gate),
    status: isFlightStatus(item.status) ? item.status : 'Unknown',
    remarks: asStringOrNull(item.remarks),
    aircraftType: asStringOrNull(item.aircraftType),
    latitude: asNumberOrNull(item.latitude),
    longitude: asNumberOrNull(item.longitude),
    altitude: asNumberOrNull(item.altitude),
    speed: asNumberOrNull(item.speed),
    source: 'haneda-official',
    sourceUpdatedAt: asStringOrNull(item.sourceUpdatedAt),
    fetchedAt,
    // Gate changes must be confirmed by the client's two-snapshot comparison
    // (applyGateChanges), never trusted from a pre-normalized proxy item.
    gateChangedFrom: null,
  }
}

export interface HanedaOfficialProviderOptions {
  proxyUrl: string
  fetchImpl?: typeof fetch
  now?: () => string
}

/**
 * LIVE provider backed by the flight proxy's official Haneda Airport endpoint.
 * A single GET per direction, no retries, no quota endpoint, and exempt from
 * the local monthly quota/cooldown (unmetered).
 */
export function createHanedaOfficialProvider(
  options: HanedaOfficialProviderOptions,
): FlightDataProvider {
  const proxyUrl = options.proxyUrl.trim()
  if (!proxyUrl) {
    throw new Error('VITE_FLIGHT_PROXY_URL is not configured')
  }
  const now = options.now ?? nowIso

  const provider: FlightDataProvider = {
    id: HANEDA_OFFICIAL_PROVIDER_ID,
    name: HANEDA_OFFICIAL_PROVIDER_NAME,
    isLive: true,
    unmetered: true,

    async fetchFlights(
      direction: FlightDirection,
      signal?: AbortSignal,
    ): Promise<FlightRecord[]> {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }

      const fetchFn = options.fetchImpl ?? globalThis.fetch
      if (typeof fetchFn !== 'function') {
        throw new HanedaOfficialProviderError(
          HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
          { code: 'NETWORK_ERROR' },
        )
      }

      const url = buildHanedaFlightsUrl(proxyUrl, direction)
      let response: Response
      try {
        response = await fetchFn(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal,
        })
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) throw error
        throw new HanedaOfficialProviderError(
          HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
          { code: 'NETWORK_ERROR' },
        )
      }

      if (!response) {
        throw new HanedaOfficialProviderError(
          HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
          { code: 'INVALID_RESPONSE' },
        )
      }

      const status =
        typeof response.status === 'number' && Number.isFinite(response.status)
          ? response.status
          : 0

      if (!response.ok) {
        let code: string | null = null
        try {
          const body: unknown = await response.json()
          if (isPlainObject(body)) {
            code = asStringOrNull(body.error)
          }
        } catch {
          // Non-2xx body with missing/invalid JSON still maps to a safe error.
        }
        throw new HanedaOfficialProviderError(friendlyMessageForCode(code), {
          code,
          status,
        })
      }

      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        throw new HanedaOfficialProviderError(
          HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
          { code: 'INVALID_RESPONSE', status },
        )
      }

      if (!isPlainObject(payload) || !Array.isArray(payload.data)) {
        throw new HanedaOfficialProviderError(
          HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
          { code: 'INVALID_RESPONSE', status },
        )
      }

      const fetchedAt = now()
      const byId = new Map<string, FlightRecord>()
      for (const item of payload.data) {
        const record = adoptHanedaOfficialRecord(item, direction, fetchedAt)
        if (!record) continue
        if (!byId.has(record.flightId)) {
          byId.set(record.flightId, record)
        }
      }
      return Array.from(byId.values())
    },
  }

  return provider
}
