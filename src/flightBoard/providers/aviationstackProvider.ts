import type {
  DomesticOrInternational,
  FlightDataProvider,
  FlightDirection,
  FlightRecord,
  FlightStatus,
  ServerQuota,
} from '../types/flight'
import {
  classifyRoute,
  normalizeAviationstackFlight,
  type AviationstackFlightRaw,
} from '../utils/normalize'
import { nowIso } from '../utils/time'
import { demoProvider } from './demoProvider'
import { createHanedaOfficialProvider } from './hanedaOfficialProvider'

export const DEFAULT_IATA = 'HND'
export const FLIGHT_PROXY_URL_ENV = 'VITE_FLIGHT_PROXY_URL'
export const AVIATIONSTACK_PROVIDER_ID = 'aviationstack'

/**
 * Friendly Japanese messages for the worker's public error classifications.
 * Kept client-side so a known classification is always rendered as a safe,
 * friendly message regardless of any extra fields in the proxy response.
 */
export const FLIGHT_PROXY_ERROR_MESSAGES = Object.freeze({
  INVALID_API_KEY: 'APIキーが無効です。',
  MISSING_API_KEY: 'APIキーが設定されていません。',
  INACTIVE_ACCOUNT: 'APIアカウントが無効です。アカウントを確認してください。',
  PLAN_RESTRICTED: '現在の契約プランではこの情報を取得できません。',
  API_RATE_LIMIT: 'API提供元の利用制限に達しました。',
  UPSTREAM_TIMEOUT: 'API提供元への通信がタイムアウトしました。',
  UPSTREAM_NETWORK_ERROR: 'API提供元への通信に失敗しました。',
  UPSTREAM_SERVER_ERROR: 'API提供元が一時的に応答していません。',
  INVALID_RESPONSE: 'API提供元から不正な応答を受信しました。',
  UNKNOWN_ERROR: 'API提供元で不明なエラーが発生しました。',
}) as Readonly<Record<string, string>>

function friendlyMessageForCode(code: string | null): string | null {
  if (!code) return null
  const normalized = code.trim().toUpperCase()
  return Object.prototype.hasOwnProperty.call(FLIGHT_PROXY_ERROR_MESSAGES, normalized)
    ? FLIGHT_PROXY_ERROR_MESSAGES[normalized]
    : null
}

const UNSAFE_MESSAGE_PATTERN =
  /(?:https?:\/\/|access_key|api[_-]?key|authorization|bearer\s|token=|key=|[?&][a-z_]+=)/i

/**
 * Server-provided messages are only used for unknown classifications, and
 * only when they look like a short plain message (never a URL/query/secret).
 */
function isSafeServerMessage(message: string | null): message is string {
  if (!message) return false
  const trimmed = message.trim()
  if (!trimmed || trimmed.length > 200) return false
  return !UNSAFE_MESSAGE_PATTERN.test(trimmed)
}

export interface FlightProxyErrorInit {
  code?: string | null
  status?: number
  upstreamStatus?: number | null
  upstreamCode?: string | null
  quota?: ServerQuota | null
}

/**
 * Error raised for non-2xx flight proxy responses. Carries the parsed safe
 * error fields without exposing request URLs, headers, or upstream bodies.
 */
export class FlightProxyError extends Error {
  readonly code: string | null
  readonly status: number
  readonly upstreamStatus: number | null
  readonly upstreamCode: string | null
  readonly quota: ServerQuota | null

  constructor(message: string, init: FlightProxyErrorInit = {}) {
    super(message)
    this.name = 'FlightProxyError'
    this.code = init.code ?? null
    this.status = init.status ?? 0
    this.upstreamStatus = init.upstreamStatus ?? null
    this.upstreamCode = init.upstreamCode ?? null
    this.quota = init.quota ?? null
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

function isFlightStatus(value: unknown): value is FlightStatus {
  return typeof value === 'string' && FLIGHT_STATUSES.has(value)
}

/**
 * Builds the proxy URL for one direction.
 * - If the base path already ends with `/flights`, the query is appended directly.
 * - Otherwise `/flights` is inserted before the query string.
 * Existing query parameters on the base URL are preserved.
 */
export function buildFlightsUrl(
  baseUrl: string,
  direction: FlightDirection,
  iata: string = DEFAULT_IATA,
): string {
  const trimmed = baseUrl.trim()
  if (!trimmed) {
    throw new Error('Flight proxy URL is not configured')
  }

  const queryIndex = trimmed.indexOf('?')
  const rawPath = queryIndex >= 0 ? trimmed.slice(0, queryIndex) : trimmed
  const existingQuery = queryIndex >= 0 ? trimmed.slice(queryIndex + 1) : ''
  const path = rawPath.replace(/\/+$/, '')
  const flightsPath = /\/flights$/i.test(path) ? path : `${path}/flights`

  const params = new URLSearchParams()
  params.set('direction', direction)
  params.set('iata', iata)

  const query = [existingQuery, params.toString()]
    .filter((part) => part.length > 0)
    .join('&')
  return `${flightsPath}?${query}`
}

/**
 * Builds the quota URL for `GET /quota` from the same configured base URL.
 * - If the base path ends with `/flights`, that suffix is replaced with `/quota`.
 * - Otherwise `/quota` is appended before any query string.
 * Existing query parameters (if any) are preserved.
 */
export function buildQuotaUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim()
  if (!trimmed) {
    throw new Error('Flight proxy URL is not configured')
  }

  const queryIndex = trimmed.indexOf('?')
  const rawPath = queryIndex >= 0 ? trimmed.slice(0, queryIndex) : trimmed
  const existingQuery = queryIndex >= 0 ? trimmed.slice(queryIndex + 1) : ''
  const path = rawPath.replace(/\/+$/, '')
  const quotaPath = /\/flights$/i.test(path)
    ? path.replace(/\/flights$/i, '/quota')
    : `${path}/quota`

  return existingQuery ? `${quotaPath}?${existingQuery}` : quotaPath
}

function asNonNegativeIntOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : null
}

/**
 * Validates and sanitizes a server quota object:
 * `{ limit, used, remaining, resetAt, period, corrupted? }`.
 * Returns null when required numeric fields are missing/invalid.
 */
export function parseServerQuota(value: unknown): ServerQuota | null {
  if (!isPlainObject(value)) return null
  const limit = asNonNegativeIntOrNull(value.limit)
  const used = asNonNegativeIntOrNull(value.used)
  if (limit === null || limit <= 0 || used === null) return null

  const usedClamped = Math.min(used, limit)
  const rawRemaining = asNonNegativeIntOrNull(value.remaining)
  const remaining =
    rawRemaining === null
      ? limit - usedClamped
      : Math.min(rawRemaining, limit)

  const resetRaw = asStringOrNull(value.resetAt)
  const resetAt =
    resetRaw && Number.isFinite(Date.parse(resetRaw)) ? resetRaw : null
  const periodRaw = asStringOrNull(value.period)
  const period =
    periodRaw && /^\d{4}-\d{2}$/.test(periodRaw) ? periodRaw : null

  const quota: ServerQuota = {
    limit,
    used: usedClamped,
    remaining,
    resetAt,
    period,
  }
  if (typeof value.corrupted === 'boolean') {
    quota.corrupted = value.corrupted
  }
  return quota
}

/**
 * Accepts quota either direct (`/quota`) or nested under `quota` (`/flights`
 * / 429 payloads).
 */
function extractServerQuota(payload: unknown): ServerQuota | null {
  if (!isPlainObject(payload)) return null
  if (isPlainObject(payload.quota)) {
    const nested = parseServerQuota(payload.quota)
    if (nested) return nested
  }
  return parseServerQuota(payload)
}

/**
 * Extracts the list of flight items from the supported proxy payload shapes:
 * - top-level array of flights (demo proxy shape)
 * - `{ data: [...] }` (Aviationstack passthrough)
 * - `{ flights: [...] }`
 * - `{ data: { flights: [...] } }` / `{ data: { data: [...] } }`
 * - `{ departure: [...], arrival: [...] }` or `{ departures: [...], arrivals: [...] }`
 *   (optionally nested under `data`)
 * Returns null when the payload does not match any known shape.
 */
function extractFlightItems(
  payload: unknown,
  direction: FlightDirection,
): unknown[] | null {
  if (Array.isArray(payload)) return payload
  if (!isPlainObject(payload)) return null

  if (Array.isArray(payload.data)) return payload.data
  if (Array.isArray(payload.flights)) return payload.flights

  function hasDirectionalKeys(record: UnknownRecord): boolean {
    return (
      'departure' in record ||
      'arrival' in record ||
      'departures' in record ||
      'arrivals' in record
    )
  }

  if (isPlainObject(payload.data)) {
    const nested = payload.data
    if (Array.isArray(nested.data)) return nested.data
    if (Array.isArray(nested.flights)) return nested.flights
    const nestedPlural =
      direction === 'departure' ? nested.departures : nested.arrivals
    if (Array.isArray(nestedPlural)) return nestedPlural
    const nestedDirectional = nested[direction]
    if (Array.isArray(nestedDirectional)) return nestedDirectional
    if (hasDirectionalKeys(nested)) return []
  }

  const plural = direction === 'departure' ? payload.departures : payload.arrivals
  if (Array.isArray(plural)) return plural
  const directional = payload[direction]
  if (Array.isArray(directional)) return directional

  if (hasDirectionalKeys(payload)) {
    return []
  }

  return null
}

/**
 * Accepts an already-normalized FlightRecord-shaped item from a proxy.
 * Explicitly demo-marked records are skipped so demo data never appears as live.
 */
function adoptNormalizedRecord(
  item: UnknownRecord,
  direction: FlightDirection,
  fetchedAt: string,
): FlightRecord | null {
  if (item.source === 'demo') return null

  const flightId = asStringOrNull(item.flightId)
  if (!flightId) return null

  if (item.direction === 'departure' || item.direction === 'arrival') {
    if (item.direction !== direction) return null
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
    codeshareText: asStringOrNull(item.codeshareText),
    origin,
    destination,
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
    source: 'aviationstack',
    sourceUpdatedAt: asStringOrNull(item.sourceUpdatedAt),
    fetchedAt,
    // Gate changes must be confirmed by the client's two-snapshot comparison
    // (applyGateChanges), never trusted from a pre-normalized proxy item.
    gateChangedFrom: null,
  }
}

function normalizeProviderItems(
  items: readonly unknown[],
  direction: FlightDirection,
  fetchedAt: string,
): FlightRecord[] {
  const byId = new Map<string, FlightRecord>()

  for (const item of items) {
    if (!isPlainObject(item)) continue

    let record: FlightRecord | null
    if (typeof item.flightId === 'string') {
      record = adoptNormalizedRecord(item, direction, fetchedAt)
    } else {
      record = normalizeAviationstackFlight(
        item as AviationstackFlightRaw,
        direction,
        fetchedAt,
      )
    }

    if (!record) continue
    if (record.source !== 'aviationstack') continue
    if (!byId.has(record.flightId)) {
      byId.set(record.flightId, record)
    }
  }

  return Array.from(byId.values())
}

export interface AviationstackProviderOptions {
  proxyUrl: string
  iata?: string
  fetchImpl?: typeof fetch
  now?: () => string
}

export interface AviationstackProvider extends FlightDataProvider {
  lastQuota: ServerQuota | null
  getQuota(signal?: AbortSignal): Promise<ServerQuota | null>
}

/**
 * LIVE provider backed by a server-side proxy to Aviationstack.
 * The proxy URL is public; the API key never lives in the browser bundle.
 * No retries are performed; a single fetch per call.
 */
export function createAviationstackProvider(
  options: AviationstackProviderOptions,
): AviationstackProvider {
  const proxyUrl = options.proxyUrl.trim()
  if (!proxyUrl) {
    throw new Error('VITE_FLIGHT_PROXY_URL is not configured')
  }
  const iata = options.iata?.trim().toUpperCase() || DEFAULT_IATA
  const now = options.now ?? nowIso

  const provider: AviationstackProvider = {
    id: AVIATIONSTACK_PROVIDER_ID,
    name: 'AVIATIONSTACK',
    isLive: true,
    lastQuota: null,

    /**
     * Reads `GET /quota` without consuming quota. Never throws: non-OK
     * responses (including 404), network errors, aborts, invalid JSON, and
     * unexpected shapes all resolve to null.
     */
    async getQuota(signal?: AbortSignal): Promise<ServerQuota | null> {
      if (signal?.aborted) return null

      const fetchFn = options.fetchImpl ?? globalThis.fetch
      if (typeof fetchFn !== 'function') return null

      let response: Response
      try {
        const url = buildQuotaUrl(proxyUrl)
        response = await fetchFn(url, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal,
        })
      } catch {
        return null
      }

      if (!response || !response.ok) return null

      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        return null
      }

      const quota = extractServerQuota(payload)
      if (!quota) return null
      provider.lastQuota = quota
      return quota
    },

    async fetchFlights(
      direction: FlightDirection,
      signal?: AbortSignal,
    ): Promise<FlightRecord[]> {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }

      const fetchFn = options.fetchImpl ?? globalThis.fetch
      if (typeof fetchFn !== 'function') {
        throw new Error('fetch is not available in this environment')
      }

      const url = buildFlightsUrl(proxyUrl, direction, iata)
      const response = await fetchFn(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal,
      })

      if (!response.ok) {
        let quota: ServerQuota | null = null
        let serverError: string | null = null
        let serverMessage: string | null = null
        let upstreamStatus: number | null = null
        let upstreamCode: string | null = null
        try {
          const body: unknown = await response.json()
          quota = extractServerQuota(body)
          if (isPlainObject(body)) {
            serverError = asStringOrNull(body.error)
            serverMessage = asStringOrNull(body.message)
            upstreamStatus = asNonNegativeIntOrNull(body.upstreamStatus)
            upstreamCode = asStringOrNull(body.upstreamCode)
          }
        } catch {
          // Non-2xx body with missing/invalid JSON still maps to an error below.
        }
        if (quota) provider.lastQuota = quota

        const statusText = response.statusText ? ` ${response.statusText}` : ''

        if (response.status === 429) {
          // Preserve the existing local monthly-quota handling for 429.
          const detail = serverError ? `: ${serverError}` : ''
          throw new FlightProxyError(
            `Flight proxy request failed: ${response.status}${statusText} (monthly quota exceeded${detail})`,
            {
              code: serverError,
              status: response.status,
              upstreamStatus,
              upstreamCode,
              quota,
            },
          )
        }

        const friendly = friendlyMessageForCode(serverError)
        const fallbackServerMessage =
          friendly === null && isSafeServerMessage(serverMessage)
            ? serverMessage.trim()
            : null
        const message =
          friendly ??
          fallbackServerMessage ??
          `Flight proxy request failed: ${response.status}${statusText}`
        throw new FlightProxyError(message, {
          code: serverError,
          status: response.status,
          upstreamStatus,
          upstreamCode,
          quota,
        })
      }

      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        throw new Error('Flight proxy returned invalid JSON')
      }

      const quota = extractServerQuota(payload)
      if (quota) provider.lastQuota = quota

      const items = extractFlightItems(payload, direction)
      if (items === null) {
        throw new Error('Unexpected response shape from flight proxy')
      }

      const fetchedAt = now()
      return normalizeProviderItems(items, direction, fetchedAt)
    },
  }

  return provider
}

export function readConfiguredProxyUrl(): string {
  const raw: unknown = import.meta.env.VITE_FLIGHT_PROXY_URL
  return typeof raw === 'string' ? raw.trim() : ''
}

export function readConfiguredFlightSource(): string {
  const env = import.meta.env as Record<string, unknown>
  const raw = env.VITE_FLIGHT_SOURCE
  return typeof raw === 'string' ? raw.trim().toLowerCase() : ''
}

/**
 * Returns the LIVE provider when VITE_FLIGHT_PROXY_URL is non-empty, otherwise
 * the DEMO provider. Never mixes the two.
 * - Default live provider: official Haneda Airport endpoint (`haneda-official`).
 * - Rollback: `VITE_FLIGHT_SOURCE=aviationstack` selects the legacy
 *   Aviationstack provider.
 */
export function createProvider(
  proxyUrl?: string | null,
  fetchImpl?: typeof fetch,
): FlightDataProvider {
  const configured = proxyUrl === undefined ? readConfiguredProxyUrl() : proxyUrl
  const trimmed = (configured ?? '').trim()
  if (trimmed) {
    if (readConfiguredFlightSource() === AVIATIONSTACK_PROVIDER_ID) {
      return createAviationstackProvider({ proxyUrl: trimmed, fetchImpl })
    }
    return createHanedaOfficialProvider({ proxyUrl: trimmed, fetchImpl })
  }
  return demoProvider
}
