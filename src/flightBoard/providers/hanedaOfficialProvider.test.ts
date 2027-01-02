import { describe, expect, it, vi } from 'vitest'
import {
  HANEDA_OFFICIAL_ERROR_MESSAGES,
  HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
  HANEDA_OFFICIAL_PROVIDER_ID,
  HANEDA_OFFICIAL_PROVIDER_NAME,
  HanedaOfficialProviderError,
  adoptHanedaOfficialRecord,
  buildHanedaFlightsUrl,
  createHanedaOfficialProvider,
  sanitizeAirlineLogoUrl,
} from './hanedaOfficialProvider'

const PROXY = 'https://proxy.example.com/api'
const FETCHED_AT = '2027-01-15T09:00:00.000Z'

function makeResponse(
  body: unknown,
  { status = 200, statusText = 'OK' } = {},
): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response
}

function makeOfficialItem(overrides: Record<string, unknown> = {}) {
  return {
    flightId: 'departure|20270115|NH001|1000|HND|ITM',
    flightDate: '2027-01-15',
    direction: 'departure',
    flightNumber: 'NH001',
    airlineName: 'All Nippon Airways',
    airlineCode: 'NH',
    codeshareText: 'ANA NH900',
    origin: 'HND',
    destination: 'ITM',
    destinationNameJa: '大阪（伊丹）',
    destinationNameEn: 'Osaka (Itami)',
    domesticOrInternational: 'domestic',
    scheduledTime: '2027-01-15T01:00:00.000Z',
    estimatedTime: '2027-01-15T01:15:00.000Z',
    actualTime: null,
    terminal: '2',
    gate: 'A12',
    status: 'Delayed',
    remarks: '機材点検 / 出発遅延',
    aircraftType: null,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'haneda-official',
    sourceUpdatedAt: '2027-01-15T00:30:00.000Z',
    fetchedAt: '2027-01-15T00:00:00.000Z',
    ...overrides,
  }
}

describe('buildHanedaFlightsUrl', () => {
  it('appends /haneda/flights when the base does not end with /flights', () => {
    expect(buildHanedaFlightsUrl('https://proxy.example.com/api', 'departure')).toBe(
      'https://proxy.example.com/api/haneda/flights?direction=departure',
    )
    expect(buildHanedaFlightsUrl('https://proxy.example.com/', 'arrival')).toBe(
      'https://proxy.example.com/haneda/flights?direction=arrival',
    )
  })

  it('replaces a trailing /flights suffix with /haneda/flights', () => {
    expect(
      buildHanedaFlightsUrl('https://proxy.example.com/api/flights', 'departure'),
    ).toBe(
      'https://proxy.example.com/api/haneda/flights?direction=departure',
    )
    expect(
      buildHanedaFlightsUrl('https://proxy.example.com/api/flights/', 'arrival'),
    ).toBe('https://proxy.example.com/api/haneda/flights?direction=arrival')
    expect(
      buildHanedaFlightsUrl('https://proxy.example.com/api/FLIGHTS', 'arrival'),
    ).toBe('https://proxy.example.com/api/haneda/flights?direction=arrival')
  })

  it('preserves existing query parameters before the direction query', () => {
    expect(
      buildHanedaFlightsUrl(
        'https://proxy.example.com/api/flights?token=abc',
        'departure',
      ),
    ).toBe(
      'https://proxy.example.com/api/haneda/flights?token=abc&direction=departure',
    )
  })

  it('rejects an empty base URL', () => {
    expect(() => buildHanedaFlightsUrl('   ', 'departure')).toThrow(
      'Flight proxy URL is not configured',
    )
  })
})

describe('adoptHanedaOfficialRecord', () => {
  it('preserves normalized official fields, label names, and client fetch time', () => {
    const record = adoptHanedaOfficialRecord(
      makeOfficialItem(),
      'departure',
      '2027-01-15T09:10:00.000Z',
    )
    expect(record).toMatchObject({
      flightId: 'departure|20270115|NH001|1000|HND|ITM',
      flightDate: '2027-01-15',
      direction: 'departure',
      flightNumber: 'NH001',
      airlineName: 'All Nippon Airways',
      airlineCode: 'NH',
      codeshareText: 'ANA NH900',
      origin: 'HND',
      destination: 'ITM',
      originNameJa: null,
      originNameEn: null,
      destinationNameJa: '大阪（伊丹）',
      destinationNameEn: 'Osaka (Itami)',
      domesticOrInternational: 'domestic',
      scheduledTime: '2027-01-15T01:00:00.000Z',
      estimatedTime: '2027-01-15T01:15:00.000Z',
      actualTime: null,
      terminal: '2',
      gate: 'A12',
      status: 'Delayed',
      remarks: '機材点検 / 出発遅延',
      source: 'haneda-official',
      sourceUpdatedAt: '2027-01-15T00:30:00.000Z',
      fetchedAt: '2027-01-15T09:10:00.000Z',
      gateChangedFrom: null,
    })
  })

  it('rejects items without a flightId or with a mismatched direction', () => {
    expect(
      adoptHanedaOfficialRecord({ direction: 'departure' }, 'departure', FETCHED_AT),
    ).toBeNull()
    expect(
      adoptHanedaOfficialRecord(
        makeOfficialItem({ direction: 'arrival' }),
        'departure',
        FETCHED_AT,
      ),
    ).toBeNull()
    expect(adoptHanedaOfficialRecord('nope', 'departure', FETCHED_AT)).toBeNull()
  })

  it('forces the official source even when the item claims another source', () => {
    const record = adoptHanedaOfficialRecord(
      makeOfficialItem({ source: 'aviationstack' }),
      'departure',
      FETCHED_AT,
    )
    expect(record?.source).toBe('haneda-official')
  })

  it('preserves a valid https airlineLogoUrl with credentials/query/hash stripped', () => {
    const record = adoptHanedaOfficialRecord(
      makeOfficialItem({
        airlineLogoUrl:
          'https://user:pass@www.tokyo-haneda.com/site_resource/flight/img/logo/jal.png?v=3#frag',
      }),
      'departure',
      FETCHED_AT,
    )
    expect(record?.airlineLogoUrl).toBe(
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/jal.png',
    )
    expect(
      sanitizeAirlineLogoUrl('https://example.com/logo.png?x=1'),
    ).toBe('https://example.com/logo.png')
  })

  it('preserves a Worker proxy logo URL (workers.dev /haneda/logo/<FILE>.png)', () => {
    const proxyUrl =
      'https://flight-board-proxy.example.workers.dev/haneda/logo/JAL.png'
    const record = adoptHanedaOfficialRecord(
      makeOfficialItem({ airlineLogoUrl: proxyUrl }),
      'departure',
      FETCHED_AT,
    )
    expect(record?.airlineLogoUrl).toBe(proxyUrl)
    expect(sanitizeAirlineLogoUrl(proxyUrl)).toBe(proxyUrl)
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    ['empty string', ''],
    ['non-string', 123],
    ['relative path', '/site_resource/flight/img/logo/jal.png'],
    ['http URL', 'http://www.tokyo-haneda.com/site_resource/flight/img/logo/jal.png'],
    ['unparseable', 'not a url'],
    ['javascript scheme', 'javascript:alert(1)'],
  ])('sanitizes %s airlineLogoUrl to null', (_label, value) => {
    expect(sanitizeAirlineLogoUrl(value)).toBeNull()
    const record = adoptHanedaOfficialRecord(
      makeOfficialItem({ airlineLogoUrl: value }),
      'departure',
      FETCHED_AT,
    )
    expect(record?.airlineLogoUrl).toBeNull()
  })

  it('maps unknown statuses to Unknown and classifies missing route types', () => {
    const record = adoptHanedaOfficialRecord(
      makeOfficialItem({
        status: 'Weird',
        domesticOrInternational: undefined,
        destination: 'JFK',
      }),
      'departure',
      FETCHED_AT,
    )
    expect(record?.status).toBe('Unknown')
    expect(record?.domesticOrInternational).toBe('international')
  })
})

describe('createHanedaOfficialProvider', () => {
  it('exposes official live unmetered metadata and no quota endpoint', () => {
    const provider = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: vi.fn<typeof fetch>(),
    })
    expect(provider.id).toBe(HANEDA_OFFICIAL_PROVIDER_ID)
    expect(provider.id).toBe('haneda-official')
    expect(provider.name).toBe(HANEDA_OFFICIAL_PROVIDER_NAME)
    expect(provider.isLive).toBe(true)
    expect(provider.unmetered).toBe(true)
    expect(provider.getQuota).toBeUndefined()
    expect(provider.lastQuota).toBeUndefined()
  })

  it('rejects an empty proxy URL', () => {
    expect(() => createHanedaOfficialProvider({ proxyUrl: '  ' })).toThrow(
      'VITE_FLIGHT_PROXY_URL is not configured',
    )
  })

  it('fetches the official direction endpoint once and normalizes/dedupes data', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({
        data: [
          makeOfficialItem(),
          makeOfficialItem({ gate: 'B99' }),
          makeOfficialItem({
            flightId: 'departure|20270115|NH002|1100|HND|CTS',
            flightNumber: 'NH002',
            destination: 'CTS',
            destinationNameJa: '札幌（新千歳）',
            destinationNameEn: 'Sapporo (New Chitose)',
            status: 'Boarding',
            remarks: null,
            gate: null,
            estimatedTime: null,
          }),
          makeOfficialItem({
            flightId: 'arrival|20270115|NH003|1200|ITM|HND',
            direction: 'arrival',
          }),
          { flightId: '' },
          null,
        ],
      }),
    )
    const provider = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
      now: () => FETCHED_AT,
    })

    const records = await provider.fetchFlights('departure')

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(
      'https://proxy.example.com/api/haneda/flights?direction=departure',
    )
    expect(init).toMatchObject({
      method: 'GET',
      headers: { Accept: 'application/json' },
    })

    expect(records).toHaveLength(2)
    // Duplicate flightId keeps the first occurrence.
    expect(records[0].gate).toBe('A12')
    expect(records[0].destinationNameJa).toBe('大阪（伊丹）')
    expect(records[0].destinationNameEn).toBe('Osaka (Itami)')
    expect(records[0].fetchedAt).toBe(FETCHED_AT)
    expect(records[0].source).toBe('haneda-official')
    expect(records[1]).toMatchObject({
      flightId: 'departure|20270115|NH002|1100|HND|CTS',
      flightNumber: 'NH002',
      destination: 'CTS',
      destinationNameJa: '札幌（新千歳）',
      destinationNameEn: 'Sapporo (New Chitose)',
      status: 'Boarding',
      remarks: null,
      gate: null,
      estimatedTime: null,
    })
  })

  it('accepts an empty data list', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(makeResponse({ data: [] }))
    const provider = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
    })
    await expect(provider.fetchFlights('arrival')).resolves.toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('maps a 502 UPSTREAM_SERVER_ERROR to the friendly Japanese message without retrying', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse(
        {
          error: 'UPSTREAM_SERVER_ERROR',
          message: 'secret upstream body https://www.tokyo-haneda.com',
        },
        { status: 502, statusText: 'Bad Gateway' },
      ),
    )
    const provider = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
    })
    const error = await provider.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(HanedaOfficialProviderError)
    const err = error as HanedaOfficialProviderError
    expect(err.message).toBe(
      HANEDA_OFFICIAL_ERROR_MESSAGES.UPSTREAM_SERVER_ERROR,
    )
    expect(err.message).toBe(
      '羽田空港公式サイトのデータを取得できませんでした。暫くしてから再度お試しください。',
    )
    expect(err.code).toBe('UPSTREAM_SERVER_ERROR')
    expect(err.status).toBe(502)
    expect(err.message).not.toContain('tokyo-haneda.com')
    expect(err.message).not.toContain(PROXY)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('falls back to the friendly message for unknown error codes or non-JSON bodies', async () => {
    const unknownCode = vi.fn<typeof fetch>().mockResolvedValue(
      makeResponse({ error: 'SOMETHING_ELSE', message: 'raw' }, { status: 500 }),
    )
    const p1 = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: unknownCode,
    })
    await expect(p1.fetchFlights('departure')).rejects.toThrow(
      HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
    )

    const nonJson = vi.fn<typeof fetch>().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Error',
      json: vi.fn().mockRejectedValue(new Error('bad json')),
    } as unknown as Response)
    const p2 = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: nonJson,
    })
    const error = await p2.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect((error as Error).message).toBe(HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE)
    expect((error as HanedaOfficialProviderError).status).toBe(500)
  })

  it('maps network failures and invalid JSON/shapes to friendly errors', async () => {
    const network = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('fetch failed https://proxy.example.com'))
    const p1 = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: network,
    })
    const networkError = await p1.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect((networkError as Error).message).toBe(
      HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
    )
    expect((networkError as Error).message).not.toContain('https://')

    const invalidJson = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: vi.fn().mockRejectedValue(new SyntaxError('bad')),
    } as unknown as Response)
    const p2 = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: invalidJson,
    })
    await expect(p2.fetchFlights('departure')).rejects.toThrow(
      HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
    )

    const wrongShape = vi
      .fn<typeof fetch>()
      .mockResolvedValue(makeResponse({ flights: [] }))
    const p3 = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: wrongShape,
    })
    const shapeError = await p3.fetchFlights('departure').then(
      () => null,
      (reason: unknown) => reason,
    )
    expect((shapeError as HanedaOfficialProviderError).code).toBe(
      'INVALID_RESPONSE',
    )
    expect((shapeError as Error).message).toBe(
      HANEDA_OFFICIAL_FALLBACK_ERROR_MESSAGE,
    )
  })

  it('does not fetch when the signal is already aborted and propagates abort errors', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new DOMException('Aborted', 'AbortError'))
    const provider = createHanedaOfficialProvider({
      proxyUrl: PROXY,
      fetchImpl: fetchMock,
    })
    const controller = new AbortController()
    controller.abort()
    await expect(
      provider.fetchFlights('departure', controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).not.toHaveBeenCalled()

    await expect(
      provider.fetchFlights('departure', new AbortController().signal),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
