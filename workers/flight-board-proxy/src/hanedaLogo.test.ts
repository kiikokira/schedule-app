import worker from './index.js'
import {
  HANEDA_LOGO_CACHE_CONTROL,
  HANEDA_LOGO_TIMEOUT_MS,
  LOGO_PROXY_PREFIX,
  buildHanedaLogoProxyUrl,
  buildHanedaLogoUrl,
  extractHanedaLogoFile,
  fetchHanedaLogoPng2x,
  getHanedaLogoCacheSize,
  getUpscaledLogoDimensions,
  handleHanedaLogo,
  isHanedaLogoFile,
  isHanedaLogoPath,
  resetHanedaLogoCache,
  resetHanedaOfficialCaches,
  resizeLogoPngTo2x,
  rewriteAirlineLogoUrlsToProxy,
  upscaleLogoPng,
  encodePngFromRgba,
  decodePngToRgba,
  upscaleRgba2x,
  upscalePngBytesPure,
} from './hanedaOfficial.js'

const ORIGIN = 'https://flight-board-proxy.example.workers.dev'
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
])
const UPSCALED_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9, 9, 9, 9,
])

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
  _body: unknown
  constructor(body: unknown = null, init: { status?: number; headers?: unknown } = {}) {
    this.status = init.status ?? 200
    this.headers = new FakeHeaders(init.headers)
    this._body = body
  }
  get ok(): boolean {
    return this.status >= 200 && this.status < 300
  }
  async json(): Promise<unknown> {
    return JSON.parse(String(this._body))
  }
  async text(): Promise<string> {
    return typeof this._body === 'string' ? this._body : ''
  }
  async arrayBuffer(): Promise<ArrayBuffer> {
    if (this._body instanceof Uint8Array) {
      return this._body.buffer.slice(
        this._body.byteOffset,
        this._body.byteOffset + this._body.byteLength,
      ) as ArrayBuffer
    }
    return new TextEncoder().encode(String(this._body ?? '')).buffer as ArrayBuffer
  }
}

function fakePngResponse(bytes: Uint8Array = PNG_BYTES, status = 200) {
  return new FakeResponse(bytes, {
    status,
    headers: { 'content-type': 'image/png' },
  })
}

interface FakeCtx {
  drawImageCalls: unknown[][]
  imageSmoothingEnabled: boolean
  imageSmoothingQuality: string
}

class FakeOffscreenCanvas {
  static instances: FakeOffscreenCanvas[] = []
  width: number
  height: number
  ctx: FakeCtx = {
    drawImageCalls: [],
    imageSmoothingEnabled: false,
    imageSmoothingQuality: '',
  }
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    FakeOffscreenCanvas.instances.push(this)
  }
  getContext(): FakeCtx {
    const ctx = this.ctx
    return Object.assign(ctx, {
      drawImage: (...args: unknown[]) => {
        ctx.drawImageCalls.push(args)
      },
    }) as FakeCtx
  }
  async convertToBlob(): Promise<Blob> {
    // jsdom's Blob lacks arrayBuffer(); return a minimal blob-shaped stub.
    return {
      type: 'image/png',
      arrayBuffer: async () =>
        UPSCALED_BYTES.buffer.slice(
          UPSCALED_BYTES.byteOffset,
          UPSCALED_BYTES.byteOffset + UPSCALED_BYTES.byteLength,
        ),
    } as unknown as Blob
  }
}

function installBitmapStubs(width = 180, height = 70) {
  const bitmap = {
    width,
    height,
    closed: false,
    close() {
      this.closed = true
    },
  }
  const createImageBitmap = vi.fn(async () => bitmap)
  vi.stubGlobal('createImageBitmap', createImageBitmap)
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
  FakeOffscreenCanvas.instances = []
  return { bitmap, createImageBitmap }
}

beforeEach(() => {
  resetHanedaOfficialCaches()
  vi.stubGlobal('Response', FakeResponse)
})

afterEach(() => {
  resetHanedaLogoCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('haneda logo file validation and URL builders', () => {
  it('exposes the proxy prefix, 8s timeout and public cache header', () => {
    expect(LOGO_PROXY_PREFIX).toBe('/haneda/logo/')
    expect(HANEDA_LOGO_TIMEOUT_MS).toBe(8_000)
    expect(HANEDA_LOGO_CACHE_CONTROL).toBe('public, max-age=86400')
  })

  it('accepts bare logo files and rejects traversal/other extensions', () => {
    expect(isHanedaLogoFile('JAL.png')).toBe(true)
    expect(isHanedaLogoFile('ana-1_2.png')).toBe(true)
    for (const bad of [
      '../JAL.png',
      '..\\JAL.png',
      'a/b.png',
      'JAL.jpg',
      'JAL.PNG',
      '.png',
      '',
      'JAL.png?x=1',
      'JAL.png#frag',
      42,
      null,
    ]) {
      expect(isHanedaLogoFile(bad as never)).toBe(false)
    }
  })

  it('accepts sub-paths used by official icon_url values', () => {
    expect(isHanedaLogoPath('JAL.png')).toBe(true)
    expect(isHanedaLogoPath('domestic/jal.png')).toBe(true)
    expect(isHanedaLogoPath('international/qtr.png')).toBe(true)
    for (const bad of [
      '../jal.png',
      'domestic/../jal.png',
      'domestic//jal.png',
      '/domestic/jal.png',
      'domestic%2fjal.png',
      'jal.png/extra',
      'a.png/b.png',
    ]) {
      expect(isHanedaLogoPath(bad)).toBe(false)
    }
  })

  it('builds official upstream and Worker proxy URLs', () => {
    expect(buildHanedaLogoUrl('JAL.png')).toBe(
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/JAL.png',
    )
    expect(buildHanedaLogoUrl('../JAL.png')).toBeNull()
    expect(buildHanedaLogoProxyUrl('JAL.png', ORIGIN)).toBe(
      `${ORIGIN}/haneda/logo/JAL.png`,
    )
    expect(
      buildHanedaLogoProxyUrl(
        'https://www.tokyo-haneda.com/site_resource/flight/img/logo/domestic/jal.png?v=2',
        `${ORIGIN}/`,
      ),
    ).toBe(`${ORIGIN}/haneda/logo/domestic/jal.png`)
    expect(buildHanedaLogoProxyUrl('https://example.com/x.png', ORIGIN)).toBeNull()
    expect(extractHanedaLogoFile(`${ORIGIN}/haneda/logo/JAL.png`)).toBeNull()
    expect(
      extractHanedaLogoFile(
        'https://tokyo-haneda.com/site_resource/flight/img/logo/JAL.png',
      ),
    ).toBe('JAL.png')
  })

  it('rewrites record logo URLs to the proxy without mutating inputs', () => {
    const records = [
      {
        flightId: 'a',
        airlineLogoUrl:
          'https://www.tokyo-haneda.com/site_resource/flight/img/logo/JAL.png',
      },
      {
        flightId: 'b',
        airlineLogoUrl:
          'https://www.tokyo-haneda.com/site_resource/flight/img/logo/domestic/ana.png',
      },
      { flightId: 'c', airlineLogoUrl: null },
      { flightId: 'd', airlineLogoUrl: 'https://example.com/logo.png' },
    ]
    const rewritten = rewriteAirlineLogoUrlsToProxy(records, ORIGIN)
    expect(rewritten[0].airlineLogoUrl).toBe(`${ORIGIN}/haneda/logo/JAL.png`)
    expect(rewritten[1].airlineLogoUrl).toBe(
      `${ORIGIN}/haneda/logo/domestic/ana.png`,
    )
    expect(rewritten[2].airlineLogoUrl).toBeNull()
    expect(rewritten[3].airlineLogoUrl).toBe('https://example.com/logo.png')
    // Originals (the cached worker flight data) are untouched.
    expect(records[0].airlineLogoUrl).toContain('tokyo-haneda.com')
    expect(rewritten).not.toBe(records)
  })
})

describe('2x logo upscaling (stubbed bitmap/canvas)', () => {
  it('doubles dimensions purely and rejects invalid sizes', () => {
    expect(getUpscaledLogoDimensions(180, 70)).toEqual({ width: 360, height: 140 })
    expect(() => getUpscaledLogoDimensions(0, 70)).toThrow(RangeError)
    expect(() => getUpscaledLogoDimensions(180.5, 70)).toThrow(RangeError)
  })

  it('resizeLogoPngTo2x draws at 2x with high-quality smoothing and encodes PNG', async () => {
    const { bitmap } = installBitmapStubs()
    const bytes = await resizeLogoPngTo2x(bitmap, FakeOffscreenCanvas)
    expect([...bytes]).toEqual([...UPSCALED_BYTES])
    expect(FakeOffscreenCanvas.instances).toHaveLength(1)
    const canvas = FakeOffscreenCanvas.instances[0]
    expect(canvas.width).toBe(360)
    expect(canvas.height).toBe(140)
    expect(canvas.ctx.imageSmoothingEnabled).toBe(true)
    expect(canvas.ctx.imageSmoothingQuality).toBe('high')
    expect(canvas.ctx.drawImageCalls).toEqual([[bitmap, 0, 0, 360, 140]])
  })

  it('encodePngFromRgba produces a PNG with the requested IHDR dimensions', async () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255])
    const png = await encodePngFromRgba(2, 1, rgba)
    expect([...png.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
    expect(view.getUint32(16)).toBe(2)
    expect(view.getUint32(20)).toBe(1)
    expect(new TextDecoder().decode(png.slice(12, 16))).toBe('IHDR')
    await expect(encodePngFromRgba(2, 1, new Uint8ClampedArray(4))).rejects.toThrow(
      RangeError,
    )
  })

  it('resizeLogoPngTo2x falls back to getImageData + PNG encode when convertToBlob fails', async () => {
    let thisWidth = 0
    let thisHeight = 0
    class BrokenCanvas2 {
      width: number
      height: number
      constructor(width: number, height: number) {
        this.width = width
        this.height = height
        thisWidth = width
        thisHeight = height
      }
      getContext() {
        return {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: '',
          drawImage() {},
          getImageData() {
            return { data: new Uint8ClampedArray(thisWidth * thisHeight * 4) }
          },
        }
      }
      async convertToBlob(): Promise<never> {
        throw new Error('convertToBlob not implemented')
      }
    }
    const png = await resizeLogoPngTo2x(
      { width: 180, height: 70 },
      BrokenCanvas2 as never,
    )
    expect([...png.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength)
    expect(view.getUint32(16)).toBe(360)
    expect(view.getUint32(20)).toBe(140)
  })

  it('upscaleLogoPng decodes via createImageBitmap and closes the bitmap', async () => {
    const { bitmap, createImageBitmap } = installBitmapStubs(90, 35)
    const bytes = await upscaleLogoPng(PNG_BYTES, {
      createImageBitmap,
      OffscreenCanvas: FakeOffscreenCanvas,
    })
    expect([...bytes]).toEqual([...UPSCALED_BYTES])
    expect(createImageBitmap).toHaveBeenCalledTimes(1)
    expect(bitmap.closed).toBe(true)
    expect(FakeOffscreenCanvas.instances[0].width).toBe(180)
    expect(FakeOffscreenCanvas.instances[0].height).toBe(70)
  })
})

describe('pure JS PNG decode/upscale fallback', () => {
  it('round-trips encodePngFromRgba through decodePngToRgba', async () => {
    const rgba = new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 128,
      0, 0, 255, 255, 10, 20, 30, 40,
    ])
    const png = await encodePngFromRgba(2, 2, rgba)
    const decoded = await decodePngToRgba(png)
    expect(decoded.width).toBe(2)
    expect(decoded.height).toBe(2)
    expect([...decoded.data]).toEqual([...rgba])
  })

  it('upscaleRgba2x doubles dimensions and interpolates', () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 255, 100, 100, 100, 255])
    const up = upscaleRgba2x(2, 1, rgba)
    expect(up.width).toBe(4)
    expect(up.height).toBe(2)
    expect(up.data.length).toBe(4 * 2 * 4)
    // Left edge clamps to the first pixel, right edge to the last.
    expect(up.data[0]).toBe(0)
    expect(up.data[12]).toBe(100)
  })

  it('upscalePngBytesPure returns a PNG at 2x dimensions', async () => {
    const png = await encodePngFromRgba(
      3,
      2,
      new Uint8ClampedArray(3 * 2 * 4).fill(77),
    )
    const upscaled = await upscalePngBytesPure(png)
    const view = new DataView(
      upscaled.buffer,
      upscaled.byteOffset,
      upscaled.byteLength,
    )
    expect(view.getUint32(16)).toBe(6)
    expect(view.getUint32(20)).toBe(4)
  })
})

describe('fetchHanedaLogoPng2x with mocked fetch', () => {
  it('falls back to pure decode when createImageBitmap always fails', async () => {
    const sourcePng = await encodePngFromRgba(
      4,
      2,
      new Uint8ClampedArray(4 * 2 * 4).fill(200),
    )
    const fetchMock = vi.fn(async () => fakePngResponse(sourcePng))
    const bytes = await fetchHanedaLogoPng2x('SKY.png', {
      fetch: fetchMock,
      createImageBitmap: vi.fn(async () => {
        throw new Error('createImageBitmap unavailable')
      }),
      OffscreenCanvas: FakeOffscreenCanvas,
    })
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    expect(view.getUint32(16)).toBe(8)
    expect(view.getUint32(20)).toBe(4)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('fetches the exact official file, upscales 2x and caches by file', async () => {
    installBitmapStubs()
    const fetchMock = vi.fn(async () => fakePngResponse())
    const first = await fetchHanedaLogoPng2x('JAL.png', {
      fetch: fetchMock,
      OffscreenCanvas: FakeOffscreenCanvas,
    })
    expect([...first]).toEqual([...UPSCALED_BYTES])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, any]
    expect(url).toBe(
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/JAL.png',
    )
    expect(init.method).toBe('GET')
    expect(init.signal).toBeInstanceOf(AbortSignal)

    const second = await fetchHanedaLogoPng2x('JAL.png', {
      fetch: fetchMock,
      OffscreenCanvas: FakeOffscreenCanvas,
    })
    expect([...second]).toEqual([...UPSCALED_BYTES])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(getHanedaLogoCacheSize()).toBe(1)
  })

  it('falls back to domestic/<lowercase> only when the exact file is 404', async () => {
    installBitmapStubs()
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/logo/JAL.png')
        ? fakePngResponse(new Uint8Array([0x89]), 404)
        : fakePngResponse(),
    )
    const bytes = await fetchHanedaLogoPng2x('JAL.png', {
      fetch: fetchMock,
      OffscreenCanvas: FakeOffscreenCanvas,
    })
    expect([...bytes]).toEqual([...UPSCALED_BYTES])
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/JAL.png',
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/domestic/jal.png',
    ])
  })

  it('does not cache upstream failures and bounds the cache at 80 entries', async () => {
    installBitmapStubs()
    const failing = vi.fn(async () => fakePngResponse(PNG_BYTES, 500))
    await expect(
      fetchHanedaLogoPng2x('ANA.png', {
        fetch: failing,
        OffscreenCanvas: FakeOffscreenCanvas,
      }),
    ).rejects.toMatchObject({ status: 500 })
    expect(getHanedaLogoCacheSize()).toBe(0)

    const ok = vi.fn(async () => fakePngResponse())
    for (let i = 0; i < 85; i += 1) {
      await fetchHanedaLogoPng2x(`logo${i}.png`, {
        fetch: ok,
        OffscreenCanvas: FakeOffscreenCanvas,
      })
    }
    expect(getHanedaLogoCacheSize()).toBe(80)
  })
})

describe('GET /haneda/logo/<FILE>.png worker route', () => {
  function env() {
    return { ALLOWED_ORIGIN: 'https://app.example' }
  }

  async function callWorker(path: string) {
    const response = (await worker.fetch(
      { method: 'GET', url: `https://proxy.example${path}` } as never,
      env() as never,
    )) as unknown as FakeResponse
    return response
  }

  it('returns 200 image/png with public cache + CORS headers', async () => {
    installBitmapStubs()
    const fetchMock = vi.fn(async () => fakePngResponse())
    vi.stubGlobal('fetch', fetchMock)

    const res = await callWorker('/haneda/logo/JAL.png')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(res.headers.get('cache-control')).toBe('public, max-age=86400')
    expect(res.headers.get('access-control-allow-origin')).toBe('https://app.example')
    expect([...(res._body as Uint8Array)]).toEqual([...UPSCALED_BYTES])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://www.tokyo-haneda.com/site_resource/flight/img/logo/JAL.png',
    )

    // Second request is served from the module cache (no new upstream fetch).
    const cached = await callWorker('/haneda/logo/JAL.png')
    expect(cached.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid files and traversal with 400 and no upstream call', async () => {
    const fetchMock = vi.fn(async () => fakePngResponse())
    vi.stubGlobal('fetch', fetchMock)
    for (const path of [
      '/haneda/logo/bad.jpg',
      '/haneda/logo/%2e%2e%2fsecret.png',
      '/haneda/logo/JAL.png%00.png',
      '/haneda/logo/',
    ]) {
      const res = await callWorker(path)
      expect(res.status).toBe(400)
      expect(JSON.parse(String(res._body))).toEqual({ error: 'invalid logo file' })
      expect(res.headers.get('cache-control')).toBe('no-store')
    }
    // Plain ../ is normalized away by URL parsing before routing (404, no fetch).
    const traversal = await callWorker('/haneda/logo/../secret.png')
    expect(traversal.status).toBe(404)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns a safe 502 JSON (no upstream body/secret) on upstream failure', async () => {
    installBitmapStubs()
    const fetchMock = vi.fn(
      async () =>
        new FakeResponse('RAW_SECRET_MARKER', {
          status: 500,
          headers: { 'content-type': 'text/plain' },
        }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const res = await callWorker('/haneda/logo/JAL.png')
    expect(res.status).toBe(502)
    expect(res.headers.get('content-type')).toContain('application/json')
    const body = JSON.parse(String(res._body))
    expect(body.error).toBe('UPSTREAM_SERVER_ERROR')
    expect(JSON.stringify(body)).not.toContain('RAW_SECRET_MARKER')
    expect(JSON.stringify(body)).not.toContain('tokyo-haneda.com')
  })

  it('handleHanedaLogo validates before fetching', async () => {
    const fetchMock = vi.fn(async () => fakePngResponse())
    const res = (await handleHanedaLogo('../x.png', '*', {
      fetch: fetchMock,
    })) as unknown as FakeResponse
    expect(res.status).toBe(400)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
