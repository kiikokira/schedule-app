import worker, {
  AVIATIONSTACK_ERROR_MESSAGES,
  QuotaCounter,
  SHORT_CACHE_TTL_MS,
  UPSTREAM_TIMEOUT_MS,
  classifyAviationstackError,
} from './index.js'
import { jstPeriodKey } from './quotaCore.js'

const DAY = 24 * 60 * 60 * 1000
const T0 = new Date('2027-01-15T12:00:00.000Z') // 2027-01-15 21:00 JST
const JAN_RESET = '2027-01-31T15:00:00.000Z' // 2027-02-01 00:00 JST
const FEB_RESET = '2027-02-28T15:00:00.000Z' // 2027-03-01 00:00 JST

class FakeHeaders {
  private map = new Map<string, string>()

  constructor(init?: unknown) {
    if (init instanceof FakeHeaders) {
      for (const [key, value] of init.map) this.map.set(key, value)
    } else if (init && typeof init === 'object') {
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

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T)
}

function createFakeStorage() {
  const data = new Map<string, unknown>()
  let queue: Promise<void> = Promise.resolve()

  function makeTxn() {
    return {
      async get(key: string) {
        return clone(data.get(key))
      },
      async put(key: string, value: unknown) {
        data.set(key, clone(value))
      },
    }
  }

  return {
    data,
    storage: {
      async get(key: string) {
        return clone(data.get(key))
      },
      async put(key: string, value: unknown) {
        data.set(key, clone(value))
      },
      async transaction<T>(callback: (txn: ReturnType<typeof makeTxn>) => Promise<T>): Promise<T> {
        const previous = queue
        let release!: () => void
        queue = new Promise<void>((resolve) => {
          release = resolve
        })
        await previous
        try {
          return await callback(makeTxn())
        } finally {
          release()
        }
      },
    },
  }
}

function createEnv() {
  const fake = createFakeStorage()
  const counter = new QuotaCounter({ storage: fake.storage }, {})
  const stub = {
    async fetch(input: RequestInfo | URL | string, init?: RequestInit) {
      const url =
        typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      const method = init?.method ?? 'GET'
      const body = init?.body
      const request = {
        url,
        method,
        async text() {
          return typeof body === 'string' ? body : ''
        },
        async json() {
          if (typeof body !== 'string') throw new Error('No body')
          return JSON.parse(body)
        },
      }
      return counter.fetch(request as never)
    },
  }
  const namespace = {
    idFromName: (name: string) => name,
    get: () => stub,
  }
  const makeEnv = () => ({
    QUOTA: namespace,
    AVIATIONSTACK_API_KEY: 'test-secret-key',
    ALLOWED_ORIGIN: 'https://app.example',
  })
  return {
    env: makeEnv() as Record<string, unknown>,
    env2: makeEnv() as Record<string, unknown>,
    counter,
    fake,
    namespace,
    makeEnv,
  }
}

type WorkerEnv = Record<string, unknown>

async function callWorker(
  env: WorkerEnv,
  path: string,
  init: { method?: string } = {},
): Promise<{ status: number; headers: FakeHeaders; body: any }> {
  const method = init.method ?? 'GET'
  const response = (await worker.fetch(
    { method, url: `https://proxy.example${path}` } as never,
    env as never,
  )) as unknown as FakeResponse
  const body = response._body ? JSON.parse(response._body) : null
  return { status: response.status, headers: response.headers, body }
}

function okUpstream(data: unknown[] = [{ flight: { iata: 'NH001' } }]) {
  return new FakeResponse(JSON.stringify({ data }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

let upstreamCalls: Array<{ url: string; init: any }>
let upstreamHandler: (url: string, init: any) => Promise<FakeResponse>
let fetchMock: ReturnType<typeof vi.fn>
let warnSpy: any

function diagnosticLogs(): Array<Record<string, unknown>> {
  return warnSpy.mock.calls.map(([message]: [unknown]) => JSON.parse(String(message)))
}

function lastDiagnostic(): Record<string, unknown> {
  const logs = diagnosticLogs()
  return logs[logs.length - 1]
}

beforeEach(() => {
  vi.stubGlobal('Response', FakeResponse)
  upstreamCalls = []
  upstreamHandler = async () => okUpstream()
  fetchMock = vi.fn(async (input: any, init?: any) => {
    const url = String(input)
    upstreamCalls.push({ url, init })
    return upstreamHandler(url, init)
  })
  vi.stubGlobal('fetch', fetchMock)
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('flight-board proxy routing, CORS and validation', () => {
  it('answers OPTIONS preflight with CORS headers and no side effects', async () => {
    const { env, fake } = createEnv()
    const res = await callWorker(env, '/flights?direction=departure', { method: 'OPTIONS' })
    expect(res.status).toBe(204)
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example')
    expect(res.headers.get('access-control-allow-methods')).toBe('GET, OPTIONS')
    expect(res.headers.get('access-control-allow-headers')).toBe('Accept, Content-Type')
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(fake.data.get('quotaState')).toBeUndefined()
  })

  it('rejects non-GET methods and unknown paths without consuming', async () => {
    const { env, fake } = createEnv()
    const post = await callWorker(env, '/flights?direction=departure', { method: 'POST' })
    expect(post.status).toBe(405)
    expect(post.body).toEqual({ error: 'method not allowed' })
    expect(post.headers.get('access-control-allow-origin')).toBe('https://app.example')
    expect(post.headers.get('cache-control')).toBe('no-store')

    const missing = await callWorker(env, '/unknown')
    expect(missing.status).toBe(404)
    expect(missing.body).toEqual({ error: 'not found' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(fake.data.get('quotaState')).toBeUndefined()
  })

  it('rejects invalid direction or non-HND iata and does not consume', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)

    const missingDirection = await callWorker(env, '/flights?iata=HND')
    expect(missingDirection.status).toBe(400)
    expect(missingDirection.body).toEqual({ error: 'invalid direction' })

    const badDirection = await callWorker(env, '/flights?direction=sideways&iata=HND')
    expect(badDirection.status).toBe(400)
    expect(badDirection.body).toEqual({ error: 'invalid direction' })

    const badIata = await callWorker(env, '/flights?direction=departure&iata=NRT')
    expect(badIata.status).toBe(400)
    expect(badIata.body).toEqual({ error: 'only HND is supported' })

    const emptyIata = await callWorker(env, '/flights?direction=arrival&iata=')
    expect(emptyIata.status).toBe(400)
    expect(emptyIata.body).toEqual({ error: 'only HND is supported' })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(fake.data.get('quotaState')).toBeUndefined()
    const quota = await callWorker(env, '/quota')
    expect(quota.body).toEqual({
      limit: 80,
      used: 0,
      remaining: 80,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
  })

  it('accepts omitted iata (defaults to HND) and is case-insensitive for direction/iata', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const res = await callWorker(env, '/flights?direction=DEPARTURE&iata=hnd')
    expect(res.status).toBe(200)
    expect(res.body.quota).toMatchObject({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(res.body.cached).toBeUndefined()
    expect(upstreamCalls).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns 500 MISSING_API_KEY without consuming or calling upstream when AVIATIONSTACK_API_KEY is missing', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    delete env.AVIATIONSTACK_API_KEY

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(500)
    expect(res.body).toEqual({
      error: 'MISSING_API_KEY',
      message: 'APIキーが設定されていません。',
    })
    expect(res.body.quota).toBeUndefined()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(fake.data.get('quotaState')).toBeUndefined()
    expect(warnSpy).not.toHaveBeenCalled()

    const quota = await callWorker(env, '/quota')
    expect(quota.status).toBe(200)
    expect(quota.body).toMatchObject({
      used: 0,
      remaining: 80,
      resetAt: JAN_RESET,
      period: '2027-01',
    })
  })

  it('uses configured ALLOWED_ORIGIN and falls back to * when unset', async () => {
    const { env } = createEnv()
    const res = await callWorker(env, '/quota')
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example')
    expect(res.headers.get('cache-control')).toBe('no-store')

    delete env.ALLOWED_ORIGIN
    const fallback = await callWorker(env, '/quota')
    expect(fallback.headers.get('access-control-allow-origin')).toBe('*')
  })
})

describe('flight-board proxy /quota endpoint', () => {
  it('reads quota without consuming or calling upstream', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))

    const first = await callWorker(env, '/quota')
    expect(first.status).toBe(200)
    expect(first.body).toEqual({
      limit: 80,
      used: 0,
      remaining: 80,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(first.headers.get('content-type')).toContain('application/json')
    expect(first.headers.get('cache-control')).toBe('no-store')
    expect(fetchMock).not.toHaveBeenCalled()

    const second = await callWorker(env, '/quota')
    expect(second.body).toEqual(first.body)
    expect(fetchMock).not.toHaveBeenCalled()

    await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(upstreamCalls).toHaveLength(1)

    const afterFlights = await callWorker(env, '/quota')
    expect(afterFlights.body).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('works even when AVIATIONSTACK_API_KEY is not configured', async () => {
    const { env } = createEnv()
    delete env.AVIATIONSTACK_API_KEY
    const res = await callWorker(env, '/quota')
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ limit: 80, used: 0, remaining: 80 })
  })
})

describe('flight-board proxy /flights upstream contract', () => {
  it('calls Aviationstack once with server key, HND filter, no limit param, timeout signal and returns data plus quota', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)
    const data = [{ flight: { iata: 'NH001' }, departure: { iata: 'HND' } }]
    upstreamHandler = async () => okUpstream(data)

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      data,
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
    })
    expect(JSON.stringify(res.body)).not.toContain('test-secret-key')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const upstreamUrl = new URL(upstreamCalls[0].url)
    expect(upstreamUrl.origin + upstreamUrl.pathname).toBe(
      'https://api.apilayer.net/aviationstack/v1/flights',
    )
    expect(upstreamUrl.searchParams.get('access_key')).toBe('test-secret-key')
    expect(upstreamUrl.searchParams.get('dep_iata')).toBe('HND')
    expect(upstreamUrl.searchParams.get('arr_iata')).toBeNull()
    expect(upstreamUrl.searchParams.get('limit')).toBeNull()
    expect(upstreamUrl.searchParams.has('limit')).toBe(false)
    expect(upstreamCalls[0].init.headers.Accept).toBe('application/json')
    expect(upstreamCalls[0].init.signal).toBeInstanceOf(AbortSignal)
  })

  it('counts departure and arrival separately (per-direction endpoints)', async () => {
    const { env } = createEnv()

    const dep = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(dep.status).toBe(200)
    expect(dep.body.quota).toMatchObject({ used: 1, remaining: 79 })

    const arr = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(arr.status).toBe(200)
    expect(arr.body.quota).toMatchObject({ used: 2, remaining: 78 })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const depUrl = new URL(upstreamCalls[0].url)
    const arrUrl = new URL(upstreamCalls[1].url)
    expect(depUrl.searchParams.get('dep_iata')).toBe('HND')
    expect(depUrl.searchParams.get('arr_iata')).toBeNull()
    expect(depUrl.searchParams.has('limit')).toBe(false)
    expect(arrUrl.searchParams.get('arr_iata')).toBe('HND')
    expect(arrUrl.searchParams.get('dep_iata')).toBeNull()
    expect(arrUrl.searchParams.has('limit')).toBe(false)

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 2, remaining: 78 })
  })
})

describe('flight-board proxy JST monthly hard limit', () => {
  it('allows 79 and 80, returns 429 on the 81st without upstream and reports JST month resetAt', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2027-01-10T00:00:00.000Z')
    // Advance 61s per request so the 60s short cache never masks consumption.
    for (let i = 1; i <= 80; i += 1) {
      vi.setSystemTime(new Date(start + (i - 1) * 61_000))
      const res = await callWorker(env, '/flights?direction=departure&iata=HND')
      expect(res.status).toBe(200)
      expect(res.body.cached).toBeUndefined()
      expect(res.body.quota).toEqual({
        limit: 80,
        used: i,
        remaining: 80 - i,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      })
    }
    expect(fetchMock).toHaveBeenCalledTimes(80)

    vi.setSystemTime(new Date(start + 80 * 61_000))
    const blocked = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(blocked.status).toBe(429)
    expect(blocked.body).toEqual({
      error: 'monthly_quota_exceeded',
      quota: {
        limit: 80,
        used: 80,
        remaining: 0,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
    })
    expect(blocked.headers.get('cache-control')).toBe('no-store')
    expect(blocked.headers.get('access-control-allow-origin')).toBe('https://app.example')
    // 81st request must not reach upstream.
    expect(fetchMock).toHaveBeenCalledTimes(80)
    expect(upstreamCalls).toHaveLength(80)

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 80, remaining: 0 })
  })

  it('resets at JST month start (not UTC month start) after 80 requests', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    // 2027-01-31 22:00 JST = 2027-01-31T13:00:00Z. Advance 61s per request so
    // the 60s short cache never masks consumption; 80 requests end at 23:20 JST.
    const start = Date.parse('2027-01-31T13:00:00.000Z')
    for (let i = 0; i < 80; i += 1) {
      vi.setSystemTime(new Date(start + i * 61_000))
      const res = await callWorker(env, '/flights?direction=arrival&iata=HND')
      expect(res.status).toBe(200)
      expect(res.body.cached).toBeUndefined()
    }
    expect(fetchMock).toHaveBeenCalledTimes(80)

    // 2027-01-31 23:59:59 JST: still January, still blocked.
    vi.setSystemTime(new Date('2027-01-31T14:59:59.000Z'))
    const stillBlocked = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(stillBlocked.status).toBe(429)
    expect(stillBlocked.body.quota).toEqual({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(80)

    // 2027-02-01 00:00:00 JST = 2027-01-31T15:00:00Z: new JST month resets usage.
    vi.setSystemTime(new Date('2027-01-31T15:00:00.000Z'))
    const allowed = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(allowed.status).toBe(200)
    expect(allowed.body.cached).toBeUndefined()
    expect(allowed.body.quota).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: FEB_RESET,
      period: '2027-02',
      corrupted: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(81)
  })

  it('resets usage at the JST month rollover on /quota without consuming, then consumes from 0', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = T0
    upstreamHandler = async () => okUpstream([{ ok: true }])

    vi.setSystemTime(start)
    expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(200)
    // 61s later, cache expired: second request in January JST.
    vi.setSystemTime(new Date(start.getTime() + 61_000))
    expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-01',
      used: 2,
    })

    // At 2027-02-01 00:00 JST, /quota reports a reset month at used 0 and persists it.
    vi.setSystemTime(new Date('2027-01-31T15:00:00.000Z'))
    const quotaBefore = await callWorker(env, '/quota')
    expect(quotaBefore.body).toEqual({
      limit: 80,
      used: 0,
      remaining: 80,
      resetAt: FEB_RESET,
      period: '2027-02',
      corrupted: false,
    })
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-02',
      used: 0,
    })

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(200)
    expect(res.body.cached).toBeUndefined()
    expect(res.body.quota).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: FEB_RESET,
      period: '2027-02',
      corrupted: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('never exceeds 80 under concurrent requests (Promise.all through fake DO transaction)', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date('2027-01-10T00:00:00.000Z')
    vi.setSystemTime(now)

    let releaseBarrier!: () => void
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve
    })
    let limitedSeen = 0
    upstreamHandler = async () => {
      await barrier
      return okUpstream()
    }

    const promises = Array.from({ length: 100 }, () =>
      callWorker(env, '/flights?direction=departure&iata=HND').then((res) => {
        if (res.status === 429) {
          limitedSeen += 1
          if (limitedSeen === 20) releaseBarrier()
        }
        return res
      }),
    )
    const results = await Promise.all(promises)

    const succeeded = results.filter((res) => res.status === 200)
    const limited = results.filter((res) => res.status === 429)
    expect(succeeded).toHaveLength(80)
    expect(limited).toHaveLength(20)
    expect(fetchMock).toHaveBeenCalledTimes(80)

    const usedSequence = succeeded
      .map((res) => res.body.quota.used as number)
      .sort((a, b) => a - b)
    expect(usedSequence).toEqual(Array.from({ length: 80 }, (_, i) => i + 1))

    for (const res of limited) {
      expect(res.body.error).toBe('monthly_quota_exceeded')
      expect(res.body.quota).toMatchObject({ limit: 80, used: 80, remaining: 0 })
    }

    const stored = fake.data.get('quotaState') as {
      version: number
      month: string
      used: number
    }
    expect(stored).toEqual({ version: 3, month: '2027-01', used: 80 })
    const quota = await callWorker(env, '/quota')
    expect(quota.body).toEqual({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
  })

  it('shares quota and cache globally across multiple clients', async () => {
    const { env, env2 } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)
    const data = [{ flight: { iata: 'NH100' } }]
    upstreamHandler = async () => okUpstream(data)

    const clientA = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(clientA.status).toBe(200)
    expect(clientA.body.quota.used).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Client B hits the same DO cache (no consume, no upstream).
    const clientB = await callWorker(env2, '/flights?direction=departure&iata=HND')
    expect(clientB.status).toBe(200)
    expect(clientB.body.cached).toBe(true)
    expect(clientB.body.data).toEqual(data)
    expect(clientB.body.quota.used).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // After cache expiry, client B's arrival request consumes globally.
    vi.setSystemTime(new Date(now.getTime() + SHORT_CACHE_TTL_MS))
    const arrival = await callWorker(env2, '/flights?direction=arrival&iata=HND')
    expect(arrival.status).toBe(200)
    expect(arrival.body.quota.used).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const quotaA = await callWorker(env, '/quota')
    expect(quotaA.body).toMatchObject({ used: 2, remaining: 78 })
  })
})

describe('flight-board proxy DO short cache', () => {
  it('serves same-direction cache hits for 60s without consuming quota or calling upstream', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)

    const depData = [{ flight: { iata: 'NH001' } }]
    const arrData = [{ flight: { iata: 'NH002' } }]
    upstreamHandler = async (url) => {
      const dep = new URL(url).searchParams.has('dep_iata')
      return okUpstream(dep ? depData : arrData)
    }

    const first = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(first.status).toBe(200)
    expect(first.body.data).toEqual(depData)
    expect(first.body.quota.used).toBe(1)
    expect(first.body.cached).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Cache hit 30s later: same data/quota, no consume, no upstream.
    vi.setSystemTime(new Date(now.getTime() + 30_000))
    const hit = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(hit.status).toBe(200)
    expect(hit.body).toEqual({
      data: depData,
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
      cached: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Other direction is cached separately and still consumes.
    const arrival = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(arrival.status).toBe(200)
    expect(arrival.body.data).toEqual(arrData)
    expect(arrival.body.quota.used).toBe(2)
    expect(arrival.body.cached).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Departure cache hit reports the current quota (used 2), not a stale quota.
    const hitAfterArrival = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(hitAfterArrival.status).toBe(200)
    expect(hitAfterArrival.body.cached).toBe(true)
    expect(hitAfterArrival.body.quota).toMatchObject({ used: 2, remaining: 78 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('expires the cache after exactly 60 seconds and consumes again', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)

    let version = 0
    upstreamHandler = async () => {
      version += 1
      return okUpstream([{ version }])
    }

    const first = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(first.body.data).toEqual([{ version: 1 }])
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date(now.getTime() + SHORT_CACHE_TTL_MS - 1))
    const stillCached = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(stillCached.body.cached).toBe(true)
    expect(stillCached.body.data).toEqual([{ version: 1 }])
    expect(stillCached.body.quota.used).toBe(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date(now.getTime() + SHORT_CACHE_TTL_MS))
    const expired = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(expired.body.cached).toBeUndefined()
    expect(expired.body.data).toEqual([{ version: 2 }])
    expect(expired.body.quota.used).toBe(2)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not serve cached data before configuration checks (missing key still returns 500)', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))
    upstreamHandler = async () => okUpstream([{ ok: true }])

    expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(200)
    delete env.AVIATIONSTACK_API_KEY
    const missingKey = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(missingKey.status).toBe(500)
    expect(missingKey.body).toEqual({
      error: 'MISSING_API_KEY',
      message: 'APIキーが設定されていません。',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // No extra consumption happened.
    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 1, remaining: 79 })
  })
})

describe('flight-board proxy corrupt and legacy DO state', () => {
  it('fails closed on corrupt stored state: /quota and /flights deny, upstream not called, never auto-resets across months', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)

    const corruptCases: unknown[] = [
      'garbage',
      { version: 2, requests: [1, Number.NaN] },
      { version: 2, requests: [-5] },
      { version: 2, corrupted: true, requests: [] },
      { version: 3, month: '2027-01', used: 1, corrupted: true },
      { version: 3, month: '2027-01', used: Number.NaN },
      { version: 3, month: '2027-01', used: -1 },
    ]

    let offset = 0
    for (const corrupt of corruptCases) {
      const at = new Date(now.getTime() + offset * 40 * DAY)
      vi.setSystemTime(at)
      offset += 1
      fake.data.set('quotaState', corrupt)

      const period = jstPeriodKey(at)
      const expectedCorruptQuota = {
        limit: 80,
        used: 80,
        remaining: 0,
        resetAt: null,
        period,
        corrupted: true,
      }
      const expectedMarker = { version: 3, month: period, used: 80, corrupted: true }

      const quota = await callWorker(env, '/quota')
      expect(quota.status).toBe(200)
      expect(quota.body).toEqual(expectedCorruptQuota)
      // The corrupt marker is persisted (v3 shape) so it never heals by itself.
      expect(fake.data.get('quotaState')).toEqual(expectedMarker)

      const flight = await callWorker(env, '/flights?direction=departure&iata=HND')
      expect(flight.status).toBe(429)
      expect(flight.body).toEqual({
        error: 'monthly_quota_exceeded',
        quota: expectedCorruptQuota,
      })
      expect(fetchMock).not.toHaveBeenCalled()
      expect(fake.data.get('quotaState')).toEqual(expectedMarker)

      // Even in later months it stays fail-closed (no automatic monthly reset).
      const later = new Date(at.getTime() + 400 * DAY)
      vi.setSystemTime(later)
      const laterPeriod = jstPeriodKey(later)
      const laterExpected = {
        limit: 80,
        used: 80,
        remaining: 0,
        resetAt: null,
        period: laterPeriod,
        corrupted: true,
      }
      const laterQuota = await callWorker(env, '/quota')
      expect(laterQuota.body).toEqual(laterExpected)
      expect(fake.data.get('quotaState')).toEqual({
        version: 3,
        month: laterPeriod,
        used: 80,
        corrupted: true,
      })
      const laterFlight = await callWorker(env, '/flights?direction=departure&iata=HND')
      expect(laterFlight.status).toBe(429)
      expect(laterFlight.body.quota).toEqual(laterExpected)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('denies even with a warm cache when stored state becomes corrupt (fail closed)', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))
    upstreamHandler = async () => okUpstream([{ ok: true }])

    expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fake.data.set('quotaState', { version: 2, requests: [Number.NaN] })

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(429)
    expect(res.body.quota).toEqual({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: null,
      period: '2027-01',
      corrupted: true,
    })
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-01',
      used: 80,
      corrupted: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('migrates existing v2 data: counts only current JST month timestamps, excludes prior month, persists v3', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    const priorMonthJst = Date.parse('2026-12-31T14:59:59.000Z')
    const currentMonthJst = [
      Date.parse('2026-12-31T15:00:00.000Z'), // 2027-01-01 00:00 JST
      Date.parse('2027-01-05T00:00:00.000Z'),
      Date.parse('2027-01-10T00:00:00.000Z'),
      Date.parse('2027-01-14T00:00:00.000Z'),
      Date.parse('2027-01-15T00:00:00.000Z'),
      Date.parse('2027-01-15T06:00:00.000Z'),
      Date.parse('2027-01-15T11:00:00.000Z'),
    ]
    fake.data.set('quotaState', {
      version: 2,
      requests: [priorMonthJst, ...currentMonthJst],
    })

    const quota = await callWorker(env, '/quota')
    expect(quota.status).toBe(200)
    expect(quota.body).toEqual({
      limit: 80,
      used: 7,
      remaining: 73,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    // Migration to v3 is persisted by the transaction; timestamps are dropped.
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-01',
      used: 7,
    })

    const flight = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(flight.status).toBe(200)
    expect(flight.body.quota).toEqual({
      limit: 80,
      used: 8,
      remaining: 72,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-01',
      used: 8,
    })
  })

  it('persists v3 migration even on a cache hit (no extra consume)', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    upstreamHandler = async () => okUpstream([{ ok: true }])

    expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(200)
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-01',
      used: 1,
    })

    // Replace stored state with a v2 state while the 60s cache is still warm.
    vi.setSystemTime(new Date(T0.getTime() + 1000))
    fake.data.set('quotaState', {
      version: 2,
      requests: [Date.parse('2027-01-05T00:00:00.000Z'), Date.parse('2027-01-06T00:00:00.000Z')],
    })

    const hit = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(hit.status).toBe(200)
    expect(hit.body.cached).toBe(true)
    expect(hit.body.quota).toEqual({
      limit: 80,
      used: 2,
      remaining: 78,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-01',
      used: 2,
    })
  })

  it('conservatively carries legacy { period, used } into the current JST month and resets at month start', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = T0
    vi.setSystemTime(now)
    fake.data.set('quotaState', { period: '2026-12', used: 79 })

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toEqual({
      limit: 80,
      used: 79,
      remaining: 1,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-01',
      used: 79,
    })

    const allowed = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(allowed.status).toBe(200)
    expect(allowed.body.quota).toMatchObject({
      used: 80,
      remaining: 0,
      resetAt: JAN_RESET,
      period: '2027-01',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Same direction would hit the cache; expire it to verify legacy usage blocks.
    vi.setSystemTime(new Date(now.getTime() + SHORT_CACHE_TTL_MS))
    const blocked = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(blocked.status).toBe(429)
    expect(blocked.body.quota).toMatchObject({
      used: 80,
      remaining: 0,
      resetAt: JAN_RESET,
      period: '2027-01',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // The migrated legacy usage resets at the JST month boundary.
    vi.setSystemTime(new Date('2027-01-31T15:00:00.000Z'))
    const afterMonth = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(afterMonth.status).toBe(200)
    expect(afterMonth.body.quota).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: FEB_RESET,
      period: '2027-02',
      corrupted: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps a small legacy used count and continues from it', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    fake.data.set('quotaState', { period: '2027-01', used: 5 })

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(200)
    expect(res.body.quota).toEqual({
      limit: 80,
      used: 6,
      remaining: 74,
      resetAt: JAN_RESET,
      period: '2027-01',
      corrupted: false,
    })
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-01',
      used: 6,
    })
  })

  it('resets an exhausted v3 state in a new JST month (unless corrupt)', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-31T14:59:59.000Z'))
    fake.data.set('quotaState', { version: 3, month: '2027-01', used: 80 })
    expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(429)

    vi.setSystemTime(new Date('2027-01-31T15:00:00.000Z'))
    const allowed = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(allowed.status).toBe(200)
    expect(allowed.body.quota).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: FEB_RESET,
      period: '2027-02',
      corrupted: false,
    })
    expect(fake.data.get('quotaState')).toEqual({
      version: 3,
      month: '2027-02',
      used: 1,
    })
  })
})

describe('flight-board proxy upstream failure handling', () => {
  it('does not retry when upstream returns non-2xx and still counts the request (not cached)', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    upstreamHandler = async () =>
      new FakeResponse(JSON.stringify({ error: 'rate limited' }), { status: 500 })

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(502)
    expect(res.body).toEqual({
      error: 'UPSTREAM_SERVER_ERROR',
      message: 'API提供元が一時的に応答していません。',
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
      upstreamStatus: 500,
    })
    expect(res.body.upstreamCode).toBeUndefined()
    expect(JSON.stringify(res.body)).not.toContain('rate limited')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(upstreamCalls).toHaveLength(1)

    // Failure is not cached: a retry within 60s consumes again and fails again.
    const retry = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(retry.status).toBe(502)
    expect(retry.body.error).toBe('UPSTREAM_SERVER_ERROR')
    expect(retry.body.quota).toMatchObject({ used: 2, remaining: 78 })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 2, remaining: 78 })
  })

  it('does not retry when the upstream fetch throws and still counts the request', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    upstreamHandler = async () => {
      throw new Error('network down')
    }

    const res = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(res.status).toBe(502)
    expect(res.body).toEqual({
      error: 'UPSTREAM_NETWORK_ERROR',
      message: 'API提供元への通信に失敗しました。',
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
    })
    expect(res.body.upstreamStatus).toBeUndefined()
    expect(res.body.upstreamCode).toBeUndefined()
    expect(JSON.stringify(res.body)).not.toContain('network down')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 1, remaining: 79 })
  })

  it('returns 502 with quota on invalid JSON or unexpected upstream shape, without retry', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    upstreamHandler = async () => new FakeResponse('not json', { status: 200 })

    const invalidJson = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(invalidJson.status).toBe(502)
    expect(invalidJson.body).toEqual({
      error: 'INVALID_RESPONSE',
      message: 'API提供元から不正な応答を受信しました。',
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
      upstreamStatus: 200,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    upstreamHandler = async () =>
      new FakeResponse(JSON.stringify({ data: { not: 'an array' } }), { status: 200 })
    const badShape = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(badShape.status).toBe(502)
    expect(badShape.body).toEqual({
      error: 'INVALID_RESPONSE',
      message: 'API提供元から不正な応答を受信しました。',
      quota: {
        limit: 80,
        used: 2,
        remaining: 78,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
      upstreamStatus: 200,
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('aborts a hung upstream request after 8s, returns 502 with no retry, and still consumes quota', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)

    let aborted = false
    upstreamHandler = async (_url, init) =>
      new Promise<FakeResponse>((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          aborted = true
          reject(new Error('aborted'))
        })
      })

    const promise = callWorker(env, '/flights?direction=departure&iata=HND')
    for (let i = 0; i < 50 && fetchMock.mock.calls.length === 0; i += 1) {
      await Promise.resolve()
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(UPSTREAM_TIMEOUT_MS)
    const res = await promise

    expect(UPSTREAM_TIMEOUT_MS).toBe(8000)
    expect(aborted).toBe(true)
    expect(res.status).toBe(502)
    expect(res.body).toEqual({
      error: 'UPSTREAM_TIMEOUT',
      message: 'API提供元への通信がタイムアウトしました。',
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
    })
    expect(res.body.upstreamStatus).toBeUndefined()
    expect(res.body.upstreamCode).toBeUndefined()
    // No automatic retry.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(upstreamCalls).toHaveLength(1)

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 1, remaining: 79 })
  })

  it('aborts a hung upstream response body read after 8s and returns 502 without retry', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)

    let bodyReadStarted = false
    let aborted = false
    upstreamHandler = async (_url, init) => {
      const res = new FakeResponse('{"data":[]}', { status: 200 })
      res.json = () =>
        new Promise<unknown>((_resolve, reject) => {
          bodyReadStarted = true
          init.signal.addEventListener('abort', () => {
            aborted = true
            reject(new Error('aborted while reading body'))
          })
        })
      return res
    }

    const promise = callWorker(env, '/flights?direction=departure&iata=HND')
    for (let i = 0; i < 50 && !bodyReadStarted; i += 1) {
      await Promise.resolve()
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(bodyReadStarted).toBe(true)
    expect(aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(UPSTREAM_TIMEOUT_MS)
    const res = await promise

    expect(aborted).toBe(true)
    expect(res.status).toBe(502)
    expect(res.body).toEqual({
      error: 'UPSTREAM_TIMEOUT',
      message: 'API提供元への通信がタイムアウトしました。',
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
      upstreamStatus: 200,
    })
    // No automatic retry and the failure is not cached.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(upstreamCalls).toHaveLength(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('times out even if the upstream fetch promise never settles or ignores abort', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)

    upstreamHandler = async () => new Promise<FakeResponse>(() => {})

    const promise = callWorker(env, '/flights?direction=departure&iata=HND')
    for (let i = 0; i < 50 && fetchMock.mock.calls.length === 0; i += 1) {
      await Promise.resolve()
    }
    expect(fetchMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(UPSTREAM_TIMEOUT_MS)
    const res = await promise
    expect(res.status).toBe(502)
    expect(res.body.error).toBe('UPSTREAM_TIMEOUT')
    expect(res.body.message).toBe('API提供元への通信がタイムアウトしました。')
    expect(res.body.quota).toMatchObject({ used: 1, remaining: 79 })
    expect(res.body.upstreamStatus).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('times out a hung non-2xx error body and classifies it as UPSTREAM_TIMEOUT', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))

    upstreamHandler = async () => {
      const res = new FakeResponse(null, { status: 401 })
      res.json = () => new Promise<unknown>(() => {})
      return res
    }

    const promise = callWorker(env, '/flights?direction=arrival&iata=HND')
    for (let i = 0; i < 50 && fetchMock.mock.calls.length === 0; i += 1) {
      await Promise.resolve()
    }
    await vi.advanceTimersByTimeAsync(UPSTREAM_TIMEOUT_MS)
    const res = await promise
    expect(res.status).toBe(502)
    expect(res.body.error).toBe('UPSTREAM_TIMEOUT')
    expect(res.body.message).toBe('API提供元への通信がタイムアウトしました。')
    expect(res.body.upstreamStatus).toBe(401)
    expect(res.body.upstreamCode).toBeUndefined()
    expect(res.body.quota).toMatchObject({ used: 1, remaining: 79 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the upstream timeout once a successful response body has been parsed', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))
    upstreamHandler = async () => okUpstream([{ ok: true }])

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(200)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fails closed without calling upstream when the quota Durable Object is unavailable', async () => {
    const { env } = createEnv()
    env.QUOTA = {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async () => {
          throw new Error('DO unavailable')
        },
      }),
    }

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(503)
    expect(res.body).toEqual({ error: 'quota service unavailable' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('classifyAviationstackError', () => {
  const cases: Array<[number, string | undefined, string]> = [
    [200, 'invalid_access_key', 'INVALID_API_KEY'],
    [401, 'invalid_access_key', 'INVALID_API_KEY'],
    [401, 'missing_access_key', 'INVALID_API_KEY'],
    [401, undefined, 'INVALID_API_KEY'],
    [401, '', 'INVALID_API_KEY'],
    [401, '   ', 'INVALID_API_KEY'],
    [200, ' INVALID_ACCESS_KEY ', 'INVALID_API_KEY'],
    [401, 'inactive_user', 'INACTIVE_ACCOUNT'],
    [403, 'function_access_restricted', 'PLAN_RESTRICTED'],
    [403, 'https_access_restricted', 'PLAN_RESTRICTED'],
    [403, undefined, 'PLAN_RESTRICTED'],
    [403, '', 'PLAN_RESTRICTED'],
    [429, 'usage_limit_reached', 'API_RATE_LIMIT'],
    [429, 'rate_limit_reached', 'API_RATE_LIMIT'],
    [429, undefined, 'API_RATE_LIMIT'],
    [429, '', 'API_RATE_LIMIT'],
    [500, 'internal_error', 'UPSTREAM_SERVER_ERROR'],
    [500, undefined, 'UPSTREAM_SERVER_ERROR'],
    [502, '', 'UPSTREAM_SERVER_ERROR'],
    [503, 'something_else', 'UPSTREAM_SERVER_ERROR'],
    [200, undefined, 'UNKNOWN_ERROR'],
    [200, '', 'UNKNOWN_ERROR'],
    [400, 'bad_request', 'UNKNOWN_ERROR'],
    [418, 'teapot', 'UNKNOWN_ERROR'],
  ]

  it.each(cases)('maps status %s and code %s to %s', (status, code, expected) => {
    expect(classifyAviationstackError(status, code)).toBe(expected)
  })

  it('defines a safe Japanese message for every classification', () => {
    expect(AVIATIONSTACK_ERROR_MESSAGES).toEqual({
      INVALID_API_KEY: 'APIキーが無効です。',
      MISSING_API_KEY: 'APIキーが設定されていません。',
      INACTIVE_ACCOUNT: 'APIアカウントが無効です。アカウントを確認してください。',
      PLAN_RESTRICTED: '現在の契約プランではこの情報を取得できません。',
      API_RATE_LIMIT: 'API提供元の利用制限に達しました。',
      UPSTREAM_TIMEOUT: 'API提供元への通信がタイムアウトしました。',
      UPSTREAM_NETWORK_ERROR: 'API提供元への通信に失敗しました。',
      UPSTREAM_SERVER_ERROR: 'API提供元が一時的に応答していません。',
      INVALID_RESPONSE: 'API提供元から不正な応答を受信しました。',
      UNKNOWN_ERROR: 'API提供元で不明なエラーが発生しました。',
    })
  })
})

describe('flight-board proxy upstream classification and diagnostics', () => {
  it('treats an empty upstream data array as a normal 200 response, not an error', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(T0)
    upstreamHandler = async () =>
      new FakeResponse(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      data: [],
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
    })
    expect(res.body.error).toBeUndefined()
    expect(res.body.message).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    expect(lastDiagnostic()).toEqual({
      event: 'aviationstack_upstream',
      direction: 'departure',
      durationMs: expect.any(Number),
      upstreamStatus: 200,
      contentType: 'application/json',
      timeout: false,
      jsonParsed: true,
      upstreamCode: null,
      classification: null,
      hasData: false,
    })
  })

  const failureScenarios: Array<{
    name: string
    status: number
    body: string | null
    expectedClass: string
    expectedCode?: string
    jsonParsed: boolean
    marker?: string
  }> = [
    {
      name: '401 invalid_access_key',
      status: 401,
      body: JSON.stringify({
        error: { code: 'invalid_access_key', message: 'RAW_MARKER invalid key' },
      }),
      expectedClass: 'INVALID_API_KEY',
      expectedCode: 'invalid_access_key',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '401 missing_access_key',
      status: 401,
      body: JSON.stringify({
        error: { code: 'missing_access_key', message: 'RAW_MARKER missing key' },
      }),
      expectedClass: 'INVALID_API_KEY',
      expectedCode: 'missing_access_key',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '401 without error code',
      status: 401,
      body: JSON.stringify({ error: { message: 'RAW_MARKER' } }),
      expectedClass: 'INVALID_API_KEY',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '401 with unparseable body',
      status: 401,
      body: 'not json RAW_MARKER',
      expectedClass: 'INVALID_API_KEY',
      jsonParsed: false,
      marker: 'RAW_MARKER',
    },
    {
      name: '401 inactive_user',
      status: 401,
      body: JSON.stringify({ error: { code: 'inactive_user', message: 'RAW_MARKER' } }),
      expectedClass: 'INACTIVE_ACCOUNT',
      expectedCode: 'inactive_user',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '403 function_access_restricted',
      status: 403,
      body: JSON.stringify({
        error: { code: 'function_access_restricted', message: 'RAW_MARKER' },
      }),
      expectedClass: 'PLAN_RESTRICTED',
      expectedCode: 'function_access_restricted',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '403 https_access_restricted',
      status: 403,
      body: JSON.stringify({
        error: { code: 'https_access_restricted', message: 'RAW_MARKER' },
      }),
      expectedClass: 'PLAN_RESTRICTED',
      expectedCode: 'https_access_restricted',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '403 without error code',
      status: 403,
      body: JSON.stringify({}),
      expectedClass: 'PLAN_RESTRICTED',
      jsonParsed: true,
    },
    {
      name: '429 usage_limit_reached returns 502 not 429',
      status: 429,
      body: JSON.stringify({ error: { code: 'usage_limit_reached', message: 'RAW_MARKER' } }),
      expectedClass: 'API_RATE_LIMIT',
      expectedCode: 'usage_limit_reached',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '429 rate_limit_reached',
      status: 429,
      body: JSON.stringify({ error: { code: 'rate_limit_reached', message: 'RAW_MARKER' } }),
      expectedClass: 'API_RATE_LIMIT',
      expectedCode: 'rate_limit_reached',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '429 without error code',
      status: 429,
      body: null,
      expectedClass: 'API_RATE_LIMIT',
      jsonParsed: false,
    },
    {
      name: '500 internal_error',
      status: 500,
      body: JSON.stringify({ error: { code: 'internal_error', message: 'RAW_MARKER' } }),
      expectedClass: 'UPSTREAM_SERVER_ERROR',
      expectedCode: 'internal_error',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: '500 without error code or JSON body',
      status: 500,
      body: 'RAW_MARKER upstream exploded',
      expectedClass: 'UPSTREAM_SERVER_ERROR',
      jsonParsed: false,
      marker: 'RAW_MARKER',
    },
    {
      name: '400 unknown code',
      status: 400,
      body: JSON.stringify({ error: { code: 'bad_request', message: 'RAW_MARKER' } }),
      expectedClass: 'UNKNOWN_ERROR',
      expectedCode: 'bad_request',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: 'HTTP 200 with error object invalid_access_key',
      status: 200,
      body: JSON.stringify({
        error: { code: 'invalid_access_key', message: 'RAW_MARKER in 200' },
      }),
      expectedClass: 'INVALID_API_KEY',
      expectedCode: 'invalid_access_key',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: 'HTTP 200 with error object usage_limit_reached',
      status: 200,
      body: JSON.stringify({
        error: { code: 'usage_limit_reached', message: 'RAW_MARKER in 200' },
      }),
      expectedClass: 'API_RATE_LIMIT',
      expectedCode: 'usage_limit_reached',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
    {
      name: 'HTTP 200 with error object without code',
      status: 200,
      body: JSON.stringify({ error: { message: 'RAW_MARKER no code' } }),
      expectedClass: 'UNKNOWN_ERROR',
      jsonParsed: true,
      marker: 'RAW_MARKER',
    },
  ]

  it.each(failureScenarios)(
    'classifies $name as $expectedClass, returns 502, consumes quota and never leaks the raw body',
    async ({ status, body, expectedClass, expectedCode, jsonParsed, marker }) => {
      const { env } = createEnv()
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(T0)
      upstreamHandler = async () =>
        new FakeResponse(body, {
          status,
          headers: { 'content-type': 'application/json' },
        })

      const res = await callWorker(env, '/flights?direction=departure&iata=HND')
      expect(res.status).toBe(502)
      expect(res.body).toEqual({
        error: expectedClass,
        message: AVIATIONSTACK_ERROR_MESSAGES[expectedClass as keyof typeof AVIATIONSTACK_ERROR_MESSAGES],
        quota: {
          limit: 80,
          used: 1,
          remaining: 79,
          resetAt: JAN_RESET,
          period: '2027-01',
          corrupted: false,
        },
        upstreamStatus: status,
        ...(expectedCode ? { upstreamCode: expectedCode } : {}),
      })
      if (!expectedCode) {
        expect(res.body.upstreamCode).toBeUndefined()
      }
      expect(res.body.error).not.toBe('monthly_quota_exceeded')
      expect(JSON.stringify(res.body)).not.toContain('test-secret-key')
      expect(JSON.stringify(res.body)).not.toContain('https://api.apilayer.net')
      expect(fetchMock).toHaveBeenCalledTimes(1)
      if (marker) {
        expect(JSON.stringify(res.body)).not.toContain(marker)
      }

      expect(lastDiagnostic()).toEqual({
        event: 'aviationstack_upstream',
        direction: 'departure',
        durationMs: expect.any(Number),
        upstreamStatus: status,
        contentType: 'application/json',
        timeout: false,
        jsonParsed,
        upstreamCode: expectedCode ?? null,
        classification: expectedClass,
        hasData: false,
      })

      // Failure is not cached: another request consumes again and fails again.
      const retry = await callWorker(env, '/flights?direction=departure&iata=HND')
      expect(retry.status).toBe(502)
      expect(retry.body.quota).toMatchObject({ used: 2, remaining: 78 })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    },
  )

  it('omits unsafe upstream error codes from response and logs', async () => {
    const { env } = createEnv()
    const unsafeCode = 'bad code!<script>test-secret-key</script>'
    upstreamHandler = async () =>
      new FakeResponse(
        JSON.stringify({
          error: { code: unsafeCode, message: 'RAW_MARKER test-secret-key' },
        }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      )

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(502)
    expect(res.body.error).toBe('UNKNOWN_ERROR')
    expect(res.body.upstreamStatus).toBe(401)
    expect(res.body.upstreamCode).toBeUndefined()
    expect(JSON.stringify(res.body)).not.toContain('test-secret-key')
    expect(JSON.stringify(res.body)).not.toContain('script')
    expect(JSON.stringify(res.body)).not.toContain('RAW_MARKER')

    const logged = lastDiagnostic()
    expect(logged.upstreamCode).toBeNull()
    expect(logged.classification).toBe('UNKNOWN_ERROR')
    const rawLog = String(warnSpy.mock.calls[0][0])
    expect(rawLog).not.toContain('test-secret-key')
    expect(rawLog).not.toContain('script')
    expect(rawLog).not.toContain('RAW_MARKER')
  })

  it('logs only allowlisted diagnostic fields and never leaks key, URL, headers or body', async () => {
    const { env } = createEnv()
    const data = [{ flight: { iata: 'NH001' } }]

    // Success log.
    upstreamHandler = async () =>
      new FakeResponse(JSON.stringify({ data }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      })
    const okRes = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(okRes.status).toBe(200)
    expect(lastDiagnostic()).toEqual({
      event: 'aviationstack_upstream',
      direction: 'departure',
      durationMs: expect.any(Number),
      upstreamStatus: 200,
      contentType: 'application/json; charset=utf-8',
      timeout: false,
      jsonParsed: true,
      upstreamCode: null,
      classification: null,
      hasData: true,
    })

    // Failure log with raw body markers (valid code, secret-free classification).
    upstreamHandler = async () =>
      new FakeResponse(
        JSON.stringify({
          error: {
            code: 'inactive_user',
            message: 'RAW_BODY_SECRET_MARKER test-secret-key',
          },
        }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      )
    const errRes = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(errRes.status).toBe(502)
    expect(errRes.body.error).toBe('INACTIVE_ACCOUNT')
    expect(JSON.stringify(errRes.body)).not.toContain('RAW_BODY_SECRET_MARKER')
    expect(JSON.stringify(errRes.body)).not.toContain('test-secret-key')

    const allowedKeys = [
      'classification',
      'contentType',
      'direction',
      'durationMs',
      'event',
      'hasData',
      'jsonParsed',
      'timeout',
      'upstreamCode',
      'upstreamStatus',
    ]
    const logs = diagnosticLogs()
    expect(logs).toHaveLength(2)
    for (const log of logs) {
      expect(log.event).toBe('aviationstack_upstream')
      expect(Object.keys(log).sort()).toEqual([...allowedKeys].sort())
    }
    expect(logs[1]).toMatchObject({
      direction: 'arrival',
      upstreamStatus: 401,
      timeout: false,
      jsonParsed: true,
      upstreamCode: 'inactive_user',
      classification: 'INACTIVE_ACCOUNT',
      hasData: false,
    })

    const rawLogs = warnSpy.mock.calls.map(([value]: [unknown]) => String(value)).join('\n')
    expect(rawLogs).not.toContain('test-secret-key')
    expect(rawLogs).not.toContain('https://api.apilayer.net')
    expect(rawLogs).not.toContain('api.apilayer.net')
    expect(rawLogs).not.toContain('RAW_BODY_SECRET_MARKER')
    expect(rawLogs).not.toContain('access_key')
    expect(rawLogs).not.toContain('Authorization')
    expect(rawLogs).not.toContain('headers')
    expect(rawLogs).not.toContain('direction=departure&iata=HND')
    // The logged upstreamCode is the only allowlisted code (no query string).
    expect(logs[1].upstreamCode).toBe('inactive_user')
  })

  it('records timeout diagnostics with timeout=true and no upstream status for fetch abort', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))

    upstreamHandler = async (_url, init) =>
      new Promise<FakeResponse>((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')))
      })

    const promise = callWorker(env, '/flights?direction=departure&iata=HND')
    for (let i = 0; i < 50 && fetchMock.mock.calls.length === 0; i += 1) {
      await Promise.resolve()
    }
    await vi.advanceTimersByTimeAsync(UPSTREAM_TIMEOUT_MS)
    const res = await promise

    expect(res.status).toBe(502)
    expect(res.body.error).toBe('UPSTREAM_TIMEOUT')
    expect(lastDiagnostic()).toEqual({
      event: 'aviationstack_upstream',
      direction: 'departure',
      durationMs: 8000,
      upstreamStatus: null,
      contentType: null,
      timeout: true,
      jsonParsed: false,
      upstreamCode: null,
      classification: 'UPSTREAM_TIMEOUT',
      hasData: false,
    })
  })

  it('records network error diagnostics without timeout flag', async () => {
    const { env } = createEnv()
    upstreamHandler = async () => {
      throw new Error('RAW_MARKER socket hang up test-secret-key')
    }

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(502)
    expect(res.body.error).toBe('UPSTREAM_NETWORK_ERROR')
    expect(lastDiagnostic()).toEqual({
      event: 'aviationstack_upstream',
      direction: 'departure',
      durationMs: expect.any(Number),
      upstreamStatus: null,
      contentType: null,
      timeout: false,
      jsonParsed: false,
      upstreamCode: null,
      classification: 'UPSTREAM_NETWORK_ERROR',
      hasData: false,
    })
    const rawLog = String(warnSpy.mock.calls[0][0])
    expect(rawLog).not.toContain('RAW_MARKER')
    expect(rawLog).not.toContain('test-secret-key')
    expect(rawLog).not.toContain('socket hang up')
  })

  it('keeps the local 429 monthly_quota_exceeded intact (not confused with upstream 429)', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2027-01-10T00:00:00.000Z')
    for (let i = 1; i <= 80; i += 1) {
      vi.setSystemTime(new Date(start + (i - 1) * 61_000))
      expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(200)
    }
    vi.setSystemTime(new Date(start + 80 * 61_000))
    const blocked = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(blocked.status).toBe(429)
    expect(blocked.body).toEqual({
      error: 'monthly_quota_exceeded',
      quota: {
        limit: 80,
        used: 80,
        remaining: 0,
        resetAt: JAN_RESET,
        period: '2027-01',
        corrupted: false,
      },
    })
    // Local quota rejection never calls upstream.
    expect(fetchMock).toHaveBeenCalledTimes(80)
  })
})
