import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FlightRecord } from '../types/flight'
import {
  AIRPORT_NAMES,
  buildSearchText,
  filterFlights,
  matchesFlightText,
} from './search'

function makeRecord(overrides: Partial<FlightRecord> = {}): FlightRecord {
  return {
    flightId: 'departure|2027-01-01|NH14|HND|ITM',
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
    fetchedAt: '2027-01-01T00:05:00.000Z',
    ...overrides,
  }
}

const domesticDeparture = makeRecord()

const intlDepartureDelayed = makeRecord({
  flightId: 'departure|2027-01-01|NH10|HND|JFK',
  flightNumber: 'NH10',
  airlineName: 'All Nippon Airways',
  airlineCode: 'NH',
  origin: 'HND',
  destination: 'JFK',
  domesticOrInternational: 'international',
  status: 'Delayed',
  gate: 'G105',
  scheduledTime: '2027-01-01T03:00:00.000Z',
  estimatedTime: '2027-01-01T03:25:00.000Z',
})

const domesticArrivalDelayed = makeRecord({
  flightId: 'arrival|2027-01-01|DM202|CTS|HND',
  direction: 'arrival',
  flightNumber: 'DM202',
  airlineName: 'DEMO AIR',
  airlineCode: 'DM',
  origin: 'CTS',
  destination: 'HND',
  domesticOrInternational: 'domestic',
  status: 'Delayed',
  remarks: 'DEMO DATA',
  terminal: '1',
  gate: 'B11',
})

const intlArrivalCancelled = makeRecord({
  flightId: 'arrival|2027-01-01|BA6|LHR|HND',
  direction: 'arrival',
  flightNumber: 'BA6',
  airlineName: 'British Airways',
  airlineCode: 'BA',
  origin: 'LHR',
  destination: 'HND',
  domesticOrInternational: 'international',
  status: 'Cancelled',
  terminal: '3',
  gate: 'G114',
})

const unknownRoute = makeRecord({
  flightId: 'departure|2027-01-01|ZZ1|JFK|LHR',
  flightNumber: 'ZZ1',
  airlineName: 'Mystery Air',
  airlineCode: 'ZZ',
  origin: 'JFK',
  destination: 'LHR',
  domesticOrInternational: 'unknown',
  status: 'Unknown',
})

const allRecords = [
  domesticDeparture,
  intlDepartureDelayed,
  domesticArrivalDelayed,
  intlArrivalCancelled,
  unknownRoute,
]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('buildSearchText / matchesFlightText', () => {
  it('includes flight number, airline, airport codes/names, status labels and remarks', () => {
    const text = buildSearchText(domesticArrivalDelayed)
    expect(text).toContain('dm202')
    expect(text).toContain('demo air')
    expect(text).toContain('cts')
    expect(text).toContain('hnd')
    expect(text).toContain('新千歳')
    expect(text).toContain('sapporo')
    expect(text).toContain('羽田')
    expect(text).toContain('遅延')
    expect(text).toContain('delayed')
    expect(text).toContain('demo data')
  })

  it('is case-insensitive and supports partial matches', () => {
    expect(matchesFlightText(domesticDeparture, 'nh14')).toBe(true)
    expect(matchesFlightText(domesticDeparture, 'NH14')).toBe(true)
    expect(matchesFlightText(domesticDeparture, 'nippon')).toBe(true)
    expect(matchesFlightText(domesticDeparture, 'NH')).toBe(true)
    expect(matchesFlightText(domesticDeparture, 'nope')).toBe(false)
  })

  it('matches origin and destination IATA codes and airport names in Japanese/English', () => {
    expect(matchesFlightText(intlDepartureDelayed, 'jfk')).toBe(true)
    expect(matchesFlightText(intlDepartureDelayed, 'new york')).toBe(true)
    expect(matchesFlightText(intlDepartureDelayed, 'ニューヨーク')).toBe(true)
    expect(matchesFlightText(domesticDeparture, '伊丹')).toBe(true)
    expect(matchesFlightText(domesticDeparture, '大阪')).toBe(true)
    expect(matchesFlightText(intlArrivalCancelled, 'heathrow')).toBe(true)
    expect(matchesFlightText(intlArrivalCancelled, 'ロンドン')).toBe(true)
    expect(matchesFlightText(domesticDeparture, 'london')).toBe(false)
  })

  it('normalizes full-width characters and trims whitespace', () => {
    expect(matchesFlightText(domesticDeparture, 'ＮＨ１４')).toBe(true)
    expect(matchesFlightText(domesticDeparture, '  nh14  ')).toBe(true)
  })

  it('ANDs whitespace-separated tokens', () => {
    expect(matchesFlightText(domesticDeparture, 'nh 14')).toBe(true)
    expect(matchesFlightText(domesticDeparture, '羽田 定刻')).toBe(true)
    expect(matchesFlightText(domesticDeparture, 'hnd cts')).toBe(false)
    expect(matchesFlightText(domesticDeparture, 'nh 999')).toBe(false)
  })

  it('matches status by English key, Japanese label and English label', () => {
    expect(matchesFlightText(intlArrivalCancelled, 'cancelled')).toBe(true)
    expect(matchesFlightText(intlArrivalCancelled, '欠航')).toBe(true)
    expect(matchesFlightText(intlDepartureDelayed, '遅延')).toBe(true)
    expect(matchesFlightText(intlDepartureDelayed, 'delayed')).toBe(true)
    expect(matchesFlightText(domesticDeparture, '定刻')).toBe(true)
    expect(matchesFlightText(domesticDeparture, 'scheduled')).toBe(true)
    expect(matchesFlightText(unknownRoute, '不明')).toBe(true)
    expect(matchesFlightText(unknownRoute, 'unknown')).toBe(true)
  })

  it('treats empty or whitespace-only queries as matching everything', () => {
    expect(matchesFlightText(domesticDeparture, '')).toBe(true)
    expect(matchesFlightText(domesticDeparture, '   ')).toBe(true)
    expect(matchesFlightText(domesticDeparture, null)).toBe(true)
    expect(matchesFlightText(domesticDeparture, undefined)).toBe(true)
  })

  it('maps KOZ to Kozushima and ASJ to Amami', () => {
    expect(AIRPORT_NAMES.KOZ).toEqual(['Kozushima', '神津島'])
    expect(AIRPORT_NAMES.ASJ).toEqual(['Amami', '奄美'])

    const koz = makeRecord({
      origin: 'HND',
      destination: 'KOZ',
      domesticOrInternational: 'domestic',
    })
    const asj = makeRecord({
      origin: 'HND',
      destination: 'ASJ',
      domesticOrInternational: 'domestic',
    })
    expect(matchesFlightText(koz, 'kozushima')).toBe(true)
    expect(matchesFlightText(koz, '神津島')).toBe(true)
    expect(matchesFlightText(koz, 'amami')).toBe(false)
    expect(matchesFlightText(koz, '奄美')).toBe(false)
    expect(matchesFlightText(asj, 'amami')).toBe(true)
    expect(matchesFlightText(asj, '奄美')).toBe(true)
    expect(matchesFlightText(asj, 'kozushima')).toBe(false)
  })

  it('searches optional official Japanese/English airport name fields', () => {
    const official = makeRecord({
      flightId: 'departure|20270101|NH001|1000|HND|WKJ',
      flightNumber: 'NH001',
      source: 'haneda-official',
      origin: 'HND',
      destination: 'WKJ',
      destinationNameJa: '稚内',
      destinationNameEn: 'Wakkanai',
    })
    expect(buildSearchText(official)).toContain('稚内')
    expect(buildSearchText(official)).toContain('wakkanai')
    expect(matchesFlightText(official, '稚内')).toBe(true)
    expect(matchesFlightText(official, 'wakkanai')).toBe(true)
    expect(matchesFlightText(official, '稚内 nh001')).toBe(true)
    expect(filterFlights([official, domesticDeparture], { text: '稚内' })).toEqual([
      official,
    ])

    const arrival = makeRecord({
      direction: 'arrival',
      source: 'haneda-official',
      origin: 'WKJ',
      destination: 'HND',
      originNameJa: '稚内',
      originNameEn: 'Wakkanai',
    })
    expect(matchesFlightText(arrival, '稚内')).toBe(true)
    expect(matchesFlightText(arrival, 'wakkanai')).toBe(true)
  })

  it('searches codeshareText when present', () => {
    const codeshared = makeRecord({ codeshareText: 'ANA NH123' })
    expect(buildSearchText(codeshared)).toContain('ana nh123')
    expect(matchesFlightText(codeshared, 'nh123')).toBe(true)
    expect(matchesFlightText(domesticDeparture, 'nh123')).toBe(false)
  })

  it('handles records with missing nullable fields', () => {
    const sparse = makeRecord({
      airlineName: null,
      airlineCode: null,
      origin: null,
      destination: null,
      remarks: null,
      domesticOrInternational: 'unknown',
    })
    expect(matchesFlightText(sparse, 'nh14')).toBe(true)
    expect(matchesFlightText(sparse, 'hnd')).toBe(false)
  })
})

describe('filterFlights', () => {
  it('returns all records when no filters are active', () => {
    expect(filterFlights(allRecords, {})).toEqual(allRecords)
    expect(filterFlights(allRecords)).toEqual(allRecords)
    expect(
      filterFlights(allRecords, {
        text: '',
        status: 'all',
        direction: 'all',
        domesticOrInternational: 'all',
      }),
    ).toEqual(allRecords)
    expect(
      filterFlights(allRecords, {
        status: null,
        direction: null,
        domesticOrInternational: null,
      }),
    ).toEqual(allRecords)
  })

  it('does not mutate the input array and returns a new array', () => {
    const result = filterFlights(allRecords, { status: 'all' })
    expect(result).toEqual(allRecords)
    expect(result).not.toBe(allRecords)
  })

  it('filters by free text', () => {
    expect(filterFlights(allRecords, { text: 'nh14' })).toEqual([domesticDeparture])
    expect(filterFlights(allRecords, { text: 'jfk' })).toEqual([
      intlDepartureDelayed,
      unknownRoute,
    ])
    expect(filterFlights(allRecords, { text: '羽田' })).toEqual([
      domesticDeparture,
      intlDepartureDelayed,
      domesticArrivalDelayed,
      intlArrivalCancelled,
    ])
    expect(filterFlights(allRecords, { text: 'no-match' })).toEqual([])
  })

  it('filters by status', () => {
    expect(filterFlights(allRecords, { status: 'Delayed' })).toEqual([
      intlDepartureDelayed,
      domesticArrivalDelayed,
    ])
    expect(filterFlights(allRecords, { status: 'Cancelled' })).toEqual([
      intlArrivalCancelled,
    ])
    expect(filterFlights(allRecords, { status: 'Scheduled' })).toEqual([
      domesticDeparture,
    ])
    expect(filterFlights(allRecords, { status: 'Unknown' })).toEqual([unknownRoute])
    expect(filterFlights(allRecords, { status: 'Landed' })).toEqual([])
  })

  it('filters by direction', () => {
    expect(filterFlights(allRecords, { direction: 'departure' })).toEqual([
      domesticDeparture,
      intlDepartureDelayed,
      unknownRoute,
    ])
    expect(filterFlights(allRecords, { direction: 'arrival' })).toEqual([
      domesticArrivalDelayed,
      intlArrivalCancelled,
    ])
  })

  it('filters by domesticOrInternational', () => {
    expect(
      filterFlights(allRecords, { domesticOrInternational: 'domestic' }),
    ).toEqual([domesticDeparture, domesticArrivalDelayed])
    expect(
      filterFlights(allRecords, { domesticOrInternational: 'international' }),
    ).toEqual([intlDepartureDelayed, intlArrivalCancelled])
    expect(
      filterFlights(allRecords, { domesticOrInternational: 'unknown' }),
    ).toEqual([unknownRoute])
  })

  it('combines text, status, direction and route type filters', () => {
    expect(
      filterFlights(allRecords, {
        text: 'nh',
        status: 'Delayed',
        direction: 'departure',
        domesticOrInternational: 'international',
      }),
    ).toEqual([intlDepartureDelayed])

    expect(
      filterFlights(allRecords, {
        text: '羽田',
        direction: 'arrival',
        domesticOrInternational: 'domestic',
      }),
    ).toEqual([domesticArrivalDelayed])
  })

  it('performs no network calls', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    filterFlights(allRecords, { text: 'nh', status: 'Delayed' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
