import {
  HARD_REQUEST_LIMIT,
  applyConsume,
  normalizeState,
  quotaFromState,
} from './quotaCore.js'
import {
  HANEDA_API_URL,
  HANEDA_UPSTREAM_ERROR_BODY,
  LOGO_PROXY_PREFIX,
  fetchHanedaOfficialFlights,
  handleHanedaLogo,
  resetHanedaCaches,
  resetHanedaLogoCache,
  resetHanedaOfficialCaches,
  rewriteAirlineLogoUrlsToProxy,
} from './hanedaOfficial.js'

export {
  HANEDA_API_URL,
  HANEDA_UPSTREAM_ERROR_BODY,
  LOGO_PROXY_PREFIX,
  resetHanedaCaches,
  resetHanedaLogoCache,
  resetHanedaOfficialCaches,
}

const HND = 'HND'
const DIRECTIONS = new Set(['departure', 'arrival'])
const UPSTREAM_URL = 'https://api.apilayer.net/aviationstack/v1/flights'
const QUOTA_STATE_KEY = 'quotaState'
const QUOTA_DO_NAME = 'global'
const DO_BASE_URL = 'https://flight-board-quota.internal'

// Successful `/flights` responses are cached per direction in DO memory for
// 60 seconds. Cache hits consume no quota and make no upstream request.
export const SHORT_CACHE_TTL_MS = 60_000
// A hung upstream request is aborted after 8 seconds (returns 502, no retry).
export const UPSTREAM_TIMEOUT_MS = 8_000

// Safe Japanese messages for every public error classification. These never
// include upstream raw messages (which may echo request details/secrets).
export const AVIATIONSTACK_ERROR_MESSAGES = Object.freeze({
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

const SAFE_UPSTREAM_CODE_PATTERN = /^[a-z0-9_]{1,64}$/i

function sanitizeUpstreamCode(code) {
  if (typeof code !== 'string') return null
  const trimmed = code.trim()
  return SAFE_UPSTREAM_CODE_PATTERN.test(trimmed) ? trimmed : null
}

function extractUpstreamErrorCode(payload) {
  if (!payload || typeof payload !== 'object') return undefined
  const error = payload.error
  if (!error || typeof error !== 'object') return undefined
  return typeof error.code === 'string' ? error.code : undefined
}

/**
 * Pure mapping from an Aviationstack HTTP status and optional `error.code`
 * to a safe public error classification.
 */
export function classifyAviationstackError(httpStatus, apiErrorCode) {
  const code = typeof apiErrorCode === 'string' ? apiErrorCode.trim().toLowerCase() : ''
  const status = typeof httpStatus === 'number' && Number.isFinite(httpStatus) ? httpStatus : 0

  switch (code) {
    case 'invalid_access_key':
    case 'missing_access_key':
      return 'INVALID_API_KEY'
    case 'inactive_user':
      return 'INACTIVE_ACCOUNT'
    case 'function_access_restricted':
    case 'https_access_restricted':
      return 'PLAN_RESTRICTED'
    case 'usage_limit_reached':
    case 'rate_limit_reached':
      return 'API_RATE_LIMIT'
    case 'internal_error':
      return 'UPSTREAM_SERVER_ERROR'
    default:
      break
  }

  if (status === 401 && !code) return 'INVALID_API_KEY'
  if (status === 403 && !code) return 'PLAN_RESTRICTED'
  if (status === 429) return 'API_RATE_LIMIT'
  if (status >= 500) return 'UPSTREAM_SERVER_ERROR'
  return 'UNKNOWN_ERROR'
}

function createUpstreamErrorBody(classification, quota, extras = {}) {
  const body = {
    error: classification,
    message:
      AVIATIONSTACK_ERROR_MESSAGES[classification] || AVIATIONSTACK_ERROR_MESSAGES.UNKNOWN_ERROR,
    quota,
  }
  if (typeof extras.upstreamStatus === 'number' && Number.isFinite(extras.upstreamStatus)) {
    body.upstreamStatus = extras.upstreamStatus
  }
  const safeCode = sanitizeUpstreamCode(extras.upstreamCode)
  if (safeCode) {
    body.upstreamCode = safeCode
  }
  return body
}

function logUpstreamDiagnostic({
  direction,
  startedAt,
  upstreamStatus,
  contentType,
  timedOut,
  jsonParsed,
  upstreamCode,
  classification,
  hasData,
}) {
  const diagnostic = {
    event: 'aviationstack_upstream',
    direction,
    durationMs: Math.max(0, Date.now() - startedAt),
    upstreamStatus:
      typeof upstreamStatus === 'number' && Number.isFinite(upstreamStatus) ? upstreamStatus : null,
    contentType: typeof contentType === 'string' ? contentType.slice(0, 128) : null,
    timeout: Boolean(timedOut),
    jsonParsed: Boolean(jsonParsed),
    upstreamCode: sanitizeUpstreamCode(upstreamCode),
    classification: classification || null,
    hasData: Boolean(hasData),
  }
  console.warn(JSON.stringify(diagnostic))
}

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
 * Durable Object holding the monthly (JST calendar month) quota state
 * `{ version: 3, month: 'YYYY-MM', used: number }` for the single global
 * counter, plus an in-memory (best effort, non-persistent) 60-second response
 * cache per direction. All reads/writes happen inside `storage.transaction` so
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
   * from the current JST calendar month. Cache hits consume nothing and make
   * no upstream call; corrupt state is denied (fail closed, never auto-reset).
   * Migration to v3 / month rollover is persisted inside the transaction.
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
        if (JSON.stringify(stored) !== JSON.stringify(normalized)) {
          await txn.put(QUOTA_STATE_KEY, normalized)
        }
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
  // never burns the monthly allowance or calls upstream.
  const apiKey =
    typeof env.AVIATIONSTACK_API_KEY === 'string' ? env.AVIATIONSTACK_API_KEY.trim() : ''
  if (!apiKey) {
    return json(
      {
        error: 'MISSING_API_KEY',
        message: AVIATIONSTACK_ERROR_MESSAGES.MISSING_API_KEY,
      },
      500,
      origin,
    )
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
  // `limit` is intentionally omitted: Aviationstack's default page size is
  // 100 flights, and omitting it avoids free-plan parameter restrictions.

  // Single upstream request with an 8s timeout, no retries, no pagination.
  // The timer stays armed while the response body is read/parsed, so a hung
  // body is also aborted after 8s. A failure still counts against the monthly
  // quota (conservative; the request was already consumed).
  const startedAt = Date.now()
  const controller = new AbortController()
  let timedOut = false
  let rejectOnTimeout
  const timeoutPromise = new Promise((_, reject) => {
    rejectOnTimeout = reject
  })
  // Avoid unhandled rejection if the timeout fires after a race settles.
  timeoutPromise.catch(() => {})
  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
    rejectOnTimeout(new Error('upstream timeout'))
  }, UPSTREAM_TIMEOUT_MS)

  let upstreamStatus = null
  let contentType = null
  let jsonParsed = false
  let hasData = false
  let upstreamCode = null
  let payload
  try {
    let upstreamResponse
    try {
      upstreamResponse = await Promise.race([
        fetch(upstream.toString(), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        }),
        timeoutPromise,
      ])
    } catch {
      const classification = timedOut ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_NETWORK_ERROR'
      logUpstreamDiagnostic({
        direction,
        startedAt,
        upstreamStatus,
        contentType,
        timedOut,
        jsonParsed,
        upstreamCode,
        classification,
        hasData,
      })
      return json(createUpstreamErrorBody(classification, quota), 502, origin)
    }

    if (!upstreamResponse) {
      const classification = 'INVALID_RESPONSE'
      logUpstreamDiagnostic({
        direction,
        startedAt,
        upstreamStatus,
        contentType,
        timedOut,
        jsonParsed,
        upstreamCode,
        classification,
        hasData,
      })
      return json(createUpstreamErrorBody(classification, quota), 502, origin)
    }

    if (typeof upstreamResponse.status === 'number') {
      upstreamStatus = upstreamResponse.status
    }
    const rawContentType =
      upstreamResponse.headers && typeof upstreamResponse.headers.get === 'function'
        ? upstreamResponse.headers.get('content-type')
        : null
    contentType = typeof rawContentType === 'string' ? rawContentType.slice(0, 128) : null

    const ok =
      typeof upstreamResponse.ok === 'boolean'
        ? upstreamResponse.ok
        : typeof upstreamStatus === 'number' && upstreamStatus >= 200 && upstreamStatus < 300

    if (!ok) {
      // Non-2xx: optionally parse the error JSON to classify the failure.
      // Never return or log the raw body/message.
      let errorPayload = null
      try {
        errorPayload = await Promise.race([upstreamResponse.json(), timeoutPromise])
        jsonParsed = true
      } catch {
        if (timedOut) {
          const classification = 'UPSTREAM_TIMEOUT'
          logUpstreamDiagnostic({
            direction,
            startedAt,
            upstreamStatus,
            contentType,
            timedOut,
            jsonParsed,
            upstreamCode,
            classification,
            hasData,
          })
          return json(
            createUpstreamErrorBody(classification, quota, { upstreamStatus }),
            502,
            origin,
          )
        }
      }

      const rawCode = extractUpstreamErrorCode(errorPayload)
      upstreamCode = sanitizeUpstreamCode(rawCode)
      const classification = classifyAviationstackError(upstreamStatus, rawCode)
      logUpstreamDiagnostic({
        direction,
        startedAt,
        upstreamStatus,
        contentType,
        timedOut,
        jsonParsed,
        upstreamCode,
        classification,
        hasData,
      })
      return json(
        createUpstreamErrorBody(classification, quota, { upstreamStatus, upstreamCode }),
        502,
        origin,
      )
    }

    try {
      payload = await Promise.race([upstreamResponse.json(), timeoutPromise])
      jsonParsed = true
    } catch {
      const classification = timedOut ? 'UPSTREAM_TIMEOUT' : 'INVALID_RESPONSE'
      logUpstreamDiagnostic({
        direction,
        startedAt,
        upstreamStatus,
        contentType,
        timedOut,
        jsonParsed,
        upstreamCode,
        classification,
        hasData,
      })
      return json(
        createUpstreamErrorBody(classification, quota, { upstreamStatus }),
        502,
        origin,
      )
    }

    // HTTP 200 can still carry an Aviationstack error object.
    if (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      payload.error
    ) {
      const rawCode = extractUpstreamErrorCode(payload)
      upstreamCode = sanitizeUpstreamCode(rawCode)
      const classification = classifyAviationstackError(upstreamStatus, rawCode)
      logUpstreamDiagnostic({
        direction,
        startedAt,
        upstreamStatus,
        contentType,
        timedOut,
        jsonParsed,
        upstreamCode,
        classification,
        hasData,
      })
      return json(
        createUpstreamErrorBody(classification, quota, { upstreamStatus, upstreamCode }),
        502,
        origin,
      )
    }

    if (!payload || !Array.isArray(payload.data)) {
      const classification = 'INVALID_RESPONSE'
      logUpstreamDiagnostic({
        direction,
        startedAt,
        upstreamStatus,
        contentType,
        timedOut,
        jsonParsed,
        upstreamCode,
        classification,
        hasData,
      })
      return json(
        createUpstreamErrorBody(classification, quota, { upstreamStatus }),
        502,
        origin,
      )
    }

    hasData = payload.data.length > 0
    logUpstreamDiagnostic({
      direction,
      startedAt,
      upstreamStatus,
      contentType,
      timedOut,
      jsonParsed,
      upstreamCode,
      classification: null,
      hasData,
    })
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

async function handleHanedaFlights(url, origin) {
  const direction = (url.searchParams.get('direction') || '').trim().toLowerCase()
  if (!DIRECTIONS.has(direction)) {
    return json({ error: 'invalid direction' }, 400, origin)
  }

  const startedAt = Date.now()
  try {
    const result = await fetchHanedaOfficialFlights(direction)
    if (!result.cached) {
      console.warn(
        JSON.stringify({
          event: 'haneda_official_upstream',
          direction,
          status: result.upstreamStatus,
          durationMs: Math.max(0, Date.now() - startedAt),
          jsonOk: true,
          errorClass: null,
        }),
      )
    }
    const body = {
      data: rewriteAirlineLogoUrlsToProxy(result.data, url.origin),
      sourceUpdatedAt: result.sourceUpdatedAt,
    }
    if (result.cached) body.cached = true
    return json(body, 200, origin)
  } catch (error) {
    const errorClass =
      error && typeof error.errorClass === 'string' ? error.errorClass : 'UPSTREAM_SERVER_ERROR'
    const status =
      error && typeof error.status === 'number' && Number.isFinite(error.status)
        ? error.status
        : null
    console.warn(
      JSON.stringify({
        event: 'haneda_official_upstream',
        direction,
        status,
        durationMs: Math.max(0, Date.now() - startedAt),
        jsonOk: Boolean(error && error.jsonOk),
        errorClass,
      }),
    )
    return json({ ...HANEDA_UPSTREAM_ERROR_BODY }, 502, origin)
  }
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
    const logoIndex = url.pathname.indexOf(LOGO_PROXY_PREFIX)
    if (logoIndex >= 0) {
      const file = url.pathname.slice(logoIndex + LOGO_PROXY_PREFIX.length)
      return handleHanedaLogo(file, origin)
    }
    if (url.pathname.endsWith('/haneda/flights')) {
      return handleHanedaFlights(url, origin)
    }
    if (url.pathname.endsWith('/flights')) {
      return handleFlights(url, env, origin)
    }
    return json({ error: 'not found' }, 404, origin)
  },
}
