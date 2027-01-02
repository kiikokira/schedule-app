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

const JST_OFFSET_MINUTES = 9 * 60

const AVIATIONSTACK_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?(?:(Z)|([+-])(\d{2}):?(\d{2}))?$/i

/**
 * Converts an Aviationstack timestamp into a true UTC ISO instant (or the
 * trimmed original string when unparseable, so the formatter shows `—`).
 *
 * Aviationstack emits airport local wall-clock times with a `+00:00`/`Z`
 * suffix (or no offset). The board only uses HND-side times, so wall-clock
 * values with a UTC-looking suffix (or no suffix) are interpreted as
 * Asia/Tokyo (JST) wall-clock time. Explicit non-UTC offsets such as `+09:00`
 * already identify a true instant and are preserved as that instant.
 */
export function normalizeAviationstackTime(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (trimmed === '') return null

  const match = AVIATIONSTACK_TIME_RE.exec(trimmed)
  if (!match) return trimmed

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = match[6] === undefined ? 0 : Number(match[6])
  const fraction = match[7] ?? ''
  const millisecond =
    fraction === '' ? 0 : Number(fraction.slice(0, 3).padEnd(3, '0'))
  const offsetSign = match[9]
  const offsetHour = match[10] === undefined ? 0 : Number(match[10])
  const offsetMinute = match[11] === undefined ? 0 : Number(match[11])

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59 ||
    offsetHour > 23 ||
    offsetMinute > 59
  ) {
    return trimmed
  }

  const wallUtcMs = Date.UTC(
    year,
    month - 1,
    day,
    hour,
    minute,
    second,
    millisecond,
  )
  const check = new Date(wallUtcMs)
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    return trimmed
  }

  // No offset, `Z`, or a zero UTC offset: wall-clock time is HND local (JST).
  const offsetTotalMinutes = offsetHour * 60 + offsetMinute
  if (!offsetSign || offsetTotalMinutes === 0) {
    return new Date(wallUtcMs - JST_OFFSET_MINUTES * 60000).toISOString()
  }

  // Explicit non-UTC offset: already a true instant, preserve it.
  const sign = offsetSign === '+' ? 1 : -1
  return new Date(wallUtcMs - sign * offsetTotalMinutes * 60000).toISOString()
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
  // Normalize Aviationstack's local wall-clock strings before deriving status
  // and storing true UTC instants.
  const scheduledTime = normalizeAviationstackTime(side?.scheduled)
  const estimatedTime = normalizeAviationstackTime(side?.estimated)
  const actualTime = normalizeAviationstackTime(side?.actual)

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
