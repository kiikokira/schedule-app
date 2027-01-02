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
export const LOGO_PROXY_PREFIX = '/haneda/logo/'
export const HANEDA_LOGO_TIMEOUT_MS = 8_000
export const HANEDA_LOGO_CACHE_MAX_ENTRIES = 80
export const HANEDA_LOGO_CACHE_CONTROL = 'public, max-age=86400'

const HANEDA_LOGO_FILE_PATTERN = /^[A-Za-z0-9_-]+\.png$/
const HANEDA_LOGO_PATH_PATTERN = /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.png$/

/** True only for a single bare logo file name such as `JAL.png`. */
export function isHanedaLogoFile(file) {
  return typeof file === 'string' && HANEDA_LOGO_FILE_PATTERN.test(file)
}

/**
 * True for a logo file or sub-path such as `domestic/jal.png` (the form
 * official `icon_url` values use). Encoded separators, dots (traversal),
 * query/hash markers and empty segments are all rejected.
 */
export function isHanedaLogoPath(file) {
  return (
    typeof file === 'string' &&
    file.length > 0 &&
    file.length <= 200 &&
    !file.includes('\\') &&
    !file.includes('%') &&
    !file.includes('?') &&
    !file.includes('#') &&
    HANEDA_LOGO_PATH_PATTERN.test(file)
  )
}

/** Official upstream URL for a validated logo file/path, or null. */
export function buildHanedaLogoUrl(file) {
  if (!isHanedaLogoPath(file)) return null
  return `${HANEDA_OFFICIAL_BASE_URL}${HANEDA_LOGO_PATH_PREFIX}${file}`
}

/** Extracts the validated `.../logo/<path>` remainder from an official URL. */
export function extractHanedaLogoFile(value) {
  const normalized = normalizeAirlineLogoUrl(value)
  if (!normalized) return null
  let pathname
  try {
    pathname = new URL(normalized).pathname
  } catch {
    return null
  }
  if (!pathname.startsWith(HANEDA_LOGO_PATH_PREFIX)) return null
  const file = pathname.slice(HANEDA_LOGO_PATH_PREFIX.length)
  return isHanedaLogoPath(file) ? file : null
}

/**
 * Worker proxy URL for a logo file/path or an official logo URL, on
 * `origin` (e.g. `https://flight-board-proxy.example.workers.dev`).
 */
export function buildHanedaLogoProxyUrl(fileOrUrl, origin) {
  if (typeof origin !== 'string' || !origin.trim()) return null
  const file =
    extractHanedaLogoFile(fileOrUrl) ||
    (isHanedaLogoPath(fileOrUrl) ? fileOrUrl : null)
  if (!file) return null
  return `${origin.replace(/\/+$/, '')}${LOGO_PROXY_PREFIX}${file}`
}

/**
 * Returns copies of `records` whose valid official logo URLs are rewritten
 * to this Worker's 2x logo proxy. Inputs are never mutated (flight results
 * are cached upstream of this rewrite).
 */
export function rewriteAirlineLogoUrlsToProxy(records, origin) {
  if (!Array.isArray(records)) return records
  return records.map((record) => {
    if (!record || typeof record !== 'object') return record
    const proxyUrl = buildHanedaLogoProxyUrl(record.airlineLogoUrl, origin)
    if (!proxyUrl || proxyUrl === record.airlineLogoUrl) return record
    return { ...record, airlineLogoUrl: proxyUrl }
  })
}

/** Pure 2x dimensions for a positive integer bitmap size; throws otherwise. */
export function getUpscaledLogoDimensions(width, height) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new RangeError('logo bitmap dimensions must be positive integers')
  }
  return { width: width * 2, height: height * 2 }
}

function resolveOffscreenCanvasCtor(ctorOrDeps) {
  if (typeof ctorOrDeps === 'function') return ctorOrDeps
  if (ctorOrDeps && typeof ctorOrDeps === 'object') {
    if (typeof ctorOrDeps.OffscreenCanvas === 'function') {
      return ctorOrDeps.OffscreenCanvas
    }
    if (typeof ctorOrDeps.offscreenCanvas === 'function') {
      return ctorOrDeps.offscreenCanvas
    }
  }
  return globalThis.OffscreenCanvas
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes) {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const typeBytes = new TextEncoder().encode(type)
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length)
  chunk.set(typeBytes, 4)
  chunk.set(data, 8)
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)))
  return chunk
}

async function zlibCompress(bytes, compressionStreamCtor) {
  const Ctor = compressionStreamCtor || globalThis.CompressionStream
  if (typeof Ctor !== 'function') {
    throw new Error('CompressionStream is not available')
  }
  const stream = new Ctor('deflate')
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const readAll = (async () => {
    const chunks = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      total += value.length
    }
    const out = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      out.set(chunk, offset)
      offset += chunk.length
    }
    return out
  })()
  await writer.write(bytes)
  await writer.close()
  return readAll
}

/**
 * Encodes raw RGBA pixels as PNG (filter 0 scanlines, zlib via
 * CompressionStream). Fallback encoder for runtimes whose OffscreenCanvas
 * cannot convertToBlob; also directly unit-testable.
 */
export async function encodePngFromRgba(width, height, rgba, deps = {}) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new RangeError('dimensions must be positive integers')
  }
  if (!rgba || rgba.length !== width * height * 4) {
    throw new RangeError('RGBA pixel length does not match dimensions')
  }
  const stride = width * 4
  const raw = new Uint8Array((stride + 1) * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  const compressed = await zlibCompress(
    raw,
    deps.CompressionStream || globalThis.CompressionStream,
  )
  const ihdr = new Uint8Array(13)
  const ihdrView = new DataView(ihdr.buffer)
  ihdrView.setUint32(0, width)
  ihdrView.setUint32(4, height)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const parts = [
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', new Uint8Array(0)),
  ]
  const total = parts.reduce((sum, part) => sum + part.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

async function zlibDecompress(bytes, decompressionStreamCtor) {
  const Ctor = decompressionStreamCtor || globalThis.DecompressionStream
  if (typeof Ctor !== 'function') {
    throw new Error('DecompressionStream is not available')
  }
  const stream = new Ctor('deflate')
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const readAll = (async () => {
    const chunks = []
    let total = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      total += value.length
    }
    const out = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      out.set(chunk, offset)
      offset += chunk.length
    }
    return out
  })()
  await writer.write(bytes)
  await writer.close()
  return readAll
}

const PNG_CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/**
 * Pure-JS PNG decoder to RGBA8 (non-interlaced; color types 0/2/3/4/6;
 * bit depths 1/2/4/8/16). Inflate uses DecompressionStream. This is the
 * fallback decoder for runtimes where OffscreenCanvas cannot read pixels
 * back; the canvas path remains primary.
 */
export async function decodePngToRgba(bytes, deps = {}) {
  if (!isPngBytes(bytes)) throw new Error('input is not a PNG')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = 8
  let width = 0
  let height = 0
  let bitDepth = 8
  let colorType = 6
  let interlace = 0
  let palette = null
  let trns = null
  const idatParts = []
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset)
    const type = new TextDecoder().decode(bytes.subarray(offset + 4, offset + 8))
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd > bytes.length) throw new Error('truncated PNG chunk')
    const data = bytes.subarray(dataStart, dataEnd)
    if (type === 'IHDR') {
      width = view.getUint32(dataStart)
      height = view.getUint32(dataStart + 4)
      bitDepth = data[8]
      colorType = data[9]
      interlace = data[12]
    } else if (type === 'PLTE') {
      palette = data
    } else if (type === 'tRNS') {
      trns = data
    } else if (type === 'IDAT') {
      idatParts.push(data)
    } else if (type === 'IEND') {
      break
    }
    offset = dataEnd + 4
  }
  if (!width || !height) throw new Error('PNG missing IHDR')
  if (interlace !== 0) throw new Error('interlaced PNG not supported')
  const channels = PNG_CHANNELS[colorType]
  if (!channels) throw new Error('unsupported PNG color type')
  if (colorType === 3 && !palette) throw new Error('palette PNG missing PLTE')

  const compressed = new Uint8Array(
    idatParts.reduce((sum, part) => sum + part.length, 0),
  )
  let concatOffset = 0
  for (const part of idatParts) {
    compressed.set(part, concatOffset)
    concatOffset += part.length
  }
  const raw = await zlibDecompress(
    compressed,
    deps.DecompressionStream || globalThis.DecompressionStream,
  )

  const rowBytes = Math.ceil((width * channels * bitDepth) / 8)
  const filterBpp = Math.max(1, Math.floor((channels * bitDepth) / 8))
  const rows = []
  let rawOffset = 0
  let prevRow = new Uint8Array(rowBytes)
  for (let y = 0; y < height; y += 1) {
    const filter = raw[rawOffset]
    rawOffset += 1
    const row = new Uint8Array(rowBytes)
    for (let i = 0; i < rowBytes; i += 1) {
      const rawByte = raw[rawOffset + i] || 0
      const a = i >= filterBpp ? row[i - filterBpp] : 0
      const b = prevRow[i]
      const c = i >= filterBpp ? prevRow[i - filterBpp] : 0
      let value
      if (filter === 0) value = rawByte
      else if (filter === 1) value = rawByte + a
      else if (filter === 2) value = rawByte + b
      else if (filter === 3) value = rawByte + Math.floor((a + b) / 2)
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        const predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
        value = rawByte + predictor
      } else {
        throw new Error('unsupported PNG filter')
      }
      row[i] = value & 0xff
    }
    rows.push(row)
    prevRow = row
    rawOffset += rowBytes
  }

  const sampleAt = (row, x, channel) => {
    if (bitDepth === 8) return row[x * channels + channel]
    if (bitDepth === 16) return row[(x * channels + channel) * 2]
    const bitsPerPixel = channels * bitDepth
    const bitIndex = x * bitsPerPixel + channel * bitDepth
    const byte = row[Math.floor(bitIndex / 8)] || 0
    const shift = 8 - bitDepth - (bitIndex % 8)
    return (byte >> shift) & ((1 << bitDepth) - 1)
  }

  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    const row = rows[y]
    for (let x = 0; x < width; x += 1) {
      const out = (y * width + x) * 4
      if (colorType === 3) {
        const index = sampleAt(row, x, 0)
        data[out] = palette[index * 3] || 0
        data[out + 1] = palette[index * 3 + 1] || 0
        data[out + 2] = palette[index * 3 + 2] || 0
        data[out + 3] = trns && index < trns.length ? trns[index] : 255
      } else if (colorType === 0 || colorType === 4) {
        const graySample = sampleAt(row, x, 0)
        const gray =
          bitDepth < 8
            ? Math.round((graySample * 255) / ((1 << bitDepth) - 1))
            : graySample
        data[out] = gray
        data[out + 1] = gray
        data[out + 2] = gray
        data[out + 3] = colorType === 4 ? sampleAt(row, x, 1) : 255
      } else {
        data[out] = sampleAt(row, x, 0)
        data[out + 1] = sampleAt(row, x, 1)
        data[out + 2] = sampleAt(row, x, 2)
        data[out + 3] = colorType === 6 ? sampleAt(row, x, 3) : 255
      }
    }
  }
  return { width, height, data }
}

/** Bilinear 2x upscale of RGBA8 pixels with edge clamping. */
export function upscaleRgba2x(width, height, rgba) {
  const { width: dstW, height: dstH } = getUpscaledLogoDimensions(width, height)
  const data = new Uint8ClampedArray(dstW * dstH * 4)
  for (let dy = 0; dy < dstH; dy += 1) {
    const srcY = Math.min(height - 1, Math.max(0, (dy + 0.5) / 2 - 0.5))
    const y0 = Math.floor(srcY)
    const y1 = Math.min(height - 1, y0 + 1)
    const fy = srcY - y0
    for (let dx = 0; dx < dstW; dx += 1) {
      const srcX = Math.min(width - 1, Math.max(0, (dx + 0.5) / 2 - 0.5))
      const x0 = Math.floor(srcX)
      const x1 = Math.min(width - 1, x0 + 1)
      const fx = srcX - x0
      const dst = (dy * dstW + dx) * 4
      for (let channel = 0; channel < 4; channel += 1) {
        const top =
          rgba[(y0 * width + x0) * 4 + channel] * (1 - fx) +
          rgba[(y0 * width + x1) * 4 + channel] * fx
        const bottom =
          rgba[(y1 * width + x0) * 4 + channel] * (1 - fx) +
          rgba[(y1 * width + x1) * 4 + channel] * fx
        data[dst + channel] = Math.round(top * (1 - fy) + bottom * fy)
      }
    }
  }
  return { width: dstW, height: dstH, data }
}

/** Pure decode -> bilinear 2x -> PNG encode pipeline (no canvas APIs). */
export async function upscalePngBytesPure(bytes, deps = {}) {
  const decoded = await decodePngToRgba(bytes, deps)
  const upscaled = upscaleRgba2x(decoded.width, decoded.height, decoded.data)
  return encodePngFromRgba(upscaled.width, upscaled.height, upscaled.data, deps)
}

async function canvasToPngBytes(canvas) {
  let blob = null
  if (canvas && typeof canvas.convertToBlob === 'function') {
    try {
      blob = await canvas.convertToBlob({ type: 'image/png' })
    } catch {
      blob = null
    }
  }
  if (!blob && canvas && typeof canvas.toBlob === 'function') {
    blob = await new Promise((resolve, reject) => {
      try {
        canvas.toBlob((value) => resolve(value), 'image/png')
      } catch (error) {
        reject(error)
      }
    })
  }
  if (!blob || typeof blob.arrayBuffer !== 'function') {
    throw new Error('logo canvas did not produce a PNG blob')
  }
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * Draws `bitmap` at 2x size on a fresh canvas (high-quality smoothing) and
 * returns the encoded PNG bytes. The canvas constructor is injectable so
 * Node tests can stub OffscreenCanvas/createImageBitmap.
 */
export async function resizeLogoPngTo2x(bitmap, ctorOrDeps) {
  const OffscreenCanvasCtor = resolveOffscreenCanvasCtor(ctorOrDeps)
  if (typeof OffscreenCanvasCtor !== 'function') {
    throw new Error('OffscreenCanvas is not available')
  }
  const { width, height } = getUpscaledLogoDimensions(
    bitmap && bitmap.width,
    bitmap && bitmap.height,
  )
  const canvas = new OffscreenCanvasCtor(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx || typeof ctx.drawImage !== 'function') {
    throw new Error('logo canvas context is not available')
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  try {
    return await canvasToPngBytes(canvas)
  } catch (encodeError) {
    // Some runtimes (workerd) cannot encode an OffscreenCanvas to a blob.
    // Fall back to reading pixels back and encoding PNG ourselves.
    if (typeof ctx.getImageData === 'function') {
      const imageData = ctx.getImageData(0, 0, width, height)
      const deps =
        ctorOrDeps && typeof ctorOrDeps === 'object' ? ctorOrDeps : {}
      return encodePngFromRgba(width, height, imageData.data, deps)
    }
    if (encodeError && typeof encodeError === 'object') {
      encodeError.stage = 'encode'
    }
    throw encodeError
  }
}

/**
 * Decodes PNG `bytes` and re-encodes at 2x. `deps` may inject
 * `createImageBitmap`, `OffscreenCanvas` and `Blob` for tests; production
 * uses the Workers globals.
 */
export async function upscaleLogoPng(bytes, deps = {}) {
  const createBitmap = deps.createImageBitmap || globalThis.createImageBitmap
  if (typeof createBitmap !== 'function') {
    throw new Error('createImageBitmap is not available')
  }
  const BlobCtor = deps.Blob || globalThis.Blob
  const inputs = []
  if (typeof BlobCtor === 'function') {
    inputs.push(new BlobCtor([bytes], { type: 'image/png' }))
  }
  inputs.push(bytes)
  if (bytes && bytes.buffer) inputs.push(bytes.buffer)
  let bitmap = null
  let lastError = null
  for (const input of inputs) {
    try {
      bitmap = await createBitmap(input)
      break
    } catch (error) {
      lastError = error
    }
  }
  if (!bitmap) {
    const error = lastError || new Error('createImageBitmap failed')
    if (error && typeof error === 'object') error.stage = 'bitmap'
    throw error
  }
  try {
    return await resizeLogoPngTo2x(bitmap, {
      OffscreenCanvas: deps.OffscreenCanvas || globalThis.OffscreenCanvas,
      CompressionStream: deps.CompressionStream || globalThis.CompressionStream,
    })
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      try {
        bitmap.close()
      } catch {
        // Best effort only.
      }
    }
  }
}

function isPngBytes(bytes) {
  return (
    bytes instanceof Uint8Array &&
    bytes.length > 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  )
}

const logoCache = new Map()

/** Test helper: clears the encoded-logo cache. */
export function resetHanedaLogoCache() {
  logoCache.clear()
}

export function getHanedaLogoCacheSize() {
  return logoCache.size
}

function storeLogoInCache(file, bytes) {
  logoCache.delete(file)
  logoCache.set(file, new Uint8Array(bytes))
  while (logoCache.size > HANEDA_LOGO_CACHE_MAX_ENTRIES) {
    const oldest = logoCache.keys().next().value
    if (oldest === undefined) break
    logoCache.delete(oldest)
  }
}

/**
 * Fallback upstream candidates for a bare file name: the exact file first,
 * then the common `domestic/`/`international/` sub-folders (lower-cased).
 * Sub-path requests are fetched exactly as given.
 */
export function hanedaLogoFileCandidates(file) {
  if (!isHanedaLogoPath(file)) return []
  if (file.includes('/')) return [file]
  const lower = file.toLowerCase()
  return [...new Set([file, `domestic/${lower}`, `international/${lower}`])]
}

async function fetchLogoBytes(url, fetchImpl, timeoutMs) {
  const controller = new AbortController()
  let timedOut = false
  let timer
  let rejectTimeout
  const timeoutPromise = new Promise((_, reject) => {
    rejectTimeout = reject
  })
  timer = setTimeout(() => {
    timedOut = true
    controller.abort()
    rejectTimeout(new Error('haneda logo timeout'))
  }, timeoutMs)

  const work = (async () => {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'image/png' },
      signal: controller.signal,
    })
    const status =
      response && typeof response.status === 'number' && Number.isFinite(response.status)
        ? response.status
        : null
    if (!response) {
      throw new HanedaUpstreamError('INVALID_RESPONSE', { status })
    }
    const ok =
      typeof response.ok === 'boolean'
        ? response.ok
        : status !== null && status >= 200 && status < 300
    if (!ok) {
      throw new HanedaUpstreamError('HTTP_ERROR', { status })
    }
    const buffer = await response.arrayBuffer()
    return new Uint8Array(buffer)
  })()

  try {
    return await Promise.race([work, timeoutPromise])
  } catch (error) {
    controller.abort()
    if (error instanceof HanedaUpstreamError) throw error
    throw new HanedaUpstreamError(timedOut ? 'TIMEOUT' : 'NETWORK_ERROR')
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fetches one official logo (8s timeout by default), upscales it 2x and
 * caches the encoded PNG by requested file (bounded). Throws
 * HanedaUpstreamError on failure; failures are never cached.
 */
export async function fetchHanedaLogoPng2x(file, deps = {}) {
  if (!isHanedaLogoPath(file)) {
    throw new HanedaUpstreamError('INVALID_RESPONSE')
  }
  const cached = logoCache.get(file)
  if (cached) {
    logoCache.delete(file)
    logoCache.set(file, cached)
    return new Uint8Array(cached)
  }
  const fetchImpl = deps.fetch || deps.fetchImpl || globalThis.fetch
  if (typeof fetchImpl !== 'function') {
    throw new HanedaUpstreamError('NETWORK_ERROR')
  }
  const timeoutMs =
    typeof deps.timeoutMs === 'number' && Number.isFinite(deps.timeoutMs)
      ? deps.timeoutMs
      : HANEDA_LOGO_TIMEOUT_MS

  let lastError = null
  for (const candidate of hanedaLogoFileCandidates(file)) {
    const url = buildHanedaLogoUrl(candidate)
    let bytes
    try {
      bytes = await fetchLogoBytes(url, fetchImpl, timeoutMs)
    } catch (error) {
      lastError = error
      // Only a missing exact file falls through to sub-folder candidates.
      if (error && error.status === 404) continue
      throw error
    }
    if (!isPngBytes(bytes)) {
      const error = new HanedaUpstreamError('INVALID_RESPONSE')
      error.stage = 'validate'
      throw error
    }
    let upscaled
    try {
      upscaled = await upscaleLogoPng(bytes, deps)
    } catch {
      // Canvas decode/encode is unavailable in some runtimes (workerd
      // cannot read OffscreenCanvas pixels back). Fall back to the pure
      // JS decode -> bilinear 2x -> encode pipeline.
      try {
        upscaled = await upscalePngBytesPure(bytes, deps)
      } catch {
        const error = new HanedaUpstreamError('INVALID_RESPONSE')
        error.stage = 'pure-decode'
        throw error
      }
    }
    if (!isPngBytes(upscaled)) {
      const error = new HanedaUpstreamError('INVALID_RESPONSE')
      error.stage = 'encode'
      throw error
    }
    storeLogoInCache(file, upscaled)
    return new Uint8Array(upscaled)
  }
  throw lastError || new HanedaUpstreamError('HTTP_ERROR', { status: 404 })
}

function logoJsonResponse(body, status, origin) {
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

/**
 * GET /haneda/logo/<FILE>.png handler: 400 on an invalid/traversal file,
 * 200 image/png (public 24h cache + CORS) on success, safe 502 JSON on
 * any upstream/decode failure (no upstream body or secret is surfaced).
 */
export async function handleHanedaLogo(file, origin = '*', deps = {}) {
  if (!isHanedaLogoPath(file)) {
    return logoJsonResponse({ error: 'invalid logo file' }, 400, origin)
  }
  try {
    const bytes = await fetchHanedaLogoPng2x(file, deps)
    return new Response(bytes, {
      status: 200,
      headers: {
        'content-type': 'image/png',
        'access-control-allow-origin': origin,
        'cache-control': HANEDA_LOGO_CACHE_CONTROL,
        vary: 'Origin',
      },
    })
  } catch (error) {
    // Safe diagnostic only: enumerated error class/stage/status, no URLs,
    // upstream bodies, keys or file names.
    console.warn(
      JSON.stringify({
        event: 'haneda_logo_upstream',
        errorClass:
          error && typeof error.errorClass === 'string' ? error.errorClass : 'UNKNOWN',
        status:
          error && typeof error.status === 'number' ? error.status : null,
        stage: error && typeof error.stage === 'string' ? error.stage : null,
      }),
    )
    return logoJsonResponse({ ...HANEDA_UPSTREAM_ERROR_BODY }, 502, origin)
  }
}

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
  logoCache.clear()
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
