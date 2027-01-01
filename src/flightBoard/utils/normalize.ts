import type {
  DomesticOrInternational,
  FlightDirection,
  FlightRecord,
} from '../types/flight'
import { mapFlightStatus } from './status'

export interface AviationstackAirportSide {
  airport?: string | null
  iata?: string | null
  terminal?: string | null
  gate?: string | null
  scheduled?: string | null
  estimated?: string | null
  actual?: string | null
  delay?: number | null
}

export interface AviationstackCodeshared {
  airline_name?: string | null
  airline_iata?: string | null
  flight_number?: string | null
  flight_iata?: string | null
}

export interface AviationstackFlightRaw {
  flight_date?: string | null
  flight_status?: string | null
  departure?: AviationstackAirportSide | null
  arrival?: AviationstackAirportSide | null
  airline?: { name?: string | null; iata?: string | null } | null
  flight?: {
    number?: string | null
    iata?: string | null
    codeshared?: AviationstackCodeshared | null
  } | null
  codeshared?: AviationstackCodeshared | null
  aircraft?: { iata?: string | null; type?: string | null; icao?: string | null } | null
  live?: {
    latitude?: number | null
    longitude?: number | null
    altitude?: number | null
    speed?: number | null
  } | null
}

/**
 * Comprehensive set of Japanese commercial airport IATA codes used for
 * conservative route classification (HND is the primary board airport, but
 * destination/origin airports cover domestic and regional Japanese airports).
 */
export const JP_AIRPORT_IATA: ReadonlySet<string> = new Set([
  // Kanto / Tokyo area
  'HND',
  'NRT',
  'IBR',
  // Hokkaido
  'CTS',
  'OKD',
  'HKD',
  'AKJ',
  'MMB',
  'KUH',
  'SHB',
  'MBE',
  'WKJ',
  'RIS',
  'RBJ',
  'OIR',
  'OBO',
  // Tohoku
  'AOJ',
  'MSJ',
  'AXT',
  'ONJ',
  'HNA',
  'SDJ',
  'SYO',
  'GAJ',
  'FKS',
  // Chubu / Hokuriku
  'KIJ',
  'TOY',
  'KMQ',
  'NTQ',
  'NGO',
  'NKM',
  'FSZ',
  'MMJ',
  // Kansai
  'KIX',
  'ITM',
  'UKB',
  // Chugoku
  'TTJ',
  'TJH',
  'YGJ',
  'IZO',
  'HIJ',
  'IWK',
  'UBJ',
  'YIC',
  // Shikoku
  'OKJ',
  'TAK',
  'TKS',
  'MYJ',
  'KCZ',
  // Kyushu
  'KKJ',
  'FUK',
  'HSG',
  'NGS',
  'KMJ',
  'OIT',
  'KMI',
  'KOJ',
  'TSJ',
  'IKI',
  'FUJ',
  // Kagoshima / Amami islands
  'TNE',
  'KUM',
  'OKI',
  'ASJ',
  'TKN',
  'OKE',
  'RNJ',
  'KKX',
  // Okinawa
  'OKA',
  'UEO',
  'MMY',
  'ISG',
  'HTR',
  'SHI',
  'TRA',
  'MMD',
  'KTD',
  'AGJ',
  'IEJ',
  'IEZ',
  // Izu islands
  'OIM',
  'HAC',
  'HHE',
  'MYE',
  'KOZ',
])

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

function cleanNumber(value: unknown): number | null {
  if (typeof value !== 'number') return null
  return Number.isFinite(value) ? value : null
}

function isThreeLetterIata(code: string | null): code is string {
  return code !== null && /^[A-Z]{3}$/.test(code)
}

/**
 * Conservative domestic/international classification:
 * - both endpoints in the JP airport set -> domestic
 * - exactly one endpoint in the JP set and the other a valid non-JP IATA -> international
 * - otherwise (missing codes, non-JP to non-JP) -> unknown
 */
export function classifyRoute(
  originIata: string | null | undefined,
  destinationIata: string | null | undefined,
): DomesticOrInternational {
  const origin = cleanString(originIata)?.toUpperCase() ?? null
  const destination = cleanString(destinationIata)?.toUpperCase() ?? null
  if (!isThreeLetterIata(origin) || !isThreeLetterIata(destination)) return 'unknown'

  const originIsJp = JP_AIRPORT_IATA.has(origin)
  const destinationIsJp = JP_AIRPORT_IATA.has(destination)

  if (originIsJp && destinationIsJp) return 'domestic'
  if (originIsJp !== destinationIsJp) return 'international'
  return 'unknown'
}

function buildFlightId(
  direction: FlightDirection,
  flightDate: string | null,
  flightNumber: string,
  origin: string | null,
  destination: string | null,
): string {
  return [
    direction,
    flightDate ?? '',
    flightNumber.toUpperCase(),
    origin ?? '',
    destination ?? '',
  ]
    .join('|')
    .replace(/\s+/g, '')
}

/**
 * Builds a display string for a codeshare from documented Aviationstack
 * `codeshared` fields only. Returns null when no usable field is present;
 * never fabricates an airline or flight number.
 *
 * Examples:
 * - `{ airline_name: 'ANA', flight_iata: 'NH123' }` -> `'ANA NH123'`
 * - `{ flight_iata: 'NH123' }` -> `'NH123'`
 * - `{ airline_name: 'ANA', flight_number: '123' }` -> `'ANA 123'`
 */
export function formatCodeshareText(
  codeshared: AviationstackCodeshared | null | undefined,
): string | null {
  if (!codeshared) return null
  const airlineName = cleanString(codeshared.airline_name)
  const flightIata = cleanString(codeshared.flight_iata)
  const flightNumber = cleanString(codeshared.flight_number)
  const airlineIata = cleanString(codeshared.airline_iata)?.toUpperCase() ?? null

  let flightText: string | null = flightIata
  if (!flightText && flightNumber) {
    flightText = airlineIata ? `${airlineIata}${flightNumber}` : flightNumber
  }
  if (!flightText) {
    // airline_name alone is not a flight number; return only what was provided
    // rather than fabricating a code.
    return airlineName
  }
  return airlineName ? `${airlineName} ${flightText}` : flightText
}

/**
 * Converts one raw Aviationstack flight record into a normalized FlightRecord.
 * Returns null for records without a flight IATA code. Codeshare details from
 * documented `codeshared` fields are preserved in `codeshareText` (never
 * fabricated); duplicates are removed later by stable flightId.
 */
export function normalizeAviationstackFlight(
  raw: AviationstackFlightRaw,
  direction: FlightDirection,
  fetchedAt: string,
): FlightRecord | null {
  if (!raw) return null

  const flightIata = cleanString(raw.flight?.iata)
  if (!flightIata) return null

  // Prefer the documented nested `flight.codeshared` object; keep accepting the
  // legacy top-level `codeshared` shape when it is the only one present.
  const codeshareText = formatCodeshareText(
    raw.flight?.codeshared ?? raw.codeshared,
  )

  const departure = raw.departure ?? null
  const arrival = raw.arrival ?? null
  const side = direction === 'departure' ? departure : arrival

  const origin = cleanString(departure?.iata)?.toUpperCase() ?? null
  const destination = cleanString(arrival?.iata)?.toUpperCase() ?? null
  const flightDate = cleanString(raw.flight_date)
  const scheduledTime = cleanString(side?.scheduled)
  const estimatedTime = cleanString(side?.estimated)
  const actualTime = cleanString(side?.actual)

  const status = mapFlightStatus(
    raw.flight_status,
    direction,
    scheduledTime,
    estimatedTime,
  )

  const aircraftType =
    cleanString(raw.aircraft?.iata) ??
    cleanString(raw.aircraft?.type) ??
    null

  return {
    flightId: buildFlightId(direction, flightDate, flightIata, origin, destination),
    flightDate,
    direction,
    flightNumber: flightIata,
    airlineName: cleanString(raw.airline?.name),
    airlineCode: cleanString(raw.airline?.iata)?.toUpperCase() ?? null,
    codeshareText,
    origin,
    destination,
    domesticOrInternational: classifyRoute(origin, destination),
    scheduledTime,
    estimatedTime,
    actualTime,
    terminal: cleanString(side?.terminal),
    gate: cleanString(side?.gate),
    status,
    remarks: null,
    aircraftType,
    latitude: cleanNumber(raw.live?.latitude),
    longitude: cleanNumber(raw.live?.longitude),
    altitude: cleanNumber(raw.live?.altitude),
    speed: cleanNumber(raw.live?.speed),
    source: 'aviationstack',
    sourceUpdatedAt: null,
    fetchedAt,
  }
}

/**
 * Normalizes a list of raw flights and removes duplicates by stable flightId
 * (keeping the first non-codeshared record).
 */
export function normalizeAviationstackFlights(
  raws: readonly AviationstackFlightRaw[],
  direction: FlightDirection,
  fetchedAt: string,
): FlightRecord[] {
  const byId = new Map<string, FlightRecord>()
  for (const raw of raws) {
    const record = normalizeAviationstackFlight(raw, direction, fetchedAt)
    if (!record) continue
    if (!byId.has(record.flightId)) {
      byId.set(record.flightId, record)
    }
  }
  return Array.from(byId.values())
}
