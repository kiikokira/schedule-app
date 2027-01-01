import type {
  FlightDirection,
  FlightRecord,
  FlightStatus,
} from '../types/flight'

/** Rank order: upcoming first, completed/past second, unknown time last. */
const RANK_UPCOMING = 0
const RANK_COMPLETED = 1
const RANK_UNKNOWN = 2

/** Terminal statuses that count as completed for departure boards. */
const DEPARTURE_COMPLETED_STATUSES: ReadonlySet<FlightStatus> = new Set([
  'Departed',
  'Active',
  'Landed',
  'Arrived',
  'Cancelled',
  'Diverted',
])

/** Terminal statuses that count as completed for arrival boards. */
const ARRIVAL_COMPLETED_STATUSES: ReadonlySet<FlightStatus> = new Set([
  'Landed',
  'Arrived',
  'Cancelled',
  'Diverted',
])

const JST_OFFSET = '+09:00'

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_ONLY_RE = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/
const LOCAL_DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/
const ZONED_DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(?:Z|([+-])(\d{2}):?(\d{2}))$/i

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

function isValidClockTime(hour: number, minute: number, second: number): boolean {
  return (
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59 &&
    second >= 0 &&
    second <= 59
  )
}

function normalizeFraction(fraction: string | undefined): string {
  if (!fraction) return ''
  return `.${fraction.slice(0, 3).padEnd(3, '0')}`
}

function parseIsoLikeWithJstDefault(value: string): number | null {
  const trimmed = value.trim()
  if (trimmed === '') return null

  // Timestamps that already carry a timezone (`Z` or `±HH:MM`) are parsed as-is.
  const zoned = ZONED_DATE_TIME_RE.exec(trimmed)
  if (zoned) {
    const year = Number(zoned[1])
    const month = Number(zoned[2])
    const day = Number(zoned[3])
    const hour = Number(zoned[4])
    const minute = Number(zoned[5])
    const second = zoned[6] === undefined ? 0 : Number(zoned[6])
    if (!isValidCalendarDate(year, month, day)) return null
    if (!isValidClockTime(hour, minute, second)) return null
    let zone = 'Z'
    if (zoned[8] !== undefined) {
      const offsetHour = Number(zoned[9])
      const offsetMinute = Number(zoned[10])
      if (offsetHour > 23 || offsetMinute > 59) return null
      zone = `${zoned[8]}${zoned[9]}:${zoned[10]}`
    }
    const normalized =
      `${zoned[1]}-${zoned[2]}-${zoned[3]}T${zoned[4]}:${zoned[5]}:` +
      `${String(second).padStart(2, '0')}${normalizeFraction(zoned[7])}` +
      zone
    const milliseconds = Date.parse(normalized)
    return Number.isNaN(milliseconds) ? null : milliseconds
  }

  // Timezone-less date-time (`YYYY-MM-DDTHH:mm[:ss]`) is interpreted as JST.
  const local = LOCAL_DATE_TIME_RE.exec(trimmed)
  if (local) {
    const year = Number(local[1])
    const month = Number(local[2])
    const day = Number(local[3])
    const hour = Number(local[4])
    const minute = Number(local[5])
    const second = local[6] === undefined ? 0 : Number(local[6])
    if (!isValidCalendarDate(year, month, day)) return null
    if (!isValidClockTime(hour, minute, second)) return null
    const normalized =
      `${local[1]}-${local[2]}-${local[3]}T${local[4]}:${local[5]}:` +
      `${String(second).padStart(2, '0')}${normalizeFraction(local[7])}` +
      JST_OFFSET
    const milliseconds = Date.parse(normalized)
    return Number.isNaN(milliseconds) ? null : milliseconds
  }

  return null
}

/**
 * Parses a flight time value into epoch ms using Asia/Tokyo semantics.
 * - Full timestamps with an explicit timezone are parsed as-is.
 * - Timestamps without a timezone (`YYYY-MM-DDTHH:mm[:ss]`) are JST.
 * - Time-only values (`HH:mm[:ss]`) are combined with `flightDate` at JST.
 * Returns null when the value is missing, unparsable, or (for time-only
 * values) when `flightDate` is missing/invalid.
 */
export function parseFlightTime(
  value: string | null | undefined,
  flightDate: string | null | undefined,
): number | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  if (trimmed === '') return null

  const timeOnly = TIME_ONLY_RE.exec(trimmed)
  if (timeOnly) {
    if (!flightDate) return null
    const dateMatch = DATE_ONLY_RE.exec(flightDate.trim())
    if (!dateMatch) return null
    const year = Number(dateMatch[1])
    const month = Number(dateMatch[2])
    const day = Number(dateMatch[3])
    if (!isValidCalendarDate(year, month, day)) return null

    const hour = Number(timeOnly[1])
    const minute = Number(timeOnly[2])
    const second = timeOnly[3] === undefined ? 0 : Number(timeOnly[3])
    if (!isValidClockTime(hour, minute, second)) return null

    const normalized =
      `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}T` +
      `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:` +
      `${String(second).padStart(2, '0')}${normalizeFraction(timeOnly[4])}` +
      JST_OFFSET
    const milliseconds = Date.parse(normalized)
    return Number.isNaN(milliseconds) ? null : milliseconds
  }

  return parseIsoLikeWithJstDefault(trimmed)
}

/**
 * Effective sort time: valid estimated time first, else valid scheduled time.
 * Never compares `HH:mm` strings lexically.
 */
function effectiveSortTime(flight: FlightRecord): number | null {
  const estimated = parseFlightTime(flight.estimatedTime, flight.flightDate)
  if (estimated !== null) return estimated
  return parseFlightTime(flight.scheduledTime, flight.flightDate)
}

function isCompletedFlight(
  flight: FlightRecord,
  direction: FlightDirection,
  effectiveMs: number,
  nowMs: number,
): boolean {
  if (parseFlightTime(flight.actualTime, flight.flightDate) !== null) {
    return true
  }
  const terminalStatuses =
    direction === 'arrival'
      ? ARRIVAL_COMPLETED_STATUSES
      : DEPARTURE_COMPLETED_STATUSES
  if (terminalStatuses.has(flight.status)) return true
  return effectiveMs < nowMs
}

/**
 * Returns a new array sorted for the live board:
 * 1. Upcoming flights (rank 0), effective time ascending.
 * 2. Completed/past flights (rank 1): terminal status for the direction,
 *    valid actual time, or effective time before `nowMs`; time ascending.
 * 3. Flights with no valid effective time (rank 2), original order kept.
 * Ties are resolved by original index so the sort is stable and the input
 * array is never mutated.
 */
export function sortFlightsByTime(
  flights: readonly FlightRecord[],
  direction: FlightDirection,
  nowMs: number,
): FlightRecord[] {
  const entries = flights.map((flight, index) => {
    const effectiveMs = effectiveSortTime(flight)
    let rank: number
    if (effectiveMs === null) {
      rank = RANK_UNKNOWN
    } else if (isCompletedFlight(flight, direction, effectiveMs, nowMs)) {
      rank = RANK_COMPLETED
    } else {
      rank = RANK_UPCOMING
    }
    return { flight, index, effectiveMs, rank }
  })

  entries.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank
    if (
      a.rank !== RANK_UNKNOWN &&
      a.effectiveMs !== null &&
      b.effectiveMs !== null &&
      a.effectiveMs !== b.effectiveMs
    ) {
      return a.effectiveMs - b.effectiveMs
    }
    return a.index - b.index
  })

  return entries.map((entry) => entry.flight)
}
