export type FlightDirection = 'departure' | 'arrival'

export type FlightStatus =
  | 'Scheduled'
  | 'Delayed'
  | 'Cancelled'
  | 'Boarding'
  | 'FinalBoarding'
  | 'Departed'
  | 'Active'
  | 'Landed'
  | 'Arrived'
  | 'Diverted'
  | 'Unknown'

export type DomesticOrInternational = 'domestic' | 'international' | 'unknown'

export type FlightSource = 'demo' | 'aviationstack' | 'haneda-official'

export interface FlightRecord {
  flightId: string
  flightDate: string | null
  direction: FlightDirection
  flightNumber: string | null
  airlineName: string | null
  airlineCode: string | null
  /**
   * Codeshare marketing flight text derived only from documented raw
   * Aviationstack `codeshared` fields (e.g. `ANA NH123`). Never fabricated;
   * null when the source provides no codeshare information.
   */
  codeshareText: string | null
  /**
   * Airline logo URL copied only from the official Haneda source's primary
   * airline `icon_url` (validated to official https logo paths upstream).
   * Null for demo/aviationstack records and whenever the official source
   * supplies no valid logo; never invented client-side.
   */
  airlineLogoUrl?: string | null
  origin: string | null
  destination: string | null
  /** Optional localized airport names supplied by the official Haneda source. */
  originNameJa?: string | null
  originNameEn?: string | null
  destinationNameJa?: string | null
  destinationNameEn?: string | null
  domesticOrInternational: DomesticOrInternational
  scheduledTime: string | null
  estimatedTime: string | null
  actualTime: string | null
  terminal: string | null
  gate: string | null
  status: FlightStatus
  remarks: string | null
  aircraftType: string | null
  latitude: number | null
  longitude: number | null
  altitude: number | null
  speed: number | null
  source: FlightSource
  sourceUpdatedAt: string | null
  fetchedAt: string
  gateChangedFrom?: string | null
}

/**
 * Server-authoritative monthly quota returned by the flight proxy
 * (`/flights` nested under `quota`, or directly from `/quota`).
 * Usage resets at the start of each calendar month in Asia/Tokyo (JST).
 * `period` is the JST calendar month (`YYYY-MM`) the usage belongs to;
 * `resetAt` is the ISO timestamp of the next JST month start (day 1 00:00
 * Asia/Tokyo), or null when unavailable/corrupt.
 */
export interface ServerQuota {
  limit: number
  used: number
  remaining: number
  resetAt: string | null
  period: string | null
  /** True when server-side quota state is corrupt (fail closed: remaining 0). */
  corrupted?: boolean
}

export interface FlightDataProvider {
  id: string
  name: string
  isLive: boolean
  /**
   * True when the provider is not subject to the local monthly quota or
   * refresh cooldown (e.g. the official Haneda Airport source).
   */
  unmetered?: boolean
  fetchFlights(direction: FlightDirection, signal?: AbortSignal): Promise<FlightRecord[]>
  /**
   * Reads the server-held quota without consuming a request (`GET /quota`).
   * Returns null when the endpoint/shape is unavailable. Optional so DEMO and
   * legacy providers keep working without a quota endpoint.
   */
  getQuota?(signal?: AbortSignal): Promise<ServerQuota | null>
  /** Last quota observed from a `/flights` response (or a successful quota read). */
  lastQuota?: ServerQuota | null
}
