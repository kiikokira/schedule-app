import { describe, expect, it } from 'vitest'
import {
  classifyRoute,
  normalizeAviationstackFlight,
  normalizeAviationstackFlights,
  normalizeAviationstackTime,
  type AviationstackFlightRaw,
} from './normalize'
import { formatJstTime } from './time'

const FETCHED_AT = '2027-01-01T00:05:00.000Z'

function makeRaw(overrides: Partial<AviationstackFlightRaw> = {}): AviationstackFlightRaw {
  return {
    flight_date: '2027-01-01',
    flight_status: 'scheduled',
    departure: {
      airport: 'Tokyo Haneda',
      iata: 'HND',
      terminal: '1',
      gate: 'A12',
      scheduled: '2027-01-01T10:00:00.000Z',
      estimated: '2027-01-01T10:00:00.000Z',
      actual: null,
      delay: 0,
    },
    arrival: {
      airport: 'Osaka Itami',
      iata: 'ITM',
      terminal: '2',
      gate: 'B07',
      scheduled: '2027-01-01T11:05:00.000Z',
      estimated: '2027-01-01T11:05:00.000Z',
      actual: null,
      delay: 0,
    },
    airline: { name: 'All Nippon Airways', iata: 'NH' },
    flight: { number: '14', iata: 'NH14' },
    ...overrides,
  }
}

describe('classifyRoute', () => {
  it('classifies HND to another JP airport as domestic', () => {
    expect(classifyRoute('HND', 'ITM')).toBe('domestic')
    expect(classifyRoute('KIX', 'CTS')).toBe('domestic')
    // Regional Japanese airports served from HND must be recognized as domestic.
    expect(classifyRoute('HND', 'KMJ')).toBe('domestic')
    expect(classifyRoute('HND', 'ISG')).toBe('domestic')
    expect(classifyRoute('HND', 'NGS')).toBe('domestic')
    for (const code of [
      'OIT',
      'KUH',
      'MMY',
      'HAC',
      'MSJ',
      'OKI',
      'IWK',
      'YIC',
      'SHB',
      'MBE',
      'WKJ',
      'RIS',
      'HNA',
      'GAJ',
      'FKS',
      'IBR',
      'OIM',
      'KTD',
      'MMD',
      'SHI',
      'TKN',
      'ASJ',
      'UEO',
      'HHE',
      'SYO',
      'KIJ',
      'NTQ',
      'AOJ',
      'AXT',
      'HKD',
      'MMB',
      'TKS',
      'UBJ',
      'IZO',
      'FSZ',
      'NGO',
      'KIX',
      'UKB',
      'HIJ',
      'TAK',
      'KCZ',
      'MYJ',
      'OKA',
    ]) {
      expect(classifyRoute('HND', code), `HND-${code}`).toBe('domestic')
    }
  })

  it('classifies HND to non-JP as international', () => {
    expect(classifyRoute('HND', 'JFK')).toBe('international')
    expect(classifyRoute('LHR', 'HND')).toBe('international')
  })

  it('returns unknown when codes are missing or both are non-JP', () => {
    expect(classifyRoute(null, 'JFK')).toBe('unknown')
    expect(classifyRoute('HND', null)).toBe('unknown')
    expect(classifyRoute('JFK', 'LHR')).toBe('unknown')
    expect(classifyRoute('HND', 'ZZ')).toBe('unknown')
  })
})

describe('normalizeAviationstackTime', () => {
  it('treats +00:00, Z, and offset-less values as HND local JST wall-clock time', () => {
    expect(normalizeAviationstackTime('2027-01-02T08:05:00+00:00')).toBe(
      '2027-01-01T23:05:00.000Z',
    )
    expect(normalizeAviationstackTime('2027-01-02T08:05:00Z')).toBe(
      '2027-01-01T23:05:00.000Z',
    )
    expect(normalizeAviationstackTime('2027-01-02T08:05:00')).toBe(
      '2027-01-01T23:05:00.000Z',
    )
    expect(normalizeAviationstackTime('2027-01-02 08:05:00+00:00')).toBe(
      '2027-01-01T23:05:00.000Z',
    )
    expect(normalizeAviationstackTime('2027-01-02 08:05:00')).toBe(
      '2027-01-01T23:05:00.000Z',
    )
  })

  it('keeps fractional seconds and its resulting JST display', () => {
    expect(normalizeAviationstackTime('2027-01-02T08:05:00.5+00:00')).toBe(
      '2027-01-01T23:05:00.500Z',
    )
    expect(normalizeAviationstackTime('2027-01-02T08:05:00.123456Z')).toBe(
      '2027-01-01T23:05:00.123Z',
    )
    expect(formatJstTime('2027-01-02T08:05:00+00:00')).toBe('17:05')
    expect(
      formatJstTime(normalizeAviationstackTime('2027-01-02T08:05:00+00:00')),
    ).toBe('08:05')
  })

  it('preserves the true instant for explicit non-UTC offsets', () => {
    expect(normalizeAviationstackTime('2027-01-02T08:05:00+09:00')).toBe(
      '2027-01-01T23:05:00.000Z',
    )
    expect(normalizeAviationstackTime('2027-01-02T08:05:00-05:00')).toBe(
      '2027-01-02T13:05:00.000Z',
    )
  })

  it('returns null for missing values and preserves invalid strings trimmed', () => {
    expect(normalizeAviationstackTime(null)).toBeNull()
    expect(normalizeAviationstackTime(undefined)).toBeNull()
    expect(normalizeAviationstackTime('   ')).toBeNull()
    expect(normalizeAviationstackTime('  not-a-time  ')).toBe('not-a-time')
    expect(normalizeAviationstackTime('2027-02-30T08:05:00+00:00')).toBe(
      '2027-02-30T08:05:00+00:00',
    )
  })
})

describe('normalizeAviationstackFlight', () => {
  it('normalizes a departure record using the direction own times/terminal/gate', () => {
    const record = normalizeAviationstackFlight(makeRaw(), 'departure', FETCHED_AT)
    expect(record).not.toBeNull()
    expect(record).toMatchObject({
      flightDate: '2027-01-01',
      direction: 'departure',
      flightNumber: 'NH14',
      airlineName: 'All Nippon Airways',
      airlineCode: 'NH',
      codeshareText: null,
      origin: 'HND',
      destination: 'ITM',
      domesticOrInternational: 'domestic',
      scheduledTime: '2027-01-01T01:00:00.000Z',
      estimatedTime: '2027-01-01T01:00:00.000Z',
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
      fetchedAt: FETCHED_AT,
    })
    expect(record?.flightId).toContain('departure')
    expect(record?.flightId).toContain('NH14')
    expect(record?.flightId).toContain('HND')
    expect(record?.flightId).toContain('ITM')
  })

  it('uses arrival side times/terminal/gate for arrival direction', () => {
    const raw = makeRaw({
      flight_status: 'scheduled',
      departure: {
        iata: 'HND',
        terminal: '1',
        gate: 'A12',
        scheduled: '2027-01-01T10:00:00.000Z',
        estimated: '2027-01-01T10:40:00.000Z',
      },
      arrival: {
        iata: 'ITM',
        terminal: '2',
        gate: 'B07',
        scheduled: '2027-01-01T11:05:00.000Z',
        estimated: '2027-01-01T11:05:00.000Z',
      },
    })
    const departure = normalizeAviationstackFlight(raw, 'departure', FETCHED_AT)
    const arrival = normalizeAviationstackFlight(raw, 'arrival', FETCHED_AT)
    expect(departure?.status).toBe('Delayed')
    expect(departure?.terminal).toBe('1')
    expect(departure?.gate).toBe('A12')
    expect(arrival?.status).toBe('Scheduled')
    expect(arrival?.terminal).toBe('2')
    expect(arrival?.gate).toBe('B07')
    expect(arrival?.origin).toBe('HND')
    expect(arrival?.destination).toBe('ITM')
  })

  it('normalizes raw HND departure times to true UTC so 08:05+00:00 displays 08:05 JST, not 17:05', () => {
    const raw = makeRaw({
      flight_status: 'scheduled',
      departure: {
        iata: 'HND',
        terminal: '1',
        gate: 'A12',
        scheduled: '2027-01-02T08:05:00+00:00',
        estimated: '2027-01-02T08:20:00+00:00',
        actual: '2027-01-02T08:10:00+00:00',
      },
      arrival: {
        iata: 'ITM',
        scheduled: '2027-01-02T09:15:00+00:00',
        estimated: '2027-01-02T09:15:00+00:00',
      },
    })
    const record = normalizeAviationstackFlight(raw, 'departure', FETCHED_AT)
    expect(record).not.toBeNull()
    expect(record?.scheduledTime).toBe('2027-01-01T23:05:00.000Z')
    expect(record?.estimatedTime).toBe('2027-01-01T23:20:00.000Z')
    expect(record?.actualTime).toBe('2027-01-01T23:10:00.000Z')
    expect(formatJstTime(record?.scheduledTime)).toBe('08:05')
    expect(formatJstTime(record?.estimatedTime)).toBe('08:20')
    expect(formatJstTime(record?.actualTime)).toBe('08:10')
    expect(record?.status).toBe('Delayed')
  })

  it('normalizes arrival direction from the arrival side and invalid times are preserved', () => {
    const raw = makeRaw({
      departure: {
        iata: 'ITM',
        scheduled: '2027-01-02T07:00:00+00:00',
      },
      arrival: {
        iata: 'HND',
        scheduled: '2027-01-02T08:05:00+00:00',
        estimated: 'not-a-time',
        actual: 'bad-actual',
      },
    })
    const arrival = normalizeAviationstackFlight(raw, 'arrival', FETCHED_AT)
    expect(arrival?.scheduledTime).toBe('2027-01-01T23:05:00.000Z')
    expect(formatJstTime(arrival?.scheduledTime)).toBe('08:05')
    expect(arrival?.estimatedTime).toBe('not-a-time')
    expect(formatJstTime(arrival?.estimatedTime)).toBe('—')
    expect(arrival?.actualTime).toBe('bad-actual')
    expect(formatJstTime(arrival?.actualTime)).toBe('—')

    const departure = normalizeAviationstackFlight(raw, 'departure', FETCHED_AT)
    expect(departure?.scheduledTime).toBe('2027-01-01T22:00:00.000Z')
    expect(formatJstTime(departure?.scheduledTime)).toBe('07:00')
  })

  it('classifies international and unknown routes', () => {
    const intl = normalizeAviationstackFlight(
      makeRaw({
        departure: { iata: 'HND' },
        arrival: { iata: 'JFK' },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(intl?.domesticOrInternational).toBe('international')

    const unknown = normalizeAviationstackFlight(
      makeRaw({
        departure: { iata: 'JFK' },
        arrival: { iata: 'LHR' },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(unknown?.domesticOrInternational).toBe('unknown')
  })

  it('skips records with empty or missing flight.iata', () => {
    expect(
      normalizeAviationstackFlight(
        makeRaw({ flight: { number: '14', iata: '' } }),
        'departure',
        FETCHED_AT,
      ),
    ).toBeNull()
    expect(
      normalizeAviationstackFlight(
        makeRaw({ flight: { number: '14', iata: '   ' } }),
        'departure',
        FETCHED_AT,
      ),
    ).toBeNull()
    expect(
      normalizeAviationstackFlight(
        makeRaw({ flight: null }),
        'departure',
        FETCHED_AT,
      ),
    ).toBeNull()
  })

  it('normalizes codeshareText from documented flight.codeshared fields', () => {
    const record = normalizeAviationstackFlight(
      makeRaw({
        flight: {
          number: '14',
          iata: 'NH14',
          codeshared: {
            airline_name: '  ANA  ',
            airline_iata: 'NH',
            flight_number: '123',
            flight_iata: '  NH123  ',
          },
        },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(record).not.toBeNull()
    expect(record?.codeshareText).toBe('ANA NH123')
    expect(record?.flightNumber).toBe('NH14')
  })

  it('uses only the fields present for codeshareText and never fabricates', () => {
    const iataOnly = normalizeAviationstackFlight(
      makeRaw({
        flight: {
          number: '14',
          iata: 'NH14',
          codeshared: { flight_iata: '  NH123  ' },
        },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(iataOnly?.codeshareText).toBe('NH123')

    const numberOnly = normalizeAviationstackFlight(
      makeRaw({
        flight: {
          number: '14',
          iata: 'NH14',
          codeshared: { airline_name: 'ANA', flight_number: '123' },
        },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(numberOnly?.codeshareText).toBe('ANA 123')

    const airlineIataNumber = normalizeAviationstackFlight(
      makeRaw({
        flight: {
          number: '14',
          iata: 'NH14',
          codeshared: { airline_iata: 'NH', flight_number: '123' },
        },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(airlineIataNumber?.codeshareText).toBe('NH123')

    const legacyTopLevel = normalizeAviationstackFlight(
      makeRaw({
        codeshared: { airline_name: 'United', flight_iata: 'UA9001' },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(legacyTopLevel?.codeshareText).toBe('United UA9001')

    const emptyCodeshare = normalizeAviationstackFlight(
      makeRaw({
        flight: {
          number: '14',
          iata: 'NH14',
          codeshared: { airline_name: '', flight_iata: '   ' },
        },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(emptyCodeshare?.codeshareText).toBeNull()
  })

  it('builds a stable id from direction + date + flight number + origin + destination', () => {
    const first = normalizeAviationstackFlight(makeRaw(), 'departure', FETCHED_AT)
    const second = normalizeAviationstackFlight(
      makeRaw({
        flight_status: 'active',
        departure: { iata: 'HND', gate: 'Z99' },
      }),
      'departure',
      '2027-01-01T01:00:00.000Z',
    )
    expect(first?.flightId).toBe(second?.flightId)
    const asArrival = normalizeAviationstackFlight(makeRaw(), 'arrival', FETCHED_AT)
    expect(asArrival?.flightId).not.toBe(first?.flightId)
  })

  it('reads optional live coordinates and aircraft type when present', () => {
    const record = normalizeAviationstackFlight(
      makeRaw({
        aircraft: { iata: 'B738' },
        live: { latitude: 35.5, longitude: 139.7, altitude: 3000, speed: 450 },
      }),
      'departure',
      FETCHED_AT,
    )
    expect(record?.aircraftType).toBe('B738')
    expect(record?.latitude).toBe(35.5)
    expect(record?.longitude).toBe(139.7)
    expect(record?.altitude).toBe(3000)
    expect(record?.speed).toBe(450)
  })

  it('leaves missing optional fields null and status Unknown without status data', () => {
    const record = normalizeAviationstackFlight(
      {
        flight_date: null,
        flight_status: null,
        departure: { iata: 'HND' },
        arrival: null,
        airline: null,
        flight: { iata: 'NH14' },
      },
      'departure',
      FETCHED_AT,
    )
    expect(record).not.toBeNull()
    expect(record?.airlineName).toBeNull()
    expect(record?.airlineCode).toBeNull()
    expect(record?.codeshareText).toBeNull()
    expect(record?.destination).toBeNull()
    expect(record?.domesticOrInternational).toBe('unknown')
    expect(record?.scheduledTime).toBeNull()
    expect(record?.estimatedTime).toBeNull()
    expect(record?.actualTime).toBeNull()
    expect(record?.terminal).toBeNull()
    expect(record?.gate).toBeNull()
    expect(record?.status).toBe('Unknown')
  })
})

describe('normalizeAviationstackFlights', () => {
  it('deduplicates by stable flightId and skips invalid records', () => {
    const duplicate = makeRaw()
    const delayedVersion = makeRaw({
      departure: {
        iata: 'HND',
        terminal: '1',
        gate: 'A15',
        scheduled: '2027-01-01T10:00:00.000Z',
        estimated: '2027-01-01T10:15:00.000Z',
      },
    })
    const other = makeRaw({
      flight: { number: '15', iata: 'NH15' },
      arrival: { iata: 'CTS' },
    })
    const invalid = makeRaw({ flight: { number: '99', iata: '' } })
    const codeshared = makeRaw({
      flight: {
        number: '14',
        iata: 'NH14',
        codeshared: { airline_iata: 'UA', flight_iata: 'UA9001' },
      },
    })

    const records = normalizeAviationstackFlights(
      [duplicate, delayedVersion, other, invalid, codeshared],
      'departure',
      FETCHED_AT,
    )
    expect(records).toHaveLength(2)
    expect(records.map((r) => r.flightNumber)).toEqual(['NH14', 'NH15'])
    expect(records[0].gate).toBe('A12')
  })

  it('keeps a codeshared record with its normalized codeshareText when unique', () => {
    const codeshared = makeRaw({
      flight: {
        number: '14',
        iata: 'NH14',
        codeshared: { airline_name: 'United', flight_iata: 'UA9001' },
      },
    })
    const records = normalizeAviationstackFlights(
      [codeshared],
      'departure',
      FETCHED_AT,
    )
    expect(records).toHaveLength(1)
    expect(records[0].codeshareText).toBe('United UA9001')
  })
})
