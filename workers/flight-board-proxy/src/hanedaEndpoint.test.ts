import worker, {
  HANEDA_API_URL,
  resetHanedaOfficialCaches,
} from './index.js'
import {
  HANEDA_CITY_LIST_URLS,
  HANEDA_COMPANY_LIST_URLS,
  HANEDA_TIMEOUT_MS,
} from './hanedaOfficial.js'

const T0 = new Date('2026-10-02T03:00:00.000Z') // 2026-10-02 12:00 JST
const SEARCH_DATE_KEY = '20261002'
const SOURCE_UPDATED_AT = '2026-10-02T14:49:37.000Z'
const DAY = 24 * 60 * 60 * 1000

class FakeHeaders {
  private map = new Map<string, string>()

  constructor(init?: unknown) {
    if (init && typeof init === 'object') {
      for (const [key, value] of Object.entries(init as Record<string, unknown>)) {
        this.map.set(key.toLowerCase(), String(value))
      }
    }
  }

  get(name: string): string | null {
    const value = this.map.get(String(name).toLowerCase())
    return value === undefined ? null : value
  }
}

class FakeResponse {
  status: number
  headers: FakeHeaders
  _body: string | null

  constructor(body: string | null = null, init: { status?: number; headers?: unknown } = {}) {
    this.status = init.status ?? 200
    this.headers = new FakeHeaders(init.headers)
    this._body = body
  }

  get ok(): boolean {
    return this.status >= 200 && this.status < 300
  }

  async json(): Promise<unknown> {
    if (this._body === null) throw new Error('No body')
    return JSON.parse(this._body)
  }

  async text(): Promise<string> {
    return this._body ?? ''
  }
}

const domesticCityList = {
  ja: {
    items: [
      {
        text: '北海道',
        children: [{ text: '札幌（新千歳）', value: 'SPK', airportCode: 'CTS' }],
      },
    ],
  },
  en: {
    items: [
      {
        text: 'Hokkaido',
        children: [{ text: 'Sapporo (New Chitose)', value: 'SPK', airportCode: 'CTS' }],
      },
    ],
  },
}

const internationalCityList = {
  ja: {
    items: [
      {
        text: 'アジア',
        children: [{ text: 'ソウル（仁川）', value: 'ICN', airportCode: 'ICN' }],
      },
    ],
  },
  en: {
    items: [
      {
        text: 'Asia',
        children: [{ text: 'Seoul (Incheon)', value: 'ICN', airportCode: 'ICN' }],
      },
    ],
  },
}

const domesticCompanyList = {
  ja: { items: [{ text: '日本航空', value: 'JAL', value02: 'JL' }] },
  en: { items: [{ text: 'Japan Airlines', value: 'JAL', value02: 'JL' }] },
}

const internationalCompanyList = {
  ja: { items: [{ text: 'カタール航空', value: 'QTR', value02: 'QR' }] },
  en: { items: [{ text: 'Qatar Airways', value: 'QTR', value02: 'QR' }] },
}

const STATIC_PAYLOADS: Record<string, unknown> = {
  [HANEDA_CITY_LIST_URLS.domestic]: domesticCityList,
  [HANEDA_CITY_LIST_URLS.international]: internationalCityList,
  [HANEDA_COMPANY_LIST_URLS.domestic]: domesticCompanyList,
  [HANEDA_COMPANY_LIST_URLS.international]: internationalCompanyList,
}

function responseJson(payload: unknown, status = 200): FakeResponse {
  return new FakeResponse(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function searchPayload(flightlists: unknown[], date = '2026/10/02 23:49:37') {
  return {
    count: flightlists.length,
    date: { date, display_date: '2026-10-02 23:49' },
    flightlists,
  }
}

function domesticFlight(direction: string, flightNumber = 'JL501') {
  return {
    flightType: 'domestic',
    direction,
    area_name: '札幌（新千歳）',
    via_area_name: '',
    airlines: [
      { airline: 'JAL', flightNumber },
      { airline: 'ANA', flightNumber: 'NH4701' },
    ],
    date: { key: SEARCH_DATE_KEY, display_date: '2026/10/02', change_date: '-' },
    on_time: direction === 'arrival' ? '09:00' : '08:00',
    change_time: '-',
    terminal: { terminal: 'T1' },
    status:
      direction === 'arrival'
        ? { category: 'arrived', text: 'Arrived', reason: '' }
        : { category: 'departed', text: 'Departed', reason: '' },
    options:
      direction === 'arrival'
        ? []
        : [
            { type: 'checkpoint', title: 'Security Check', items: [{ name: 'A' }] },
            { type: 'gate', title: 'Gate', items: [{ name: '54' }] },
          ],
  }
}

function internationalFlight(direction: string, flightNumber = 'QR812') {
  return {
    flightType: 'international',
    direction,
    area_name: 'ソウル（仁川）',
    via_area_name: '',
    airlines: [
      { airline: 'QTR', flightNumber },
      { airline: 'JAL', flightNumber: 'JL4824' },
    ],
    date: {
      key: SEARCH_DATE_KEY,
      display_date: '2026/10/02',
      change_date: direction === 'arrival' ? '20261001' : '-',
    },
    on_time: direction === 'arrival' ? '00:05' : '10:25',
    change_time: direction === 'arrival' ? '23:57' : '-',
    terminal: { terminal: 'T3' },
    status:
      direction === 'arrival'
        ? { category: 'arrived', text: 'Arrived', reason: '' }
        : { category: 'delayed', text: 'Delayed', reason: 'Other' },
    options: [
      { type: 'modelCode', title: 'Aircraft', items: [{ name: '77W' }] },
      ...(direction === 'arrival'
        ? []
        : [{ type: 'gateDep', title: 'Gate', items: [{ name: '112' }] }]),
    ],
  }
}

type SearchCall = {
  url: string
  flightType: number
  arrivalType: number
  body: Record<string, unknown>
  init: any
}

let fetchMock: ReturnType<typeof vi.fn>
let staticCalls: Array<{ url: string; init: any }>
let searchCalls: SearchCall[]
let staticHandler: (url: string, init: any) => FakeResponse | Promise<FakeResponse>
let searchHandler: (call: SearchCall) => FakeResponse | Promise<FakeResponse>
let warnSpy: any

function diagnosticLogs(): Array<Record<string, unknown>> {
  return warnSpy.mock.calls.map(([message]: [unknown]) => JSON.parse(String(message)))
}

function makeEnv(extra: Record<string, unknown> = {}) {
  return {
    ALLOWED_ORIGIN: 'https://app.example',
    ...extra,
  }
}

async function callWorker(
  path: string,
  init: { method?: string } = {},
  env: Record<string, unknown> = makeEnv(),
): Promise<{ status: number; headers: FakeHeaders; body: any }> {
  const method = init.method ?? 'GET'
  const response = (await worker.fetch(
    { method, url: `https://proxy.example${path}` } as never,
    env as never,
  )) as unknown as FakeResponse
  const body = response._body ? JSON.parse(response._body) : null
  return { status: response.status, headers: response.headers, body }
}

beforeEach(() => {
  resetHanedaOfficialCaches()
  vi.stubGlobal('Response', FakeResponse)
  staticCalls = []
  searchCalls = []
  staticHandler = (url) => {
    const payload = STATIC_PAYLOADS[url]
    if (!payload) return responseJson({ error: 'unexpected static url' }, 404)
    return responseJson(payload)
  }
  searchHandler = ({ flightType, body }) => {
    const direction = body.arrivalType === 2 ? 'arrival' : 'departure'
    const item =
      flightType === 1 ? domesticFlight(direction) : internationalFlight(direction)
    return responseJson(searchPayload([item]))
  }
  fetchMock = vi.fn(async (input: any, init?: any) => {
    const url = String(input)
    const method = (init && init.method) || 'GET'
    if (url === HANEDA_API_URL) {
      const parsed = JSON.parse(String(init.body))
      const call: SearchCall = {
        url,
        flightType: parsed.flightType,
        arrivalType: parsed.arrivalType,
        body: parsed,
        init,
      }
      searchCalls.push(call)
      return searchHandler(call)
    }
    if (Object.prototype.hasOwnProperty.call(STATIC_PAYLOADS, url)) {
      staticCalls.push({ url, init })
      return staticHandler(url, init)
    }
    throw new Error(`unexpected fetch: ${method} ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  resetHanedaOfficialCaches()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('haneda official endpoint routing and validation', () => {
  it('handles OPTIONS preflight with CORS and no upstream calls', async () => {
    const res = await callWorker('/haneda/flights?direction=departure', { method: 'OPTIONS' })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example')
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS')
    expect(res.headers.get('access-control-allow-headers')).toBe('Accept, Content-Type')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects non-GET methods with 405 without upstream calls', async () => {
    const res = await callWorker('/haneda/flights?direction=departure', { method: 'POST' })
    expect(res.status).toBe(405)
    expect(res.body).toEqual({ error: 'method not allowed' })
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects missing or invalid direction with 400 without touching upstream, keys or quota', async () => {
    for (const path of [
      '/haneda/flights',
      '/haneda/flights?direction=',
      '/haneda/flights?direction=sideways',
      '/haneda/flights?direction=departuree',
    ]) {
      const res = await callWorker(path, {}, {})
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ error: 'invalid direction' })
      expect(res.headers.get('access-control-allow-origin')).toBe('*')
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    expect(fetchMock).not.toHaveBeenCalled()
    expect(warnSpy).not.toHaveBeenCalled()
  })
})

describe('haneda official endpoint success contract', () => {
  it('serves departure records from two official POSTs without quota/key and with consistent CORS/no-store', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)

    // Deliberately no QUOTA / AVIATIONSTACK_API_KEY in env: this endpoint must
    // work independently of Aviationstack and the Durable Object quota.
    const res = await callWorker('/api/haneda/flights?direction=DEPARTURE', {}, {})
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')

    expect(staticCalls).toHaveLength(4)
    expect(staticCalls.map((call) => call.url).sort()).toEqual(
      [
        HANEDA_CITY_LIST_URLS.domestic,
        HANEDA_CITY_LIST_URLS.international,
        HANEDA_COMPANY_LIST_URLS.domestic,
        HANEDA_COMPANY_LIST_URLS.international,
      ].sort(),
    )
    for (const call of staticCalls) {
      expect(call.init.method).toBe('GET')
      expect(call.init.headers.Accept).toBe('application/json')
    }

    expect(searchCalls).toHaveLength(2)
    expect(searchCalls.map((call) => call.flightType).sort()).toEqual([1, 2])
    for (const call of searchCalls) {
      expect(call.url).toBe(HANEDA_API_URL)
      expect(call.init.method).toBe('POST')
      expect(call.init.headers).toEqual({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      })
      expect(call.init.signal).toBeInstanceOf(AbortSignal)
      expect(call.body).toEqual({
        flightType: call.flightType,
        arrivalType: 1,
        searchDt: SEARCH_DATE_KEY,
        airportCodes: [],
        airlineCodes: [],
        flightNumber: '',
        status: [],
      })
    }
    expect(fetchMock).toHaveBeenCalledTimes(6)

    expect(res.body.cached).toBeUndefined()
    expect(res.body.quota).toBeUndefined()
    expect(res.body.sourceUpdatedAt).toBe(SOURCE_UPDATED_AT)
    expect(res.body.data).toHaveLength(2)
    expect(res.body.data[0]).toMatchObject({
      flightId: 'departure|20261002|JL501|08:00|HND|CTS',
      flightDate: '2026-10-02',
      direction: 'departure',
      flightNumber: 'JL501',
      airlineName: 'Japan Airlines',
      airlineCode: 'JL',
      codeshareText: 'NH4701',
      origin: 'HND',
      destination: 'CTS',
      destinationNameJa: '札幌（新千歳）',
      destinationNameEn: 'Sapporo (New Chitose)',
      domesticOrInternational: 'domestic',
      scheduledTime: '2026-10-01T23:00:00.000Z',
      estimatedTime: null,
      terminal: 'T1',
      gate: '54',
      status: 'Departed',
      source: 'haneda-official',
      sourceUpdatedAt: SOURCE_UPDATED_AT,
      fetchedAt: T0.toISOString(),
    })
    expect(res.body.data[1]).toMatchObject({
      flightId: 'departure|20261002|QR812|10:25|HND|ICN',
      direction: 'departure',
      flightNumber: 'QR812',
      airlineName: 'Qatar Airways',
      airlineCode: 'QR',
      codeshareText: 'JL4824',
      origin: 'HND',
      destination: 'ICN',
      destinationNameJa: 'ソウル（仁川）',
      destinationNameEn: 'Seoul (Incheon)',
      domesticOrInternational: 'international',
      scheduledTime: '2026-10-02T01:25:00.000Z',
      gate: '112',
      status: 'Delayed',
      remarks: 'Other',
    })

    // Safe success diagnostic only: no URLs, request bodies, keys or flight data.
    const logs = diagnosticLogs()
    expect(logs).toHaveLength(1)
    expect(Object.keys(logs[0]).sort()).toEqual(
      ['direction', 'durationMs', 'errorClass', 'event', 'jsonOk', 'status'].sort(),
    )
    expect(logs[0]).toMatchObject({
      event: 'haneda_official_upstream',
      direction: 'departure',
      status: 200,
      jsonOk: true,
      errorClass: null,
    })
    const rawLog = warnSpy.mock.calls.map(([value]: [unknown]) => String(value)).join('\n')
    expect(rawLog).not.toContain('https://')
    expect(rawLog).not.toContain('JL501')
    expect(rawLog).not.toContain('flightType')
    expect(rawLog).not.toContain('NH4701')
  })

  it('serves arrival records with arrivalType=2 and arrival normalization', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)

    const res = await callWorker('/haneda/flights?direction=arrival')
    expect(res.status).toBe(200)
    expect(searchCalls).toHaveLength(2)
    for (const call of searchCalls) {
      expect(call.arrivalType).toBe(2)
      expect(call.body).toMatchObject({
        flightType: call.flightType,
        arrivalType: 2,
        searchDt: SEARCH_DATE_KEY,
      })
    }
    expect(res.body.data).toHaveLength(2)
    expect(res.body.data[0]).toMatchObject({
      flightId: 'arrival|20261002|JL501|09:00|CTS|HND',
      direction: 'arrival',
      origin: 'CTS',
      destination: 'HND',
      originNameJa: '札幌（新千歳）',
      originNameEn: 'Sapporo (New Chitose)',
      destinationNameJa: null,
      destinationNameEn: null,
      scheduledTime: '2026-10-02T00:00:00.000Z',
      actualTime: null,
      gate: null,
      status: 'Arrived',
    })
    expect(res.body.data[1]).toMatchObject({
      flightId: 'arrival|20261002|QR812|00:05|ICN|HND',
      direction: 'arrival',
      origin: 'ICN',
      destination: 'HND',
      originNameJa: 'ソウル（仁川）',
      scheduledTime: '2026-10-01T15:05:00.000Z',
      estimatedTime: '2026-10-01T14:57:00.000Z',
      gate: null,
      status: 'Arrived',
      codeshareText: 'JL4824',
    })
  })

  it('accepts empty flightlists as a valid 200 response and keeps sourceUpdatedAt null when dates are invalid', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    searchHandler = () => responseJson(searchPayload([], 'not-a-date'))

    const res = await callWorker('/haneda/flights?direction=departure')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ data: [], sourceUpdatedAt: null })
    expect(res.body.cached).toBeUndefined()
    expect(searchCalls).toHaveLength(2)
  })

  it('rewrites official airlineLogoUrl values to Worker /haneda/logo proxy URLs', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    searchHandler = ({ flightType, body }) => {
      const item = flightType === 1 ? domesticFlight('departure') : internationalFlight('departure')
      ;(item.airlines[0] as Record<string, unknown>).icon_url =
        flightType === 1
          ? '/site_resource/flight/img/logo/domestic/jal.png'
          : 'https://www.tokyo-haneda.com/site_resource/flight/img/logo/QTR.png?v=9#frag'
      void body
      return responseJson(searchPayload([item]))
    }

    const res = await callWorker('/haneda/flights?direction=departure')
    expect(res.status).toBe(200)
    expect(res.body.data[0].airlineLogoUrl).toBe(
      'https://proxy.example/haneda/logo/domestic/jal.png',
    )
    expect(res.body.data[1].airlineLogoUrl).toBe(
      'https://proxy.example/haneda/logo/QTR.png',
    )
    // Rewriting is pure URL mapping: no logo image fetches were made.
    expect(fetchMock).toHaveBeenCalledTimes(6)

    // Cached flight data still rewrites identically on a cache hit.
    const hit = await callWorker('/haneda/flights?direction=departure')
    expect(hit.body.data[0].airlineLogoUrl).toBe(
      'https://proxy.example/haneda/logo/domestic/jal.png',
    )
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it('deduplicates normalized records by flightId keeping the first', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const first = domesticFlight('departure', 'JL501')
    const duplicate = domesticFlight('departure', 'JL501')
    duplicate.status = { category: 'delayed', text: 'Delayed', reason: '' }
    const other = domesticFlight('departure', 'JL503')
    searchHandler = ({ flightType }) =>
      responseJson(
        searchPayload(
          flightType === 1 ? [first, duplicate, other] : [domesticFlight('departure', 'JL501')],
        ),
      )

    const res = await callWorker('/haneda/flights?direction=departure')
    expect(res.status).toBe(200)
    expect(res.body.data).toHaveLength(2)
    expect(res.body.data.map((record: any) => record.flightNumber)).toEqual(['JL501', 'JL503'])
    expect(res.body.data[0].status).toBe('Departed')
  })
})

describe('haneda official endpoint caches', () => {
  it('caches flight results per direction for 60s (cache hit makes no upstream call) and logs only misses', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    let departureRevision = 1
    searchHandler = ({ flightType, body }) => {
      const direction = body.arrivalType === 2 ? 'arrival' : 'departure'
      if (flightType === 1 && direction === 'departure') {
        return responseJson(
          searchPayload([domesticFlight('departure', `JL70${departureRevision}`)]),
        )
      }
      const item = flightType === 1 ? domesticFlight(direction) : internationalFlight(direction)
      return responseJson(searchPayload([item]))
    }

    const first = await callWorker('/haneda/flights?direction=departure')
    expect(first.status).toBe(200)
    expect(first.body.cached).toBeUndefined()
    expect(first.body.data[0].flightNumber).toBe('JL701')
    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(diagnosticLogs()).toHaveLength(1)

    // Same direction 30s later: served from cache, no upstream or log entry.
    vi.setSystemTime(new Date(T0.getTime() + 30_000))
    departureRevision = 2
    const hit = await callWorker('/haneda/flights?direction=departure')
    expect(hit.status).toBe(200)
    expect(hit.body).toEqual({
      data: first.body.data,
      sourceUpdatedAt: first.body.sourceUpdatedAt,
      cached: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(diagnosticLogs()).toHaveLength(1)

    // Other direction has its own 60s cache and reuses the static lists.
    const arrival = await callWorker('/haneda/flights?direction=arrival')
    expect(arrival.status).toBe(200)
    expect(arrival.body.cached).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(8)
    expect(staticCalls).toHaveLength(4)
    expect(searchCalls).toHaveLength(4)

    // At exactly 60s the departure cache entry is expired; static lists remain cached.
    vi.setSystemTime(new Date(T0.getTime() + 60_000))
    const expired = await callWorker('/haneda/flights?direction=departure')
    expect(expired.status).toBe(200)
    expect(expired.body.cached).toBeUndefined()
    expect(expired.body.data[0].flightNumber).toBe('JL702')
    expect(fetchMock).toHaveBeenCalledTimes(10)
    expect(staticCalls).toHaveLength(4)
  })

  it('caches static city/company lists for 24h and refetches them after expiry', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)

    const first = await callWorker('/haneda/flights?direction=departure')
    expect(first.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(staticCalls).toHaveLength(4)
    expect(searchCalls).toHaveLength(2)

    // 24h - 1ms: a fresh direction uses the still-cached static lists while
    // departure's own flight cache entry (from T0) has long expired.
    vi.setSystemTime(new Date(T0.getTime() + DAY - 1))
    const stillStatic = await callWorker('/haneda/flights?direction=arrival')
    expect(stillStatic.status).toBe(200)
    expect(stillStatic.body.cached).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(8)
    expect(staticCalls).toHaveLength(4)
    expect(searchCalls).toHaveLength(4)

    // Exactly 24h: static lists expire too and are refetched together with search.
    vi.setSystemTime(new Date(T0.getTime() + DAY))
    const refetched = await callWorker('/haneda/flights?direction=departure')
    expect(refetched.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(14)
    expect(staticCalls).toHaveLength(8)
    expect(searchCalls).toHaveLength(6)
  })

  it('does not cache failures; the next request retries upstream (while static lists stay cached)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    let failSearch = true
    searchHandler = (call) => {
      if (failSearch) {
        return new FakeResponse(JSON.stringify({ message: 'RAW_FAILURE' }), { status: 500 })
      }
      const direction = call.body.arrivalType === 2 ? 'arrival' : 'departure'
      const item =
        call.flightType === 1 ? domesticFlight(direction) : internationalFlight(direction)
      return responseJson(searchPayload([item]))
    }

    const failed = await callWorker('/haneda/flights?direction=departure')
    expect(failed.status).toBe(502)
    expect(fetchMock).toHaveBeenCalledTimes(6)
    expect(staticCalls).toHaveLength(4)
    expect(searchCalls).toHaveLength(2)

    failSearch = false
    const ok = await callWorker('/haneda/flights?direction=departure')
    expect(ok.status).toBe(200)
    expect(ok.body.cached).toBeUndefined()
    expect(ok.body.data).toHaveLength(2)
    expect(fetchMock).toHaveBeenCalledTimes(8)
    expect(staticCalls).toHaveLength(4)
    expect(searchCalls).toHaveLength(4)
  })
})

describe('haneda official endpoint failures', () => {
  const expectedErrorBody = {
    error: 'UPSTREAM_SERVER_ERROR',
    message: '羽田空港公式サイトのデータを取得できませんでした。暫くしてから再度お試しください。',
  }

  function expectSafeFailureLog(
    log: Record<string, unknown>,
    expected: { direction: string; status: number | null; jsonOk: boolean; errorClass: string },
  ) {
    expect(Object.keys(log).sort()).toEqual(
      ['direction', 'durationMs', 'errorClass', 'event', 'jsonOk', 'status'].sort(),
    )
    expect(log).toMatchObject({
      event: 'haneda_official_upstream',
      direction: expected.direction,
      status: expected.status,
      jsonOk: expected.jsonOk,
      errorClass: expected.errorClass,
    })
    expect(typeof log.durationMs).toBe('number')
  }

  it('returns 502 with safe JSON on HTTP error, makes exactly 2 POSTs with no retry, and logs only safe fields', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    searchHandler = ({ flightType }) => {
      if (flightType === 1) {
        return new FakeResponse(
          JSON.stringify({ error: 'RAW_BODY_SECRET_MARKER', access_key: 'should-not-leak' }),
          { status: 500, headers: { 'content-type': 'application/json' } },
        )
      }
      return responseJson(searchPayload([internationalFlight('departure')]))
    }

    const res = await callWorker('/haneda/flights?direction=departure')
    expect(res.status).toBe(502)
    expect(res.body).toEqual(expectedErrorBody)
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(JSON.stringify(res.body)).not.toContain('RAW_BODY_SECRET_MARKER')
    expect(searchCalls).toHaveLength(2)
    expect(searchCalls.map((call) => call.flightType).sort()).toEqual([1, 2])
    expect(staticCalls).toHaveLength(4)

    const logs = diagnosticLogs()
    expect(logs).toHaveLength(1)
    expectSafeFailureLog(logs[0], {
      direction: 'departure',
      status: 500,
      jsonOk: false,
      errorClass: 'HTTP_ERROR',
    })
    const rawLog = warnSpy.mock.calls.map(([value]: [unknown]) => String(value)).join('\n')
    expect(rawLog).not.toContain('RAW_BODY_SECRET_MARKER')
    expect(rawLog).not.toContain('should-not-leak')
    expect(rawLog).not.toContain('https://')
    expect(rawLog).not.toContain('flightType')
    expect(rawLog).not.toContain('searchDt')
    expect(rawLog).not.toContain('headers')

    // The failure was not cached: another request makes a fresh pair of POSTs.
    const retry = await callWorker('/haneda/flights?direction=departure')
    expect(retry.status).toBe(502)
    expect(retry.body).toEqual(expectedErrorBody)
    expect(searchCalls).toHaveLength(4)
    expect(staticCalls).toHaveLength(4)
    expect(diagnosticLogs()).toHaveLength(2)
  })

  it('returns 502 on invalid JSON from either search response without retry', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    searchHandler = ({ flightType }) => {
      if (flightType === 2) {
        return new FakeResponse('not json RAW_BODY_SECRET_MARKER', { status: 200 })
      }
      return responseJson(searchPayload([domesticFlight('departure')]))
    }

    const res = await callWorker('/haneda/flights?direction=departure')
    expect(res.status).toBe(502)
    expect(res.body).toEqual(expectedErrorBody)
    expect(JSON.stringify(res.body)).not.toContain('RAW_BODY_SECRET_MARKER')
    expect(searchCalls).toHaveLength(2)
    const logs = diagnosticLogs()
    expect(logs).toHaveLength(1)
    expectSafeFailureLog(logs[0], {
      direction: 'departure',
      status: 200,
      jsonOk: false,
      errorClass: 'INVALID_RESPONSE',
    })
  })

  it('returns 502 when an official search payload lacks flightlists', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    searchHandler = () => responseJson({ data: [] }, 200)

    const res = await callWorker('/haneda/flights?direction=arrival')
    expect(res.status).toBe(502)
    expect(res.body).toEqual(expectedErrorBody)
    expect(searchCalls).toHaveLength(2)
    const logs = diagnosticLogs()
    expect(logs).toHaveLength(1)
    expectSafeFailureLog(logs[0], {
      direction: 'arrival',
      status: 200,
      jsonOk: true,
      errorClass: 'INVALID_RESPONSE',
    })
  })

  it('returns 502 on static lookup failure without calling search and does not cache the static failure', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    let failStatic = true
    staticHandler = (url) => {
      if (failStatic && url === HANEDA_CITY_LIST_URLS.international) {
        return new FakeResponse('RAW_STATIC_MARKER', { status: 503 })
      }
      return responseJson(STATIC_PAYLOADS[url])
    }

    const res = await callWorker('/haneda/flights?direction=departure')
    expect(res.status).toBe(502)
    expect(res.body).toEqual(expectedErrorBody)
    expect(staticCalls).toHaveLength(4)
    expect(searchCalls).toHaveLength(0)
    const logs = diagnosticLogs()
    expect(logs).toHaveLength(1)
    expectSafeFailureLog(logs[0], {
      direction: 'departure',
      status: 503,
      jsonOk: false,
      errorClass: 'HTTP_ERROR',
    })
    expect(warnSpy.mock.calls.map(([value]: [unknown]) => String(value)).join('\n')).not.toContain(
      'RAW_STATIC_MARKER',
    )

    failStatic = false
    const ok = await callWorker('/haneda/flights?direction=departure')
    expect(ok.status).toBe(200)
    expect(ok.body.data).toHaveLength(2)
    expect(staticCalls).toHaveLength(8)
    expect(searchCalls).toHaveLength(2)
  })

  it('returns 502 on network error from search without retry', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    searchHandler = () => {
      throw new Error('RAW_NETWORK_ERROR_MARKER')
    }

    const res = await callWorker('/haneda/flights?direction=departure')
    expect(res.status).toBe(502)
    expect(res.body).toEqual(expectedErrorBody)
    expect(searchCalls).toHaveLength(2)
    expect(JSON.stringify(res.body)).not.toContain('RAW_NETWORK_ERROR_MARKER')
    const logs = diagnosticLogs()
    expect(logs).toHaveLength(1)
    expectSafeFailureLog(logs[0], {
      direction: 'departure',
      status: null,
      jsonOk: false,
      errorClass: 'NETWORK_ERROR',
    })
    expect(warnSpy.mock.calls.map(([value]: [unknown]) => String(value)).join('\n')).not.toContain(
      'RAW_NETWORK_ERROR_MARKER',
    )
  })

  it('aborts hung official search requests after 10s, returns 502 without retry and clears timers', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(T0)
    let abortedCount = 0
    searchHandler = ({ init }) => {
      return new Promise<FakeResponse>((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          abortedCount += 1
          reject(new Error('aborted RAW_ABORT_MARKER'))
        })
      })
    }

    const promise = callWorker('/haneda/flights?direction=departure')
    for (let i = 0; i < 200 && searchCalls.length < 2; i += 1) {
      await Promise.resolve()
    }
    expect(searchCalls).toHaveLength(2)
    expect(abortedCount).toBe(0)

    await vi.advanceTimersByTimeAsync(HANEDA_TIMEOUT_MS)
    const res = await promise
    expect(HANEDA_TIMEOUT_MS).toBe(10_000)
    expect(abortedCount).toBe(2)
    expect(res.status).toBe(502)
    expect(res.body).toEqual(expectedErrorBody)
    expect(JSON.stringify(res.body)).not.toContain('RAW_ABORT_MARKER')
    expect(searchCalls).toHaveLength(2)
    expect(staticCalls).toHaveLength(4)
    expect(vi.getTimerCount()).toBe(0)

    const logs = diagnosticLogs()
    expect(logs).toHaveLength(1)
    expectSafeFailureLog(logs[0], {
      direction: 'departure',
      status: null,
      jsonOk: false,
      errorClass: 'TIMEOUT',
    })
    expect(logs[0].durationMs).toBe(HANEDA_TIMEOUT_MS)
    const rawLog = warnSpy.mock.calls.map(([value]: [unknown]) => String(value)).join('\n')
    expect(rawLog).not.toContain('RAW_ABORT_MARKER')
    expect(rawLog).not.toContain('https://')
  })

  it('keeps the existing Aviationstack /flights route separate from /haneda/flights', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const res = await callWorker('/flights?direction=departure&iata=HND', {}, {})
    // No AVIATIONSTACK_API_KEY configured: the untouched legacy handler still
    // returns its own MISSING_API_KEY 500 and never calls fetch.
    expect(res.status).toBe(500)
    expect(res.body).toEqual({
      error: 'MISSING_API_KEY',
      message: 'APIキーが設定されていません。',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('keeps /quota independent from the official endpoint', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const { QuotaCounter } = await import('./index.js')
    const data = new Map<string, unknown>()
    const counter = new QuotaCounter(
      {
        storage: {
          async get(key: string) {
            return data.get(key)
          },
          async put(key: string, value: unknown) {
            data.set(key, value)
          },
          async transaction<T>(cb: (txn: any) => Promise<T>): Promise<T> {
            return cb({
              async get(key: string) {
                return data.get(key)
              },
              async put(key: string, value: unknown) {
                data.set(key, value)
              },
            })
          },
        },
      },
      {},
    )
    const env = {
      QUOTA: {
        idFromName: (name: string) => name,
        get: () => ({
          async fetch(input: any, init: any) {
            const url = new URL(typeof input === 'string' ? input : input.url)
            const body = init?.body
            return counter.fetch({
              url: url.toString(),
              method: init?.method ?? 'GET',
              async text() {
                return typeof body === 'string' ? body : ''
              },
              async json() {
                return typeof body === 'string' ? JSON.parse(body) : {}
              },
            } as never)
          },
        }),
      },
    }

    const haneda = await callWorker('/haneda/flights?direction=departure', {}, {})
    expect(haneda.status).toBe(200)
    const quotaRes = await callWorker('/quota', {}, env)
    expect(quotaRes.status).toBe(200)
    expect(quotaRes.body).toMatchObject({ used: 0, remaining: 80 })
  })
})
