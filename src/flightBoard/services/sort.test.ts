import { describe, expect, it } from 'vitest'
import type { FlightRecord } from '../types/flight'
import { filterFlights } from './search'
import { parseFlightTime, sortFlightsByTime } from './sort'

const ms = (value: string): number => Date.parse(value)

function makeRecord(overrides: Partial<FlightRecord> = {}): FlightRecord {
  return {
    flightId: 'departure|2027-01-01|NH100|HND|ITM',
    flightDate: '2027-01-01',
    direction: 'departure',
    flightNumber: 'NH100',
    airlineName: 'All Nippon Airways',
    airlineCode: 'NH',
    codeshareText: null,
    origin: 'HND',
    destination: 'ITM',
    domesticOrInternational: 'domestic',
    scheduledTime: '2027-01-01T10:00:00+09:00',
    estimatedTime: null,
    actualTime: null,
    terminal: '1',
    gate: 'A12',
    status: 'Scheduled',
    remarks: null,
    aircraftType: null,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'aviationstack',
    sourceUpdatedAt: null,
    fetchedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function flight(
  flightId: string,
  overrides: Partial<FlightRecord> = {},
): FlightRecord {
  return makeRecord({ flightId, flightNumber: flightId, ...overrides })
}

function ids(flights: readonly FlightRecord[]): string[] {
  return flights.map((record) => record.flightId)
}

const NOW = ms('2027-01-01T07:00:00+09:00')

describe('sortFlightsByTime — ascending order', () => {
  it('keeps 08:00 / 09:00 / 10:00 flights in ascending order for departures', () => {
    const flights = [
      flight('08', { scheduledTime: '2027-01-01T08:00:00+09:00' }),
      flight('09', { scheduledTime: '2027-01-01T09:00:00+09:00' }),
      flight('10', { scheduledTime: '2027-01-01T10:00:00+09:00' }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      '08',
      '09',
      '10',
    ])
  })

  it('sorts reversed 10:00 / 09:00 / 08:00 input into ascending order', () => {
    const flights = [
      flight('10', { scheduledTime: '2027-01-01T10:00:00+09:00' }),
      flight('09', { scheduledTime: '2027-01-01T09:00:00+09:00' }),
      flight('08', { scheduledTime: '2027-01-01T08:00:00+09:00' }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      '08',
      '09',
      '10',
    ])
  })

  it('orders departure flights ascending across Scheduled / Delayed / Boarding', () => {
    const flights = [
      flight('dep-10', {
        scheduledTime: '2027-01-01T10:00:00+09:00',
        status: 'Delayed',
      }),
      flight('dep-08', {
        scheduledTime: '2027-01-01T08:00:00+09:00',
        status: 'Boarding',
      }),
      flight('dep-09', {
        scheduledTime: '2027-01-01T09:00:00+09:00',
        status: 'Scheduled',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      'dep-08',
      'dep-09',
      'dep-10',
    ])
  })

  it('orders arrival flights ascending by effective time', () => {
    const flights = [
      flight('arr-1030', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T10:00:00+09:00',
        estimatedTime: '2027-01-01T10:30:00+09:00',
        status: 'Delayed',
      }),
      flight('arr-0900', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T09:00:00+09:00',
        status: 'Scheduled',
      }),
      flight('arr-0915', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T09:15:00+09:00',
        status: 'Scheduled',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'arrival', NOW))).toEqual([
      'arr-0900',
      'arr-0915',
      'arr-1030',
    ])
  })
})

describe('sortFlightsByTime — time parsing', () => {
  it('interprets timezone-less ISO timestamps and time-only values as JST', () => {
    const flights = [
      // 09:00 JST (naive) — must NOT be treated as UTC/local time.
      flight('naive-0900', { scheduledTime: '2027-01-01T09:00:00' }),
      // 09:00 JST from time-only + flightDate.
      flight('time-only-0900', {
        flightDate: '2027-01-01',
        scheduledTime: '09:00',
      }),
      // 00:30Z = 09:30 JST.
      flight('utc-0030', { scheduledTime: '2027-01-01T00:30:00Z' }),
      // 09:00Z = 18:00 JST.
      flight('utc-0900', { scheduledTime: '2027-01-01T09:00:00Z' }),
    ]
    expect(
      ids(sortFlightsByTime(flights, 'departure', NOW)),
    ).toEqual(['naive-0900', 'time-only-0900', 'utc-0030', 'utc-0900'])
  })

  it('accepts HH:mm:ss time-only values and HH:mm with optional leading zero hour', () => {
    const flights = [
      flight('eight-thirty', {
        flightDate: '2027-01-01',
        scheduledTime: '8:30:00',
      }),
      flight('nine', {
        flightDate: '2027-01-01',
        scheduledTime: '09:00',
      }),
      flight('eight', {
        flightDate: '2027-01-01',
        scheduledTime: '08:00',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      'eight',
      'eight-thirty',
      'nine',
    ])
  })

  it('parses JST semantics explicitly via parseFlightTime', () => {
    expect(parseFlightTime('2027-01-01T09:00:00', '2027-01-01')).toBe(
      ms('2027-01-01T00:00:00.000Z'),
    )
    expect(parseFlightTime('09:00', '2027-01-01')).toBe(
      ms('2027-01-01T00:00:00.000Z'),
    )
    expect(parseFlightTime('09:00:30.5', '2027-01-01')).toBe(
      ms('2027-01-01T00:00:30.500Z'),
    )
    expect(parseFlightTime('09:00', null)).toBeNull()
    expect(parseFlightTime('09:00', 'not-a-date')).toBeNull()
    expect(parseFlightTime('25:00', '2027-01-01')).toBeNull()
    expect(parseFlightTime('2027-02-30T09:00:00', '2027-01-01')).toBeNull()
    expect(parseFlightTime('2027-01-01T09:00:00+09:00', null)).toBe(
      ms('2027-01-01T00:00:00.000Z'),
    )
    expect(parseFlightTime(null, '2027-01-01')).toBeNull()
    expect(parseFlightTime('', '2027-01-01')).toBeNull()
  })
})

describe('sortFlightsByTime — effective time selection', () => {
  it('uses estimatedTime when valid, otherwise falls back to scheduledTime', () => {
    const flights = [
      flight('delayed-1130', {
        scheduledTime: '2027-01-01T10:00:00+09:00',
        estimatedTime: '2027-01-01T11:30:00+09:00',
        status: 'Delayed',
      }),
      flight('scheduled-1030', {
        scheduledTime: '2027-01-01T10:30:00+09:00',
        estimatedTime: null,
      }),
      flight('invalid-estimated-1045', {
        scheduledTime: '2027-01-01T10:45:00+09:00',
        estimatedTime: 'not-a-time',
      }),
      flight('empty-estimated-1100', {
        scheduledTime: '2027-01-01T11:00:00+09:00',
        estimatedTime: '',
      }),
      flight('time-only-estimated-1015', {
        scheduledTime: '2027-01-01T11:15:00+09:00',
        estimatedTime: '10:15',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      'time-only-estimated-1015',
      'scheduled-1030',
      'invalid-estimated-1045',
      'empty-estimated-1100',
      'delayed-1130',
    ])
  })

  it('moves a delayed flight later in the board order via its estimated time', () => {
    const flights = [
      flight('dep-a', {
        scheduledTime: '2027-01-01T10:00:00+09:00',
        estimatedTime: '2027-01-01T11:00:00+09:00',
        status: 'Delayed',
      }),
      flight('dep-b', { scheduledTime: '2027-01-01T10:30:00+09:00' }),
      flight('dep-c', { scheduledTime: '2027-01-01T10:45:00+09:00' }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      'dep-b',
      'dep-c',
      'dep-a',
    ])
  })
})

describe('sortFlightsByTime — completed and unknown groups', () => {
  it('places departed and active departure flights at the bottom with time-ascending order', () => {
    const flights = [
      flight('departed-0900', {
        scheduledTime: '2027-01-01T09:00:00+09:00',
        status: 'Departed',
      }),
      flight('scheduled-1000', {
        scheduledTime: '2027-01-01T10:00:00+09:00',
        status: 'Scheduled',
      }),
      flight('active-0915', {
        scheduledTime: '2027-01-01T09:15:00+09:00',
        status: 'Active',
      }),
      flight('boarding-0800', {
        scheduledTime: '2027-01-01T08:00:00+09:00',
        status: 'Boarding',
      }),
    ]
    // All times are after NOW, so status alone decides the bottom group.
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      'boarding-0800',
      'scheduled-1000',
      'departed-0900',
      'active-0915',
    ])
  })

  it('places landed/arrived/cancelled/diverted arrival flights at the bottom, but keeps Active upcoming', () => {
    const flights = [
      flight('landed-1000', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T10:00:00+09:00',
        status: 'Landed',
      }),
      flight('active-0830', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T08:30:00+09:00',
        status: 'Active',
      }),
      flight('arrived-0900', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T09:00:00+09:00',
        status: 'Arrived',
      }),
      flight('scheduled-0800', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T08:00:00+09:00',
        status: 'Scheduled',
      }),
      flight('cancelled-0815', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T08:15:00+09:00',
        status: 'Cancelled',
      }),
      flight('diverted-0830', {
        direction: 'arrival',
        scheduledTime: '2027-01-01T08:30:00+09:00',
        status: 'Diverted',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'arrival', NOW))).toEqual([
      'scheduled-0800',
      'active-0830',
      'cancelled-0815',
      'diverted-0830',
      'arrived-0900',
      'landed-1000',
    ])
  })

  it('treats a valid actualTime as completed and ignores an invalid actualTime', () => {
    const flights = [
      flight('actual-valid-1100', {
        scheduledTime: '2027-01-01T11:00:00+09:00',
        actualTime: '10:05',
        status: 'Scheduled',
      }),
      flight('actual-invalid-0900', {
        scheduledTime: '2027-01-01T09:00:00+09:00',
        actualTime: 'not-a-time',
        status: 'Scheduled',
      }),
      flight('no-actual-1000', {
        scheduledTime: '2027-01-01T10:00:00+09:00',
        actualTime: null,
        status: 'Scheduled',
      }),
      flight('actual-valid-0930', {
        scheduledTime: '2027-01-01T09:30:00+09:00',
        actualTime: '2027-01-01T06:00:00+09:00',
        status: 'Scheduled',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      'actual-invalid-0900',
      'no-actual-1000',
      'actual-valid-0930',
      'actual-valid-1100',
    ])
  })

  it('places flights without any valid effective time at the bottom preserving original order', () => {
    const flights = [
      flight('unknown-both-null', {
        scheduledTime: null,
        estimatedTime: null,
      }),
      flight('upcoming-1000', {
        scheduledTime: '2027-01-01T10:00:00+09:00',
      }),
      flight('unknown-invalid-both', {
        scheduledTime: 'bad',
        estimatedTime: 'worse',
        status: 'Delayed',
      }),
      flight('upcoming-0900', {
        scheduledTime: '2027-01-01T09:00:00+09:00',
      }),
      flight('unknown-no-flight-date', {
        flightDate: null,
        scheduledTime: '23:00',
      }),
      flight('unknown-invalid-calendar', {
        scheduledTime: '2027-02-30T10:00:00',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', NOW))).toEqual([
      'upcoming-0900',
      'upcoming-1000',
      'unknown-both-null',
      'unknown-invalid-both',
      'unknown-no-flight-date',
      'unknown-invalid-calendar',
    ])
  })

  it('treats effective time before nowMs as past and equal to nowMs as upcoming', () => {
    const now = ms('2027-01-01T09:00:00+09:00')
    const flights = [
      flight('past-085959', {
        scheduledTime: '2027-01-01T08:59:59+09:00',
      }),
      flight('equal-090000', {
        scheduledTime: '2027-01-01T09:00:00+09:00',
      }),
      flight('future-090001', {
        scheduledTime: '2027-01-01T09:00:01+09:00',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', now))).toEqual([
      'equal-090000',
      'future-090001',
      'past-085959',
    ])
  })
})

describe('sortFlightsByTime — date and year rollover', () => {
  it('orders 23:50 before next day 00:20 using time-only values with flightDate', () => {
    const now = ms('2027-01-01T20:00:00+09:00')
    const flights = [
      flight('next-day-0020', {
        flightDate: '2027-01-02',
        scheduledTime: '00:20',
      }),
      flight('same-day-2350', {
        flightDate: '2027-01-01',
        scheduledTime: '23:50',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', now))).toEqual([
      'same-day-2350',
      'next-day-0020',
    ])
  })

  it('orders 23:50 before next day 00:20 using timezone-less ISO timestamps', () => {
    const now = ms('2027-01-01T20:00:00+09:00')
    const flights = [
      flight('next-day-0020', {
        scheduledTime: '2027-01-02T00:20:00',
      }),
      flight('same-day-2350', {
        scheduledTime: '2027-01-01T23:50:00',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', now))).toEqual([
      'same-day-2350',
      'next-day-0020',
    ])
  })

  it('handles year rollover from 2026-12-31 to 2027-01-01', () => {
    const now = ms('2026-12-31T23:00:00+09:00')
    const flights = [
      flight('jan1-0020', {
        flightDate: '2027-01-01',
        scheduledTime: '00:20',
      }),
      flight('dec31-2355', {
        scheduledTime: '2026-12-31T23:55:00',
      }),
      flight('dec31-2350', {
        flightDate: '2026-12-31',
        scheduledTime: '23:50',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', now))).toEqual([
      'dec31-2350',
      'dec31-2355',
      'jan1-0020',
    ])
  })

  it('handles JST year rollover for UTC timestamps near the UTC year boundary', () => {
    const now = ms('2026-12-31T23:00:00+09:00')
    const flights = [
      // 2026-12-31T15:20Z = 2027-01-01 00:20 JST
      flight('jst-jan1-0020', {
        scheduledTime: '2026-12-31T15:20:00Z',
      }),
      // 2026-12-31T14:50Z = 2026-12-31 23:50 JST
      flight('jst-dec31-2350', {
        scheduledTime: '2026-12-31T14:50:00Z',
      }),
    ]
    expect(ids(sortFlightsByTime(flights, 'departure', now))).toEqual([
      'jst-dec31-2350',
      'jst-jan1-0020',
    ])
  })
})

describe('sortFlightsByTime — filter, search, updates and stability', () => {
  it('retains time order after domestic/international filtering with filterFlights', () => {
    const flights = [
      flight('intl-0800', {
        origin: 'HND',
        destination: 'JFK',
        domesticOrInternational: 'international',
        scheduledTime: '2027-01-01T08:00:00+09:00',
      }),
      flight('dom-1000', {
        scheduledTime: '2027-01-01T10:00:00+09:00',
      }),
      flight('intl-0900', {
        origin: 'HND',
        destination: 'JFK',
        domesticOrInternational: 'international',
        scheduledTime: '2027-01-01T09:00:00+09:00',
      }),
      flight('dom-0930', {
        scheduledTime: '2027-01-01T09:30:00+09:00',
      }),
    ]

    const sorted = sortFlightsByTime(flights, 'departure', NOW)
    expect(ids(sorted)).toEqual([
      'intl-0800',
      'intl-0900',
      'dom-0930',
      'dom-1000',
    ])

    const domestic = filterFlights(flights, {
      direction: 'departure',
      domesticOrInternational: 'domestic',
    })
    expect(ids(sortFlightsByTime(domestic, 'departure', NOW))).toEqual([
      'dom-0930',
      'dom-1000',
    ])
    expect(
      ids(
        filterFlights(sorted, {
          direction: 'departure',
          domesticOrInternational: 'domestic',
        }),
      ),
    ).toEqual(['dom-0930', 'dom-1000'])

    const international = filterFlights(flights, {
      direction: 'departure',
      domesticOrInternational: 'international',
    })
    expect(ids(sortFlightsByTime(international, 'departure', NOW))).toEqual([
      'intl-0800',
      'intl-0900',
    ])
  })

  it('retains time order after text search with filterFlights', () => {
    const flights = [
      flight('nh103', {
        flightNumber: 'NH103',
        scheduledTime: '2027-01-01T10:00:00+09:00',
      }),
      flight('jl001', {
        flightNumber: 'JL001',
        airlineName: 'Japan Airlines',
        airlineCode: 'JL',
        scheduledTime: '2027-01-01T11:00:00+09:00',
      }),
      flight('nh101', {
        flightNumber: 'NH101',
        scheduledTime: '2027-01-01T08:00:00+09:00',
      }),
      flight('nh102', {
        flightNumber: 'NH102',
        scheduledTime: '2027-01-01T09:00:00+09:00',
      }),
    ]

    const sorted = sortFlightsByTime(flights, 'departure', NOW)
    expect(ids(sorted)).toEqual(['nh101', 'nh102', 'nh103', 'jl001'])

    const searched = filterFlights(flights, { text: 'NH' })
    expect(ids(searched)).toEqual(['nh103', 'nh101', 'nh102'])
    expect(ids(sortFlightsByTime(searched, 'departure', NOW))).toEqual([
      'nh101',
      'nh102',
      'nh103',
    ])

    // Filtering the already-sorted list preserves the order as well.
    expect(ids(filterFlights(sorted, { text: 'nh10' }))).toEqual([
      'nh101',
      'nh102',
      'nh103',
    ])

    // Airport name search ("羽田" via HND) matches all rows and keeps order.
    expect(ids(filterFlights(sorted, { text: '羽田' }))).toEqual([
      'nh101',
      'nh102',
      'nh103',
      'jl001',
    ])
  })

  it('re-sorts a new data array after a delay update without mutating previous results', () => {
    const depA = flight('dep-a', {
      scheduledTime: '2027-01-01T10:00:00+09:00',
    })
    const depB = flight('dep-b', {
      scheduledTime: '2027-01-01T10:30:00+09:00',
    })
    const depC = flight('dep-c', {
      scheduledTime: '2027-01-01T10:45:00+09:00',
    })
    const initial = [depA, depB, depC]
    const firstSorted = sortFlightsByTime(initial, 'departure', NOW)
    expect(ids(firstSorted)).toEqual(['dep-a', 'dep-b', 'dep-c'])

    const depADelayed: FlightRecord = {
      ...depA,
      estimatedTime: '2027-01-01T11:00:00+09:00',
      status: 'Delayed',
    }
    const updated = [depADelayed, depB, depC]
    const secondSorted = sortFlightsByTime(updated, 'departure', NOW)

    expect(ids(secondSorted)).toEqual(['dep-b', 'dep-c', 'dep-a'])
    expect(secondSorted).not.toBe(updated)
    expect(initial).toEqual([depA, depB, depC])
    expect(ids(firstSorted)).toEqual(['dep-a', 'dep-b', 'dep-c'])
    expect(depA.estimatedTime).toBeNull()
    expect(depA.status).toBe('Scheduled')

    // A later update that pulls the delayed flight earlier re-sorts again.
    const depAEarlier: FlightRecord = {
      ...depADelayed,
      estimatedTime: '2027-01-01T10:15:00+09:00',
    }
    const thirdSorted = sortFlightsByTime(
      [depAEarlier, depB, depC],
      'departure',
      NOW,
    )
    expect(ids(thirdSorted)).toEqual(['dep-a', 'dep-b', 'dep-c'])
  })

  it('does not mutate the input array and keeps stable ties by original index', () => {
    const flights = Object.freeze([
      flight('tie-1', { scheduledTime: '2027-01-01T10:00:00+09:00' }),
      flight('past-1', { scheduledTime: '2027-01-01T06:00:00+09:00' }),
      flight('late-1030', { scheduledTime: '2027-01-01T10:30:00+09:00' }),
      flight('tie-2', { scheduledTime: '2027-01-01T10:00:00+09:00' }),
      flight('past-2', {
        scheduledTime: '2027-01-01T06:00:00+09:00',
        status: 'Departed',
      }),
      flight('early-0900', { scheduledTime: '2027-01-01T09:00:00+09:00' }),
    ])
    const originalIds = ids(flights)

    const result = sortFlightsByTime(flights, 'departure', NOW)
    expect(result).not.toBe(flights)
    expect(ids(result)).toEqual([
      'early-0900',
      'tie-1',
      'tie-2',
      'late-1030',
      'past-1',
      'past-2',
    ])
    expect(ids(flights)).toEqual(originalIds)
    expect(Object.isFrozen(flights)).toBe(true)

    // Already-sorted input still returns a fresh array with the same order.
    const alreadySorted = sortFlightsByTime(result, 'departure', NOW)
    expect(alreadySorted).not.toBe(result)
    expect(ids(alreadySorted)).toEqual(ids(result))

    const empty: FlightRecord[] = []
    const emptyResult = sortFlightsByTime(empty, 'departure', NOW)
    expect(emptyResult).toEqual([])
    expect(emptyResult).not.toBe(empty)
  })
})

describe('sortFlightsByTime — official Haneda ISO records', () => {
  it('orders official haneda-official records by true JST instants', () => {
    const now = ms('2027-01-02T09:00:00+09:00')
    const records = [
      flight('official-past', {
        source: 'haneda-official',
        scheduledTime: '2027-01-01T23:05:00.000Z', // 08:05 JST
        status: 'Departed',
      }),
      flight('official-later', {
        source: 'haneda-official',
        scheduledTime: '2027-01-02T01:15:00.000Z', // 10:15 JST
      }),
      flight('official-soon', {
        source: 'haneda-official',
        scheduledTime: '2027-01-02T00:30:00.000Z', // 09:30 JST
      }),
    ]
    expect(ids(sortFlightsByTime(records, 'departure', now))).toEqual([
      'official-soon',
      'official-later',
      'official-past',
    ])
    expect(parseFlightTime(records[0].scheduledTime, null)).toBe(
      ms('2027-01-02T08:05:00+09:00'),
    )
  })
})
