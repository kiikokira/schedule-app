import {
  HARD_REQUEST_LIMIT,
  applyConsume,
  normalizeState,
  quotaFromState,
} from './quotaCore.js'

const HND = 'HND'
const DIRECTIONS = new Set(['departure', 'arrival'])
const UPSTREAM_URL = 'https://api.aviationstack.com/v1/flights'
const QUOTA_STATE_KEY = 'quotaState'
const QUOTA_DO_NAME = 'global'
const DO_BASE_URL = 'https://flight-board-quota.internal'

// Successful `/flights` responses are cached per direction in DO memory for
// 60 seconds. Cache hits consume no quota and make no upstream request.
export const SHORT_CACHE_TTL_MS = 60_000
// A hung upstream request is aborted after 8 seconds (returns 502, no retry).
export const UPSTREAM_TIMEOUT_MS = 8_000

function json(body, status = 200, origin = '*') {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': origin,
      'cache-control': 'no-store',
      vary: 'Origin',
    },
  })
}

function resolveOrigin(env = {}) {
  const configured = typeof env.ALLOWED_ORIGIN === 'string' ? env.ALLOWED_ORIGIN.trim() : ''
  return configured || '*'
}

function hasQuotaBinding(env = {}) {
  return (
    !!env.QUOTA &&
    typeof env.QUOTA.idFromName === 'function' &&
    typeof env.QUOTA.get === 'function'
  )
}

async function callQuotaService(env, path, init) {
  const id = env.QUOTA.idFromName(QUOTA_DO_NAME)
  const stub = env.QUOTA.get(id)
  const response = await stub.fetch(`${DO_BASE_URL}${path}`, init)
  if (!response || !response.ok) {
    const status = response ? response.status : 'unknown'
    throw new Error(`quota service responded with ${status}`)
  }
  return response.json()
}

function isValidQuotaObject(quota) {
  return !!quota && typeof quota === 'object'
}

/**
 * Durable Object holding the rolling-window quota state
 * `{ version: 2, requests: number[] }` for the single global counter, plus an
 * in-memory (best effort, non-persistent) 60-second response cache per
 * direction. All reads/writes happen inside `storage.transaction` so
 * concurrent requests are serialized and can never consume past the limit.
 */
export class QuotaCounter {
  constructor(state, env) {
    this.state = state
    this.env = env
    // direction -> { data: unknown[], expiresAt: number }
    this.shortCache = new Map()
  }

  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/consume') {
      const direction = (url.searchParams.get('direction') || '').trim().toLowerCase()
      if (!DIRECTIONS.has(direction)) {
        return json({ error: 'invalid direction' }, 400)
      }
      return json(await this.consume(direction))
    }
    if (url.pathname === '/cache') {
      let body
      try {
        body = await request.json()
      } catch {
        return json({ error: 'invalid json' }, 400)
      }
      const direction =
        body && typeof body.direction === 'string' ? body.direction.trim().toLowerCase() : ''
      if (!DIRECTIONS.has(direction) || !Array.isArray(body.data)) {
        return json({ error: 'invalid cache payload' }, 400)
      }
      this.storeCache(direction, body.data)
      return json({ ok: true })
    }
    if (url.pathname === '/quota') {
      return json(await this.readQuota())
    }
    return json({ error: 'not found' }, 404)
  }

  async runTransaction(callback) {
    let result
    await this.state.storage.transaction(async (txn) => {
      result = await callback(txn)
    })
    return result
  }

  getCached(direction, nowMs) {
    const entry = this.shortCache.get(direction)
    if (!entry) return null
    if (nowMs >= entry.expiresAt) {
      this.shortCache.delete(direction)
      return null
    }
    return entry
  }

  storeCache(direction, data) {
    this.shortCache.set(direction, {
      data,
      expiresAt: Date.now() + SHORT_CACHE_TTL_MS,
    })
  }

  /**
   * Atomically checks the short cache and, on a miss, consumes one request
   * from the rolling 32-day window. Cache hits consume nothing and make no
   * upstream call; corrupt state is denied (fail closed, never auto-reset).
   */
  async consume(direction) {
    return this.runTransaction(async (txn) => {
      const now = new Date()
      const stored = await txn.get(QUOTA_STATE_KEY)
      const normalized = normalizeState(stored, now, HARD_REQUEST_LIMIT)
      if (normalized.corrupted) {
        // Fail closed even if a cache entry exists: corrupt state is never
        // served and is never auto-reset.
        await txn.put(QUOTA_STATE_KEY, normalized)
        return {
          allowed: false,
          quota: quotaFromState(normalized, now, HARD_REQUEST_LIMIT),
        }
      }
      const cached = this.getCached(direction, now.getTime())
      if (cached) {
        return {
          cached: true,
          data: cached.data,
          quota: quotaFromState(normalized, now, HARD_REQUEST_LIMIT),
        }
      }
      const applied = applyConsume(normalized, now, HARD_REQUEST_LIMIT)
      await txn.put(QUOTA_STATE_KEY, applied.state)
      return { allowed: applied.allowed, quota: applied.quota }
    })
  }

  /** Reads quota without consuming; persists normalization/legacy migration. */
  async readQuota() {
    return this.runTransaction(async (txn) => {
      const now = new Date()
      const stored = await txn.get(QUOTA_STATE_KEY)
      const normalized = normalizeState(stored, now, HARD_REQUEST_LIMIT)
      if (JSON.stringify(stored) !== JSON.stringify(normalized)) {
        await txn.put(QUOTA_STATE_KEY, normalized)
      }
      return quotaFromState(normalized, now, HARD_REQUEST_LIMIT)
    })
  }
}

async function handleQuota(env, origin) {
  if (!hasQuotaBinding(env)) {
    return json({ error: 'server is not configured' }, 500, origin)
  }
  let quota
  try {
    quota = await callQuotaService(env, '/quota', { method: 'GET' })
  } catch {
    return json({ error: 'quota service unavailable' }, 503, origin)
  }
  if (!isValidQuotaObject(quota)) {
    return json({ error: 'quota service unavailable' }, 503, origin)
  }
  // `/quota` returns the quota object directly:
  // { limit, used, remaining, resetAt, period, corrupted }.
  return json(quota, 200, origin)
}

async function handleFlights(url, env, origin) {
  const direction = (url.searchParams.get('direction') || '').trim().toLowerCase()
  const rawIata = url.searchParams.get('iata')
  const iata = (rawIata === null ? HND : rawIata).trim().toUpperCase()

  if (!DIRECTIONS.has(direction)) {
    return json({ error: 'invalid direction' }, 400, origin)
  }
  if (iata !== HND) {
    return json({ error: 'only HND is supported' }, 400, origin)
  }

  // Configuration is checked BEFORE consuming quota: a misconfigured server
  // never burns the rolling allowance or calls upstream.
  const apiKey =
    typeof env.AVIATIONSTACK_API_KEY === 'string' ? env.AVIATIONSTACK_API_KEY.trim() : ''
  if (!apiKey) {
    return json({ error: 'server is not configured' }, 500, origin)
  }
  if (!hasQuotaBinding(env)) {
    return json({ error: 'server is not configured' }, 500, origin)
  }

  // The DO atomically checks the 60s per-direction cache first, then consumes.
  let consumeResult
  try {
    consumeResult = await callQuotaService(
      env,
      `/consume?direction=${encodeURIComponent(direction)}`,
      { method: 'POST' },
    )
  } catch {
    // Fail closed: if the quota service is unavailable, do not call upstream.
    return json({ error: 'quota service unavailable' }, 503, origin)
  }
  if (!consumeResult || !isValidQuotaObject(consumeResult.quota)) {
    return json({ error: 'quota service unavailable' }, 503, origin)
  }

  if (consumeResult.cached === true) {
    if (!Array.isArray(consumeResult.data)) {
      return json({ error: 'quota service unavailable' }, 503, origin)
    }
    // Cache hit: no quota consumed, no upstream call.
    return json(
      { data: consumeResult.data, quota: consumeResult.quota, cached: true },
      200,
      origin,
    )
  }

  if (typeof consumeResult.allowed !== 'boolean') {
    return json({ error: 'quota service unavailable' }, 503, origin)
  }

  const { allowed, quota } = consumeResult
  if (!allowed) {
    return json({ error: 'monthly_quota_exceeded', quota }, 429, origin)
  }

  const directionParam = direction === 'departure' ? 'dep_iata' : 'arr_iata'
  const upstream = new URL(UPSTREAM_URL)
  upstream.searchParams.set('access_key', apiKey)
  upstream.searchParams.set(directionParam, HND)
  upstream.searchParams.set('limit', '100')

  // Single upstream request with an 8s timeout, no retries, no pagination.
  // The timer stays armed while the response body is read/parsed, so a hung
  // body is also aborted after 8s. A failure still counts against the rolling
  // quota (conservative; the request was already consumed).
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)
  let payload
  try {
    let upstreamResponse
    try {
      upstreamResponse = await fetch(upstream.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
    } catch {
      return json({ error: 'upstream request failed', quota }, 502, origin)
    }

    if (!upstreamResponse || !upstreamResponse.ok) {
      const status = upstreamResponse ? upstreamResponse.status : 'unknown'
      return json({ error: `upstream status ${status}`, quota }, 502, origin)
    }

    try {
      payload = await upstreamResponse.json()
    } catch {
      return json({ error: 'upstream returned invalid JSON', quota }, 502, origin)
    }
    if (!payload || !Array.isArray(payload.data)) {
      return json({ error: 'unexpected upstream response', quota }, 502, origin)
    }
  } finally {
    clearTimeout(timeoutId)
  }

  // Cache the successful raw response data in DO memory (best effort).
  try {
    await callQuotaService(env, '/cache', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ direction, data: payload.data }),
    })
  } catch {
    // Best effort: a cache write failure never fails the request.
  }

  return json({ data: payload.data, quota }, 200, origin)
}

export default {
  async fetch(request, env = {}) {
    const origin = resolveOrigin(env)

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': origin,
          'access-control-allow-methods': 'GET, OPTIONS',
          'access-control-allow-headers': 'Accept, Content-Type',
          'cache-control': 'no-store',
          vary: 'Origin',
        },
      })
    }

    if (request.method !== 'GET') {
      return json({ error: 'method not allowed' }, 405, origin)
    }

    const url = new URL(request.url)
    if (url.pathname.endsWith('/quota')) {
      return handleQuota(env, origin)
    }
    if (url.pathname.endsWith('/flights')) {
      return handleFlights(url, env, origin)
    }
    return json({ error: 'not found' }, 404, origin)
  },
}
