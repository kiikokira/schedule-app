import worker, {
  QuotaCounter,
  SHORT_CACHE_TTL_MS,
  UPSTREAM_TIMEOUT_MS,
} from './index.js'
import { ROLLING_WINDOW_MS } from './quotaCore.js'

const DAY = 24 * 60 * 60 * 1000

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
})

afterEach(() => {
  vi.useRealTimers()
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
      resetAt: null,
      period: null,
      corrupted: false,
    })
  })

  it('accepts omitted iata (defaults to HND) and is case-insensitive for direction/iata', async () => {
    const { env } = createEnv()
    const res = await callWorker(env, '/flights?direction=DEPARTURE&iata=hnd')
    expect(res.status).toBe(200)
    expect(res.body.quota).toMatchObject({
      limit: 80,
      used: 1,
      remaining: 79,
      period: null,
      corrupted: false,
    })
    expect(res.body.cached).toBeUndefined()
    expect(upstreamCalls).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('returns 500 without consuming or calling upstream when AVIATIONSTACK_API_KEY is missing', async () => {
    const { env, fake } = createEnv()
    delete env.AVIATIONSTACK_API_KEY

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(500)
    expect(res.body).toEqual({ error: 'server is not configured' })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(fake.data.get('quotaState')).toBeUndefined()

    const quota = await callWorker(env, '/quota')
    expect(quota.status).toBe(200)
    expect(quota.body).toMatchObject({ used: 0, remaining: 80, resetAt: null })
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
      resetAt: null,
      period: null,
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
      resetAt: new Date(Date.parse('2027-01-15T12:00:00.000Z') + ROLLING_WINDOW_MS).toISOString(),
      period: null,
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
  it('calls Aviationstack once with server key, HND filter, limit=100, timeout signal and returns data plus quota', async () => {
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
        resetAt: new Date(now.getTime() + ROLLING_WINDOW_MS).toISOString(),
        period: null,
        corrupted: false,
      },
    })
    expect(JSON.stringify(res.body)).not.toContain('test-secret-key')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const upstreamUrl = new URL(upstreamCalls[0].url)
    expect(upstreamUrl.origin + upstreamUrl.pathname).toBe(
      'https://api.aviationstack.com/v1/flights',
    )
    expect(upstreamUrl.searchParams.get('access_key')).toBe('test-secret-key')
    expect(upstreamUrl.searchParams.get('dep_iata')).toBe('HND')
    expect(upstreamUrl.searchParams.get('arr_iata')).toBeNull()
    expect(upstreamUrl.searchParams.get('limit')).toBe('100')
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
    expect(arrUrl.searchParams.get('arr_iata')).toBe('HND')
    expect(arrUrl.searchParams.get('dep_iata')).toBeNull()

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 2, remaining: 78 })
  })
})

describe('flight-board proxy rolling 32-day hard limit', () => {
  it('allows 79 and 80, returns 429 on the 81st without upstream and updates resetAt', async () => {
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
        resetAt: new Date(start + ROLLING_WINDOW_MS).toISOString(),
        period: null,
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
        resetAt: new Date(start + ROLLING_WINDOW_MS).toISOString(),
        period: null,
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

  it('does not reset across a date or UTC month boundary; unblocks only after 32 days', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    // Start Jan 31 22:50 UTC so 80 requests (81 min) cross into Feb 1 UTC.
    const start = Date.parse('2027-01-31T22:50:00.000Z')
    for (let i = 0; i < 80; i += 1) {
      vi.setSystemTime(new Date(start + i * 61_000))
      const res = await callWorker(env, '/flights?direction=arrival&iata=HND')
      expect(res.status).toBe(200)
    }
    expect(fetchMock).toHaveBeenCalledTimes(80)

    // Now in February UTC: still blocked (no monthly reset).
    const febTime = Date.parse('2027-02-01T00:30:00.000Z')
    vi.setSystemTime(new Date(febTime))
    const blocked = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(blocked.status).toBe(429)
    expect(blocked.body.quota).toMatchObject({ used: 80, remaining: 0, period: null })
    expect(fetchMock).toHaveBeenCalledTimes(80)

    // 1 ms before 32 days after the first request: still blocked.
    vi.setSystemTime(new Date(start + ROLLING_WINDOW_MS - 1))
    const stillBlocked = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(stillBlocked.status).toBe(429)
    expect(fetchMock).toHaveBeenCalledTimes(80)

    // Exactly 32 days after the first request: the oldest slot expires.
    vi.setSystemTime(new Date(start + ROLLING_WINDOW_MS))
    const allowed = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(allowed.status).toBe(200)
    expect(allowed.body.quota).toEqual({
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: new Date(start + 61_000 + ROLLING_WINDOW_MS).toISOString(),
      period: null,
      corrupted: false,
    })
    expect(fetchMock).toHaveBeenCalledTimes(81)
  })

  it('rolls off individual requests after 32 days from each request timestamp', async () => {
    const { env } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.parse('2027-01-10T00:00:00.000Z')

    vi.setSystemTime(new Date(start))
    expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(200)

    // Second request 61s later (cache expired) so timestamps differ.
    vi.setSystemTime(new Date(start + 61_000))
    expect((await callWorker(env, '/flights?direction=departure&iata=HND')).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // 32 days after the first request, it expires: used drops from 2 to 1
    // before consuming, then becomes 2 again with the new request.
    vi.setSystemTime(new Date(start + ROLLING_WINDOW_MS))
    const quotaBefore = await callWorker(env, '/quota')
    expect(quotaBefore.body).toEqual({
      limit: 80,
      used: 1,
      remaining: 79,
      resetAt: new Date(start + 61_000 + ROLLING_WINDOW_MS).toISOString(),
      period: null,
      corrupted: false,
    })
    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(200)
    expect(res.body.quota).toMatchObject({
      used: 2,
      remaining: 78,
      resetAt: new Date(start + 61_000 + ROLLING_WINDOW_MS).toISOString(),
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

    const stored = fake.data.get('quotaState') as { version: number; requests: number[] }
    expect(stored.version).toBe(2)
    expect(stored.requests).toHaveLength(80)
    expect(stored.requests.every((ts) => ts === now.getTime())).toBe(true)
    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ limit: 80, used: 80, remaining: 0 })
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
        resetAt: new Date(now.getTime() + ROLLING_WINDOW_MS).toISOString(),
        period: null,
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
    expect(missingKey.body).toEqual({ error: 'server is not configured' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // No extra consumption happened.
    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 1, remaining: 79 })
  })
})

describe('flight-board proxy corrupt and legacy DO state', () => {
  it('fails closed on corrupt stored state: /quota and /flights deny, upstream not called, never auto-resets', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)

    const corruptCases: unknown[] = [
      'garbage',
      { version: 2, requests: [1, Number.NaN] },
      { version: 2, requests: [-5] },
      { version: 2, corrupted: true, requests: [] },
    ]
    const expectedCorruptQuota = {
      limit: 80,
      used: 80,
      remaining: 0,
      resetAt: null,
      period: null,
      corrupted: true,
    }

    let offset = 0
    for (const corrupt of corruptCases) {
      vi.setSystemTime(new Date(now.getTime() + offset * 40 * DAY))
      offset += 1
      fake.data.set('quotaState', corrupt)

      const quota = await callWorker(env, '/quota')
      expect(quota.status).toBe(200)
      expect(quota.body).toEqual(expectedCorruptQuota)

      const flight = await callWorker(env, '/flights?direction=departure&iata=HND')
      expect(flight.status).toBe(429)
      expect(flight.body).toEqual({
        error: 'monthly_quota_exceeded',
        quota: expectedCorruptQuota,
      })
      expect(fetchMock).not.toHaveBeenCalled()

      // The corrupt marker is persisted so it never heals by itself.
      expect(fake.data.get('quotaState')).toEqual({
        version: 2,
        corrupted: true,
        requests: [],
      })

      // Even far in the future it stays fail-closed (no automatic reset).
      vi.setSystemTime(new Date(now.getTime() + offset * 400 * DAY))
      const laterQuota = await callWorker(env, '/quota')
      expect(laterQuota.body).toEqual(expectedCorruptQuota)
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
      period: null,
      corrupted: true,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('preserves legacy { period, used } state instead of resetting it (migrates to 32-day timestamps)', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    const now = new Date('2027-01-15T12:00:00.000Z')
    vi.setSystemTime(now)
    fake.data.set('quotaState', { period: '2026-12', used: 79 })

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toEqual({
      limit: 80,
      used: 79,
      remaining: 1,
      resetAt: new Date(now.getTime() + ROLLING_WINDOW_MS).toISOString(),
      period: null,
      corrupted: false,
    })

    const allowed = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(allowed.status).toBe(200)
    expect(allowed.body.quota).toMatchObject({ used: 80, remaining: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Same direction would hit the cache; use the other direction (or expire
    // the cache) to verify the preserved legacy usage blocks further requests.
    vi.setSystemTime(new Date(now.getTime() + SHORT_CACHE_TTL_MS))
    const blocked = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(blocked.status).toBe(429)
    expect(blocked.body.quota).toMatchObject({
      used: 80,
      remaining: 0,
      resetAt: new Date(now.getTime() + ROLLING_WINDOW_MS).toISOString(),
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // The synthesized legacy timestamps expire 32 days after migration.
    vi.setSystemTime(new Date(now.getTime() + ROLLING_WINDOW_MS))
    const afterWindow = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(afterWindow.status).toBe(200)
    expect(afterWindow.body.quota).toMatchObject({
      used: 1,
      remaining: 79,
      resetAt: new Date(now.getTime() + 2 * ROLLING_WINDOW_MS).toISOString(),
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps a small legacy used count and continues from it', async () => {
    const { env, fake } = createEnv()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-15T12:00:00.000Z'))
    fake.data.set('quotaState', { period: '2027-01', used: 5 })

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(200)
    expect(res.body.quota).toMatchObject({ used: 6, remaining: 74, corrupted: false })
  })
})

describe('flight-board proxy upstream failure handling', () => {
  it('does not retry when upstream returns non-2xx and still counts the request (not cached)', async () => {
    const { env } = createEnv()
    upstreamHandler = async () =>
      new FakeResponse(JSON.stringify({ error: 'rate limited' }), { status: 500 })

    const res = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(res.status).toBe(502)
    expect(res.body).toMatchObject({
      error: 'upstream status 500',
      quota: { limit: 80, used: 1, remaining: 79, period: null, corrupted: false },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(upstreamCalls).toHaveLength(1)

    // Failure is not cached: a retry within 60s consumes again and fails again.
    const retry = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(retry.status).toBe(502)
    expect(retry.body.quota).toMatchObject({ used: 2, remaining: 78 })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 2, remaining: 78 })
  })

  it('does not retry when the upstream fetch throws and still counts the request', async () => {
    const { env } = createEnv()
    upstreamHandler = async () => {
      throw new Error('network down')
    }

    const res = await callWorker(env, '/flights?direction=arrival&iata=HND')
    expect(res.status).toBe(502)
    expect(res.body).toMatchObject({
      error: 'upstream request failed',
      quota: { limit: 80, used: 1, remaining: 79 },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const quota = await callWorker(env, '/quota')
    expect(quota.body).toMatchObject({ used: 1, remaining: 79 })
  })

  it('returns 502 with quota on invalid JSON or unexpected upstream shape, without retry', async () => {
    const { env } = createEnv()
    upstreamHandler = async () => new FakeResponse('not json', { status: 200 })

    const invalidJson = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(invalidJson.status).toBe(502)
    expect(invalidJson.body).toMatchObject({
      error: 'upstream returned invalid JSON',
      quota: { used: 1, remaining: 79 },
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    upstreamHandler = async () =>
      new FakeResponse(JSON.stringify({ data: { not: 'an array' } }), { status: 200 })
    const badShape = await callWorker(env, '/flights?direction=departure&iata=HND')
    expect(badShape.status).toBe(502)
    expect(badShape.body).toMatchObject({
      error: 'unexpected upstream response',
      quota: { used: 2, remaining: 78 },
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
      error: 'upstream request failed',
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: new Date(now.getTime() + ROLLING_WINDOW_MS).toISOString(),
        period: null,
        corrupted: false,
      },
    })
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
      error: 'upstream returned invalid JSON',
      quota: {
        limit: 80,
        used: 1,
        remaining: 79,
        resetAt: new Date(now.getTime() + ROLLING_WINDOW_MS).toISOString(),
        period: null,
        corrupted: false,
      },
    })
    // No automatic retry and the failure is not cached.
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(upstreamCalls).toHaveLength(1)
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
