// Official Haneda Airport public flight-board source helpers.
//
// The Haneda Airport website exposes a public JSON search endpoint and
// bilingual static city/company lookup lists. This module normalizes those
// responses into the app's FlightRecord shape, with short-lived module-level
// caches so repeated requests stay polite (one pair of POSTs per direction per
// 60 seconds, static lookup lists cached for 24 hours).

export const HANEDA_API_URL = 'https://www.tokyo-haneda.com/app/api/v2/flight/search'

export const HANEDA_CITY_LIST_URLS = Object.freeze({
  domestic:
    'https://www.tokyo-haneda.com/site_resource/flight/data/dms/city_list_search.json',
  international:
    'https://www.tokyo-haneda.com/site_resource/flight/data/int/city_list_search.json',
})

export const HANEDA_COMPANY_LIST_URLS = Object.freeze({
  domestic:
    'https://www.tokyo-haneda.com/site_resource/flight/data/dms/company_list_search.json',
  international:
    'https://www.tokyo-haneda.com/site_resource/flight/data/int/company_list_search.json',
})

export const HANEDA_STATIC_CACHE_TTL_MS = 24 * 60 * 60 * 1000
export const HANEDA_FLIGHT_CACHE_TTL_MS = 60_000
export const HANEDA_TIMEOUT_MS = 10_000

export const HANEDA_OFFICIAL_BASE_URL = 'https://www.tokyo-haneda.com'
export const HANEDA_LOGO_PATH_PREFIX = '/site_resource/flight/img/logo/'

const HANEDA_LOGO_HOSTS = new Set(['www.tokyo-haneda.com', 'tokyo-haneda.com'])

/**
 * Validates/normalizes a primary airline `icon_url` from the official source.
 * Accepts only relative paths under `/site_resource/flight/img/logo/` or
 * https URLs on `www.tokyo-haneda.com`/`tokyo-haneda.com` with that path
 * prefix. Relative paths become absolute on `www.tokyo-haneda.com`; query,
 * hash and credentials are stripped. Anything else is null (never invented).
 */
export function normalizeAirlineLogoUrl(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  // Relative inputs must be root-relative logo paths; absolute inputs are
  // validated by host/protocol below (e.g. protocol-relative `//host/...`
  // and http URLs fail here).
  if (
    !/^https:\/\//i.test(trimmed) &&
    !trimmed.startsWith(HANEDA_LOGO_PATH_PREFIX)
  ) {
    return null
  }
  let url
  try {
    url = new URL(trimmed, HANEDA_OFFICIAL_BASE_URL)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (!HANEDA_LOGO_HOSTS.has(url.hostname.toLowerCase())) return null
  if (!url.pathname.startsWith(HANEDA_LOGO_PATH_PREFIX)) return null
  return `${url.origin}${url.pathname}`
}

export const HANEDA_UPSTREAM_ERROR_BODY = Object.freeze({
  error: 'UPSTREAM_SERVER_ERROR',
  message:
    '羽田空港公式サイトのデータを取得できませんでした。暫くしてから再度お試しください。',
})

const JST_OFFSET_MS = 9 * 60 * 60 * 1000

function isObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Trims an optional source string. Empty strings and the site's "-" sentinel
 * are treated as missing (null).
 */
function cleanText(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed === '-') return null
  return trimmed
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

/** JST service-date key (`YYYYMMDD`) for `now`. */
export function jstDateKey(now = new Date()) {
  const ms = now instanceof Date ? now.getTime() : new Date(now).getTime()
  if (!Number.isFinite(ms)) {
    throw new RangeError('Invalid date supplied for JST date key')
  }
  const shifted = new Date(ms + JST_OFFSET_MS)
  return `${shifted.getUTCFullYear()}${pad2(shifted.getUTCMonth() + 1)}${pad2(
    shifted.getUTCDate(),
  )}`
}

/**
 * Normalizes official source dates (`YYYYMMDD`, `YYYY/MM/DD`, `YYYY-MM-DD`)
 * to `YYYY-MM-DD`, or null when invalid.
 */
export function normalizeOfficialDateKey(value) {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})[\/-]?(\d{2})[\/-]?(\d{2})$/.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const check = new Date(Date.UTC(year, month - 1, day))
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null
  }
  return `${match[1]}-${match[2]}-${match[3]}`
}

/**
 * Converts an official local Haneda date + `HH:mm` clock into a true JST
 * instant ISO string (`...Z`). Hours 24+ roll into the next day naturally.
 */
export function parseJstDateTime(dateValue, timeValue) {
  const dateKey = normalizeOfficialDateKey(dateValue)
  const clock = cleanText(timeValue)
  if (!dateKey || !clock) return null
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock)
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 47 || minute > 59) return null
  const [year, month, day] = dateKey.split('-').map(Number)
  const ms = Date.UTC(year, month - 1, day, hour - 9, minute, 0, 0)
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toISOString()
}

/**
 * Parses the response `date.date` value (`YYYY/MM/DD HH:mm:ss`, Asia/Tokyo)
 * into an ISO instant, or null when invalid.
 */
export function parseOfficialUpdatedAt(value) {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})[\/-](\d{2})[\/-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(
    value.trim(),
  )
  if (!match) return null
  const dateKey = normalizeOfficialDateKey(`${match[1]}-${match[2]}-${match[3]}`)
  if (!dateKey) return null
  const hour = Number(match[4])
  const minute = Number(match[5])
  const second = Number(match[6])
  if (hour > 23 || minute > 59 || second > 59) return null
  const [year, month, day] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day, hour - 9, minute, second, 0)).toISOString()
}

function collectCityItems(section, visit) {
  if (!isObject(section) || !Array.isArray(section.items)) return
  for (const item of section.items) {
    if (!isObject(item)) continue
    if (Array.isArray(item.children)) {
      for (const child of item.children) {
        if (isObject(child)) visit(child)
      }
    } else if (item.airportCode || item.value) {
      visit(item)
    }
  }
}

/**
 * Builds `Map<ja area_name text, { code: airportCode||value, ja, en }>` from
 * one or more official city-list payloads (typically domestic + international).
 */
export function buildCityLookup(...cityLists) {
  const lookup = new Map()
  for (const list of cityLists) {
    if (!isObject(list)) continue
    const enByCode = new Map()
    collectCityItems(list.en, (item) => {
      const code = cleanText(item.airportCode) || cleanText(item.value)
      const text = cleanText(item.text)
      if (code && text) enByCode.set(code, text)
    })
    collectCityItems(list.ja, (item) => {
      const ja = cleanText(item.text)
      const code = cleanText(item.airportCode) || cleanText(item.value)
      if (!ja || !code) return
      lookup.set(ja, {
        code,
        ja,
        en: enByCode.get(code) || null,
      })
    })
  }
  return lookup
}

function listSectionItems(section) {
  return isObject(section) && Array.isArray(section.items) ? section.items : []
}

/**
 * Builds `Map<company value (e.g. JAL), { iata: value02, ja, en }>` from one
 * or more official company-list payloads.
 */
export function buildCompanyLookup(...companyLists) {
  const lookup = new Map()
  for (const list of companyLists) {
    if (!isObject(list)) continue
    const jaByValue = new Map()
    const enByValue = new Map()
    for (const item of listSectionItems(list.ja)) {
      if (!isObject(item)) continue
      const value = cleanText(item.value)
      if (!value) continue
      jaByValue.set(value, {
        ja: cleanText(item.text),
        iata: cleanText(item.value02),
      })
    }
    for (const item of listSectionItems(list.en)) {
      if (!isObject(item)) continue
      const value = cleanText(item.value)
      if (!value) continue
      enByValue.set(value, {
        en: cleanText(item.text),
        iata: cleanText(item.value02),
      })
    }
    const values = new Set([...jaByValue.keys(), ...enByValue.keys()])
    for (const value of values) {
      const ja = jaByValue.get(value)
      const en = enByValue.get(value)
      lookup.set(value, {
        iata: (en && en.iata) || (ja && ja.iata) || null,
        ja: (ja && ja.ja) || null,
        en: (en && en.en) || null,
      })
    }
  }
  return lookup
}

const SPECIAL_STATUS_TEXT = new Map([
  ['搭乗中', 'Boarding'],
  ['搭乗終了', 'FinalBoarding'],
  ['最終搭乗案内', 'FinalBoarding'],
  ['最終搭乗', 'FinalBoarding'],
  ['目的地変更', 'Diverted'],
])

function resolveOfficialStatus(status, direction) {
  const category = (cleanText(isObject(status) ? status.category : null) || '').toLowerCase()
  const text = cleanText(isObject(status) ? status.text : null)

  if (category === 'canceled' || category === 'cancelled') {
    const recognizedText =
      !text || /^(canceled|cancelled)$/i.test(text) || text.toLowerCase() === 'cancelled'
    return { status: 'Cancelled', text, recognizedText }
  }
  if (category === 'arrived') {
    const recognizedText = !text || /^arrived$/i.test(text)
    return { status: 'Arrived', text, recognizedText }
  }
  if (category === 'departed') {
    const value = direction === 'arrival' ? 'Active' : 'Departed'
    const recognizedText = !text || /^(departed|active)$/i.test(text)
    return { status: value, text, recognizedText }
  }
  if (category === 'delayed') {
    const recognizedText = !text || /^delayed$/i.test(text)
    return { status: 'Delayed', text, recognizedText }
  }

  if (text && SPECIAL_STATUS_TEXT.has(text)) {
    return { status: SPECIAL_STATUS_TEXT.get(text), text, recognizedText: true }
  }

  return { status: 'Scheduled', text, recognizedText: false }
}

/** Maps official `status.category`/`status.text` to the app FlightStatus. */
export function mapOfficialStatus(status, direction) {
  return resolveOfficialStatus(status, direction === 'arrival' ? 'arrival' : 'departure').status
}

function extractGate(item) {
  const options = Array.isArray(item && item.options) ? item.options : []
  for (const option of options) {
    if (!isObject(option)) continue
    const type = (cleanText(option.type) || '').toLowerCase()
    const title = cleanText(option.title) || ''
    const matchesType = type === 'gate' || type === 'gatedep'
    const matchesTitle = title.includes('ゲート') || title.includes('搭乗口')
    if (!matchesType && !matchesTitle) continue
    const items = Array.isArray(option.items) ? option.items : []
    const first = items[0]
    return isObject(first) ? cleanText(first.name) : null
  }
  return null
}

function mapFlightType(value) {
  const normalized = (cleanText(value) || '').toLowerCase()
  if (normalized === 'domestic' || normalized === '1') return 'domestic'
  if (normalized === 'international' || normalized === '2') return 'international'
  return 'unknown'
}

/**
 * Pure normalization of one official search-list item into a FlightRecord.
 * Never invents times/positions/boarding state; missing values are null.
 */
export function officialFlightToRecord(item, options = {}) {
  if (!isObject(item)) return null
  const direction = options.direction === 'arrival' ? 'arrival' : 'departure'
  const cityLookup = options.cityLookup
  const companyLookup = options.companyLookup

  const date = isObject(item.date) ? item.date : {}
  const rawDateKey = cleanText(date.key)
  const flightDate = normalizeOfficialDateKey(rawDateKey)

  const airlines = Array.isArray(item.airlines) ? item.airlines.filter(isObject) : []
  const primary = airlines[0] || null
  const airlineRef = cleanText(primary && primary.airline)
  const company =
    airlineRef && companyLookup && typeof companyLookup.get === 'function'
      ? companyLookup.get(airlineRef)
      : null
  const flightNumber = cleanText(primary && primary.flightNumber)
  const flightNumberPrefix = flightNumber
    ? (/^([A-Za-z0-9]{2})/.exec(flightNumber) || [])[1]
    : null
  const airlineName = (company && cleanText(company.en)) || airlineRef || null
  const airlineCode =
    (company && cleanText(company.iata)) ||
    (flightNumberPrefix ? flightNumberPrefix.toUpperCase() : null)

  const codeshareText =
    airlines
      .slice(1)
      .map((airline) => cleanText(airline.flightNumber))
      .filter(Boolean)
      .join(', ') || null

  const areaName = cleanText(item.area_name)
  const city =
    areaName && cityLookup && typeof cityLookup.get === 'function'
      ? cityLookup.get(areaName)
      : null
  const otherCode = city ? cleanText(city.code) || null : areaName
  const otherNameJa = city ? cleanText(city.ja) : null
  const otherNameEn = city ? cleanText(city.en) : null

  const origin = direction === 'departure' ? 'HND' : otherCode
  const destination = direction === 'departure' ? otherCode : 'HND'
  const originNameJa = direction === 'departure' ? null : otherNameJa
  const originNameEn = direction === 'departure' ? null : otherNameEn
  const destinationNameJa = direction === 'departure' ? otherNameJa : null
  const destinationNameEn = direction === 'departure' ? otherNameEn : null

  const onTime = cleanText(item.on_time)
  const scheduledTime = parseJstDateTime(rawDateKey, onTime)
  const changeTime = cleanText(item.change_time)
  const changeDate = cleanText(date.change_date)
  const estimatedTime = changeTime
    ? parseJstDateTime(changeDate || rawDateKey, changeTime)
    : null

  const terminal = cleanText(isObject(item.terminal) ? item.terminal.terminal : null)
  const gate = extractGate(item)

  const statusInfo = resolveOfficialStatus(item.status, direction)
  const statusObject = isObject(item.status) ? item.status : {}
  const remarksParts = []
  const reason = cleanText(statusObject.reason)
  if (reason) remarksParts.push(reason)
  if (statusInfo.text && !statusInfo.recognizedText) remarksParts.push(statusInfo.text)
  const via = cleanText(item.via_area_name)
  if (via) remarksParts.push(via)
  const remarks = remarksParts.length > 0 ? remarksParts.join(' / ') : null

  const flightId = [
    direction,
    rawDateKey || '',
    flightNumber || '',
    onTime || '',
    origin || '',
    destination || '',
  ].join('|')

  return {
    flightId,
    flightDate,
    direction,
    flightNumber,
    airlineName,
    airlineCode,
    airlineLogoUrl: normalizeAirlineLogoUrl(primary && primary.icon_url),
    codeshareText,
    origin,
    destination,
    originNameJa,
    originNameEn,
    destinationNameJa,
    destinationNameEn,
    domesticOrInternational: mapFlightType(item.flightType),
    scheduledTime,
    estimatedTime,
    actualTime: null,
    terminal,
    gate,
    status: statusInfo.status,
    remarks,
    aircraftType: null,
    latitude: null,
    longitude: null,
    altitude: null,
    speed: null,
    source: 'haneda-official',
    sourceUpdatedAt: cleanText(options.sourceUpdatedAt),
    fetchedAt:
      typeof options.fetchedAt === 'string' && options.fetchedAt
        ? options.fetchedAt
        : new Date().toISOString(),
  }
}

/** Deduplicates normalized records by flightId, keeping the first. */
export function dedupeOfficialFlights(records) {
  const seen = new Set()
  const result = []
  for (const record of records) {
    if (!record) continue
    const id = record.flightId
    if (seen.has(id)) continue
    seen.add(id)
    result.push(record)
  }
  return result
}

export class HanedaUpstreamError extends Error {
  constructor(errorClass, { status = null, jsonOk = false } = {}) {
    super(errorClass)
    this.name = 'HanedaUpstreamError'
    this.errorClass = errorClass
    this.status = typeof status === 'number' && Number.isFinite(status) ? status : null
    this.jsonOk = Boolean(jsonOk)
  }
}

let staticCache = null
const flightCache = new Map()

/** Test helper: clears both the static lookup cache and flight result cache. */
export function resetHanedaOfficialCaches() {
  staticCache = null
  flightCache.clear()
}
export const resetHanedaCaches = resetHanedaOfficialCaches

async function fetchJsonBatch(requests, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  let lastStatus = null
  let timer
  let rejectTimeout
  const timeoutPromise = new Promise((_, reject) => {
    rejectTimeout = reject
  })
  timer = setTimeout(() => {
    timedOut = true
    controller.abort()
    rejectTimeout(new Error('haneda upstream timeout'))
  }, timeoutMs)

  const work = Promise.all(
    requests.map(async (request) => {
      let response
      try {
        response = await fetch(request.url, {
          ...request.init,
          signal: controller.signal,
        })
      } catch {
        throw new HanedaUpstreamError(timedOut ? 'TIMEOUT' : 'NETWORK_ERROR', {
          status: lastStatus,
          jsonOk: false,
        })
      }
      const status =
        response && typeof response.status === 'number' && Number.isFinite(response.status)
          ? response.status
          : null
      if (status !== null) lastStatus = status
      if (!response) {
        throw new HanedaUpstreamError('INVALID_RESPONSE', { status, jsonOk: false })
      }
      const ok =
        typeof response.ok === 'boolean'
          ? response.ok
          : status !== null && status >= 200 && status < 300
      if (!ok) {
        throw new HanedaUpstreamError('HTTP_ERROR', { status, jsonOk: false })
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new HanedaUpstreamError(timedOut ? 'TIMEOUT' : 'INVALID_RESPONSE', {
          status,
          jsonOk: false,
        })
      }
      return { payload, status, jsonOk: true }
    }),
  )

  try {
    return await Promise.race([work, timeoutPromise])
  } catch (error) {
    controller.abort()
    if (error instanceof HanedaUpstreamError) throw error
    if (timedOut) {
      throw new HanedaUpstreamError('TIMEOUT', { status: lastStatus, jsonOk: false })
    }
    throw new HanedaUpstreamError('NETWORK_ERROR', { status: lastStatus, jsonOk: false })
  } finally {
    clearTimeout(timer)
  }
}

function isValidLookupPayload(payload) {
  return (
    isObject(payload) &&
    isObject(payload.ja) &&
    Array.isArray(payload.ja.items) &&
    isObject(payload.en) &&
    Array.isArray(payload.en.items)
  )
}

async function getStaticLookups() {
  const now = Date.now()
  if (staticCache && now < staticCache.expiresAt) {
    return staticCache
  }
  const headers = { Accept: 'application/json' }
  const requests = [
    { url: HANEDA_CITY_LIST_URLS.domestic, init: { method: 'GET', headers } },
    { url: HANEDA_CITY_LIST_URLS.international, init: { method: 'GET', headers } },
    { url: HANEDA_COMPANY_LIST_URLS.domestic, init: { method: 'GET', headers } },
    { url: HANEDA_COMPANY_LIST_URLS.international, init: { method: 'GET', headers } },
  ]
  const results = await fetchJsonBatch(requests, HANEDA_TIMEOUT_MS)
  for (const result of results) {
    if (!isValidLookupPayload(result.payload)) {
      throw new HanedaUpstreamError('INVALID_RESPONSE', {
        status: result.status,
        jsonOk: true,
      })
    }
  }
  staticCache = {
    cityLookup: buildCityLookup(results[0].payload, results[1].payload),
    companyLookup: buildCompanyLookup(results[2].payload, results[3].payload),
    expiresAt: Date.now() + HANEDA_STATIC_CACHE_TTL_MS,
  }
  return staticCache
}

function isValidSearchPayload(payload) {
  return isObject(payload) && Array.isArray(payload.flightlists)
}

function pickSourceUpdatedAt(payloads) {
  let best = null
  let bestMs = Number.NEGATIVE_INFINITY
  for (const payload of payloads) {
    const parsed = parseOfficialUpdatedAt(payload && payload.date && payload.date.date)
    if (!parsed) continue
    const ms = Date.parse(parsed)
    if (ms > bestMs) {
      best = parsed
      bestMs = ms
    }
  }
  return best
}

/**
 * Fetches (or returns cached) normalized official Haneda flights for one
 * direction. Throws HanedaUpstreamError on any upstream failure; failures are
 * never cached and there are no retries.
 */
export async function fetchHanedaOfficialFlights(direction, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()
  const cachedEntry = flightCache.get(direction)
  if (cachedEntry && nowMs < cachedEntry.expiresAt) {
    return {
      data: cachedEntry.data,
      sourceUpdatedAt: cachedEntry.sourceUpdatedAt,
      cached: true,
      upstreamStatus: null,
    }
  }

  const { cityLookup, companyLookup } = await getStaticLookups()

  const searchDt = jstDateKey(now)
  const arrivalType = direction === 'arrival' ? 2 : 1
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  const makeBody = (flightType) =>
    JSON.stringify({
      flightType,
      arrivalType,
      searchDt,
      airportCodes: [],
      airlineCodes: [],
      flightNumber: '',
      status: [],
    })
  const requests = [1, 2].map((flightType) => ({
    url: HANEDA_API_URL,
    init: { method: 'POST', headers, body: makeBody(flightType) },
  }))
  const results = await fetchJsonBatch(requests, HANEDA_TIMEOUT_MS)
  for (const result of results) {
    if (!isValidSearchPayload(result.payload)) {
      throw new HanedaUpstreamError('INVALID_RESPONSE', {
        status: result.status,
        jsonOk: true,
      })
    }
  }

  const payloads = results.map((result) => result.payload)
  const sourceUpdatedAt = pickSourceUpdatedAt(payloads)
  const fetchedAt = new Date(nowMs).toISOString()
  const records = []
  for (const payload of payloads) {
    for (const item of payload.flightlists) {
      const record = officialFlightToRecord(item, {
        direction,
        fetchedAt,
        cityLookup,
        companyLookup,
        sourceUpdatedAt,
      })
      if (record) records.push(record)
    }
  }
  const data = dedupeOfficialFlights(records)

  flightCache.set(direction, {
    data,
    sourceUpdatedAt,
    expiresAt: Date.now() + HANEDA_FLIGHT_CACHE_TTL_MS,
  })
  return {
    data,
    sourceUpdatedAt,
    cached: false,
    upstreamStatus: results[0] ? results[0].status : null,
  }
}
