import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FlightRecord } from '../types/flight'
import type { AviationstackFlightRaw } from '../utils/normalize'
import {
  AVIATIONSTACK_PROVIDER_ID,
  FLIGHT_PROXY_ERROR_MESSAGES,
  FlightProxyError,
  buildFlightsUrl,
  buildQuotaUrl,
  createAviationstackProvider,
  createProvider,
  parseServerQuota,
} from './aviationstackProvider'

const FETCHED_AT = '2027-01-01T00:05:00.000Z'
const PROXY = 'https://proxy.example.com/api'

function makeRaw(
  overrides: Partial<AviationstackFlightRaw> = {},
): AviationstackFlightRaw {
  return {
    flight_date: '2027-01-01',
    flight_status: 'scheduled',
    departure: {
      airport: 'Tokyo Haneda',
      iata: 'HND',
      terminal: '1',
      gate: 'A12',
      scheduled: '2027-01-01T01:00:00.000Z',
      estimated: '2027-01-01T01:00:00.000Z',
      actual: null,
      delay: 0,
    },
    arrival: {
      airport: 'Osaka Itami',
      iata: 'ITM',
      terminal: '2',
      gate: 'B07',
      scheduled: '2027-01-01T02:05:00.000Z',
      estimated: '2027-01-01T02:05:00.000Z',
      actual: null,
      delay: 0,
    },
    airline: { name: 'All Nippon Airways', iata: 'NH' },
    flight: { number: '14', iata: 'NH14' },
    ...overrides,
  }
}

function makeResponse(
  body: unknown,
  init: { ok?: boolean; status?: number; statusText?: string } = {},
): Response {
  const status = init.status ?? 200
  const ok = init.ok ?? (status >= 200 && status < 300)
  return {
    ok,
    status,
    statusText: init.statusText ?? (ok ? 'OK' : 'Error'),
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response
}

function makeNormalizedRecord(
  overrides: Partial<FlightRecord> = {},
): FlightRecord {
  return {
    flightId: 'departure|2027-01-01|JL1|HND|CTS',
    flightDate: '2027-01-01',
    direction: 'departure',
    flightNumber: 'JL1',
    airlineName: 'Japan Airlines',
    airlineCode: 'JL',
    codeshareText: null,
    origin: 'HND',
    destination: 'CTS',
    domesticOrInternational: 'domestic',
    scheduledTime: '2027-01-01T01:00:00.000Z',
    estimatedTime: '2027-01-01T01:00:00.000Z',
    actualTime: null,
    terminal: '1',
    gate: 'A10',
    status: 'Scheduled',
    remarks: null,
    aircraftType: null,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'aviationstack',
    sourceUpdatedAt: null,
    fetchedAt: '2026-12-31T00:00:00.000Z',
    ...overrides,
  }
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('buildFlightsUrl', () => {
  it('appends /flights and the query when the base URL does not end with /flights', () => {
    expect(buildFlightsUrl(PROXY, 'departure')).toBe(
      'https://proxy.example.com/api/flights?direction=departure&iata=HND',
    )
    expect(buildFlightsUrl(PROXY, 'arrival')).toBe(
      'https://proxy.example.com/api/flights?direction=arrival&iata=HND',
    )
  })

  it('appends the query directly when the base URL already ends with /flights', () => {
    expect(buildFlightsUrl('https://proxy.example.com/api/flights', 'departure')).toBe(
      'https://proxy.example.com/api/flights?direction=departure&iata=HND',
    )
    // Trailing slash is normalized first.
    expect(buildFlightsUrl('https://proxy.example.com/api/flights/', 'arrival')).toBe(
      'https://proxy.example.com/api/flights?direction=arrival&iata=HND',
    )
    // Case-insensitive /flights detection.
    expect(buildFlightsUrl('https://proxy.example.com/api/FLIGHTS', 'departure')).toBe(
      'https://proxy.example.com/api/FLIGHTS?direction=departure&iata=HND',
    )
  })

  it('preserves existing query parameters and supports same-origin relative URLs', () => {
    expect(buildFlightsUrl('/api/flights?token=abc', 'departure')).toBe(
      '/api/flights?token=abc&direction=departure&iata=HND',
    )
    expect(buildFlightsUrl('/api', 'arrival')).toBe(
      '/api/flights?direction=arrival&iata=HND',
    )
  })

  it('supports a custom IATA code and trims whitespace', () => {
    expect(buildFlightsUrl('  https://proxy.example.com/api  ', 'departure', 'nrt')).toBe(
      'https://proxy.example.com/api/flights?direction=departure&iata=nrt',
    )
  })

  it('throws when the base URL is empty', () => {
    expect(() => buildFlightsUrl('', 'departure')).toThrow()
    expect(() => buildFlightsUrl('   ', 'departure')).toThrow()
  })
})

describe('buildQuotaUrl', () => {
  it('appends /quota to a base URL', () => {
    expect(buildQuotaUrl(PROXY)).toBe('https://proxy.example.com/api/quota')
    expect(buildQuotaUrl('https://proxy.example.com/api/')).toBe(
      'https://proxy.example.com/api/quota',
    )
    expect(buildQuotaUrl('/api')).toBe('/api/quota')
  })

  it('replaces a trailing /flights with /quota', () => {
    expect(buildQuotaUrl('https://proxy.example.com/api/flights')).toBe(
      'https://proxy.example.com/api/quota',
    )
    expect(buildQuotaUrl('https://proxy.example.com/api/flights/')).toBe(
      'https://proxy.example.com/api/quota',
    )
    expect(buildQuotaUrl('https://proxy.example.com/api/FLIGHTS')).toBe(
      'https://proxy.example.com/api/quota',
    )
  })

  it('preserves existing query parameters and trims whitespace', () => {
    expect(buildQuotaUrl('  https://proxy.example.com/api/flights?token=abc  ')).toBe(
      'https://proxy.example.com/api/quota?token=abc',
    )
  })

  it('throws when the base URL is empty', () => {
    expect(() => buildQuotaUrl('')).toThrow()
    expect(() => buildQuotaUrl('   ')).toThrow()
  })
})

describe('parseServerQuota', () => {
  it('parses a valid quota object', () => {
    expect(
      parseServerQuota({
        limit: 80,
        used: 12,
        remaining: 68,
        resetAt: '2027-02-01T00:00:00.000Z',
        period: '2027-01',
      }),
    ).toEqual({
      limit: 80,
      used: 12,
      remaining: 68,
      resetAt: '2027-02-01T00:00:00.000Z',
      period: '2027-01',
    })
  })

  it('clamps and sanitizes values and derives missing remaining', () => {
    expect(
      parseServerQuota({ limit: 80, used: 200, remaining: 999 }),
    ).toEqual({
      limit: 80,
      used: 80,
      remaining: 80,
      resetAt: null,
      period: null,
    })
    expect(parseServerQuota({ limit: 80, used: 5 })).toEqual({
      limit: 80,
      used: 5,
      remaining: 75,
      resetAt: null,
      period: null,
    })
    expect(
      parseServerQuota({
        limit: 80,
        used: 5,
        remaining: 60,
        resetAt: 'not-a-date',
        period: 'bad',
      }),
    ).toEqual({
      limit: 80,
      used: 5,
      remaining: 60,
      resetAt: null,
      period: null,
    })
  })

  it('parses the optional corrupted flag and monthly resetAt', () => {
    expect(
      parseServerQuota({
        limit: 80,
        used: 80,
        remaining: 0,
        resetAt: null,
        period: null,
        corrupted: true,
      }),
    ).toEqual({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: null,
      period: null,
      corrupted: true,
    })
    expect(
      parseServerQuota({
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: '2027-02-16T12:00:00.000Z',
        period: null,
        corrupted: false,
      }),
    ).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: '2027-02-16T12:00:00.000Z',
      period: null,
      corrupted: false,
    })
    // Non-boolean corrupted values are ignored rather than trusted.
    expect(
      parseServerQuota({
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: null,
        period: null,
        corrupted: 'yes',
      }),
    ).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: null,
      period: null,
    })
  })

  it('returns null for invalid payloads', () => {
    for (const payload of [
      null,
      'text',
      42,
      [],
      {},
      { limit: 0, used: 0 },
      { limit: 80 },
      { limit: 80, used: -1 },
      { limit: 80, used: '1' },
    ]) {
      expect(parseServerQuota(payload)).toBeNull()
    }
  })
})

describe('createAviationstackProvider', () => {
  it('exposes live provider metadata and refuses an empty proxy URL', () => {
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: vi.fn<typeof fetch>(),
      now: () => FETCHED_AT,
    })
    expect(provider.id).toBe(AVIATIONSTACK_PROVIDER_ID)
    expect(provider.id).toBe('aviationstack')
    expect(provider.isLive).toBe(true)
    expect(() => createAviationstackProvider({ proxyUrl: '   ' })).toThrow()
  })

  it('fetches the proxy URL with direction/iata and normalizes { data: [...] } payloads as live', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [makeRaw()] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const records = await provider.fetchFlights('departure')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://proxy.example.com/api/flights?direction=departure&iata=HND',
      expect.objectContaining({
        method: 'GET',
        headers: { Accept: 'application/json' },
      }),
    )
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      direction: 'departure',
      flightNumber: 'NH14',
      origin: 'HND',
      destination: 'ITM',
      source: 'aviationstack',
      fetchedAt: FETCHED_AT,
      gate: 'A12',
      terminal: '1',
    })
    expect(records[0].source).not.toBe('demo')
  })

  it('uses the arrival side for arrival requests', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [makeRaw()] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const records = await provider.fetchFlights('arrival')

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://proxy.example.com/api/flights?direction=arrival&iata=HND',
    )
    expect(records[0]).toMatchObject({
      direction: 'arrival',
      terminal: '2',
      gate: 'B07',
      scheduledTime: '2026-12-31T17:05:00.000Z',
      source: 'aviationstack',
    })
  })

  it('passes the AbortSignal through to fetch', async () => {
    const controller = new AbortController()
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    await provider.fetchFlights('departure', controller.signal)
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal)
  })

  it('rejects immediately when the signal is already aborted without calling fetch', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetchMock = vi.fn<typeof fetch>()
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    await expect(
      provider.fetchFlights('departure', controller.signal),
    ).rejects.toThrow()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('accepts top-level array payloads (demo proxy shape)', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse([makeRaw()]),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })
    const records = await provider.fetchFlights('departure')
    expect(records).toHaveLength(1)
    expect(records[0].flightNumber).toBe('NH14')
    expect(records[0].source).toBe('aviationstack')
  })

  it('accepts direction-keyed and flights-keyed payloads', async () => {
    const departure = makeRaw()
    const arrival = makeRaw({
      flight: { number: '15', iata: 'NH15' },
      departure: { iata: 'ITM', terminal: '1', gate: 'A01' },
      arrival: { iata: 'HND', terminal: '2', gate: 'B02' },
    })

    const keyedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ departure: [departure], arrival: [arrival] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: keyedFetch,
      now: () => FETCHED_AT,
    })
    const departures = await provider.fetchFlights('departure')
    const arrivals = await provider.fetchFlights('arrival')
    expect(departures.map((r) => r.flightNumber)).toEqual(['NH14'])
    expect(arrivals.map((r) => r.flightNumber)).toEqual(['NH15'])

    const flightsFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ flights: [makeRaw()] }),
    )
    const provider2 = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: flightsFetch,
      now: () => FETCHED_AT,
    })
    expect(await provider2.fetchFlights('departure')).toHaveLength(1)
  })

  it('drops invalid and codeshared raw records and dedupes by flightId', async () => {
    const duplicate = makeRaw({ flight: { number: '14', iata: 'NH14' } })
    const invalid = makeRaw({ flight: { number: '99', iata: '' } })
    const codeshared = makeRaw({
      flight: {
        number: '14',
        iata: 'NH14',
        codeshared: { airline_iata: 'UA', flight_iata: 'UA9001' },
      },
    })
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [duplicate, invalid, codeshared, duplicate] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const records = await provider.fetchFlights('departure')
    expect(records).toHaveLength(1)
    expect(records[0].flightNumber).toBe('NH14')
  })

  it('accepts pre-normalized live records and skips demo-marked records', async () => {
    const live = makeNormalizedRecord()
    const demo = makeNormalizedRecord({
      flightId: 'departure|2027-01-01|DM101|HND|ITM',
      flightNumber: 'DM101',
      source: 'demo',
    })
    const otherDirection = makeNormalizedRecord({
      flightId: 'arrival|2027-01-01|JL2|CTS|HND',
      direction: 'arrival',
    })
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [live, demo, otherDirection] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const records = await provider.fetchFlights('departure')
    expect(records).toHaveLength(1)
    expect(records[0]).toMatchObject({
      flightId: live.flightId,
      source: 'aviationstack',
      fetchedAt: FETCHED_AT,
      direction: 'departure',
    })
    expect(records.some((r) => r.source === 'demo')).toBe(false)
    expect(records.some((r) => r.flightNumber === 'DM101')).toBe(false)
  })

  it('adopts codeshareText from pre-normalized items and ignores invalid values', async () => {
    const withCodeshare = makeNormalizedRecord({
      flightId: 'departure|2027-01-01|JL1|HND|CTS',
      codeshareText: 'ANA NH123',
    })
    const other = makeNormalizedRecord({
      flightId: 'departure|2027-01-01|JL2|HND|ITM',
      flightNumber: 'JL2',
      destination: 'ITM',
      codeshareText: null,
    })
    const invalid = {
      ...makeNormalizedRecord({
        flightId: 'departure|2027-01-01|JL3|HND|OKA',
        flightNumber: 'JL3',
        destination: 'OKA',
      }),
      codeshareText: 42,
    }
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [withCodeshare, other, invalid] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const records = await provider.fetchFlights('departure')
    expect(records).toHaveLength(3)
    expect(records.find((r) => r.flightId === withCodeshare.flightId)?.codeshareText).toBe(
      'ANA NH123',
    )
    expect(records.find((r) => r.flightId === other.flightId)?.codeshareText).toBeNull()
    expect(records.find((r) => r.flightId === invalid.flightId)?.codeshareText).toBeNull()
  })

  it('normalizes raw flight.codeshared fields into codeshareText', async () => {
    const raw = makeRaw({
      flight: {
        number: '14',
        iata: 'NH14',
        codeshared: { airline_name: 'ANA', flight_iata: 'NH123' },
      },
    })
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [raw] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })
    const records = await provider.fetchFlights('departure')
    expect(records).toHaveLength(1)
    expect(records[0].codeshareText).toBe('ANA NH123')
  })

  it('forces gateChangedFrom to null even when a pre-normalized item supplies one', async () => {
    const live = makeNormalizedRecord({
      gate: 'A20',
      gateChangedFrom: 'A10',
    })
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [live] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const records = await provider.fetchFlights('departure')
    expect(records).toHaveLength(1)
    expect(records[0].gate).toBe('A20')
    expect(records[0].gateChangedFrom).toBeNull()
  })

  it('throws an Error on non-2xx responses', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ error: 'boom' }, { status: 502, statusText: 'Bad Gateway' }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    await expect(provider.fetchFlights('departure')).rejects.toThrow(
      /502/,
    )
    await expect(provider.fetchFlights('departure')).rejects.toBeInstanceOf(Error)
  })

  it('throws an Error on invalid JSON', async () => {
    const response = {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: vi.fn().mockRejectedValue(new SyntaxError('Unexpected token')),
    } as unknown as Response
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(response)
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    await expect(provider.fetchFlights('departure')).rejects.toThrow(Error)
  })

  it('throws an Error on unexpected payload shapes', async () => {
    for (const payload of [null, 'text', 42, { error: 'nope' }]) {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        makeResponse(payload),
      )
      const provider = createAviationstackProvider({
        proxyUrl: PROXY,
        fetchImpl: fetchMock,
        now: () => FETCHED_AT,
      })
      await expect(provider.fetchFlights('departure')).rejects.toThrow(Error)
    }
  })

  it('propagates network failures from fetch', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('Failed to fetch'))
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    await expect(provider.fetchFlights('departure')).rejects.toThrow(
      'Failed to fetch',
    )
  })

  it('supports a custom IATA code', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      iata: 'nrt',
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })
    await provider.fetchFlights('departure')
    expect(fetchMock.mock.calls[0][0]).toContain('iata=NRT')
  })

  it('extracts and stores the quota from a /flights response', async () => {
    const quota = {
      limit: 80,
      used: 3,
      remaining: 77,
      resetAt: '2027-02-01T00:00:00.000Z',
      period: '2027-01',
    }
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [makeRaw()], quota }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })
    expect(provider.lastQuota).toBeNull()

    const records = await provider.fetchFlights('departure')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(records).toHaveLength(1)
    expect(provider.lastQuota).toEqual(quota)
  })

  it('leaves lastQuota null when /flights has no quota object', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ data: [makeRaw()] }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })
    await provider.fetchFlights('departure')
    expect(provider.lastQuota).toBeNull()
  })

  it('getQuota reads /quota directly without retries and parses a direct quota object', async () => {
    const quota = {
      limit: 80,
      used: 0,
      remaining: 80,
      resetAt: '2027-02-01T00:00:00.000Z',
      period: '2027-01',
    }
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(makeResponse(quota))
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const result = await provider.getQuota()
    expect(result).toEqual(quota)
    expect(provider.lastQuota).toEqual(quota)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      'https://proxy.example.com/api/quota',
      expect.objectContaining({
        method: 'GET',
        headers: { Accept: 'application/json' },
      }),
    )
  })

  it('getQuota maps a /flights base URL to /quota and accepts a nested quota wrapper', async () => {
    const quota = {
      limit: 80,
      used: 4,
      remaining: 76,
      resetAt: '2027-02-01T00:00:00.000Z',
      period: '2027-01',
    }
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ quota }),
    )
    const provider = createAviationstackProvider({
      proxyUrl: 'https://proxy.example.com/api/flights',
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    expect(await provider.getQuota()).toEqual(quota)
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://proxy.example.com/api/quota',
    )
  })

  it('getQuota returns null on non-OK, 404, invalid JSON, network errors and bad shapes without throwing', async () => {
    const cases: Array<ReturnType<typeof vi.fn<typeof fetch>>> = [
      vi.fn<typeof fetch>().mockResolvedValue(makeResponse({ error: 'nope' }, { status: 404 })),
      vi.fn<typeof fetch>().mockResolvedValue(makeResponse({ error: 'boom' }, { status: 500 })),
      vi.fn<typeof fetch>().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
        json: vi.fn().mockRejectedValue(new SyntaxError('bad json')),
      } as unknown as Response),
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch')),
      vi.fn<typeof fetch>().mockResolvedValue(makeResponse({ nope: true })),
      vi.fn<typeof fetch>().mockResolvedValue(makeResponse(null)),
    ]
    for (const fetchMock of cases) {
      const provider = createAviationstackProvider({
        proxyUrl: PROXY,
        fetchImpl: fetchMock,
        now: () => FETCHED_AT,
      })
      await expect(provider.getQuota()).resolves.toBeNull()
      expect(fetchMock).toHaveBeenCalledTimes(1)
    }
  })

  it('getQuota returns null without fetching when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetchMock = vi.fn<typeof fetch>()
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })
    await expect(provider.getQuota(controller.signal)).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('throws a quota error including status 429 and stores the returned quota on 429', async () => {
    const quota = {
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: '2027-02-01T00:00:00.000Z',
      period: '2027-01',
    }
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(
        { error: 'monthly_quota_exceeded', quota },
        { status: 429, statusText: 'Too Many Requests' },
      ),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const error = await provider.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toMatch(/429/)
    expect((error as Error).message).toMatch(/monthly quota exceeded/i)
    expect((error as Error).message).toMatch(/monthly_quota_exceeded/)
    // One /flights request per call, no retry.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(provider.lastQuota).toEqual(quota)
    expect(error).toBeInstanceOf(FlightProxyError)
    expect((error as FlightProxyError).code).toBe('monthly_quota_exceeded')
    expect((error as FlightProxyError).status).toBe(429)
    expect((error as FlightProxyError).quota).toEqual(quota)
  })

  it('maps every worker error classification on 502 to a friendly Japanese message', async () => {
    const quota = {
      limit: 80,
      used: 5,
      remaining: 75,
      resetAt: '2027-02-01T00:00:00.000Z',
      period: '2027-01',
    }
    const classifications: Array<[string, string]> = [
      ['INVALID_API_KEY', 'APIキーが無効です。'],
      ['MISSING_API_KEY', 'APIキーが設定されていません。'],
      ['INACTIVE_ACCOUNT', 'APIアカウントが無効です。アカウントを確認してください。'],
      ['PLAN_RESTRICTED', '現在の契約プランではこの情報を取得できません。'],
      ['API_RATE_LIMIT', 'API提供元の利用制限に達しました。'],
      ['UPSTREAM_TIMEOUT', 'API提供元への通信がタイムアウトしました。'],
      ['UPSTREAM_NETWORK_ERROR', 'API提供元への通信に失敗しました。'],
      ['UPSTREAM_SERVER_ERROR', 'API提供元が一時的に応答していません。'],
      ['INVALID_RESPONSE', 'API提供元から不正な応答を受信しました。'],
      ['UNKNOWN_ERROR', 'API提供元で不明なエラーが発生しました。'],
    ]

    for (const [classification, expectedMessage] of classifications) {
      expect(FLIGHT_PROXY_ERROR_MESSAGES[classification]).toBe(expectedMessage)
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        makeResponse(
          {
            error: classification,
            message: expectedMessage,
            quota,
            upstreamStatus: 401,
            upstreamCode: 'invalid_access_key',
          },
          { status: 502, statusText: 'Bad Gateway' },
        ),
      )
      const provider = createAviationstackProvider({
        proxyUrl: PROXY,
        fetchImpl: fetchMock,
        now: () => FETCHED_AT,
      })

      const error = await provider.fetchFlights('departure').then(
        () => null,
        (reason: unknown) => reason,
      )
      expect(error).toBeInstanceOf(FlightProxyError)
      const proxyError = error as FlightProxyError
      expect(proxyError.message).toBe(expectedMessage)
      expect(proxyError.code).toBe(classification)
      expect(proxyError.status).toBe(502)
      expect(proxyError.upstreamStatus).toBe(401)
      expect(proxyError.upstreamCode).toBe('invalid_access_key')
      expect(proxyError.quota).toEqual(quota)
      expect(provider.lastQuota).toEqual(quota)
      expect(proxyError.message).not.toMatch(/proxy\.example\.com|access_key|api\.aviationstack\.com/i)
    }
  })

  it('prefers the client message for a known code even when the server message is missing or unsafe', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(
        {
          error: 'PLAN_RESTRICTED',
          message: 'https://proxy.example.com/api?access_key=SECRET',
        },
        { status: 502, statusText: 'Bad Gateway' },
      ),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const error = await provider.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(FlightProxyError)
    expect((error as FlightProxyError).message).toBe(
      '現在の契約プランではこの情報を取得できません。',
    )
    expect((error as FlightProxyError).message).not.toContain('SECRET')
    expect((error as FlightProxyError).message).not.toContain('proxy.example.com')
  })

  it('falls back to a generic status message when the error body is missing or invalid JSON', async () => {
    const emptyBody = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(null, { status: 502, statusText: 'Bad Gateway' }),
    )
    const provider1 = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: emptyBody,
      now: () => FETCHED_AT,
    })
    await expect(provider1.fetchFlights('departure')).rejects.toThrow(
      /Flight proxy request failed: 502 Bad Gateway/,
    )

    const invalidJson = {
      ok: false,
      status: 502,
      statusText: 'Bad Gateway',
      json: vi.fn().mockRejectedValue(new SyntaxError('Unexpected token')),
    } as unknown as Response
    const badJsonFetch = vi.fn<typeof fetch>().mockResolvedValue(invalidJson)
    const provider2 = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: badJsonFetch,
      now: () => FETCHED_AT,
    })
    const error = await provider2.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(FlightProxyError)
    expect((error as FlightProxyError).message).toContain('502')
    expect((error as FlightProxyError).code).toBeNull()
    expect((error as FlightProxyError).status).toBe(502)
  })

  it('uses a safe server message for unknown codes and rejects secret-bearing messages', async () => {
    const safeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(
        {
          error: 'SOME_NEW_CLASS',
          message: 'しばらくしてから再度お試しください。',
        },
        { status: 502, statusText: 'Bad Gateway' },
      ),
    )
    const provider1 = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: safeFetch,
      now: () => FETCHED_AT,
    })
    const safeError = await provider1.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect((safeError as FlightProxyError).message).toBe(
      'しばらくしてから再度お試しください。',
    )
    expect((safeError as FlightProxyError).code).toBe('SOME_NEW_CLASS')

    const unsafeFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(
        {
          error: 'SOME_NEW_CLASS',
          message: 'https://api.aviationstack.com/v1/flights?access_key=SECRET',
        },
        { status: 502, statusText: 'Bad Gateway' },
      ),
    )
    const provider2 = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: unsafeFetch,
      now: () => FETCHED_AT,
    })
    const unsafeError = await provider2.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    const message = (unsafeError as FlightProxyError).message
    expect(message).toContain('502')
    expect(message).not.toContain('SECRET')
    expect(message).not.toContain('access_key')
    expect(message).not.toContain('api.aviationstack.com')
    expect(message).not.toContain(PROXY)
  })

  it('maps a 500 MISSING_API_KEY response to the friendly message', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(
        { error: 'MISSING_API_KEY', message: 'APIキーが設定されていません。' },
        { status: 500, statusText: 'Internal Server Error' },
      ),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })
    const error = await provider.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(FlightProxyError)
    expect((error as FlightProxyError).message).toBe('APIキーが設定されていません。')
    expect((error as FlightProxyError).code).toBe('MISSING_API_KEY')
    expect((error as FlightProxyError).status).toBe(500)
  })

  it('never includes the API key or proxy URL in error text', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(
        {
          error: 'INVALID_API_KEY',
          message: 'APIキーが無効です。',
          quota: { limit: 80, used: 1, remaining: 79, resetAt: null, period: null },
        },
        { status: 502, statusText: 'Bad Gateway' },
      ),
    )
    const provider = createAviationstackProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })
    const error = await provider.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    const text = `${(error as Error).message} ${JSON.stringify(error)}`
    expect(text).not.toContain('access_key')
    expect(text).not.toContain('api.aviationstack.com')
    expect(text).not.toContain(PROXY)
    expect(text).not.toMatch(/https?:\/\//i)
  })
})

describe('createProvider', () => {
  it('returns the demo provider when VITE_FLIGHT_PROXY_URL is unset or empty', () => {
    vi.stubEnv('VITE_FLIGHT_PROXY_URL', '')
    const provider = createProvider()
    expect(provider.id).toBe('demo')
    expect(provider.isLive).toBe(false)

    const explicitEmpty = createProvider('   ')
    expect(explicitEmpty.isLive).toBe(false)
  })

  it('returns the official Haneda provider by default when VITE_FLIGHT_PROXY_URL is non-empty', () => {
    vi.stubEnv('VITE_FLIGHT_PROXY_URL', 'https://proxy.example.com/api')
    vi.stubEnv('VITE_FLIGHT_SOURCE', '')
    const provider = createProvider()
    expect(provider.id).toBe('haneda-official')
    expect(provider.isLive).toBe(true)
    expect(provider.name).toBe('HANEDA OFFICIAL')
    expect(provider.unmetered).toBe(true)
    expect(provider.getQuota).toBeUndefined()
  })

  it('returns the legacy Aviationstack provider when VITE_FLIGHT_SOURCE=aviationstack', () => {
    vi.stubEnv('VITE_FLIGHT_PROXY_URL', 'https://proxy.example.com/api')
    vi.stubEnv('VITE_FLIGHT_SOURCE', 'aviationstack')
    const provider = createProvider()
    expect(provider.id).toBe('aviationstack')
    expect(provider.isLive).toBe(true)
    expect(provider.name).toBe('AVIATIONSTACK')
    expect(provider.unmetered).toBeUndefined()
    expect(typeof provider.getQuota).toBe('function')
  })

  it('keeps the official provider for other VITE_FLIGHT_SOURCE values', () => {
    vi.stubEnv('VITE_FLIGHT_PROXY_URL', 'https://proxy.example.com/api')
    vi.stubEnv('VITE_FLIGHT_SOURCE', 'haneda-official')
    expect(createProvider().id).toBe('haneda-official')
    vi.stubEnv('VITE_FLIGHT_SOURCE', 'something-else')
    expect(createProvider().id).toBe('haneda-official')
  })

  it('reads the environment at call time and never mixes demo/live metadata', () => {
    vi.stubEnv('VITE_FLIGHT_PROXY_URL', '')
    vi.stubEnv('VITE_FLIGHT_SOURCE', '')
    const first = createProvider()
    vi.stubEnv('VITE_FLIGHT_PROXY_URL', 'https://proxy.example.com/flights')
    const second = createProvider()
    vi.stubEnv('VITE_FLIGHT_SOURCE', 'aviationstack')
    const third = createProvider()
    expect(first.isLive).toBe(false)
    expect(second.isLive).toBe(true)
    expect(second.id).toBe('haneda-official')
    expect(third.id).toBe('aviationstack')
    expect(first.id).not.toBe(second.id)
  })
})
