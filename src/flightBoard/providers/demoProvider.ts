import type {
  FlightDataProvider,
  FlightDirection,
  FlightRecord,
  FlightStatus,
} from '../types/flight'
import { classifyRoute } from '../utils/normalize'
import { formatJstDate, nowIso } from '../utils/time'

interface DemoSeed {
  flightNumber: string
  airlineName: string
  airlineCode: string
  origin: string
  destination: string
  /** Minutes offset of scheduled time from the demo base time. */
  offsetMinutes: number
  status: FlightStatus
  /** Extra minutes added to scheduled for estimated/actual time. */
  delayMinutes?: number
  terminal: string
  gate: string
  aircraftType: string
  /** Clearly fake codeshare label for a couple of demo rows (optional). */
  codeshareText?: string
}

const DEMO_REMARKS = 'DEMO DATA - 実在の運航情報ではありません'

const DEPARTURE_SEEDS: readonly DemoSeed[] = [
  {
    flightNumber: 'DM101',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    origin: 'HND',
    destination: 'ITM',
    offsetMinutes: -30,
    status: 'Departed',
    delayMinutes: 4,
    terminal: '1',
    gate: 'A12',
    aircraftType: 'DEMO-A320',
  },
  {
    flightNumber: 'DM102',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    origin: 'HND',
    destination: 'CTS',
    offsetMinutes: 20,
    status: 'Delayed',
    delayMinutes: 25,
    terminal: '1',
    gate: 'B04',
    aircraftType: 'DEMO-B738',
    codeshareText: 'DEMOコードシェア DW900',
  },
  {
    flightNumber: 'DM103',
    airlineName: 'DEMO WINGS',
    airlineCode: 'DW',
    origin: 'HND',
    destination: 'FUK',
    offsetMinutes: 45,
    status: 'Cancelled',
    terminal: '1',
    gate: 'A21',
    aircraftType: 'DEMO-A321',
  },
  {
    flightNumber: 'DM104',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    origin: 'HND',
    destination: 'OKA',
    offsetMinutes: 75,
    status: 'Scheduled',
    terminal: '2',
    gate: 'C08',
    aircraftType: 'DEMO-B763',
  },
  {
    flightNumber: 'DM105',
    airlineName: 'PACIFIC DEMO',
    airlineCode: 'PD',
    origin: 'HND',
    destination: 'JFK',
    offsetMinutes: 110,
    status: 'Scheduled',
    terminal: '3',
    gate: 'G105',
    aircraftType: 'DEMO-B777',
    codeshareText: 'DEMOコードシェア AD901',
  },
  {
    flightNumber: 'DM106',
    airlineName: 'PACIFIC DEMO',
    airlineCode: 'PD',
    origin: 'HND',
    destination: 'LHR',
    offsetMinutes: 150,
    status: 'Delayed',
    delayMinutes: 40,
    terminal: '3',
    gate: 'G112',
    aircraftType: 'DEMO-A350',
  },
  {
    flightNumber: 'DM107',
    airlineName: 'EURO DEMO',
    airlineCode: 'ED',
    origin: 'HND',
    destination: 'CDG',
    offsetMinutes: -15,
    status: 'Departed',
    delayMinutes: 8,
    terminal: '3',
    gate: 'G098',
    aircraftType: 'DEMO-B787',
  },
  {
    flightNumber: 'DM108',
    airlineName: 'ASIA DEMO',
    airlineCode: 'AD',
    origin: 'HND',
    destination: 'SIN',
    offsetMinutes: 200,
    status: 'Cancelled',
    terminal: '3',
    gate: 'G121',
    aircraftType: 'DEMO-A330',
  },
]

const ARRIVAL_SEEDS: readonly DemoSeed[] = [
  {
    flightNumber: 'DM201',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    origin: 'ITM',
    destination: 'HND',
    offsetMinutes: -50,
    status: 'Landed',
    delayMinutes: 3,
    terminal: '1',
    gate: 'A10',
    aircraftType: 'DEMO-A320',
  },
  {
    flightNumber: 'DM202',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    origin: 'CTS',
    destination: 'HND',
    offsetMinutes: 15,
    status: 'Delayed',
    delayMinutes: 20,
    terminal: '1',
    gate: 'B11',
    aircraftType: 'DEMO-B738',
    codeshareText: 'DEMOコードシェア DP800',
  },
  {
    flightNumber: 'DM203',
    airlineName: 'DEMO WINGS',
    airlineCode: 'DW',
    origin: 'FUK',
    destination: 'HND',
    offsetMinutes: 35,
    status: 'Scheduled',
    terminal: '1',
    gate: 'A18',
    aircraftType: 'DEMO-A321',
  },
  {
    flightNumber: 'DM204',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    origin: 'OKA',
    destination: 'HND',
    offsetMinutes: 60,
    status: 'Cancelled',
    terminal: '2',
    gate: 'C05',
    aircraftType: 'DEMO-B763',
  },
  {
    flightNumber: 'DM205',
    airlineName: 'PACIFIC DEMO',
    airlineCode: 'PD',
    origin: 'JFK',
    destination: 'HND',
    offsetMinutes: -10,
    status: 'Active',
    delayMinutes: 12,
    terminal: '3',
    gate: 'G108',
    aircraftType: 'DEMO-B777',
  },
  {
    flightNumber: 'DM206',
    airlineName: 'PACIFIC DEMO',
    airlineCode: 'PD',
    origin: 'LHR',
    destination: 'HND',
    offsetMinutes: -25,
    status: 'Landed',
    delayMinutes: 18,
    terminal: '3',
    gate: 'G114',
    aircraftType: 'DEMO-A350',
  },
  {
    flightNumber: 'DM207',
    airlineName: 'EURO DEMO',
    airlineCode: 'ED',
    origin: 'CDG',
    destination: 'HND',
    offsetMinutes: 90,
    status: 'Scheduled',
    terminal: '3',
    gate: 'G102',
    aircraftType: 'DEMO-B787',
    codeshareText: 'DEMOコードシェア DA700',
  },
  {
    flightNumber: 'DM208',
    airlineName: 'ASIA DEMO',
    airlineCode: 'AD',
    origin: 'SIN',
    destination: 'HND',
    offsetMinutes: 130,
    status: 'Delayed',
    delayMinutes: 30,
    terminal: '3',
    gate: 'G119',
    aircraftType: 'DEMO-A330',
  },
]

const MINUTE_MS = 60_000

function toIsoAfter(baseMs: number, offsetMs: number): string {
  return new Date(baseMs + offsetMs).toISOString()
}

function buildDemoRecord(
  seed: DemoSeed,
  direction: FlightDirection,
  baseMs: number,
  fetchedAt: string,
): FlightRecord {
  const scheduledTime = toIsoAfter(baseMs, seed.offsetMinutes * MINUTE_MS)
  const delayMinutes = seed.delayMinutes ?? 0

  let estimatedTime: string | null = scheduledTime
  let actualTime: string | null = null

  if (seed.status === 'Cancelled') {
    estimatedTime = null
  } else if (seed.status === 'Delayed') {
    estimatedTime = toIsoAfter(
      baseMs,
      (seed.offsetMinutes + delayMinutes) * MINUTE_MS,
    )
  } else if (seed.status === 'Departed' || seed.status === 'Active') {
    estimatedTime = toIsoAfter(
      baseMs,
      (seed.offsetMinutes + delayMinutes) * MINUTE_MS,
    )
    actualTime = estimatedTime
  } else if (seed.status === 'Landed') {
    estimatedTime = toIsoAfter(
      baseMs,
      (seed.offsetMinutes + delayMinutes) * MINUTE_MS,
    )
    actualTime = estimatedTime
  }

  const flightDate = formatJstDate(scheduledTime)

  return {
    flightId: [
      direction,
      flightDate === '—' ? '' : flightDate,
      seed.flightNumber,
      seed.origin,
      seed.destination,
    ].join('|'),
    flightDate: flightDate === '—' ? null : flightDate,
    direction,
    flightNumber: seed.flightNumber,
    airlineName: seed.airlineName,
    airlineCode: seed.airlineCode,
    codeshareText: seed.codeshareText ?? null,
    origin: seed.origin,
    destination: seed.destination,
    domesticOrInternational: classifyRoute(seed.origin, seed.destination),
    scheduledTime,
    estimatedTime,
    actualTime,
    terminal: seed.terminal,
    gate: seed.gate,
    status: seed.status,
    remarks: DEMO_REMARKS,
    aircraftType: seed.aircraftType,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'demo',
    // Demo data has no provider "source updated at" timestamp; never present
    // the fetch time as a source update time.
    sourceUpdatedAt: null,
    fetchedAt,
  }
}

/**
 * Deterministic relative to the given base ISO timestamp (or current time).
 * All returned records carry `source: 'demo'` and clearly fake DM### flight numbers.
 */
export function buildDemoFlights(
  direction: FlightDirection,
  baseIso?: string,
): FlightRecord[] {
  const base = new Date(baseIso ?? nowIso())
  const validBase = Number.isNaN(base.getTime()) ? new Date() : base
  const baseMs = Math.floor(validBase.getTime() / MINUTE_MS) * MINUTE_MS
  const fetchedAt = new Date(baseMs).toISOString()
  const seeds = direction === 'departure' ? DEPARTURE_SEEDS : ARRIVAL_SEEDS
  return seeds.map((seed) => buildDemoRecord(seed, direction, baseMs, fetchedAt))
}

export function createDemoProvider(baseIso?: string): FlightDataProvider {
  return {
    id: 'demo',
    name: 'DEMO',
    isLive: false,
    async fetchFlights(
      direction: FlightDirection,
      signal?: AbortSignal,
    ): Promise<FlightRecord[]> {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError')
      }
      return buildDemoFlights(direction, baseIso)
    },
  }
}

export const demoProvider: FlightDataProvider = createDemoProvider()
