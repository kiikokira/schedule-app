import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FlightDirection, FlightRecord } from '../types/flight'
import {
  CACHE_KEY,
  CACHE_TTL_MS,
  clearCache,
  isCacheFresh,
  loadCache,
  loadCachedFlights,
  saveCache,
} from './cache'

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

function makeDemoRecord(overrides: Partial<FlightRecord> = {}): FlightRecord {
  return makeRecord({
    flightId: 'departure|2027-01-01|DM101|HND|ITM',
    flightNumber: 'DM101',
    airlineName: 'DEMO AIR',
    airlineCode: 'DM',
    remarks: 'DEMO DATA',
    source: 'demo',
    ...overrides,
  })
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('cache constants', () => {
  it('uses the v4 storage key and 30 minute TTL', () => {
    expect(CACHE_KEY).toBe('flightBoard.cache.v4')
    expect(CACHE_TTL_MS).toBe(30 * 60 * 1000)
  })
})

describe('loadCache / saveCache / clearCache', () => {
  it('returns empty entries when nothing is cached', () => {
    expect(loadCache()).toEqual({ departure: null, arrival: null })
    expect(loadCachedFlights('arrival')).toBeNull()
  })

  it('saves and loads live records per direction with fetchedAt', () => {
    const departure = makeRecord()
    const arrival = makeRecord({
      flightId: 'arrival|2027-01-01|NH15|ITM|HND',
      direction: 'arrival',
      flightNumber: 'NH15',
      origin: 'ITM',
      destination: 'HND',
    })

    saveCache('departure', [departure], '2027-01-01T00:05:00.000Z')
    saveCache('arrival', [arrival], '2027-01-01T00:06:00.000Z')

    const cache = loadCache()
    expect(cache.departure).toEqual({
      records: [departure],
      fetchedAt: '2027-01-01T00:05:00.000Z',
    })
    expect(cache.arrival).toEqual({
      records: [arrival],
      fetchedAt: '2027-01-01T00:06:00.000Z',
    })
    expect(loadCachedFlights('departure')?.records[0].flightNumber).toBe('NH14')

    const raw = localStorage.getItem(CACHE_KEY)
    expect(raw).not.toBeNull()
    expect(JSON.parse(raw ?? '{}')).toMatchObject({
      version: 4,
      departure: { fetchedAt: '2027-01-01T00:05:00.000Z' },
      arrival: { fetchedAt: '2027-01-01T00:06:00.000Z' },
    })
  })

  it('updating one direction keeps the other direction cached', () => {
    const arrival = makeRecord({
      flightId: 'arrival|2027-01-01|NH15|ITM|HND',
      direction: 'arrival',
    })
    saveCache('arrival', [arrival], '2027-01-01T00:06:00.000Z')

    const updatedDeparture = makeRecord({ gate: 'B99' })
    saveCache('departure', [updatedDeparture], '2027-01-01T00:10:00.000Z')

    const cache = loadCache()
    expect(cache.arrival?.records[0].flightId).toBe(arrival.flightId)
    expect(cache.departure?.records[0].gate).toBe('B99')
  })

  it('never persists demo records as live', () => {
    saveCache('departure', [makeDemoRecord()], '2027-01-01T00:05:00.000Z')
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
    expect(loadCache()).toEqual({ departure: null, arrival: null })
  })

  it('does not overwrite existing live cache with demo-only data', () => {
    const live = makeRecord()
    saveCache('departure', [live], '2027-01-01T00:05:00.000Z')
    saveCache('departure', [makeDemoRecord()], '2027-01-01T00:10:00.000Z')

    const cache = loadCache()
    expect(cache.departure?.fetchedAt).toBe('2027-01-01T00:05:00.000Z')
    expect(cache.departure?.records).toEqual([live])
  })

  it('filters out demo records from a mixed list', () => {
    const live = makeRecord()
    const demo = makeDemoRecord()
    saveCache('departure', [live, demo], '2027-01-01T00:05:00.000Z')

    const cache = loadCache()
    expect(cache.departure?.records).toEqual([live])
    expect(cache.departure?.records.every((r) => r.source === 'aviationstack')).toBe(
      true,
    )
  })

  it('saves and loads official Haneda records preserving optional localized names', () => {
    const official = makeRecord({
      flightId: 'departure|20270101|NH14|1000|HND|ITM',
      source: 'haneda-official',
      origin: 'HND',
      destination: 'ITM',
      originNameJa: '東京（羽田）',
      originNameEn: 'Tokyo (Haneda)',
      destinationNameJa: '大阪（伊丹）',
      destinationNameEn: 'Osaka (Itami)',
    })
    saveCache('departure', [official], '2027-01-01T00:05:00.000Z')

    const cache = loadCache()
    expect(cache.departure?.records).toEqual([official])
    expect(cache.departure?.records[0].source).toBe('haneda-official')
    expect(cache.departure?.records[0].destinationNameJa).toBe('大阪（伊丹）')
    expect(cache.departure?.records[0].destinationNameEn).toBe('Osaka (Itami)')

    const raw = localStorage.getItem(CACHE_KEY)
    const parsed = JSON.parse(raw ?? '{}')
    expect(parsed.version).toBe(4)
    expect(parsed.departure.records[0].destinationNameJa).toBe('大阪（伊丹）')
  })

  it('keeps both aviationstack and official sources in a mixed list but drops demo', () => {
    const legacy = makeRecord({ flightId: 'legacy-1' })
    const official = makeRecord({
      flightId: 'official-1',
      source: 'haneda-official',
    })
    const demo = makeDemoRecord()
    saveCache(
      'departure',
      [legacy, official, demo],
      '2027-01-01T00:05:00.000Z',
    )
    const cache = loadCache()
    expect(cache.departure?.records.map((r) => r.flightId)).toEqual([
      'legacy-1',
      'official-1',
    ])
    expect(cache.departure?.records.map((r) => r.source)).toEqual([
      'aviationstack',
      'haneda-official',
    ])
  })

  it('drops cached records with non-string optional localized names', () => {
    const valid = makeRecord({
      flightId: 'official-valid',
      source: 'haneda-official',
      destinationNameJa: '大阪',
    })
    const invalid = {
      ...makeRecord({ flightId: 'official-invalid', source: 'haneda-official' }),
      destinationNameEn: 123,
    }
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: 4,
        departure: {
          records: [valid, invalid],
          fetchedAt: '2027-01-01T00:05:00.000Z',
        },
        arrival: null,
      }),
    )
    const cache = loadCache()
    expect(cache.departure?.records).toHaveLength(1)
    expect(cache.departure?.records[0].flightId).toBe('official-valid')
    expect(cache.departure?.records[0].destinationNameJa).toBe('大阪')
  })

  it('ignores the old v2 cache key', () => {
    const live = makeRecord()
    localStorage.setItem(
      'flightBoard.cache.v2',
      JSON.stringify({
        version: 2,
        departure: { records: [live], fetchedAt: '2027-01-01T00:05:00.000Z' },
        arrival: null,
      }),
    )
    expect(loadCache()).toEqual({ departure: null, arrival: null })
  })

  it('ignores the old v3 cache key', () => {
    const live = makeRecord({
      airlineLogoUrl:
        'https://www.tokyo-haneda.com/site_resource/flight/img/logo/ana.png',
    })
    localStorage.setItem(
      'flightBoard.cache.v3',
      JSON.stringify({
        version: 3,
        departure: { records: [live], fetchedAt: '2027-01-01T00:05:00.000Z' },
        arrival: null,
      }),
    )
    expect(loadCache()).toEqual({ departure: null, arrival: null })

    saveCache('departure', [live], '2027-01-01T00:05:00.000Z')
    expect(localStorage.getItem('flightBoard.cache.v3')).not.toBeNull()
    expect(loadCache().departure?.records).toEqual([live])
  })

  it('round-trips airlineLogoUrl (string or null) in cached records', () => {
    const logo =
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/ana.png'
    const withLogo = makeRecord({ flightId: 'with-logo', airlineLogoUrl: logo })
    const withoutLogo = makeRecord({
      flightId: 'without-logo',
      flightNumber: 'NH15',
      airlineLogoUrl: null,
    })
    saveCache('departure', [withLogo, withoutLogo], '2027-01-01T00:05:00.000Z')

    const cache = loadCache()
    expect(cache.departure?.records).toEqual([withLogo, withoutLogo])
    expect(cache.departure?.records[0].airlineLogoUrl).toBe(logo)
    expect(cache.departure?.records[1].airlineLogoUrl).toBeNull()

    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}')
    expect(raw.version).toBe(4)
    expect(raw.departure.records[0].airlineLogoUrl).toBe(logo)
  })

  it('drops cached records whose airlineLogoUrl is present but not a string/null', () => {
    const valid = makeRecord({
      flightId: 'logo-valid',
      airlineLogoUrl:
        'https://www.tokyo-haneda.com/site_resource/flight/img/logo/ana.png',
    })
    const invalid = {
      ...makeRecord({ flightId: 'logo-invalid' }),
      airlineLogoUrl: 123,
    }
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: 4,
        departure: {
          records: [valid, invalid],
          fetchedAt: '2027-01-01T00:05:00.000Z',
        },
        arrival: null,
      }),
    )
    const cache = loadCache()
    expect(cache.departure?.records).toHaveLength(1)
    expect(cache.departure?.records[0].flightId).toBe('logo-valid')
  })

  it('ignores legacy v1 cache entries so old shifted times are not reused', () => {
    const live = makeRecord()
    localStorage.setItem(
      'flightBoard.cache.v1',
      JSON.stringify({
        version: 1,
        departure: { records: [live], fetchedAt: '2027-01-01T00:05:00.000Z' },
        arrival: null,
      }),
    )

    expect(loadCache()).toEqual({ departure: null, arrival: null })

    saveCache('departure', [live], '2027-01-01T00:05:00.000Z')
    expect(localStorage.getItem('flightBoard.cache.v1')).not.toBeNull()
  })

  it('ignores demo records injected directly into localStorage', () => {
    const demo = makeDemoRecord()
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: 4,
        departure: { records: [demo], fetchedAt: '2027-01-01T00:05:00.000Z' },
        arrival: null,
      }),
    )

    const cache = loadCache()
    expect(cache.departure).toBeNull()
    expect(cache.arrival).toBeNull()
  })

  it('keeps only live records when stored data mixes demo and live', () => {
    const live = makeRecord()
    const demo = makeDemoRecord()
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: 4,
        departure: {
          records: [live, demo],
          fetchedAt: '2027-01-01T00:05:00.000Z',
        },
      }),
    )

    const cache = loadCache()
    expect(cache.departure?.records).toEqual([live])
  })

  it('does not persist records whose direction does not match the cache slot', () => {
    const wrongDirection = makeRecord({ direction: 'arrival' })
    saveCache('departure', [wrongDirection], '2027-01-01T00:05:00.000Z')
    expect(loadCache().departure).toBeNull()
  })

  it('tolerates corrupt JSON and unexpected shapes', () => {
    localStorage.setItem(CACHE_KEY, '{not json')
    expect(loadCache()).toEqual({ departure: null, arrival: null })

    localStorage.setItem(CACHE_KEY, JSON.stringify(['unexpected']))
    expect(loadCache()).toEqual({ departure: null, arrival: null })

    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        departure: { records: 'nope', fetchedAt: '2027-01-01T00:05:00.000Z' },
        arrival: { records: [], fetchedAt: 'not-a-date' },
      }),
    )
    expect(loadCache()).toEqual({ departure: null, arrival: null })
  })

  it('round-trips codeshareText (string or null) in cached records', () => {
    const withCodeshare = makeRecord({
      flightId: 'departure|2027-01-01|NH14|HND|ITM',
      codeshareText: 'ANA NH123',
    })
    const withoutCodeshare = makeRecord({
      flightId: 'departure|2027-01-01|NH15|HND|CTS',
      flightNumber: 'NH15',
      destination: 'CTS',
      codeshareText: null,
    })
    saveCache(
      'departure',
      [withCodeshare, withoutCodeshare],
      '2027-01-01T00:05:00.000Z',
    )
    const cache = loadCache()
    expect(cache.departure?.records).toEqual([withCodeshare, withoutCodeshare])
    expect(cache.departure?.records[0].codeshareText).toBe('ANA NH123')
    expect(cache.departure?.records[1].codeshareText).toBeNull()
  })

  it('drops cached records whose codeshareText is missing or not a string', () => {
    const valid = makeRecord({ codeshareText: 'ANA NH123' })
    const nonString = { ...makeRecord(), flightId: 'bad-non-string', codeshareText: 123 }
    const missing = { ...makeRecord(), flightId: 'bad-missing' }
    delete (missing as Partial<FlightRecord>).codeshareText
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        version: 4,
        departure: {
          records: [valid, nonString, missing],
          fetchedAt: '2027-01-01T00:05:00.000Z',
        },
        arrival: null,
      }),
    )
    const cache = loadCache()
    expect(cache.departure?.records).toHaveLength(1)
    expect(cache.departure?.records[0].flightId).toBe(valid.flightId)
  })

  it('clears the cache', () => {
    saveCache('departure', [makeRecord()], '2027-01-01T00:05:00.000Z')
    expect(loadCache().departure).not.toBeNull()
    clearCache()
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
    expect(loadCache()).toEqual({ departure: null, arrival: null })
  })

  it('handles storage failures gracefully', () => {
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('blocked')
      }),
      setItem: vi.fn(() => {
        throw new Error('blocked')
      }),
      removeItem: vi.fn(() => {
        throw new Error('blocked')
      }),
    } as unknown as Storage

    expect(loadCache(throwingStorage)).toEqual({ departure: null, arrival: null })
    expect(() =>
      saveCache('departure', [makeRecord()], '2027-01-01T00:05:00.000Z', throwingStorage),
    ).not.toThrow()
    expect(() => clearCache(throwingStorage)).not.toThrow()
    expect(loadCache(null)).toEqual({ departure: null, arrival: null })
    expect(() =>
      saveCache('departure', [makeRecord()], '2027-01-01T00:05:00.000Z', null),
    ).not.toThrow()
    expect(() => clearCache(null)).not.toThrow()
  })
})

describe('isCacheFresh', () => {
  const fetchedAt = '2027-01-01T00:00:00.000Z'

  it('is fresh strictly within the 30 minute TTL', () => {
    expect(isCacheFresh(fetchedAt, new Date('2027-01-01T00:00:00.000Z'))).toBe(true)
    expect(isCacheFresh(fetchedAt, '2027-01-01T00:29:59.999Z')).toBe(true)
    expect(isCacheFresh(fetchedAt, new Date('2027-01-01T00:30:00.000Z').getTime())).toBe(false)
    expect(isCacheFresh(fetchedAt, '2027-01-01T00:31:00.000Z')).toBe(false)
    expect(isCacheFresh(fetchedAt, Date.parse('2027-01-01T00:10:00.000Z'))).toBe(true)
  })

  it('returns false for missing or invalid timestamps', () => {
    expect(isCacheFresh(null, fetchedAt)).toBe(false)
    expect(isCacheFresh(undefined, fetchedAt)).toBe(false)
    expect(isCacheFresh('', fetchedAt)).toBe(false)
    expect(isCacheFresh('not-a-date', fetchedAt)).toBe(false)
    expect(isCacheFresh(fetchedAt, 'not-a-date')).toBe(false)
  })
})

describe('cache direction typing', () => {
  it('stores both directions independently for all FlightDirection values', () => {
    const directions: FlightDirection[] = ['departure', 'arrival']
    directions.forEach((direction, index) => {
      const record = makeRecord({
        flightId: `${direction}|id`,
        direction,
      })
      saveCache(direction, [record], `2027-01-01T00:0${index}:00.000Z`)
    })
    const cache = loadCache()
    expect(cache.departure?.records[0].direction).toBe('departure')
    expect(cache.arrival?.records[0].direction).toBe('arrival')
  })
})
