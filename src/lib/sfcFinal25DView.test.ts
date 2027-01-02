/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import {
  FINAL25D_MAX_CANVAS_PIXELS,
  computeFinal25DCanvasSize,
  createFinal25DViewController,
  type Final25DPlayerOptions,
  type Final25DViewController,
} from './sfcFinal25DView'
import {
  buildPhase10Labels,
  validateFinal25DMapData,
  type Final25DLabel,
  type Final25DMapData,
} from './sfcFinal25DData'
import {
  PHASE10_POLICY,
  PHASE10_AREA_LABELS,
} from './sfcLabelPolicy'
import {
  FINAL25D_MAX_ZOOM_FACTOR,
  clampCamera,
  canvasToMap,
  fitCamera,
  labelDensityForCamera,
  mapToCanvas,
  type Final25DCamera,
  type Final25DViewport,
} from './sfcFinal25DProjection'
import {
  drawFinal25DBase,
  drawFinal25DLabels,
  shadeFinal25DColor,
  type Final25DPlacedLabel,
  type Final25DRect,
} from './sfcFinal25DArt'
import type { Final25DBuilding } from './sfcFinal25DData'
import { SHUTTLE_STOPS } from './sfcShuttleRoute'
import { SHUTTLE_BUS_WIDTH, shuttleGlbDrawRect } from './sfcShuttleBus'
import type {
  ShuttleGlbRenderer,
  ShuttleGlbStateSnapshot,
} from './sfcShuttleGlb'
import {
  buildFinal25DGeometry,
  createFinal25DPicker,
} from './sfcFinal25DPicking'
import {
  FINAL25D_PLAYER_ID,
  FINAL25D_PLAYER_SPEED,
  createFinal25DPlayerState,
  createFinal25DWalkGrid,
  findFinal25DOccludingBuildingIds,
  type Final25DIndoorInit,
  type Final25DPlayerState,
  type Final25DWalkGrid,
} from './sfcFinal25DPlayer'
import {
  createFinal25DEnhancedWalkGrid,
  computeFinal25DReachableMask,
  isFinal25DPointReachable,
} from './sfcFinal25DEnhancedWalk'
import {
  FINAL25D_ENTRANCES,
  getBuildingEntranceRecord,
  isUsableEntrance,
  type Final25DEntrance,
} from './sfcFinal25DEntrances'
import {
  FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
  getBuildingNameForDisplay,
  getInteractionInfo as computeInteractionInfo,
  resolveEntranceAccessPoint,
  type Final25DInteractionInfo,
} from './sfcFinal25DFacilities'

// drawFinal25DBuilding の bid ハッシュ色調ゆらぎを再現し、このテストで
// 期待する壁グラデーション最明部・屋根色を厳密に特定するためのヘルパ。
function mulberry32ForTest(seed: number): () => number {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function hashSeedForTest(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}
function expectedBuildingMaterialColors(b: Final25DBuilding): {
  wallTop: string
  band: string
  roof: string
} {
  const rng = mulberry32ForTest(hashSeedForTest(b.bid))
  const wallFactor = 0.95 + rng() * 0.05
  const bandFactor = 0.95 + rng() * 0.1
  const roofFactor = 0.95 + rng() * 0.1
  return {
    wallTop: shadeFinal25DColor(b.colors.wall, wallFactor),
    band: shadeFinal25DColor(b.colors.band, bandFactor),
    roof: shadeFinal25DColor(b.colors.roof, roofFactor),
  }
}

describe('Phase 5 canvas pixel budget (display + offscreen cache)', () => {
  it('1x cache matches the 1626x1462 base canvas exactly', () => {
    const s = computeFinal25DCanvasSize(1626, 1462, 1)
    expect(s.width).toBe(1626)
    expect(s.height).toBe(1462)
    expect(s.pixels).toBe(2_377_212)
    expect(s.bytes).toBe(9_508_848)
    expect(s.pixels).toBeLessThanOrEqual(FINAL25D_MAX_CANVAS_PIXELS)
  })

  it('caps the 1.5x cache at 4,000,000 pixels (not 5,348,727)', () => {
    const s = computeFinal25DCanvasSize(1626, 1462, 1.5)
    expect(s.width).toBe(2109)
    expect(s.height).toBe(1896)
    expect(s.pixels).toBe(3_998_664)
    expect(s.pixels).toBeLessThanOrEqual(4_000_000)
    expect(s.bytes).toBe(15_994_656)
    expect(s.effectiveScale).toBeLessThanOrEqual(1.5)
    expect(s.effectiveScale).toBeCloseTo(Math.sqrt(3_998_664 / (1626 * 1462)), 9)
  })

  it('applies the same cap for arbitrarily large requested scales', () => {
    for (const requested of [2, 3, 8]) {
      const s = computeFinal25DCanvasSize(1626, 1462, requested)
      expect(s.pixels).toBeLessThanOrEqual(FINAL25D_MAX_CANVAS_PIXELS)
      expect(s.width).toBeLessThan(1626 * requested)
      expect(s.effectiveScale).toBeLessThanOrEqual(Math.sqrt(4_000_000 / (1626 * 1462)) + 1e-9)
    }
    const custom = computeFinal25DCanvasSize(1626, 1462, 2, 1_000_000)
    expect(custom.pixels).toBeLessThanOrEqual(1_000_000)
    expect(custom.bytes).toBe(custom.pixels * 4)
  })

  it('keeps typical phone display canvases unchanged when DPR is 2', () => {
    const phonePortrait = computeFinal25DCanvasSize(390, 844, 2)
    expect(phonePortrait.width).toBe(780)
    expect(phonePortrait.height).toBe(1688)
    expect(phonePortrait.pixels).toBeLessThanOrEqual(FINAL25D_MAX_CANVAS_PIXELS)
    expect(phonePortrait.effectiveScale).toBeCloseTo(2, 6)

    const phoneLandscape = computeFinal25DCanvasSize(844, 390, 2)
    expect(phoneLandscape.width).toBe(1688)
    expect(phoneLandscape.height).toBe(780)
  })

  it('caps oversized hi-DPI desktop display canvases at 4,000,000 pixels', () => {
    // 1920x1080 at DPR2 would be 8,294,400 px; must be clamped <= 4,000,000.
    const s = computeFinal25DCanvasSize(1920, 1080, 2)
    expect(s.pixels).toBeLessThanOrEqual(FINAL25D_MAX_CANVAS_PIXELS)
    expect(s.pixels).toBeGreaterThan(3_990_000)
    expect(s.effectiveScale).toBeLessThan(2)
    const expectedScale = Math.min(2, Math.sqrt(FINAL25D_MAX_CANVAS_PIXELS / (1920 * 1080)))
    expect(s.width).toBe(Math.floor(1920 * expectedScale))
  })

  it('never allows a 0-size canvas', () => {
    const s = computeFinal25DCanvasSize(0, -10, 0, 100)
    expect(s.width).toBeGreaterThanOrEqual(1)
    expect(s.height).toBeGreaterThanOrEqual(1)
    expect(s.pixels).toBeLessThanOrEqual(100)
  })
})

// ---------------------------------------------------------------------------
// Phase 9 controller tests (focusBuilding / label hit priority)
// ---------------------------------------------------------------------------

type PointerLike = {
  pointerId: number
  pointerType: string
  button: number
  clientX: number
  clientY: number
  cancelable: boolean
  preventDefault: () => void
}

type FakeCanvas = {
  canvas: HTMLCanvasElement
  emit: (type: string, event: unknown) => void
}

type ViewTextOp = {
  type: 'fillText' | 'strokeText'
  text: string
  x: number
  y: number
  fillStyle: string
  strokeStyle: string
  font: string
}

function createFakeViewCtx(textOps?: ViewTextOp[]): CanvasRenderingContext2D {
  const state: Record<string, unknown> = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    rotate() {},
    arc() {},
    createLinearGradient(x0: number, y0: number, x1: number, y1: number) {
      const stops: { offset: number; color: string }[] = []
      return {
        addColorStop(offset: number, color: string) {
          stops.push({ offset, color })
        },
        toString() {
          return `linear-gradient(${x0},${y0},${x1},${y1};${stops
            .map((s) => `${s.offset}:${s.color}`)
            .join(',')})`
        },
      }
    },
    scale() {},
    fillRect() {},
    drawImage() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    measureText(this: { font: string }, text: string) {
      const m = /(\d+(?:\.\d+)?)px/.exec(this.font)
      const fontSize = m ? Number(m[1]) : 16
      return { width: [...text].length * fontSize * 0.85 }
    },
    strokeText(
      this: { fillStyle: string; strokeStyle: string; font: string },
      text: string,
      x: number,
      y: number,
    ) {
      textOps?.push({
        type: 'strokeText',
        text,
        x,
        y,
        fillStyle: String(this.fillStyle ?? ''),
        strokeStyle: String(this.strokeStyle ?? ''),
        font: String(this.font ?? ''),
      })
    },
    fillText(this: { fillStyle: string; strokeStyle: string; font: string }, text: string, x: number, y: number) {
      textOps?.push({
        type: 'fillText',
        text,
        x,
        y,
        fillStyle: String(this.fillStyle ?? ''),
        strokeStyle: String(this.strokeStyle ?? ''),
        font: String(this.font ?? ''),
      })
    },
  }
  return state as unknown as CanvasRenderingContext2D
}

function createFakeCanvas(ctx: CanvasRenderingContext2D, width: number, height: number): FakeCanvas {
  const listeners = new Map<string, Set<(event: unknown) => void>>()
  const canvas = {
    width: 300,
    height: 150,
    getContext: () => ctx,
    addEventListener(type: string, fn: (event: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      listeners.get(type)?.delete(fn)
    },
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON() {},
    }),
    setPointerCapture() {},
    releasePointerCapture() {},
  }
  return {
    canvas: canvas as unknown as HTMLCanvasElement,
    emit(type, event) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event)
    },
  }
}

const VIEWPORT: Final25DViewport = { width: 390, height: 844 }

type ControllerHarness = {
  controller: Final25DViewController
  canvas: FakeCanvas
  ctx: CanvasRenderingContext2D
  data: Final25DMapData
  labels: { detail: Final25DLabel[]; overview: Final25DLabel[] }
  textOps: ViewTextOp[]
  onSelect: ReturnType<typeof vi.fn>
  onSelectShuttle: ReturnType<typeof vi.fn>
  densityChanges: ('overview' | 'detail')[]
}

type LabelViewOptions = {
  labels?: { detail: Final25DLabel[]; overview: Final25DLabel[] }
  getLabelObstacles?: () => Final25DRect[]
  shuttleGlbRenderer?: ShuttleGlbRenderer
  onSelectShuttle?: () => void
}

type FakeShuttleGlb = {
  renderer: ShuttleGlbRenderer
  loadSpy: ReturnType<typeof vi.fn>
  renderBusSpy: ReturnType<typeof vi.fn>
  disposeSpy: ReturnType<typeof vi.fn>
  sprite: HTMLCanvasElement
  setSnapshot: (s: ShuttleGlbStateSnapshot) => void
}

function makeFakeShuttleGlbRenderer(
  initial: ShuttleGlbStateSnapshot = { state: 'loading', error: null, url: null },
  loadResult?: ShuttleGlbStateSnapshot,
): FakeShuttleGlb {
  let snapshot: ShuttleGlbStateSnapshot = { ...initial }
  const sprite = document.createElement('canvas')
  sprite.width = 80
  sprite.height = 40
  const loadSpy = vi.fn(async (url: string) => {
    snapshot = loadResult
      ? { ...loadResult, url }
      : snapshot.state === 'loading'
        ? { ...snapshot, url }
        : { ...snapshot }
    return { ...snapshot }
  })
  const renderBusSpy = vi.fn(() => (snapshot.state === 'ready' ? sprite : null))
  const disposeSpy = vi.fn(() => {
    snapshot = { state: 'idle', error: null, url: snapshot.url }
  })
  const renderer: ShuttleGlbRenderer = {
    load: loadSpy as ShuttleGlbRenderer['load'],
    renderBus: renderBusSpy as ShuttleGlbRenderer['renderBus'],
    dispose: disposeSpy,
    getState: () => ({ ...snapshot }),
  }
  return {
    renderer,
    loadSpy,
    renderBusSpy,
    disposeSpy,
    sprite,
    setSnapshot: (s) => {
      snapshot = { ...s }
    },
  }
}

let rafQueue: FrameRequestCallback[] = []
let rafIdCounter = 1
let originalRaf: typeof window.requestAnimationFrame
let originalCancelRaf: typeof window.cancelAnimationFrame
const activeHarnesses: ControllerHarness[] = []

function flushRaf(): void {
  let guard = 0
  while (rafQueue.length > 0 && guard < 20) {
    const q = rafQueue
    rafQueue = []
    for (const cb of q) cb(performance.now())
    guard += 1
  }
}

function rawMapData(): Final25DMapData {
  return validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
}

function setupController(
  data: Final25DMapData = rawMapData(),
  viewport: Final25DViewport = VIEWPORT,
  extra: LabelViewOptions = {},
): ControllerHarness {
  const textOps: ViewTextOp[] = []
  const ctx = createFakeViewCtx(textOps)
  const canvasFake = createFakeCanvas(ctx, viewport.width, viewport.height)
  const container = {
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: viewport.width,
      height: viewport.height,
      right: viewport.width,
      bottom: viewport.height,
      x: 0,
      y: 0,
      toJSON() {},
    }),
    clientWidth: viewport.width,
    clientHeight: viewport.height,
  } as unknown as HTMLElement
  const onSelect = vi.fn()
  const onSelectShuttle = (extra.onSelectShuttle ?? vi.fn()) as ReturnType<typeof vi.fn>
  const densityChanges: ('overview' | 'detail')[] = []
  const labels = extra.labels ?? buildPhase10Labels()
  const controller = createFinal25DViewController({
    canvas: canvasFake.canvas,
    container,
    data,
    labels,
    getLabelObstacles: extra.getLabelObstacles,
    // 既定は loading のフェイク（実WebGL/GLB取得をテストで走らせない）。ready が要るテストは明示注入する。
    shuttleGlbRenderer: extra.shuttleGlbRenderer ?? makeFakeShuttleGlbRenderer().renderer,
    onSelect,
    onSelectShuttle,
    onDensityChange: (d) => densityChanges.push(d),
  })
  const harness: ControllerHarness = {
    controller,
    canvas: canvasFake,
    ctx,
    data,
    labels,
    textOps,
    onSelect,
    onSelectShuttle,
    densityChanges,
  }
  activeHarnesses.push(harness)
  flushRaf()
  return harness
}

function tapAt(canvas: FakeCanvas, x: number, y: number): void {
  tapWithPointer(canvas, x, y, 'mouse')
}

function tapWithPointer(
  canvas: FakeCanvas,
  x: number,
  y: number,
  pointerType: string,
): void {
  const event: PointerLike = {
    pointerId: 1,
    pointerType,
    button: 0,
    clientX: x,
    clientY: y,
    cancelable: false,
    preventDefault() {},
  }
  canvas.emit('pointerdown', event)
  canvas.emit('pointerup', event)
}

function offlinePlacedLabels(
  labels: { detail: Final25DLabel[]; overview: Final25DLabel[] },
  cam: Final25DCamera,
  obstacles: readonly Final25DRect[] = [],
  viewport: Final25DViewport = VIEWPORT,
): Final25DPlacedLabel[] {
  // Controller と同じ描画経路（drawFinal25DLabels）をテスト側でも再現して配置を得る。
  const ctx = createFakeViewCtx()
  return drawFinal25DLabels(ctx, labels, cam, viewport, { obstacles })
}

function fillTexts(ops: readonly ViewTextOp[]): ViewTextOp[] {
  // 'SoKanKan' はバス側面文字であり地図ラベルではないため、ラベル検証から除外する。
  return ops.filter((o) => o.type === 'fillText' && o.text !== 'SoKanKan')
}

// 指定した画面点を受け取るラベル（buildingId付き）を合成する。密度によらず同じラベルを返す。
function syntheticLabelsAt(
  buildingId: string,
  mapPt: { x: number; y: number },
): { detail: Final25DLabel[]; overview: Final25DLabel[] } {
  const base = buildPhase10Labels().detail.find(
    (l) => l.buildingId && l.buildingId !== buildingId,
  )!
  const label: Final25DLabel = { ...base, buildingId, x: mapPt.x, y: mapPt.y }
  return { detail: [label], overview: [label] }
}

// 画面中央に最も近い、predicate を満たす屋根ピッキング点を探す（無ければ null）。
function findRoofScreenPoint(
  cam: Final25DCamera,
  viewport: Final25DViewport,
  picker: ReturnType<typeof createFinal25DPicker>,
  predicate: (roofBid: string | null) => boolean,
): { x: number; y: number; roofBid: string | null } | null {
  let best: { x: number; y: number; roofBid: string | null } | null = null
  let bestDist = Number.POSITIVE_INFINITY
  for (let sy = 4; sy < viewport.height; sy += 4) {
    for (let sx = 4; sx < viewport.width; sx += 4) {
      const mapPt = canvasToMap(cam, viewport, { x: sx, y: sy })
      const roof = picker.pickAtScreen(mapPt.x, mapPt.y)
      const roofBid = roof ? roof.bid : null
      if (!predicate(roofBid)) continue
      const dist = Math.hypot(sx - viewport.width / 2, sy - viewport.height / 2)
      if (dist < bestDist) {
        bestDist = dist
        best = { x: sx, y: sy, roofBid }
      }
    }
  }
  return best
}

// 既存テストはシャトルバスの常時rAFループに影響されないよう、
// 既定では prefers-reduced-motion 有効（バス静止）としてスタブする。
// シャトルアニメーションのテストは個別に false へ差し替える。
function stubReducedMotion(reduced: boolean): void {
  const mql = {
    matches: reduced,
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() {
      return true
    },
  }
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn(() => mql),
  })
}

beforeEach(() => {
  stubReducedMotion(true)
  rafQueue = []
  rafIdCounter = 1
  originalRaf = window.requestAnimationFrame
  originalCancelRaf = window.cancelAnimationFrame
  ;(window as unknown as { requestAnimationFrame: (cb: FrameRequestCallback) => number }).requestAnimationFrame =
    (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafIdCounter++
    }
  ;(window as unknown as { cancelAnimationFrame: (id: number) => void }).cancelAnimationFrame = () => {}
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => createFakeViewCtx() as never,
  )
})

afterEach(() => {
  while (activeHarnesses.length > 0) {
    activeHarnesses.pop()!.controller.destroy()
  }
  ;(window as unknown as { requestAnimationFrame: typeof originalRaf }).requestAnimationFrame = originalRaf
  ;(window as unknown as { cancelAnimationFrame: typeof originalCancelRaf }).cancelAnimationFrame =
    originalCancelRaf
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Phase 9 Final25DViewController focusBuilding', () => {
  it('renders the display canvas at DPR 3 (not capped at 2) within the 4M pixel budget', () => {
    const originalDpr = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', { value: 3, configurable: true })
    try {
      const h = setupController()
      const canvas = h.canvas.canvas
      const at2x = computeFinal25DCanvasSize(VIEWPORT.width, VIEWPORT.height, 2)
      expect(canvas.width).toBe(VIEWPORT.width * 3)
      expect(canvas.height).toBe(VIEWPORT.height * 3)
      expect(canvas.width * canvas.height).toBeGreaterThan(at2x.pixels)
      expect(canvas.width * canvas.height).toBeLessThanOrEqual(FINAL25D_MAX_CANVAS_PIXELS)
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { value: originalDpr, configurable: true })
    }
  })

  it('factors horizontal compensation into the cache tier decision', () => {
    const originalDpr = window.devicePixelRatio
    Object.defineProperty(window, 'devicePixelRatio', { value: 3, configurable: true })
    let h: ControllerHarness
    try {
      h = setupController()
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { value: originalDpr, configurable: true })
    }
    const drawn: HTMLCanvasElement[] = []
    ;(h.ctx as unknown as { drawImage: (img: unknown) => void }).drawImage = (img: unknown) => {
      drawn.push(img as HTMLCanvasElement)
    }
    // fit * 1.7 at DPR3: cam.scale * dpr (~0.86) stays LOW, but
    // cam.scale * FINAL25D_HORIZONTAL_COMPENSATION * dpr (~1.08) exceeds 1.02 -> HIGH tier (1.5x).
    // （fit余白20px化で基準倍率が下がったため、補償の有無で閾値を跨ぐ倍率に調整）
    h.controller.zoomBy(1.7)
    flushRaf()
    h.controller.setEquipment(true) // forces an immediate rebuild at desiredTier()
    flushRaf()
    const last = drawn[drawn.length - 1]
    expect(last.width).toBeGreaterThan(h.data.meta.canvas.w)
    expect(last.width * last.height).toBeLessThanOrEqual(FINAL25D_MAX_CANVAS_PIXELS)
  })

  it('centers on the building at detail zoom (>= fit*2.2), notifies density, and returns false for unknown bid', () => {
    const h = setupController()
    const initial = h.controller.getCamera()!
    expect(labelDensityForCamera(initial)).toBe('overview')
    expect(h.densityChanges).toEqual([])

    const geometry = buildFinal25DGeometry(h.data)
    const mapW = h.data.meta.canvas.w
    const mapH = h.data.meta.canvas.h

    for (const bid of ['B001', 'B048', 'B080']) {
      expect(h.controller.focusBuilding(bid)).toBe(true)
      flushRaf()
      const g = geometry.byBid.get(bid)!
      const centerX = (g.roofBBox.minX + g.roofBBox.maxX) / 2
      const centerY = (g.roofBBox.minY + g.roofBBox.maxY) / 2
      const expected = clampCamera(
        {
          cx: centerX,
          cy: centerY,
          scale: Math.max(initial.fitScale * 2.2, initial.fitScale * 2.2),
          fitScale: initial.fitScale,
        },
        mapW,
        mapH,
        VIEWPORT,
      )
      const cam = h.controller.getCamera()!
      expect(cam.scale).toBeCloseTo(expected.scale, 6)
      expect(cam.scale).toBeCloseTo(initial.fitScale * 2.2, 6)
      expect(cam.cx).toBeCloseTo(expected.cx, 6)
      expect(cam.cy).toBeCloseTo(expected.cy, 6)
      expect(cam.fitScale).toBeCloseTo(initial.fitScale, 6)
      expect(labelDensityForCamera(cam)).toBe('detail')
    }
    expect(h.densityChanges).toEqual(['detail'])

    const beforeUnknown = h.controller.getCamera()!
    expect(h.controller.focusBuilding('B999')).toBe(false)
    flushRaf()
    expect(h.controller.getCamera()).toEqual(beforeUnknown)

    h.controller.destroy()
    expect(h.controller.focusBuilding('B001')).toBe(false)
  })

  it('places every one of the 80 building targets above the mobile bottom inset (portrait and landscape)', () => {
    const data = rawMapData()
    const geometry = buildFinal25DGeometry(data)
    const cases: { viewport: Final25DViewport; bottomInset: number }[] = [
      // 実機相当: 390x844 の地図領域 390x782 の44% = 344px をボトムシートが覆う
      { viewport: { width: 390, height: 844 }, bottomInset: 344 },
      // 実機相当: 844x390 の地図領域 844x328 の44% = 144px をボトムシートが覆う
      { viewport: { width: 844, height: 390 }, bottomInset: 144 },
    ]
    for (const { viewport, bottomInset } of cases) {
      const h = setupController(data, viewport)
      const fitScale = h.controller.getCamera()!.fitScale
      const visibleHeight = viewport.height - bottomInset
      for (const building of data.buildings) {
        expect(h.controller.focusBuilding(building.bid, { bottomInset })).toBe(true)
        const cam = h.controller.getCamera()!
        expect(cam.scale).toBeGreaterThanOrEqual(fitScale - 1e-9)
        expect(cam.scale).toBeLessThanOrEqual(fitScale * FINAL25D_MAX_ZOOM_FACTOR + 1e-9)
        expect(labelDensityForCamera(cam)).toBe('detail')
        const g = geometry.byBid.get(building.bid)!
        const center = {
          x: (g.roofBBox.minX + g.roofBBox.maxX) / 2,
          y: (g.roofBBox.minY + g.roofBBox.maxY) / 2,
        }
        const screen = mapToCanvas(cam, viewport, center)
        expect(screen.x).toBeCloseTo(viewport.width / 2, 6)
        expect(screen.y).toBeCloseTo(visibleHeight / 2, 6)
        expect(screen.x).toBeGreaterThanOrEqual(0)
        expect(screen.x).toBeLessThanOrEqual(viewport.width)
        expect(screen.y).toBeGreaterThanOrEqual(0)
        expect(screen.y).toBeLessThan(visibleHeight)
      }
    }
  })

  it('handles bottomInset bounds safely (negative/NaN/Infinity default to no inset, huge values clamp)', () => {
    const h = setupController()
    const geometry = buildFinal25DGeometry(h.data)
    const g = geometry.byBid.get('B048')!
    const center = {
      x: (g.roofBBox.minX + g.roofBBox.maxX) / 2,
      y: (g.roofBBox.minY + g.roofBBox.maxY) / 2,
    }

    expect(h.controller.focusBuilding('B048', { bottomInset: -40 })).toBe(true)
    const negative = h.controller.getCamera()!
    expect(h.controller.focusBuilding('B048', { bottomInset: Number.NaN })).toBe(true)
    const nan = h.controller.getCamera()!
    expect(nan).toEqual(negative)
    expect(h.controller.focusBuilding('B048', { bottomInset: Number.POSITIVE_INFINITY })).toBe(true)
    const infinite = h.controller.getCamera()!
    expect(infinite).toEqual(negative)

    // 負のインセットは余白なし（デスクトップ）として扱い、従来のクランプ済み中央寄せと一致
    const initial = h.controller.getCamera()!
    const expected = clampCamera(
      {
        cx: center.x,
        cy: center.y,
        scale: Math.min(
          initial.fitScale * FINAL25D_MAX_ZOOM_FACTOR,
          Math.max(initial.scale, initial.fitScale * 2.2),
        ),
        fitScale: initial.fitScale,
      },
      h.data.meta.canvas.w,
      h.data.meta.canvas.h,
      VIEWPORT,
    )
    expect(negative.cx).toBeCloseTo(expected.cx, 6)
    expect(negative.cy).toBeCloseTo(expected.cy, 6)
    expect(negative.scale).toBeCloseTo(expected.scale, 6)

    // 極端に大きいインセットは viewport.height - 1 に丸め、対象中心は画面内に残す
    expect(h.controller.focusBuilding('B048', { bottomInset: 1_000_000 })).toBe(true)
    const huge = h.controller.getCamera()!
    const screen = mapToCanvas(huge, VIEWPORT, center)
    expect(Number.isFinite(screen.x)).toBe(true)
    expect(Number.isFinite(screen.y)).toBe(true)
    expect(screen.x).toBeCloseTo(VIEWPORT.width / 2, 6)
    expect(screen.y).toBeCloseTo(1 / 2, 6)
    expect(screen.y).toBeGreaterThanOrEqual(0)
    expect(screen.y).toBeLessThan(VIEWPORT.height)
  })

  it('keeps a larger current zoom when focusing (clamped to fit*4 max)', () => {
    const h = setupController()
    h.controller.zoomBy(3)
    flushRaf()
    const zoomed = h.controller.getCamera()!
    expect(zoomed.scale).toBeCloseTo(zoomed.fitScale * 3, 5)

    expect(h.controller.focusBuilding('B001')).toBe(true)
    flushRaf()
    const focused = h.controller.getCamera()!
    expect(focused.scale).toBeCloseTo(focused.fitScale * 3, 5)
    expect(focused.scale).toBeLessThanOrEqual(focused.fitScale * 4 + 1e-9)

    // 既に最大倍率なら最大倍率を維持
    h.controller.zoomBy(10)
    flushRaf()
    const maxed = h.controller.getCamera()!
    expect(maxed.scale).toBeCloseTo(maxed.fitScale * 4, 5)
    expect(h.controller.focusBuilding('B048')).toBe(true)
    flushRaf()
    expect(h.controller.getCamera()!.scale).toBeCloseTo(maxed.fitScale * 4, 5)
  })
})

describe('Phase 9/10 label hit-test priority in Final25DViewController', () => {
  it('selects the roof building before a label overlapping it, and delegates outside label boxes to roof picking', () => {
    const h = setupController()
    h.controller.focusBuilding('B001')
    flushRaf()
    const cam = h.controller.getCamera()!
    expect(labelDensityForCamera(cam)).toBe('detail')
    const geometry = buildFinal25DGeometry(h.data)
    const picker = createFinal25DPicker(h.data.meta.projection.params, geometry)
    const placed = offlinePlacedLabels(h.labels, cam)
    expect(placed.length).toBeGreaterThan(0)

    // ラベルボックス内で、屋根ピッキング結果がそのラベル建物と異なる点を探す
    let labelPoint: { x: number; y: number } | null = null
    let labelBid: string | null = null
    let roofBidAtLabel: string | null = null
    for (const item of placed) {
      const box = item.box
      const candidates = [
        { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 },
        { x: box.left + 2, y: box.top + 2 },
        { x: box.right - 2, y: box.top + 2 },
        { x: box.left + 2, y: box.bottom - 2 },
        { x: box.right - 2, y: box.bottom - 2 },
      ]
      for (const point of candidates) {
        if (point.x < 0 || point.x > VIEWPORT.width || point.y < 0 || point.y > VIEWPORT.height) continue
        // 対象ラベルの箱内であること
        const boxHit =
          point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom
        if (!boxHit) continue
        const mapPt = canvasToMap(cam, VIEWPORT, point)
        const roof = picker.pickAtScreen(mapPt.x, mapPt.y)
        if (roof && roof.bid !== (item.label.buildingId ?? null)) {
          labelPoint = point
          labelBid = item.label.buildingId ?? null
          roofBidAtLabel = roof.bid
          break
        }
      }
      if (labelPoint) break
    }
    expect(labelPoint).not.toBeNull()
    expect(labelBid).toBeTruthy()
    expect(roofBidAtLabel).toBeTruthy()
    expect(roofBidAtLabel).not.toBe(labelBid)

    h.onSelect.mockClear()
    tapAt(h.canvas, labelPoint!.x, labelPoint!.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith(roofBidAtLabel)

    // ラベルボックス外で屋根に当たる画面点を探し、屋根ピッキングへ委譲されることを確認
    let roofPoint: { x: number; y: number } | null = null
    let roofBid: string | null = null
    for (let sy = 4; sy < VIEWPORT.height && !roofPoint; sy += 4) {
      for (let sx = 4; sx < VIEWPORT.width; sx += 4) {
        const mapPt = canvasToMap(cam, VIEWPORT, { x: sx, y: sy })
        const roof = picker.pickAtScreen(mapPt.x, mapPt.y)
        if (!roof) continue
        const labelHit = placed.find((item) => {
          const b = item.box
          return sx >= b.left && sx <= b.right && sy >= b.top && sy <= b.bottom
        })
        if (labelHit) continue
        roofPoint = { x: sx, y: sy }
        roofBid = roof.bid
        break
      }
    }
    expect(roofPoint).not.toBeNull()
    expect(roofBid).toBeTruthy()

    h.onSelect.mockClear()
    tapAt(h.canvas, roofPoint!.x, roofPoint!.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith(roofBid)
  })

  it('uses the rendered Phase 10 label positions (not raw 7/4 production labels) for hit testing', () => {
    const h = setupController()
    h.controller.focusBuilding('B048')
    flushRaf()
    const cam = h.controller.getCamera()!
    const placed = offlinePlacedLabels(h.labels, cam)
    // B048 のラベルが描画候補に含まれ、その中心タップで B048 が選ばれる
    const b048 = placed.find((p) => p.label.buildingId === 'B048')
    expect(b048).toBeTruthy()
    const point = {
      x: (b048!.box.left + b048!.box.right) / 2,
      y: (b048!.box.top + b048!.box.bottom) / 2,
    }
    expect(point.x).toBeGreaterThanOrEqual(0)
    expect(point.y).toBeGreaterThanOrEqual(0)
    h.onSelect.mockClear()
    tapAt(h.canvas, point.x, point.y)
    expect(h.onSelect).toHaveBeenLastCalledWith('B048')
    // mapToCanvas の座標系と配置が一致していること（ラベル中心付近にアンカーがある）
    const anchorScreen = mapToCanvas(cam, VIEWPORT, { x: b048!.label.x, y: b048!.label.y })
    expect(Math.abs(anchorScreen.x - b048!.sx)).toBeLessThan(1e-6)
  })

  it('uses labels option initially and setLabels redraws immediately with new labels without resetting camera', () => {
    const off = buildPhase10Labels()
    const on = buildPhase10Labels({ showCandidateLabels: true })
    const h = setupController(rawMapData(), VIEWPORT, { labels: off })
    const initialFills = fillTexts(h.textOps)
    // モバイル overview では48px変位上限内の部分集合のみ配置される（一時省略あり）。
    const initialPlaced = offlinePlacedLabels(off, h.controller.getCamera()!)
    // 建物ラベルの後に、画面空間の停留所ラベル4件が必ず追加される。
    expect(initialFills).toHaveLength(initialPlaced.length + SHUTTLE_STOPS.length)
    expect(initialFills.slice(0, initialPlaced.length).map((o) => o.text)).toEqual(
      initialPlaced.map((p) => p.label.text),
    )
    expect(initialFills.slice(initialPlaced.length).map((o) => o.text)).toEqual(
      SHUTTLE_STOPS.map((s) => s.label),
    )
    expect(initialPlaced.length).toBeGreaterThan(0)
    expect(initialPlaced.length).toBeLessThanOrEqual(51)
    for (const item of initialPlaced) {
      expect(item.displacementPx).toBeLessThanOrEqual(48)
      expect(item.box.left).toBeGreaterThanOrEqual(0)
      expect(item.box.right).toBeLessThanOrEqual(VIEWPORT.width)
      expect(item.box.top).toBeGreaterThanOrEqual(0)
      expect(item.box.bottom).toBeLessThanOrEqual(VIEWPORT.height)
    }
    for (const op of initialFills) expect(op.text).not.toContain('（候補）')

    // カメラを動かしてからラベルを差し替える（カメラは維持されること）
    expect(h.controller.focusBuilding('B008')).toBe(true)
    flushRaf()
    const camBefore = h.controller.getCamera()!
    const offTextsAtCam = offlinePlacedLabels(off, camBefore).map((p) => p.label.text)
    expect(offTextsAtCam).not.toContain('名称確認中')
    expect(off.detail).toHaveLength(51)
    expect(on.detail).toHaveLength(75)
    h.textOps.length = 0

    h.controller.setLabels(on)
    // setLabels は即座に描画をスケジュールし、カメラ・再生成を行わない
    expect(rafQueue.length).toBeGreaterThan(0)
    expect(h.controller.getCamera()).toEqual(camBefore)
    flushRaf()
    expect(h.controller.getCamera()).toEqual(camBefore)
    const fills = fillTexts(h.textOps)
    expect(fills.map((o) => o.text)).toContain('Δ館（西棟）')
    const buildingFills = fills.slice(0, fills.length - SHUTTLE_STOPS.length)
    expect(buildingFills.map((o) => o.text)).toEqual(
      offlinePlacedLabels(on, camBefore).map((p) => p.label.text),
    )
    for (const op of fills) expect(op.text).not.toContain('名称確認中')
  })

  it('refreshLabels calls getLabelObstacles at render and updates placement when obstacle rect changes', () => {
    const labels = buildPhase10Labels()
    const desktop: Final25DViewport = { width: 1440, height: 900 }
    let obstacles: Final25DRect[] = []
    let calls = 0
    const h = setupController(rawMapData(), desktop, {
      labels,
      getLabelObstacles: () => {
        calls += 1
        return obstacles
      },
    })
    expect(calls).toBeGreaterThan(0)
    const cam = h.controller.getCamera()!
    const placed = offlinePlacedLabels(labels, cam, [], desktop)
    expect(placed.length).toBeGreaterThan(0)
    expect(placed.length).toBeLessThanOrEqual(51)
    expect(fillTexts(h.textOps)).toHaveLength(placed.length + SHUTTLE_STOPS.length)
    const initialTexts = fillTexts(h.textOps).map((o) => `${o.text}@${o.y.toFixed(2)}`)

    const target = placed[0]
    const obstacle: Final25DRect = { ...target.box }
    obstacles = [obstacle]
    const callsBefore = calls
    h.textOps.length = 0
    h.controller.refreshLabels()
    // getLabelObstacles は次回描画時に取得される
    expect(calls).toBe(callsBefore)
    expect(rafQueue.length).toBeGreaterThan(0)
    flushRaf()
    expect(calls).toBe(callsBefore + 1)
    expect(h.controller.getCamera()).toEqual(cam)

    const expected = offlinePlacedLabels(labels, cam, [obstacle], desktop)
    const actualFills = fillTexts(h.textOps)
    expect(actualFills).toHaveLength(expected.length + SHUTTLE_STOPS.length)
    const buildingFills = actualFills.slice(0, expected.length)
    expect(buildingFills.map((o) => o.text)).toEqual(expected.map((p) => p.label.text))
    for (let i = 0; i < expected.length; i += 1) {
      expect(buildingFills[i].x).toBeCloseTo(expected[i].sx, 6)
      expect(buildingFills[i].y).toBeCloseTo(expected[i].sy, 6)
    }
    const afterTexts = actualFills.map((o) => `${o.text}@${o.y.toFixed(2)}`)
    expect(afterTexts).not.toEqual(initialTexts)
    for (const item of expected) {
      const overlap =
        item.box.left < obstacle.right &&
        item.box.right > obstacle.left &&
        item.box.top < obstacle.bottom &&
        item.box.bottom > obstacle.top
      expect(overlap).toBe(false)
    }
  })

  it('selects the building for a candidate positional label and a selected-only label', () => {
    const onLabels = buildPhase10Labels({ showCandidateLabels: true, selectedBuildingId: 'B012' })
    const h = setupController(rawMapData(), VIEWPORT, { labels: onLabels })
    expect(h.controller.focusBuilding('B012')).toBe(true)
    flushRaf()
    let cam = h.controller.getCamera()!
    let placed = offlinePlacedLabels(onLabels, cam)
    const candidate = placed.find((p) => p.label.buildingId === 'B012')
    expect(candidate).toBeTruthy()
    expect(candidate!.label.labelKind).toBe('candidate')
    expect(candidate!.label.text).toBe('渡り廊下（共用棟・本館間）')
    const candidatePoint = {
      x: (candidate!.box.left + candidate!.box.right) / 2,
      y: (candidate!.box.top + candidate!.box.bottom) / 2,
    }
    h.onSelect.mockClear()
    tapAt(h.canvas, candidatePoint.x, candidatePoint.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith('B012')

    const selectedOnlyId = PHASE10_POLICY.unconfirmedBuildingIds[0]
    const selectedLabels = buildPhase10Labels({ selectedBuildingId: selectedOnlyId })
    h.controller.setLabels(selectedLabels)
    expect(h.controller.focusBuilding(selectedOnlyId)).toBe(true)
    flushRaf()
    cam = h.controller.getCamera()!
    placed = offlinePlacedLabels(selectedLabels, cam)
    const selectedLabel = placed.find((p) => p.label.labelKind === 'selected')
    expect(selectedLabel).toBeTruthy()
    expect(selectedLabel!.label.text).toBe('選択中')
    expect(selectedLabel!.label.buildingId).toBe(selectedOnlyId)
    const selectedPoint = {
      x: (selectedLabel!.box.left + selectedLabel!.box.right) / 2,
      y: (selectedLabel!.box.top + selectedLabel!.box.bottom) / 2,
    }
    h.onSelect.mockClear()
    tapAt(h.canvas, selectedPoint.x, selectedPoint.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith(selectedOnlyId)
  })

  it('selects the roof building when a synthetic label for another building overlaps its roof', () => {
    const labelBid = 'B001'
    const h = setupController()
    const cam = h.controller.getCamera()!
    const geometry = buildFinal25DGeometry(h.data)
    const picker = createFinal25DPicker(h.data.meta.projection.params, geometry)
    const found = findRoofScreenPoint(cam, VIEWPORT, picker, (roofBid) => roofBid !== null && roofBid !== labelBid)
    expect(found).not.toBeNull()
    expect(found!.roofBid).toBeTruthy()
    expect(found!.roofBid).not.toBe(labelBid)

    const synth = syntheticLabelsAt(labelBid, canvasToMap(cam, VIEWPORT, found!))
    h.controller.setLabels(synth)
    flushRaf()
    const placed = offlinePlacedLabels(synth, cam)
    expect(placed).toHaveLength(1)
    expect(placed[0].label.buildingId).toBe(labelBid)
    const point = {
      x: (placed[0].box.left + placed[0].box.right) / 2,
      y: (placed[0].box.top + placed[0].box.bottom) / 2,
    }
    // タップ点が建物Bの屋根上であり、合成ラベルAの箱内であることを再確認する
    const mapPt = canvasToMap(cam, VIEWPORT, point)
    expect(picker.pickAtScreen(mapPt.x, mapPt.y)?.bid).toBe(found!.roofBid)

    h.onSelect.mockClear()
    tapAt(h.canvas, point.x, point.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith(found!.roofBid)
  })

  it('falls back to a label in empty space with no roof under the tap point', () => {
    const labelBid = 'B001'
    const h = setupController()
    const cam = h.controller.getCamera()!
    const geometry = buildFinal25DGeometry(h.data)
    const picker = createFinal25DPicker(h.data.meta.projection.params, geometry)
    const found = findRoofScreenPoint(cam, VIEWPORT, picker, (roofBid) => roofBid === null)
    expect(found).not.toBeNull()
    expect(found!.roofBid).toBeNull()

    const synth = syntheticLabelsAt(labelBid, canvasToMap(cam, VIEWPORT, found!))
    h.controller.setLabels(synth)
    flushRaf()
    const placed = offlinePlacedLabels(synth, cam)
    expect(placed).toHaveLength(1)
    const point = {
      x: (placed[0].box.left + placed[0].box.right) / 2,
      y: (placed[0].box.top + placed[0].box.bottom) / 2,
    }
    const mapPt = canvasToMap(cam, VIEWPORT, point)
    expect(picker.pickAtScreen(mapPt.x, mapPt.y)).toBeNull()

    h.onSelect.mockClear()
    tapAt(h.canvas, point.x, point.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith(labelBid)
  })

  it('deselects on empty ground with neither roof nor label under the tap point', () => {
    const h = setupController()
    const cam = h.controller.getCamera()!
    const geometry = buildFinal25DGeometry(h.data)
    const picker = createFinal25DPicker(h.data.meta.projection.params, geometry)
    const placed = offlinePlacedLabels(h.labels, cam)
    // ラベル箱の外にある屋根なし点を探す
    let emptyPoint: { x: number; y: number } | null = null
    outer: for (let sy = 4; sy < VIEWPORT.height; sy += 4) {
      for (let sx = 4; sx < VIEWPORT.width; sx += 4) {
        const insideLabel = placed.some(
          (item) => sx >= item.box.left && sx <= item.box.right && sy >= item.box.top && sy <= item.box.bottom,
        )
        if (insideLabel) continue
        const mapPt = canvasToMap(cam, VIEWPORT, { x: sx, y: sy })
        if (picker.pickAtScreen(mapPt.x, mapPt.y)) continue
        emptyPoint = { x: sx, y: sy }
        break outer
      }
    }
    expect(emptyPoint).not.toBeNull()

    h.onSelect.mockClear()
    tapAt(h.canvas, emptyPoint!.x, emptyPoint!.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith(null)
  })

  it('delegates an area label (no buildingId) to roof picking instead of selecting it as a building', () => {
    const desktop: Final25DViewport = { width: 1440, height: 900 }
    const onLabels = buildPhase10Labels({ showCandidateLabels: true })
    const h = setupController(rawMapData(), desktop, { labels: onLabels })
    const areaDef = PHASE10_AREA_LABELS.find((d) => d.areaId === 'beta-area-village')!
    let areaItem: Final25DPlacedLabel | null = null
    let cam = h.controller.getCamera()!
    const betaIds = ['B070', 'B071', 'B072', 'B067', 'B074', 'B075', 'B077']
    for (const memberId of betaIds) {
      expect(h.controller.focusBuilding(memberId)).toBe(true)
      flushRaf()
      cam = h.controller.getCamera()!
      const placed = offlinePlacedLabels(onLabels, cam, [], desktop)
      const found = placed.find((p) => p.label.areaId === areaDef.areaId)
      if (found) {
        areaItem = found
        break
      }
    }
    expect(areaItem).not.toBeNull()
    expect(areaItem!.label.buildingId).toBeUndefined()
    expect(areaItem!.label.text).toBe('βヴィレッジ')

    const geometry = buildFinal25DGeometry(h.data)
    const picker = createFinal25DPicker(h.data.meta.projection.params, geometry)
    const box = areaItem!.box
    const points = [
      { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 },
      { x: box.left + 2, y: box.top + 2 },
      { x: box.right - 2, y: box.top + 2 },
      { x: box.left + 2, y: box.bottom - 2 },
      { x: box.right - 2, y: box.bottom - 2 },
    ]
    let point = points[0]
    let expected: string | null = null
    for (const p of points) {
      if (p.x < 0 || p.x > desktop.width || p.y < 0 || p.y > desktop.height) continue
      const mapPt = canvasToMap(cam, desktop, p)
      const roof = picker.pickAtScreen(mapPt.x, mapPt.y)
      point = p
      expected = roof ? roof.bid : null
      if (roof) break
    }
    h.onSelect.mockClear()
    tapAt(h.canvas, point.x, point.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith(expected)
  })
})

// ---------------------------------------------------------------------------
// Task 3: Final25D controller player / input / camera / depth integration
// ---------------------------------------------------------------------------

type ManualClock = { now: number; set: (time: number) => void }

type RecordedDrawOp = {
  type: 'fill' | 'fillRect' | 'fillText' | 'strokeText'
  fillStyle: string
  text?: string
  x?: number
  y?: number
  w?: number
  h?: number
}

type PlayerHarness = ControllerHarness & {
  clock: ManualClock
  playerChanges: Final25DPlayerState[]
  interactionChanges: Final25DInteractionInfo[]
  controlsReady: ReturnType<typeof vi.fn>
  drawOps: RecordedDrawOp[]
  advance: (time: number) => number
  pending: () => number
}

let sharedPlayerMapData: Final25DMapData | null = null

function sharedMapData(): Final25DMapData {
  if (!sharedPlayerMapData) sharedPlayerMapData = rawMapData()
  return sharedPlayerMapData
}

function installManualClock(start = 1000): ManualClock {
  const clock: ManualClock = {
    now: start,
    set(time: number) {
      clock.now = time
    },
  }
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now)
  return clock
}

function createRecordingViewCtx(
  ops: RecordedDrawOp[],
  textOps?: ViewTextOp[],
): CanvasRenderingContext2D {
  const target = createFakeViewCtx(textOps)
  const readFillStyle = (): string =>
    String((target as unknown as { fillStyle?: unknown }).fillStyle ?? '')
  return new Proxy(target, {
    get(t, prop) {
      if (prop === 'fillRect') {
        return (x: number, y: number, w: number, h: number) => {
          ops.push({ type: 'fillRect', fillStyle: readFillStyle(), x, y, w, h })
        }
      }
      if (prop === 'fill') {
        return () => {
          ops.push({ type: 'fill', fillStyle: readFillStyle() })
        }
      }
      if (prop === 'fillText') {
        return (text: string, x: number, y: number) => {
          ops.push({ type: 'fillText', fillStyle: readFillStyle(), text, x, y })
          ;(t as unknown as { fillText: (text: string, x: number, y: number) => void }).fillText.call(
            t,
            text,
            x,
            y,
          )
        }
      }
      if (prop === 'strokeText') {
        return (text: string, x: number, y: number) => {
          ops.push({ type: 'strokeText', fillStyle: readFillStyle(), text, x, y })
          ;(t as unknown as { strokeText: (text: string, x: number, y: number) => void }).strokeText.call(
            t,
            text,
            x,
            y,
          )
        }
      }
      const value = Reflect.get(t, prop, t)
      return typeof value === 'function'
        ? (value as (...args: unknown[]) => unknown).bind(t)
        : value
    },
    set(t, prop, value) {
      ;(t as unknown as Record<string, unknown>)[prop as string] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

function setupPlayerController(params: {
  data?: Final25DMapData
  viewport?: Final25DViewport
  player: Final25DPlayerOptions
  labels?: { detail: Final25DLabel[]; overview: Final25DLabel[] }
  getLabelObstacles?: () => Final25DRect[]
  clock?: ManualClock
  onSelect?: (bid: string | null) => void
  onPlayerChange?: (state: Final25DPlayerState) => void
  onInteractionChange?: (info: Final25DInteractionInfo) => void
  onControlsReady?: () => void
}): PlayerHarness {
  const clock = params.clock ?? installManualClock(1000)
  const data = params.data ?? sharedMapData()
  const viewport = params.viewport ?? VIEWPORT
  const drawOps: RecordedDrawOp[] = []
  const textOps: ViewTextOp[] = []
  const ctx = createRecordingViewCtx(drawOps, textOps)
  const canvasFake = createFakeCanvas(ctx, viewport.width, viewport.height)
  const container = {
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: viewport.width,
      height: viewport.height,
      right: viewport.width,
      bottom: viewport.height,
      x: 0,
      y: 0,
      toJSON() {},
    }),
    clientWidth: viewport.width,
    clientHeight: viewport.height,
  } as unknown as HTMLElement
  const playerChanges: Final25DPlayerState[] = []
  const interactionChanges: Final25DInteractionInfo[] = []
  const onSelect = vi.fn(params.onSelect ?? (() => {}))
  const onSelectShuttle = vi.fn()
  const controlsReady = vi.fn(() => {
    params.onControlsReady?.()
  })
  const densityChanges: ('overview' | 'detail')[] = []
  const labels = params.labels ?? buildPhase10Labels()
  const controller = createFinal25DViewController({
    canvas: canvasFake.canvas,
    container,
    data,
    labels,
    getLabelObstacles: params.getLabelObstacles,
    onSelect,
    onSelectShuttle,
    onDensityChange: (d) => densityChanges.push(d),
    player: params.player,
    onPlayerChange: (state) => {
      playerChanges.push(state)
      params.onPlayerChange?.(state)
    },
    onInteractionChange: (info) => {
      interactionChanges.push(info)
      params.onInteractionChange?.(info)
    },
    onControlsReady: controlsReady,
  })
  const harness: PlayerHarness = {
    controller,
    canvas: canvasFake,
    ctx,
    data,
    labels,
    textOps,
    onSelect,
    onSelectShuttle,
    densityChanges,
    clock,
    playerChanges,
    interactionChanges,
    controlsReady,
    drawOps,
    advance(time: number) {
      clock.set(time)
      const q = rafQueue
      rafQueue = []
      for (const cb of q) cb(time)
      return q.length
    },
    pending: () => rafQueue.length,
  }
  activeHarnesses.push(harness)
  return harness
}

function makeOutdoorInitial(
  data: Final25DMapData,
  point: { x: number; y: number },
  facing: Final25DPlayerState['facing'] = 'down',
): Final25DPlayerState {
  const base = createFinal25DPlayerState(data, createFinal25DWalkGrid(data))
  return {
    ...base,
    x: point.x,
    y: point.y,
    facing,
    moving: false,
    mode: 'outdoor',
    buildingId: null,
    spawned: true,
  }
}

function makeOutdoorAtAccessPoint(
  data: Final25DMapData,
  point: { x: number; y: number },
  grid: Final25DWalkGrid,
): Final25DPlayerState {
  const base = createFinal25DPlayerState(data, grid)
  return {
    ...base,
    x: point.x,
    y: point.y,
    facing: 'down',
    moving: false,
    mode: 'outdoor',
    buildingId: null,
    spawned: true,
    currentEntranceId: null,
    currentExitId: null,
    indoorMapState: 'not_verified',
    transitionState: 'idle',
  }
}

type WalkDirection = {
  dx: number
  dy: number
  key: string
}

function findWalkableDirection(
  grid: Final25DWalkGrid,
  point: { x: number; y: number },
): WalkDirection | null {
  const directions: WalkDirection[] = [
    { dx: 1, dy: 0, key: 'ArrowRight' },
    { dx: -1, dy: 0, key: 'ArrowLeft' },
    { dx: 0, dy: 1, key: 'ArrowDown' },
    { dx: 0, dy: -1, key: 'ArrowUp' },
  ]
  for (const dir of directions) {
    const neighborX = point.x + dir.dx * grid.cell
    const neighborY = point.y + dir.dy * grid.cell
    if (grid.isWalkableAt(neighborX, neighborY)) return dir
  }
  return null
}

type EntranceFixture = {
  data: Final25DMapData
  grid: Final25DWalkGrid
  entrance: Final25DEntrance
  buildingName: string
  accessPoint: { x: number; y: number }
  initialState: Final25DPlayerState
  info: Final25DInteractionInfo
  direction: WalkDirection
}

function findReachableEntranceFixture(
  data: Final25DMapData = sharedMapData(),
): EntranceFixture {
  const grid = createFinal25DEnhancedWalkGrid(data)
  const spawn = createFinal25DPlayerState(data, grid)
  const reachable = computeFinal25DReachableMask(grid, spawn)
  for (const entrance of FINAL25D_ENTRANCES.entrances) {
    if (!isUsableEntrance(entrance) || entrance.status !== 'candidate') continue
    const record = getBuildingEntranceRecord(FINAL25D_ENTRANCES, entrance.buildingId)
    if (!record || record.canEnter !== true) continue
    if (!record.usableEntranceIds.includes(entrance.id)) continue
    const accessPoint = resolveEntranceAccessPoint(
      entrance,
      grid,
      FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
    )
    if (!accessPoint) continue
    if (!isFinal25DPointReachable(reachable, grid, accessPoint)) continue
    const direction = findWalkableDirection(grid, accessPoint)
    if (!direction) continue
    const initialState = makeOutdoorAtAccessPoint(data, accessPoint, grid)
    if (!grid.isWalkableAt(initialState.x, initialState.y)) continue
    const info = computeInteractionInfo(initialState, FINAL25D_ENTRANCES, grid)
    if (info.kind !== 'entrance') continue
    if (info.entranceId !== entrance.id || info.buildingId !== entrance.buildingId) continue
    return {
      data,
      grid,
      entrance,
      buildingName: getBuildingNameForDisplay(entrance.buildingId),
      accessPoint,
      initialState,
      info,
      direction,
    }
  }
  throw new Error('reachable candidate entrance fixture not found')
}

function findOpenWalkable(
  grid: Final25DWalkGrid,
  margin = 2,
  minX = 0,
  maxX = Infinity,
): { x: number; y: number } {
  for (let r = margin; r < grid.rows - margin; r += 1) {
    for (let c = margin; c < grid.cols - margin; c += 1) {
      const x = (c + 0.5) * grid.cell
      if (x < minX || x > maxX) continue
      const y = (r + 0.5) * grid.cell
      let ok = true
      for (let dr = -margin; dr <= margin && ok; dr += 1) {
        for (let dc = -margin; dc <= margin; dc += 1) {
          if (!grid.isWalkableAt((c + dc + 0.5) * grid.cell, (r + dr + 0.5) * grid.cell)) {
            ok = false
            break
          }
        }
      }
      if (ok) return { x, y }
    }
  }
  throw new Error(`open walkable cell not found (margin=${margin}, x=[${minX},${maxX}])`)
}

function findHorizontalWalkableRun(
  grid: Final25DWalkGrid,
  runCells = 16,
  minX = 400,
  maxX = 1000,
): { x: number; y: number } {
  for (let r = 0; r < grid.rows; r += 1) {
    for (let c = 0; c <= grid.cols - runCells; c += 1) {
      const x = (c + 0.5) * grid.cell
      if (x < minX || x > maxX) continue
      const y = (r + 0.5) * grid.cell
      let ok = true
      for (let k = 0; k < runCells; k += 1) {
        if (!grid.isWalkableAt((c + k + 0.5) * grid.cell, y)) {
          ok = false
          break
        }
      }
      if (ok) return { x, y }
    }
  }
  throw new Error(`horizontal walkable run not found (cells=${runCells})`)
}

function dispatchKey(
  type: 'keydown' | 'keyup',
  key: string,
  init: KeyboardEventInit = {},
): KeyboardEvent {
  const event = new KeyboardEvent(type, {
    key,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  window.dispatchEvent(event)
  return event
}

function withVisibilityHidden(run: () => void): void {
  const originalOwn = Object.getOwnPropertyDescriptor(document, 'visibilityState')
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => 'hidden',
  })
  try {
    run()
  } finally {
    if (originalOwn) Object.defineProperty(document, 'visibilityState', originalOwn)
    else delete (document as unknown as { visibilityState?: string }).visibilityState
  }
}

function spriteOps(ops: readonly RecordedDrawOp[]): number[] {
  const out: number[] = []
  ops.forEach((op, index) => {
    if (op.type === 'fillRect' && op.w === 2 && op.h === 2) out.push(index)
  })
  return out
}

describe('Task 3 Final25D controller player integration', () => {
  it('spawns once at the provisional WN003 spawn, notifies immediately, and focuses with introMs 0', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const expectedSpawn = createFinal25DPlayerState(data, grid)
    const clock = installManualClock(1000)
    const h = setupPlayerController({ data, clock, player: { introMs: 0 } })

    expect(h.playerChanges).toHaveLength(1)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    const state = h.controller.getPlayerState()!
    expect(state).toEqual(expectedSpawn)
    expect(state.id).toBe(FINAL25D_PLAYER_ID)
    expect(state.spawnStatus).toBe('provisional')
    expect(state.spawnSourceId).toBe('phase6b-wn003')
    expect(state.spawnLabel).toContain('南門付近')
    expect(state.mode).toBe('outdoor')
    expect(state.facing).toBe('down')
    expect(state.moving).toBe(false)
    expect(state.spawned).toBe(true)
    expect(state.buildingId).toBeNull()
    expect(h.playerChanges[0]).toEqual(state)
    expect(h.playerChanges[0]).not.toBe(state)
    expect(h.controller.getPlayerState()).not.toBe(state)

    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const fitScale = fitCamera(mapW, mapH, VIEWPORT).fitScale
    const expectedCam = clampCamera(
      { cx: state.x, cy: state.y, scale: fitScale * 2.2, fitScale },
      mapW,
      mapH,
      VIEWPORT,
    )
    const cam = h.controller.getCamera()!
    expect(cam.scale).toBeCloseTo(expectedCam.scale, 6)
    expect(cam.cx).toBeCloseTo(expectedCam.cx, 6)
    expect(cam.cy).toBeCloseTo(expectedCam.cy, 6)
    expect(cam.fitScale).toBeCloseTo(expectedCam.fitScale, 6)
    expect(labelDensityForCamera(cam)).toBe('detail')
    expect(h.densityChanges).toEqual(['detail'])

    expect(h.pending()).toBeGreaterThanOrEqual(1)
    h.advance(1000)
    expect(h.pending()).toBe(0)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    expect(h.playerChanges).toHaveLength(1)
  })

  it('reuses a provided initial player state without respawning', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const point = findOpenWalkable(grid, 2)
    const spawn = createFinal25DPlayerState(data, grid)
    expect(Math.hypot(point.x - spawn.x, point.y - spawn.y)).toBeGreaterThan(16)
    const initial = makeOutdoorInitial(data, point, 'left')
    const clock = installManualClock(1500)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, initial },
    })

    expect(h.playerChanges).toHaveLength(1)
    const state = h.controller.getPlayerState()!
    expect(state).toEqual(initial)
    expect(state.x).not.toBeCloseTo(spawn.x, 6)
    expect(state.y).not.toBeCloseTo(spawn.y, 6)
    expect(state.facing).toBe('left')
    expect(h.playerChanges[0]).toEqual(initial)
    expect(h.playerChanges[0]).not.toBe(initial)
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const fitScale = fitCamera(mapW, mapH, VIEWPORT).fitScale
    const expectedCam = clampCamera(
      { cx: point.x, cy: point.y, scale: fitScale * 2.2, fitScale },
      mapW,
      mapH,
      VIEWPORT,
    )
    const cam = h.controller.getCamera()!
    expect(cam.cx).toBeCloseTo(expectedCam.cx, 5)
    expect(cam.cy).toBeCloseTo(expectedCam.cy, 5)
    expect(cam.scale).toBeCloseTo(expectedCam.scale, 6)
    h.advance(1500)
    expect(h.playerChanges).toHaveLength(1)
    expect(h.controller.getPlayerState()).toEqual(initial)
    expect(h.pending()).toBe(0)
  })

  it('autoFocus false keeps the fit overview and marks controls ready; custom speed scales movement', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const fitScale = fitCamera(mapW, mapH, VIEWPORT).fitScale
    const start = findHorizontalWalkableRun(grid, 16, 400, 1000)
    const initial = makeOutdoorInitial(data, start)
    const clock = installManualClock(3500)
    const h = setupPlayerController({
      data,
      clock,
      player: { autoFocus: false, initial },
    })
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    expect(h.playerChanges).toHaveLength(1)
    const cam = h.controller.getCamera()!
    expect(cam.scale).toBeCloseTo(fitScale, 6)
    expect(cam.cx).toBeCloseTo(mapW / 2, 6)
    expect(cam.cy).toBeCloseTo(mapH / 2, 6)
    expect(h.pending()).toBeGreaterThanOrEqual(1)
    h.advance(3500)
    expect(h.pending()).toBe(0)
    expect(h.controller.getCamera()!.scale).toBeCloseTo(fitScale, 6)
    h.controller.destroy()

    const clock2 = installManualClock(3600)
    const h2 = setupPlayerController({
      data,
      clock: clock2,
      player: { introMs: 0, initial, speed: 80 },
    })
    h2.advance(3600)
    expect(h2.pending()).toBe(0)
    h2.controller.setExternalDirection(1, 0)
    h2.advance(3600)
    const moved = h2.controller.getPlayerState()!
    expect(moved.x - start.x).toBeCloseTo(80 / 60, 4)
    h2.controller.setExternalDirection(0, 0)
    h2.advance(3616)
    expect(h2.pending()).toBe(0)
  })

  it('animates the intro from fit overview to the player target over introMs and then stops scheduling frames', () => {
    const data = sharedMapData()
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const fitScale = fitCamera(mapW, mapH, VIEWPORT).fitScale
    const clock = installManualClock(2000)
    const h = setupPlayerController({ data, clock, player: { introMs: 60 } })

    const initialCam = h.controller.getCamera()!
    expect(initialCam.scale).toBeCloseTo(fitScale, 6)
    expect(initialCam.cx).toBeCloseTo(mapW / 2, 6)
    expect(initialCam.cy).toBeCloseTo(mapH / 2, 6)
    expect(h.controlsReady).not.toHaveBeenCalled()
    expect(h.playerChanges).toHaveLength(1)
    expect(h.densityChanges).toEqual([])

    const player = h.controller.getPlayerState()!
    const target = clampCamera(
      { cx: player.x, cy: player.y, scale: fitScale * 2.2, fitScale },
      mapW,
      mapH,
      VIEWPORT,
    )

    h.advance(2000)
    expect(h.controller.getCamera()!.scale).toBeCloseTo(fitScale, 6)
    expect(h.controlsReady).not.toHaveBeenCalled()
    expect(h.pending()).toBe(1)

    h.advance(2020)
    const cam1 = h.controller.getCamera()!
    expect(cam1.scale).toBeGreaterThan(fitScale)
    expect(cam1.scale).toBeLessThan(target.scale)
    expect(h.controlsReady).not.toHaveBeenCalled()
    expect(h.pending()).toBe(1)

    h.advance(2040)
    const cam2 = h.controller.getCamera()!
    expect(cam2.scale).toBeGreaterThan(cam1.scale)
    expect(cam2.scale).toBeLessThan(target.scale)
    expect(h.pending()).toBe(1)

    h.advance(2060)
    const finalCam = h.controller.getCamera()!
    expect(finalCam.scale).toBeCloseTo(target.scale, 6)
    expect(finalCam.cx).toBeCloseTo(target.cx, 6)
    expect(finalCam.cy).toBeCloseTo(target.cy, 6)
    expect(finalCam.fitScale).toBeCloseTo(target.fitScale, 6)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    expect(h.densityChanges).toEqual(['detail'])
    expect(h.pending()).toBe(0)

    h.advance(2120)
    expect(h.pending()).toBe(0)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
  })

  it('finishes the intro immediately to the target when movement input arrives during the intro', () => {
    const data = sharedMapData()
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const fitScale = fitCamera(mapW, mapH, VIEWPORT).fitScale
    const clock = installManualClock(3000)
    const h = setupPlayerController({ data, clock, player: { introMs: 200 } })

    h.advance(3000)
    h.advance(3050)
    const midCam = h.controller.getCamera()!
    expect(midCam.scale).toBeLessThan(fitScale * 2.2)
    expect(h.controlsReady).not.toHaveBeenCalled()
    const player = h.controller.getPlayerState()!
    const target = clampCamera(
      { cx: player.x, cy: player.y, scale: fitScale * 2.2, fitScale },
      mapW,
      mapH,
      VIEWPORT,
    )

    const down = dispatchKey('keydown', 'ArrowRight')
    expect(down.defaultPrevented).toBe(true)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    const camAfterKey = h.controller.getCamera()!
    expect(camAfterKey.scale).toBeCloseTo(target.scale, 6)
    expect(camAfterKey.cx).toBeCloseTo(target.cx, 6)
    expect(camAfterKey.cy).toBeCloseTo(target.cy, 6)

    h.advance(3050)
    expect(h.pending()).toBe(1)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    dispatchKey('keyup', 'ArrowRight')
    h.advance(3066)
    expect(h.pending()).toBe(0)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
  })

  it('landscape viewport at init stays at fit (no player autoFocus zoom)', () => {
    const data = sharedMapData()
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const landscape: Final25DViewport = { width: 844, height: 390 }
    const clock = installManualClock(39000)
    const h = setupPlayerController({
      data,
      clock,
      viewport: landscape,
      player: { introMs: 0 },
    })
    const fit = fitCamera(mapW, mapH, landscape)
    const cam = h.controller.getCamera()!
    expect(cam.scale).toBeCloseTo(fit.fitScale, 6)
    expect(cam.scale).not.toBeCloseTo(fit.fitScale * 2.2, 3)
    expect(cam.cx).toBeCloseTo(mapW / 2, 6)
    expect(cam.cy).toBeCloseTo(mapH / 2, 6)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    expect(labelDensityForCamera(cam)).toBe('overview')
    h.advance(39000)
    expect(h.controller.getCamera()!.scale).toBeCloseTo(fit.fitScale, 6)
  })

  it('portrait→landscape resize cancels/returns to fit so the whole campus is visible', () => {
    const data = sharedMapData()
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const mutableViewport: Final25DViewport = { width: 390, height: 844 }
    const clock = installManualClock(39500)
    const h = setupPlayerController({
      data,
      clock,
      viewport: mutableViewport,
      player: { introMs: 0 },
    })
    h.advance(39500)
    // portrait: player-focused detail zoom (fit*2.2)
    const portraitFit = fitCamera(mapW, mapH, { width: 390, height: 844 })
    expect(h.controller.getCamera()!.scale).toBeCloseTo(portraitFit.fitScale * 2.2, 5)

    mutableViewport.width = 844
    mutableViewport.height = 390
    window.dispatchEvent(new Event('resize'))
    const landscapeFit = fitCamera(mapW, mapH, { width: 844, height: 390 })
    const cam = h.controller.getCamera()!
    expect(cam.scale).toBeCloseTo(landscapeFit.fitScale, 6)
    expect(cam.cx).toBeCloseTo(mapW / 2, 6)
    expect(cam.cy).toBeCloseTo(mapH / 2, 6)
    expect(labelDensityForCamera(cam)).toBe('overview')
    // map全範囲の四隅が画面内に収まる
    for (const corner of [
      { x: 0, y: 0 },
      { x: mapW, y: 0 },
      { x: 0, y: mapH },
      { x: mapW, y: mapH },
    ]) {
      const s = mapToCanvas(cam, { width: 844, height: 390 }, corner)
      expect(s.x).toBeGreaterThanOrEqual(-1e-6)
      expect(s.x).toBeLessThanOrEqual(844 + 1e-6)
      expect(s.y).toBeGreaterThanOrEqual(-1e-6)
      expect(s.y).toBeLessThanOrEqual(390 + 1e-6)
    }
    h.advance(39516)
    expect(h.controller.getCamera()!.scale).toBeCloseTo(landscapeFit.fitScale, 6)
  })

  it('moves by elapsed time, follows the player, throttles notifications, and stops on release', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const start = findHorizontalWalkableRun(grid, 16, 400, 1000)
    const initial = makeOutdoorInitial(data, start)
    const clock = installManualClock(1000)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, initial },
    })
    h.advance(1000)
    expect(h.pending()).toBe(0)
    expect(h.playerChanges).toHaveLength(1)
    const scale0 = h.controller.getCamera()!.scale
    expect(h.controller.getCamera()!.cx).toBeCloseTo(start.x, 5)

    h.controller.setExternalDirection(1, 0)
    expect(h.pending()).toBe(1)
    h.advance(1000)
    const p1 = h.controller.getPlayerState()!
    expect(p1.x - start.x).toBeCloseTo(FINAL25D_PLAYER_SPEED / 60, 4)
    expect(p1.y).toBeCloseTo(start.y, 6)
    expect(p1.moving).toBe(true)
    expect(p1.facing).toBe('right')
    expect(h.pending()).toBe(1)
    expect(h.playerChanges).toHaveLength(2)
    expect(h.playerChanges[1]).toEqual(p1)
    const cam1 = h.controller.getCamera()!
    expect(cam1.cx).toBeCloseTo(p1.x, 5)
    expect(cam1.scale).toBeCloseTo(scale0, 6)

    h.advance(1030)
    const p2 = h.controller.getPlayerState()!
    expect(p2.x - p1.x).toBeCloseTo(FINAL25D_PLAYER_SPEED * 0.03, 4)
    expect(h.pending()).toBe(1)
    // 30ms after the start notification: position update is throttled.
    expect(h.playerChanges).toHaveLength(2)
    expect(h.controller.getCamera()!.cx).toBeCloseTo(p2.x, 5)

    h.advance(1060)
    const p3 = h.controller.getPlayerState()!
    expect(p3.x - p2.x).toBeCloseTo(FINAL25D_PLAYER_SPEED * 0.03, 4)
    expect(h.playerChanges).toHaveLength(2)

    h.advance(1090)
    const p4 = h.controller.getPlayerState()!
    expect(p4.x - p3.x).toBeCloseTo(FINAL25D_PLAYER_SPEED * 0.03, 4)
    expect(h.playerChanges).toHaveLength(3)
    expect(h.playerChanges[2]).toEqual(p4)
    expect(h.playerChanges[2]).not.toBe(p4)

    // Stale gap > 0.2s falls back to 1/60s.
    h.advance(1500)
    const p5 = h.controller.getPlayerState()!
    expect(p5.x - p4.x).toBeCloseTo(FINAL25D_PLAYER_SPEED / 60, 4)
    expect(h.playerChanges).toHaveLength(4)

    h.controller.setExternalDirection(0, 0)
    expect(h.pending()).toBe(1)
    h.advance(1516)
    const stopped = h.controller.getPlayerState()!
    expect(stopped.moving).toBe(false)
    expect(stopped.x).toBeCloseTo(p5.x, 6)
    expect(stopped.y).toBeCloseTo(p5.y, 6)
    expect(h.playerChanges).toHaveLength(5)
    expect(h.playerChanges[4]).toEqual(stopped)
    expect(h.playerChanges[4]!.moving).toBe(false)
    expect(h.pending()).toBe(0)
    expect(grid.isWalkableAt(stopped.x, stopped.y)).toBe(true)

    h.controller.setExternalDirection(Number.NaN, Number.POSITIVE_INFINITY)
    expect(h.pending()).toBe(0)
    h.controller.setExternalDirection(5, -5)
    expect(h.pending()).toBe(1)
    h.controller.setExternalDirection(0, 0)
    h.advance(1532)
    expect(h.pending()).toBe(0)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(stopped.x, 6)
  })

  it('handles keyboard WASD/arrows, preventDefault, diagonal normalization, typing targets, and modifiers', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const start = findOpenWalkable(grid, 2)
    const initial = makeOutdoorInitial(data, start)
    const clock = installManualClock(4000)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, initial },
    })
    h.advance(4000)
    expect(h.pending()).toBe(0)
    expect(h.playerChanges).toHaveLength(1)

    const rightDown = dispatchKey('keydown', 'ArrowRight')
    expect(rightDown.defaultPrevented).toBe(true)
    expect(h.pending()).toBe(1)
    h.advance(4000)
    const movedRight = h.controller.getPlayerState()!
    expect(movedRight.x - start.x).toBeCloseTo(FINAL25D_PLAYER_SPEED / 60, 4)
    expect(movedRight.y).toBeCloseTo(start.y, 6)
    expect(movedRight.facing).toBe('right')
    expect(movedRight.moving).toBe(true)
    expect(h.pending()).toBe(1)

    const rightUp = dispatchKey('keyup', 'ArrowRight')
    expect(rightUp.defaultPrevented).toBe(true)
    const stoppedRight = h.controller.getPlayerState()!
    expect(stoppedRight.moving).toBe(false)
    expect(stoppedRight.x).toBeCloseTo(movedRight.x, 6)
    expect(h.playerChanges[h.playerChanges.length - 1]!.moving).toBe(false)
    h.advance(4016)
    expect(h.pending()).toBe(0)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(movedRight.x, 6)

    const wDown = dispatchKey('keydown', 'W')
    expect(wDown.defaultPrevented).toBe(true)
    h.advance(4032)
    const movedUp = h.controller.getPlayerState()!
    expect(movedUp.x).toBeCloseTo(stoppedRight.x, 6)
    expect(movedUp.y).toBeCloseTo(stoppedRight.y - FINAL25D_PLAYER_SPEED / 60, 4)
    expect(movedUp.facing).toBe('up')
    expect(movedUp.moving).toBe(true)
    dispatchKey('keyup', 'W')
    expect(h.controller.getPlayerState()!.moving).toBe(false)
    h.advance(4048)
    expect(h.pending()).toBe(0)

    const base = h.controller.getPlayerState()!
    dispatchKey('keydown', 'd')
    dispatchKey('keydown', 's')
    expect(h.pending()).toBe(1)
    h.advance(4064)
    const diagonal = h.controller.getPlayerState()!
    const step = FINAL25D_PLAYER_SPEED / 60 / Math.SQRT2
    expect(diagonal.x - base.x).toBeCloseTo(step, 4)
    expect(diagonal.y - base.y).toBeCloseTo(step, 4)
    expect(Math.hypot(diagonal.x - base.x, diagonal.y - base.y)).toBeCloseTo(
      FINAL25D_PLAYER_SPEED / 60,
      4,
    )
    expect(diagonal.moving).toBe(true)
    dispatchKey('keyup', 'd')
    expect(h.controller.getPlayerState()!.moving).toBe(true)
    dispatchKey('keyup', 's')
    expect(h.controller.getPlayerState()!.moving).toBe(false)
    h.advance(4080)
    expect(h.pending()).toBe(0)

    const settled = h.controller.getPlayerState()!
    const modified = dispatchKey('keydown', 'ArrowLeft', { ctrlKey: true })
    expect(modified.defaultPrevented).toBe(false)
    expect(h.pending()).toBe(0)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(settled.x, 6)

    const input = document.createElement('input')
    document.body.appendChild(input)
    try {
      const typing = new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      })
      input.dispatchEvent(typing)
      expect(typing.defaultPrevented).toBe(false)
      expect(h.pending()).toBe(0)
      expect(h.controller.getPlayerState()!.x).toBeCloseTo(settled.x, 6)
      const contentEditable = document.createElement('div')
      contentEditable.setAttribute('contenteditable', 'true')
      document.body.appendChild(contentEditable)
      try {
        const editableEvent = new KeyboardEvent('keydown', {
          key: 'd',
          bubbles: true,
          cancelable: true,
        })
        contentEditable.dispatchEvent(editableEvent)
        expect(editableEvent.defaultPrevented).toBe(false)
        expect(h.pending()).toBe(0)
      } finally {
        contentEditable.remove()
      }
    } finally {
      input.remove()
    }
  })

  it('releases a held movement key on keyup even after focus moved into an input, stopping movement without preventDefault', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const start = findHorizontalWalkableRun(grid, 16, 400, 1000)
    const initial = makeOutdoorInitial(data, start)
    const clock = installManualClock(4500)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, initial },
    })
    h.advance(4500)
    expect(h.pending()).toBe(0)

    const down = dispatchKey('keydown', 'd')
    expect(down.defaultPrevented).toBe(true)
    h.advance(4500)
    const moving = h.controller.getPlayerState()!
    expect(moving.moving).toBe(true)
    expect(moving.x).toBeGreaterThan(start.x)
    expect(h.pending()).toBe(1)

    const input = document.createElement('input')
    document.body.appendChild(input)
    try {
      input.focus()
      const up = new KeyboardEvent('keyup', {
        key: 'd',
        bubbles: true,
        cancelable: true,
      })
      input.dispatchEvent(up)
      expect(up.defaultPrevented).toBe(false)
      const stopped = h.controller.getPlayerState()!
      expect(stopped.moving).toBe(false)
      expect(stopped.x).toBeCloseTo(moving.x, 6)
      expect(h.playerChanges[h.playerChanges.length - 1]!.moving).toBe(false)
      h.advance(4516)
      expect(h.pending()).toBe(0)
      h.advance(4532)
      expect(h.pending()).toBe(0)
      expect(h.controller.getPlayerState()!.x).toBeCloseTo(stopped.x, 6)
      expect(h.controller.getPlayerState()!.moving).toBe(false)
    } finally {
      input.remove()
    }
  })

  it('pauses movement, clears inputs and forces a stopped notification, then resumes on new input', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const start = findHorizontalWalkableRun(grid, 16, 400, 1000)
    const initial = makeOutdoorInitial(data, start)
    const clock = installManualClock(11000)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, initial },
    })
    h.advance(11000)
    expect(h.pending()).toBe(0)

    h.controller.setExternalDirection(1, 0)
    h.advance(11000)
    const moving = h.controller.getPlayerState()!
    expect(moving.moving).toBe(true)
    expect(moving.x).toBeGreaterThan(start.x)
    expect(h.pending()).toBe(1)

    h.controller.setPaused(true)
    const pausedState = h.controller.getPlayerState()!
    expect(pausedState.moving).toBe(false)
    expect(pausedState.x).toBeCloseTo(moving.x, 6)
    expect(pausedState.y).toBeCloseTo(moving.y, 6)
    expect(h.playerChanges[h.playerChanges.length - 1]!.moving).toBe(false)
    h.advance(11016)
    expect(h.pending()).toBe(0)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(moving.x, 6)

    const pausedKey = dispatchKey('keydown', 'd')
    expect(pausedKey.defaultPrevented).toBe(false)
    expect(h.pending()).toBe(0)
    h.controller.setExternalDirection(1, 0)
    expect(h.pending()).toBe(0)
    h.advance(11032)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(moving.x, 6)
    expect(h.controller.getPlayerState()!.moving).toBe(false)

    h.controller.setPaused(false)
    expect(h.pending()).toBe(0)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(moving.x, 6)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)

    const resumedDown = dispatchKey('keydown', 'd')
    expect(resumedDown.defaultPrevented).toBe(true)
    expect(h.pending()).toBe(1)
    h.advance(11048)
    const resumed = h.controller.getPlayerState()!
    expect(resumed.x - moving.x).toBeCloseTo(FINAL25D_PLAYER_SPEED / 60, 4)
    expect(resumed.moving).toBe(true)
    dispatchKey('keyup', 'd')
    expect(h.controller.getPlayerState()!.moving).toBe(false)
    h.advance(11064)
    expect(h.pending()).toBe(0)
    const noticesWhenStopped = h.playerChanges.length
    h.controller.setPaused(true)
    expect(h.playerChanges).toHaveLength(noticesWhenStopped)
    h.controller.setPaused(false)
    expect(h.pending()).toBe(0)
  })

  it('clears keys and external direction on blur/visibility hidden and removes listeners on destroy', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const start = findHorizontalWalkableRun(grid, 16, 400, 1000)
    const initial = makeOutdoorInitial(data, start)
    const clock = installManualClock(12000)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, initial },
    })
    h.advance(12000)
    expect(h.pending()).toBe(0)

    dispatchKey('keydown', 'd')
    h.advance(12016)
    const beforeBlur = h.controller.getPlayerState()!
    expect(beforeBlur.moving).toBe(true)
    expect(h.pending()).toBe(1)
    window.dispatchEvent(new Event('blur'))
    const afterBlur = h.controller.getPlayerState()!
    expect(afterBlur.moving).toBe(false)
    expect(afterBlur.x).toBeCloseTo(beforeBlur.x, 6)
    expect(h.playerChanges[h.playerChanges.length - 1]!.moving).toBe(false)
    h.advance(12032)
    expect(h.pending()).toBe(0)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(beforeBlur.x, 6)

    dispatchKey('keydown', 'd')
    h.advance(12048)
    const beforeVisibility = h.controller.getPlayerState()!
    expect(beforeVisibility.moving).toBe(true)
    withVisibilityHidden(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(h.controller.getPlayerState()!.moving).toBe(false)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(beforeVisibility.x, 6)
    h.advance(12064)
    expect(h.pending()).toBe(0)

    h.controller.setExternalDirection(1, 0)
    h.advance(12080)
    const externalMoving = h.controller.getPlayerState()!
    expect(externalMoving.moving).toBe(true)
    withVisibilityHidden(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const afterHidden = h.controller.getPlayerState()!
    expect(afterHidden.moving).toBe(false)
    expect(afterHidden.x).toBeCloseTo(externalMoving.x, 6)
    h.advance(12096)
    expect(h.pending()).toBe(0)
    h.advance(12112)
    expect(h.controller.getPlayerState()!.x).toBeCloseTo(externalMoving.x, 6)

    const activeKey = dispatchKey('keydown', 'ArrowRight')
    expect(activeKey.defaultPrevented).toBe(true)
    h.controller.destroy()
    expect(h.controller.getPlayerState()).toBeNull()
    expect(h.controller.centerOnPlayer()).toBe(false)
    expect(h.controller.exitBuilding()).toBe(false)
    expect(() => h.controller.setPaused(true)).not.toThrow()
    expect(() => h.controller.setExternalDirection(1, 0)).not.toThrow()
    const afterDestroy = dispatchKey('keydown', 'ArrowRight')
    expect(afterDestroy.defaultPrevented).toBe(false)
    h.advance(12128)
    expect(h.controller.getPlayerState()).toBeNull()
    expect(() => h.controller.destroy()).not.toThrow()
  })

  it('fit and zoomBy cancel the intro without restarting it; centerOnPlayer recenters and returns false when destroyed', () => {
    const data = sharedMapData()
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const fit = fitCamera(mapW, mapH, VIEWPORT)
    const clock = installManualClock(5000)
    const h = setupPlayerController({ data, clock, player: { introMs: 200 } })

    h.advance(5000)
    h.advance(5050)
    const midCam = h.controller.getCamera()!
    expect(midCam.scale).toBeLessThan(fit.fitScale * 2.2)
    expect(midCam.scale).toBeGreaterThan(fit.fitScale)
    expect(h.controlsReady).not.toHaveBeenCalled()

    h.controller.fit()
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    const fitCam = h.controller.getCamera()!
    expect(fitCam.scale).toBeCloseTo(fit.fitScale, 6)
    expect(fitCam.cx).toBeCloseTo(mapW / 2, 6)
    expect(fitCam.cy).toBeCloseTo(mapH / 2, 6)
    h.advance(5100)
    expect(h.pending()).toBe(0)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    expect(h.controller.getCamera()!.scale).toBeCloseTo(fit.fitScale, 6)

    const player = h.controller.getPlayerState()!
    const timeoutSpy = vi.spyOn(window, 'setTimeout')
    expect(h.controller.centerOnPlayer()).toBe(true)
    expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 150)
    const expectedCenter = clampCamera(
      { cx: player.x, cy: player.y, scale: fit.fitScale * 2.2, fitScale: fit.fitScale },
      mapW,
      mapH,
      VIEWPORT,
    )
    const centered = h.controller.getCamera()!
    expect(centered.scale).toBeCloseTo(expectedCenter.scale, 6)
    expect(centered.cx).toBeCloseTo(expectedCenter.cx, 6)
    expect(centered.cy).toBeCloseTo(expectedCenter.cy, 6)
    expect(h.pending()).toBeGreaterThanOrEqual(1)
    h.advance(5116)
    expect(h.pending()).toBe(0)

    h.controller.zoomBy(1.5)
    h.advance(5132)
    expect(h.pending()).toBe(0)
    const zoomed = h.controller.getCamera()!
    expect(zoomed.scale).toBeCloseTo(fit.fitScale * 2.2 * 1.5, 5)
    expect(h.controller.centerOnPlayer()).toBe(true)
    const centeredAgain = h.controller.getCamera()!
    expect(centeredAgain.scale).toBeCloseTo(zoomed.scale, 6)
    expect(centeredAgain.cx).toBeCloseTo(
      clampCamera(
        { cx: player.x, cy: player.y, scale: zoomed.scale, fitScale: fit.fitScale },
        mapW,
        mapH,
        VIEWPORT,
      ).cx,
      6,
    )
    h.advance(5150)
    h.controller.destroy()
    expect(h.controller.centerOnPlayer()).toBe(false)
    expect(h.controller.getPlayerState()).toBeNull()

    const clock2 = installManualClock(6000)
    const h2 = setupPlayerController({ data, clock: clock2, player: { introMs: 200 } })
    h2.advance(6000)
    h2.advance(6050)
    const beforeZoom = h2.controller.getCamera()!
    h2.controller.zoomBy(1.2)
    expect(h2.controlsReady).toHaveBeenCalledTimes(1)
    const afterZoom = h2.controller.getCamera()!
    expect(afterZoom.scale).toBeCloseTo(beforeZoom.scale * 1.2, 5)
    h2.advance(6100)
    expect(h2.pending()).toBe(0)
    expect(h2.controller.getCamera()!.scale).toBeCloseTo(afterZoom.scale, 6)
    expect(h2.controlsReady).toHaveBeenCalledTimes(1)
  })

  it('pointer and wheel interactions cancel the intro, and taps still select without jumping the camera', () => {
    const data = sharedMapData()
    const clock = installManualClock(7000)
    const h = setupPlayerController({ data, clock, player: { introMs: 200 } })
    h.advance(7000)
    h.advance(7050)
    const midCam = h.controller.getCamera()!
    expect(h.controlsReady).not.toHaveBeenCalled()

    const preventDefault = vi.fn()
    h.canvas.emit('wheel', {
      deltaY: -100,
      deltaMode: 0,
      clientX: 100,
      clientY: 100,
      cancelable: true,
      preventDefault,
    } as unknown as WheelEvent)
    expect(preventDefault).toHaveBeenCalled()
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    const afterWheel = h.controller.getCamera()!
    expect(afterWheel.scale).toBeGreaterThan(midCam.scale)
    h.advance(7100)
    expect(h.pending()).toBe(0)
    expect(h.controller.getCamera()!.scale).toBeCloseTo(afterWheel.scale, 6)

    const clock2 = installManualClock(7200)
    const h2 = setupPlayerController({ data, clock: clock2, player: { introMs: 200 } })
    h2.advance(7200)
    h2.advance(7260)
    const beforeTap = h2.controller.getCamera()!
    expect(h2.controlsReady).not.toHaveBeenCalled()
    h2.onSelect.mockClear()
    tapAt(h2.canvas, 120, 120)
    expect(h2.controlsReady).toHaveBeenCalledTimes(1)
    expect(h2.onSelect).toHaveBeenCalledTimes(1)
    expect(h2.controller.getCamera()).toEqual(beforeTap)
    h2.advance(7300)
    expect(h2.pending()).toBe(0)
    expect(h2.controller.getCamera()).toEqual(beforeTap)
  })

  it('focusBuilding cancels the intro and walking input re-enables follow recentering', () => {
    const data = sharedMapData()
    const geometry = buildFinal25DGeometry(data)
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const clock = installManualClock(7400)
    const h = setupPlayerController({ data, clock, player: { introMs: 200 } })
    h.advance(7400)
    h.advance(7450)
    expect(h.controlsReady).not.toHaveBeenCalled()
    expect(h.controller.focusBuilding('B001')).toBe(true)
    expect(h.controlsReady).toHaveBeenCalledTimes(1)
    const g = geometry.byBid.get('B001')!
    const centerX = (g.roofBBox.minX + g.roofBBox.maxX) / 2
    const centerY = (g.roofBBox.minY + g.roofBBox.maxY) / 2
    const fitScale = fitCamera(mapW, mapH, VIEWPORT).fitScale
    const expectedFocus = clampCamera(
      { cx: centerX, cy: centerY, scale: fitScale * 2.2, fitScale },
      mapW,
      mapH,
      VIEWPORT,
    )
    const focused = h.controller.getCamera()!
    expect(focused.scale).toBeCloseTo(expectedFocus.scale, 6)
    expect(focused.cx).toBeCloseTo(expectedFocus.cx, 6)
    expect(focused.cy).toBeCloseTo(expectedFocus.cy, 6)
    h.advance(7500)
    expect(h.pending()).toBe(0)
    expect(h.controller.getCamera()).toEqual(focused)
    h.controller.destroy()

    const grid = createFinal25DWalkGrid(data)
    const start = findHorizontalWalkableRun(grid, 16, 400, 1000)
    const initial = makeOutdoorInitial(data, start)
    const clock2 = installManualClock(7600)
    const h2 = setupPlayerController({
      data,
      clock: clock2,
      player: { introMs: 0, initial },
    })
    h2.advance(7600)
    expect(h2.pending()).toBe(0)
    expect(h2.controller.focusBuilding('B001')).toBe(true)
    const focused2 = h2.controller.getCamera()!
    h2.advance(7616)
    expect(h2.pending()).toBe(0)

    const down = dispatchKey('keydown', 'ArrowRight')
    expect(down.defaultPrevented).toBe(true)
    expect(h2.pending()).toBe(1)
    h2.advance(7632)
    const moved = h2.controller.getPlayerState()!
    expect(moved.x).toBeGreaterThan(start.x)
    const expectedFollow = clampCamera(
      {
        cx: moved.x,
        cy: moved.y,
        scale: focused2.scale,
        fitScale: focused2.fitScale,
      },
      mapW,
      mapH,
      VIEWPORT,
    )
    const followCam = h2.controller.getCamera()!
    expect(followCam.cx).toBeCloseTo(expectedFollow.cx, 6)
    expect(followCam.cy).toBeCloseTo(expectedFollow.cy, 6)
    expect(followCam.scale).toBeCloseTo(focused2.scale, 6)
    dispatchKey('keyup', 'ArrowRight')
    h2.advance(7648)
    expect(h2.pending()).toBe(0)
  })

  it('exitBuilding moves a walkable indoor player outdoors, focuses, notifies, and allows movement; blocked exits fail unchanged', () => {
    const data = sharedMapData()
    const grid = createFinal25DWalkGrid(data)
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    const exitPoint = findHorizontalWalkableRun(grid, 16, 400, 1000)
    const indoor: Final25DIndoorInit = {
      buildingId: 'B001',
      x: 500,
      y: 500,
      exitPoint,
      exitStatus: 'confirmed',
      exitSourceId: 'test-exit',
      exitLabel: 'テスト出口',
    }
    const clock = installManualClock(1100)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, indoor },
    })
    const initial = h.controller.getPlayerState()!
    expect(initial.mode).toBe('indoor')
    expect(initial.buildingId).toBe('B001')
    expect(initial.x).toBe(500)
    expect(initial.y).toBe(500)
    expect(initial.spawnStatus).toBe('confirmed')
    expect(initial.spawnSourceId).toBe('test-exit')
    expect(initial.spawnLabel).toBe('テスト出口')
    expect(initial.spawned).toBe(true)
    h.advance(1100)
    expect(h.pending()).toBe(0)
    expect(spriteOps(h.drawOps)).toHaveLength(0)

    h.controller.setExternalDirection(1, 0)
    h.advance(1100)
    expect(h.controller.getPlayerState()!.x).toBe(500)
    expect(h.controller.getPlayerState()!.y).toBe(500)
    expect(h.controller.getPlayerState()!.mode).toBe('indoor')
    h.controller.setExternalDirection(0, 0)
    h.advance(1116)
    expect(h.pending()).toBe(0)
    expect(spriteOps(h.drawOps)).toHaveLength(0)

    const camBefore = h.controller.getCamera()!
    const notifyBefore = h.playerChanges.length
    const timeoutSpy = vi.spyOn(window, 'setTimeout')
    expect(h.controller.exitBuilding()).toBe(true)
    expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 150)
    const exited = h.controller.getPlayerState()!
    expect(exited.mode).toBe('outdoor')
    expect(exited.buildingId).toBeNull()
    expect(exited.x).toBeCloseTo(exitPoint.x, 6)
    expect(exited.y).toBeCloseTo(exitPoint.y, 6)
    expect(exited.moving).toBe(false)
    expect(exited.spawned).toBe(true)
    expect(h.playerChanges.length).toBe(notifyBefore + 1)
    expect(h.playerChanges[h.playerChanges.length - 1]).toEqual(exited)
    const expectedCam = clampCamera(
      {
        cx: exitPoint.x,
        cy: exitPoint.y,
        scale: Math.max(camBefore.scale, camBefore.fitScale * 2.2),
        fitScale: camBefore.fitScale,
      },
      mapW,
      mapH,
      VIEWPORT,
    )
    const camExit = h.controller.getCamera()!
    expect(camExit.scale).toBeCloseTo(expectedCam.scale, 6)
    expect(camExit.cx).toBeCloseTo(expectedCam.cx, 6)
    expect(camExit.cy).toBeCloseTo(expectedCam.cy, 6)
    expect(h.pending()).toBeGreaterThanOrEqual(1)
    h.advance(1132)
    expect(h.pending()).toBe(0)
    expect(spriteOps(h.drawOps).length).toBeGreaterThan(0)
    expect(h.controller.exitBuilding()).toBe(false)

    h.controller.setExternalDirection(1, 0)
    h.advance(1148)
    const movedOut = h.controller.getPlayerState()!
    expect(movedOut.x).toBeGreaterThan(exited.x)
    expect(movedOut.moving).toBe(true)
    h.controller.setExternalDirection(0, 0)
    h.advance(1164)
    expect(h.pending()).toBe(0)

    const blockedIndoor: Final25DIndoorInit = {
      buildingId: 'B002',
      x: 600,
      y: 600,
      exitPoint: { x: -100, y: -100 },
      exitStatus: 'unconfirmed',
    }
    const clock2 = installManualClock(1300)
    const blocked = setupPlayerController({
      data,
      clock: clock2,
      player: { introMs: 0, indoor: blockedIndoor },
    })
    blocked.advance(1300)
    const stateBefore = blocked.controller.getPlayerState()!
    const camBlocked = blocked.controller.getCamera()!
    const noticesBefore = blocked.playerChanges.length
    expect(blocked.controller.exitBuilding()).toBe(false)
    expect(blocked.controller.getPlayerState()).toEqual(stateBefore)
    expect(blocked.controller.getPlayerState()!.x).toBe(600)
    expect(blocked.controller.getCamera()).toEqual(camBlocked)
    expect(blocked.playerChanges).toHaveLength(noticesBefore)
    expect(blocked.pending()).toBe(0)

    const nanIndoor: Final25DIndoorInit = {
      buildingId: 'B003',
      x: 700,
      y: 700,
      exitPoint: { x: Number.NaN, y: Number.NaN },
    }
    const clock3 = installManualClock(1500)
    const nanH = setupPlayerController({
      data,
      clock: clock3,
      player: { introMs: 0, indoor: nanIndoor },
    })
    nanH.advance(1500)
    expect(nanH.controller.exitBuilding()).toBe(false)
    expect(nanH.controller.getPlayerState()!.mode).toBe('indoor')
    expect(nanH.controller.getPlayerState()!.x).toBe(700)
  })

  it('Phase 24: legacy exitBuilding rejects a walkable but spawn-isolated explicit exitPoint and keeps indoor state', () => {
    const data = sharedMapData()
    const grid = createFinal25DEnhancedWalkGrid(data)
    const spawnState = createFinal25DPlayerState(data, grid)
    const mask = computeFinal25DReachableMask(grid, spawnState)
    const isolatedExit = { x: 66, y: 66 }
    expect(grid.isWalkableAt(isolatedExit.x, isolatedExit.y)).toBe(true)
    expect(isFinal25DPointReachable(mask, grid, isolatedExit)).toBe(false)
    const indoor: Final25DIndoorInit = {
      buildingId: 'B001',
      x: 500,
      y: 500,
      exitPoint: isolatedExit,
    }
    const clock = installManualClock(41000)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, indoor },
    })
    h.advance(41000)
    const before = h.controller.getPlayerState()!
    expect(before.mode).toBe('indoor')
    expect(h.controller.exitBuilding()).toBe(false)
    expect(h.controller.getPlayerState()).toEqual(before)
    expect(h.controller.getPlayerState()!.mode).toBe('indoor')
    expect(h.controller.getInteractionInfo().kind).toBe('indoor')
    h.controller.destroy()
  })

  it('draws the player before occluding buildings in projection order and hides the sprite when indoor/unspawned', () => {
    const data = sharedMapData()
    const geometry = buildFinal25DGeometry(data)
    const enhancedGrid = createFinal25DEnhancedWalkGrid(data)
    let occluded: {
      bid: string
      point: { x: number; y: number }
      wallTop: string
      roof: string
    } | null = null
    // Phase 18: initial outdoor states are validated against the walk grid
    // (createFinal25DPlayerState snaps/rejects non-walkable points), so pick a
    // standable cell that is still occluded by a building's projected wall/roof.
    for (let row = 0; row < enhancedGrid.rows && !occluded; row += 1) {
      for (let col = 0; col < enhancedGrid.cols; col += 1) {
        const point = {
          x: (col + 0.5) * enhancedGrid.cell,
          y: (row + 0.5) * enhancedGrid.cell,
        }
        if (!enhancedGrid.isWalkableAt(point.x, point.y)) continue
        const occludingIds = findFinal25DOccludingBuildingIds(
          { x: point.x, y: point.y, mode: 'outdoor' },
          geometry,
        )
        if (occludingIds.length === 0) continue
        const entry = geometry.byBid.get(occludingIds[0]!)
        if (!entry) continue
        const material = expectedBuildingMaterialColors(entry.building)
        occluded = {
          bid: entry.building.bid,
          point,
          wallTop: material.wallTop,
          roof: material.roof,
        }
        break
      }
    }
    expect(occluded).not.toBeNull()
    const initial = makeOutdoorInitial(data, occluded!.point)
    expect(findFinal25DOccludingBuildingIds(initial, geometry)).toContain(occluded!.bid)

    const clock = installManualClock(20000)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, initial },
    })
    h.advance(20000)
    expect(h.pending()).toBe(0)
    const ops = h.drawOps
    const sprites = spriteOps(ops)
    expect(sprites.length).toBeGreaterThan(0)
    const lastSprite = sprites[sprites.length - 1]
    const afterSprite = ops.slice(lastSprite + 1)
    const firstLabel = afterSprite.findIndex(
      (op) => op.type === 'fillText' || op.type === 'strokeText',
    )
    const beforeLabels = firstLabel === -1 ? afterSprite : afterSprite.slice(0, firstLabel)
    const wallIndex = beforeLabels.findIndex(
      (op) =>
        op.type === 'fill' &&
        op.fillStyle.startsWith('linear-gradient(') &&
        op.fillStyle.includes(`0:${occluded!.wallTop}`),
    )
    const roofIndex = beforeLabels.findIndex(
      (op) => op.type === 'fill' && op.fillStyle === occluded!.roof,
    )
    expect(wallIndex).toBeGreaterThanOrEqual(0)
    expect(roofIndex).toBeGreaterThan(wallIndex)

    const grid = createFinal25DWalkGrid(data)
    const spawnInitial = createFinal25DPlayerState(data, grid)
    const occludingSpawn = findFinal25DOccludingBuildingIds(spawnInitial, geometry)
    const clock2 = installManualClock(21000)
    const h2 = setupPlayerController({
      data,
      clock: clock2,
      player: { introMs: 0, initial: spawnInitial },
    })
    h2.advance(21000)
    expect(h2.pending()).toBe(0)
    const ops2 = h2.drawOps
    const sprites2 = spriteOps(ops2)
    expect(sprites2.length).toBeGreaterThan(0)
    const lastSprite2 = sprites2[sprites2.length - 1]
    const after2 = ops2.slice(lastSprite2 + 1)
    const firstLabel2 = after2.findIndex(
      (op) => op.type === 'fillText' || op.type === 'strokeText',
    )
    const beforeLabels2 = firstLabel2 === -1 ? after2 : after2.slice(0, firstLabel2)
    const buildingColors = new Set(
      data.buildings.flatMap((b) => {
        const material = expectedBuildingMaterialColors(b)
        return [material.band, material.roof]
      }),
    )
    const buildingFillsAfterPlayer = beforeLabels2.filter(
      (op) => op.type === 'fill' && buildingColors.has(op.fillStyle),
    )
    if (occludingSpawn.length === 0) {
      expect(buildingFillsAfterPlayer).toHaveLength(0)
    } else {
      expect(buildingFillsAfterPlayer.length).toBeGreaterThan(0)
    }

    const clock3 = installManualClock(22000)
    const unspawned = { ...makeOutdoorInitial(data, occluded!.point), spawned: false }
    const h3 = setupPlayerController({
      data,
      clock: clock3,
      player: { introMs: 0, initial: unspawned },
    })
    h3.advance(22000)
    expect(h3.pending()).toBe(0)
    expect(spriteOps(h3.drawOps)).toHaveLength(0)
    expect(h3.controller.centerOnPlayer()).toBe(false)
  })

  it('Phase 18: uses the enhanced walk grid and emits none interaction at spawn', () => {
    const data = sharedMapData()
    const enhanced = createFinal25DEnhancedWalkGrid(data)
    const clock = installManualClock(25000)
    const h = setupPlayerController({ data, clock, player: { introMs: 0 } })
    h.advance(25000)

    const state = h.controller.getPlayerState()!
    expect(enhanced.isWalkableAt(state.x, state.y)).toBe(true)
    expect(h.interactionChanges).toHaveLength(1)
    expect(h.interactionChanges[0]).toEqual({ kind: 'none' })
    expect(h.controller.getInteractionInfo()).toEqual({ kind: 'none' })
    expect(h.controller.triggerInteraction()).toBe(false)
    expect(h.controller.getPlayerState()).toEqual(state)
    expect(h.playerChanges).toHaveLength(1)
  })

  it('Phase 18: emits entrance info at a candidate access point, enters indoor with locked movement, then exits to the walkable access point', () => {
    const fixture = findReachableEntranceFixture()
    const clock = installManualClock(31000)
    const h = setupPlayerController({
      data: fixture.data,
      clock,
      player: { introMs: 0, initial: fixture.initialState },
    })
    h.advance(31000)

    expect(fixture.info.kind).toBe('entrance')
    if (fixture.info.kind === 'entrance') {
      expect(fixture.info.buildingId).toBe(fixture.entrance.buildingId)
      expect(fixture.info.buildingName).toBe(fixture.buildingName)
      expect(fixture.info.buildingName.length).toBeGreaterThan(0)
      expect(fixture.info.buildingName).not.toMatch(/B\d{3}/)
      expect(fixture.info.entranceStatus).toBe('candidate')
      expect(fixture.info.provisional).toBe(true)
      expect(fixture.info.connectionStatus).toBe(fixture.entrance.connectionStatus)
    }
    expect(h.interactionChanges).toHaveLength(1)
    expect(h.interactionChanges[0]).toEqual(fixture.info)
    expect(h.controller.getInteractionInfo()).toEqual(fixture.info)

    const camBeforeEnter = h.controller.getCamera()!
    const playerNoticesBeforeEnter = h.playerChanges.length
    h.drawOps.length = 0
    expect(h.controller.triggerInteraction()).toBe(true)
    const indoor = h.controller.getPlayerState()!
    expect(indoor.mode).toBe('indoor')
    expect(indoor.buildingId).toBe(fixture.entrance.buildingId)
    expect(indoor.currentEntranceId).toBe(fixture.entrance.id)
    expect(indoor.currentExitId).toBe(fixture.entrance.id)
    expect(indoor.indoorMapState).toBe('not_verified')
    expect(indoor.transitionState).toBe('idle')
    expect(indoor.moving).toBe(false)
    expect(indoor.spawned).toBe(true)
    expect(indoor.x).toBeCloseTo(fixture.accessPoint.x, 6)
    expect(indoor.y).toBeCloseTo(fixture.accessPoint.y, 6)
    expect(h.playerChanges).toHaveLength(playerNoticesBeforeEnter + 1)
    expect(h.playerChanges[h.playerChanges.length - 1]).toEqual(indoor)
    expect(h.controller.getCamera()).toEqual(camBeforeEnter)

    const indoorInfo = h.controller.getInteractionInfo()
    expect(indoorInfo.kind).toBe('indoor')
    expect(h.interactionChanges[h.interactionChanges.length - 1]).toEqual(indoorInfo)
    if (indoorInfo.kind === 'indoor') {
      expect(indoorInfo.buildingId).toBe(fixture.entrance.buildingId)
      expect(indoorInfo.buildingName).toBe(fixture.buildingName)
      expect(indoorInfo.entranceId).toBe(fixture.entrance.id)
      expect(indoorInfo.indoorMapState).toBe('not_verified')
      expect(indoorInfo.exitAvailable).toBe(true)
      expect(indoorInfo.indoorMapStatus).toBe('unverified')
    }

    // Movement keys/external direction do not move the player indoors.
    h.advance(31016)
    expect(h.pending()).toBe(0)
    const indoorKey = dispatchKey('keydown', 'ArrowRight')
    expect(indoorKey.defaultPrevented).toBe(true)
    expect(h.pending()).toBe(0)
    h.advance(31032)
    expect(h.controller.getPlayerState()).toEqual(indoor)
    dispatchKey('keyup', 'ArrowRight')
    h.controller.setExternalDirection(1, 0)
    expect(h.pending()).toBe(1)
    h.advance(31048)
    expect(h.pending()).toBe(0)
    expect(h.controller.getPlayerState()).toEqual(indoor)
    h.controller.setExternalDirection(0, 0)
    h.advance(31064)
    expect(h.pending()).toBe(0)
    expect(spriteOps(h.drawOps)).toHaveLength(0)

    // Exit restores outdoor state at the walkable access point and focuses the camera.
    const camBeforeExit = h.controller.getCamera()!
    const playerNoticesBeforeExit = h.playerChanges.length
    expect(h.controller.triggerInteraction()).toBe(true)
    const exited = h.controller.getPlayerState()!
    expect(exited.mode).toBe('outdoor')
    expect(exited.buildingId).toBeNull()
    expect(exited.currentEntranceId).toBeNull()
    expect(exited.currentExitId).toBeNull()
    expect(exited.indoorMapState).toBe('not_verified')
    expect(exited.transitionState).toBe('idle')
    expect(exited.moving).toBe(false)
    expect(exited.spawned).toBe(true)
    expect(exited.x).toBeCloseTo(fixture.accessPoint.x, 6)
    expect(exited.y).toBeCloseTo(fixture.accessPoint.y, 6)
    expect(fixture.grid.isWalkableAt(exited.x, exited.y)).toBe(true)
    expect(h.playerChanges).toHaveLength(playerNoticesBeforeExit + 1)
    expect(h.playerChanges[h.playerChanges.length - 1]).toEqual(exited)

    const expectedExitInfo = computeInteractionInfo(exited, FINAL25D_ENTRANCES, fixture.grid)
    expect(h.controller.getInteractionInfo()).toEqual(expectedExitInfo)
    expect(h.interactionChanges[h.interactionChanges.length - 1]).toEqual(expectedExitInfo)
    const mapW = fixture.data.meta.canvas.w
    const mapH = fixture.data.meta.canvas.h
    const expectedCam = clampCamera(
      {
        cx: exited.x,
        cy: exited.y,
        scale: Math.max(camBeforeExit.scale, camBeforeExit.fitScale * 2.2),
        fitScale: camBeforeExit.fitScale,
      },
      mapW,
      mapH,
      VIEWPORT,
    )
    const camAfterExit = h.controller.getCamera()!
    expect(camAfterExit.cx).toBeCloseTo(expectedCam.cx, 5)
    expect(camAfterExit.cy).toBeCloseTo(expectedCam.cy, 5)
    expect(camAfterExit.scale).toBeCloseTo(expectedCam.scale, 6)

    // Outdoor movement works again after exit.
    h.controller.setExternalDirection(fixture.direction.dx, fixture.direction.dy)
    h.advance(31080)
    const moved = h.controller.getPlayerState()!
    expect(Math.hypot(moved.x - exited.x, moved.y - exited.y)).toBeGreaterThan(0)
    expect(moved.moving).toBe(true)
    h.controller.setExternalDirection(0, 0)
    h.advance(31096)
    expect(h.pending()).toBe(0)
    expect(h.controller.getPlayerState()!.moving).toBe(false)
  })

  it('Phase 18: triggerInteraction returns false for none/paused/destroyed/unavailable-exit states', () => {
    const data = sharedMapData()
    const clock = installManualClock(33000)
    const spawnH = setupPlayerController({ data, clock, player: { introMs: 0 } })
    spawnH.advance(33000)
    expect(spawnH.interactionChanges).toHaveLength(1)
    expect(spawnH.controller.triggerInteraction()).toBe(false)
    expect(spawnH.controller.triggerInteraction()).toBe(false)
    expect(spawnH.controller.getPlayerState()!.mode).toBe('outdoor')
    expect(spawnH.playerChanges).toHaveLength(1)
    expect(spawnH.interactionChanges).toHaveLength(1)
    spawnH.controller.destroy()

    const fixture = findReachableEntranceFixture()
    const clock2 = installManualClock(34000)
    const h = setupPlayerController({
      data: fixture.data,
      clock: clock2,
      player: { introMs: 0, initial: fixture.initialState },
    })
    h.advance(34000)
    h.controller.setPaused(true)
    expect(h.controller.triggerInteraction()).toBe(false)
    expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    const pausedKey = dispatchKey('keydown', 'Enter')
    expect(pausedKey.defaultPrevented).toBe(false)
    expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    h.controller.setPaused(false)
    expect(h.controller.getInteractionInfo()).toEqual(fixture.info)
    expect(h.controller.triggerInteraction()).toBe(true)
    expect(h.controller.getPlayerState()!.mode).toBe('indoor')
    const noticesAfterEnter = h.playerChanges.length
    h.controller.setPaused(true)
    expect(h.controller.triggerInteraction()).toBe(false)
    expect(h.controller.getPlayerState()!.mode).toBe('indoor')
    expect(h.playerChanges).toHaveLength(noticesAfterEnter)
    h.controller.setPaused(false)
    expect(h.controller.getPlayerState()!.mode).toBe('indoor')
    expect(h.controller.triggerInteraction()).toBe(true)
    expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    expect(h.playerChanges).toHaveLength(noticesAfterEnter + 1)

    const interactionCountBeforeDestroy = h.interactionChanges.length
    h.controller.destroy()
    expect(h.controller.triggerInteraction()).toBe(false)
    expect(h.controller.getInteractionInfo()).toEqual({ kind: 'none' })
    expect(h.interactionChanges).toHaveLength(interactionCountBeforeDestroy)
    const afterDestroy = dispatchKey('keydown', 'Enter')
    expect(afterDestroy.defaultPrevented).toBe(false)
    expect(h.controller.getPlayerState()).toBeNull()

    // Legacy indoor init has no entrance/exit id, so exit is unavailable.
    const clock3 = installManualClock(35000)
    const indoorH = setupPlayerController({
      data,
      clock: clock3,
      player: {
        introMs: 0,
        indoor: {
          buildingId: 'B001',
          x: 500,
          y: 500,
          exitPoint: { x: 100, y: 100 },
        },
      },
    })
    indoorH.advance(35000)
    expect(indoorH.controller.getInteractionInfo().kind).toBe('indoor')
    expect(indoorH.controller.triggerInteraction()).toBe(false)
    expect(indoorH.controller.getPlayerState()!.mode).toBe('indoor')
    expect(indoorH.controller.getPlayerState()!.buildingId).toBe('B001')
  })

  it('Phase 18: Enter/E trigger enter/exit, ignore repeat/modifiers/typing/interactive targets, and indoor movement keys are ignored', () => {
    const fixture = findReachableEntranceFixture()
    const clock = installManualClock(36000)
    const h = setupPlayerController({
      data: fixture.data,
      clock,
      player: { introMs: 0, initial: fixture.initialState },
    })
    h.advance(36000)

    const enterKey = dispatchKey('keydown', 'Enter')
    expect(enterKey.defaultPrevented).toBe(true)
    expect(h.controller.getPlayerState()!.mode).toBe('indoor')
    h.advance(36016)

    const indoorMove = dispatchKey('keydown', 'ArrowLeft')
    expect(indoorMove.defaultPrevented).toBe(true)
    expect(h.pending()).toBe(0)
    h.advance(36032)
    const indoorState = h.controller.getPlayerState()!
    expect(indoorState.mode).toBe('indoor')
    expect(indoorState.x).toBeCloseTo(fixture.accessPoint.x, 6)
    expect(indoorState.y).toBeCloseTo(fixture.accessPoint.y, 6)
    dispatchKey('keyup', 'ArrowLeft')

    const exitKey = dispatchKey('keydown', 'e')
    expect(exitKey.defaultPrevented).toBe(true)
    expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    h.advance(36048)

    const repeatKey = dispatchKey('keydown', 'Enter', { repeat: true })
    expect(repeatKey.defaultPrevented).toBe(false)
    expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    const modifiedKey = dispatchKey('keydown', 'e', { ctrlKey: true })
    expect(modifiedKey.defaultPrevented).toBe(false)
    expect(h.controller.getPlayerState()!.mode).toBe('outdoor')

    const input = document.createElement('input')
    document.body.appendChild(input)
    try {
      const typingEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      })
      input.dispatchEvent(typingEnter)
      expect(typingEnter.defaultPrevented).toBe(false)
      const typingE = new KeyboardEvent('keydown', {
        key: 'E',
        bubbles: true,
        cancelable: true,
      })
      input.dispatchEvent(typingE)
      expect(typingE.defaultPrevented).toBe(false)
      expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    } finally {
      input.remove()
    }

    const contentEditable = document.createElement('div')
    contentEditable.setAttribute('contenteditable', 'true')
    document.body.appendChild(contentEditable)
    try {
      const editableEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      })
      contentEditable.dispatchEvent(editableEnter)
      expect(editableEnter.defaultPrevented).toBe(false)
      expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    } finally {
      contentEditable.remove()
    }

    const button = document.createElement('button')
    const label = document.createElement('span')
    button.appendChild(label)
    document.body.appendChild(button)
    try {
      const buttonEnter = new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
        cancelable: true,
      })
      button.dispatchEvent(buttonEnter)
      expect(buttonEnter.defaultPrevented).toBe(false)
      const nestedE = new KeyboardEvent('keydown', {
        key: 'e',
        bubbles: true,
        cancelable: true,
      })
      label.dispatchEvent(nestedE)
      expect(nestedE.defaultPrevented).toBe(false)
      expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    } finally {
      button.remove()
    }

    const upperE = dispatchKey('keydown', 'E')
    expect(upperE.defaultPrevented).toBe(true)
    expect(h.controller.getPlayerState()!.mode).toBe('indoor')
    // Existing movement key handling still works outdoors after exit.
    dispatchKey('keydown', 'e')
    expect(h.controller.getPlayerState()!.mode).toBe('outdoor')
    const outdoorKey = dispatchKey('keydown', fixture.direction.key)
    expect(outdoorKey.defaultPrevented).toBe(true)
    expect(h.pending()).toBe(1)
    dispatchKey('keyup', fixture.direction.key)
    h.advance(36064)
    expect(h.pending()).toBe(0)
  })

  it('keeps existing behavior and adds safe no-op methods when player option is omitted', () => {
    const h = setupController()
    expect(h.controller.getPlayerState()).toBeNull()
    expect(h.controller.centerOnPlayer()).toBe(false)
    expect(h.controller.exitBuilding()).toBe(false)
    expect(() => h.controller.setPaused(true)).not.toThrow()
    expect(() => h.controller.setExternalDirection(1, 0)).not.toThrow()
    const event = dispatchKey('keydown', 'ArrowRight')
    expect(event.defaultPrevented).toBe(false)
    expect(rafQueue.length).toBe(0)
    expect(h.controller.getCamera()).not.toBeNull()
    h.controller.destroy()
    expect(h.controller.getPlayerState()).toBeNull()
    expect(h.controller.centerOnPlayer()).toBe(false)
    expect(h.controller.exitBuilding()).toBe(false)
  })

  it('Phase 22: uses the reachable access point for EC011 enter/exit in the view controller', () => {
    const data = sharedMapData()
    const grid = createFinal25DEnhancedWalkGrid(data)
    const spawnState = createFinal25DPlayerState(data, grid)
    const mask = computeFinal25DReachableMask(grid, spawnState)
    const ec011 = FINAL25D_ENTRANCES.entrances.find((e) => e.id === 'EC011')!
    expect(ec011).toBeDefined()
    const safePoint = { x: 386, y: 266 }
    expect(isFinal25DPointReachable(mask, grid, safePoint)).toBe(true)
    expect(Math.hypot(safePoint.x - ec011.x, safePoint.y - ec011.y)).toBeLessThanOrEqual(32)

    const initial = makeOutdoorAtAccessPoint(data, safePoint, grid)
    const clock = installManualClock(40000)
    const h = setupPlayerController({
      data,
      clock,
      player: { introMs: 0, initial },
    })
    h.advance(40000)

    const info = h.controller.getInteractionInfo()
    expect(info.kind).toBe('entrance')
    if (info.kind === 'entrance') {
      expect(info.entranceId).toBe('EC011')
      expect(info.buildingId).toBe('B011')
    }
    expect(h.controller.triggerInteraction()).toBe(true)
    const indoor = h.controller.getPlayerState()!
    expect(indoor.mode).toBe('indoor')
    expect(indoor.buildingId).toBe('B011')
    expect(indoor.currentExitId).toBe('EC011')
    const indoorInfo = h.controller.getInteractionInfo()
    expect(indoorInfo.kind).toBe('indoor')
    if (indoorInfo.kind === 'indoor') expect(indoorInfo.exitAvailable).toBe(true)

    expect(h.controller.triggerInteraction()).toBe(true)
    const exited = h.controller.getPlayerState()!
    expect(exited.mode).toBe('outdoor')
    expect(exited.buildingId).toBeNull()
    expect(exited.x).toBeCloseTo(safePoint.x, 6)
    expect(exited.y).toBeCloseTo(safePoint.y, 6)
    expect(isFinal25DPointReachable(mask, grid, exited)).toBe(true)
    expect(grid.isWalkableAt(exited.x, exited.y)).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Task 3 (shuttle road): 接続道路リボン・停留所マーカー・SoKanKan走行の統合
// ---------------------------------------------------------------------------

function runShuttleFrames(startTime: number, count: number, stepMs = 100): number {
  let t = startTime
  for (let i = 0; i < count; i += 1) {
    t += stepMs
    const q = rafQueue
    rafQueue = []
    for (const cb of q) cb(t)
  }
  return t
}

function setDocumentVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  })
}

describe('Task 3 shuttle bus integration in Final25DViewController', () => {
  afterEach(() => {
    setDocumentVisibility('visible')
  })

  it('getShuttleState() returns the initial nursing-stop snapshot and null after destroy', () => {
    const h = setupController()
    const state = h.controller.getShuttleState()
    expect(state).not.toBeNull()
    expect(state!.point.x).toBeCloseTo(SHUTTLE_STOPS[0].point.x, 6)
    expect(state!.point.y).toBeCloseTo(SHUTTLE_STOPS[0].point.y, 6)
    expect(state!.state).toBe('dwell')
    expect(state!.s).toBeCloseTo(0, 6)
    expect(state!.speed).toBe(0)
    expect(Number.isFinite(state!.angle)).toBe(true)
    // GLB状態は additive に観測可能（既定フェイクは loading）
    expect(state!.glb.state).toBe('loading')
    expect(state!.glb.error).toBeNull()
    // スナップショットはコピーであり、参照を保持しても内部状態は変わらない
    state!.point.x = -1
    expect(h.controller.getShuttleState()!.point.x).not.toBe(-1)

    h.controller.destroy()
    expect(h.controller.getShuttleState()).toBeNull()
  })

  it('draws the GLB bus in render() when ready (and never the old 2D bus) under the static reduced-motion default', () => {
    const glb = makeFakeShuttleGlbRenderer(
      { state: 'ready', error: null, url: 'x.glb' },
      { state: 'ready', error: null, url: 'x.glb' },
    )
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: glb.renderer })
    expect(glb.loadSpy).toHaveBeenCalledTimes(1)
    expect(String(glb.loadSpy.mock.calls[0][0])).toContain('models/sfc-shuttle/sokankan-simple-lowpoly.glb')
    expect(String(glb.loadSpy.mock.calls[0][0])).toContain(import.meta.env.BASE_URL)
    expect(glb.renderBusSpy.mock.calls.length).toBeGreaterThan(0)
    expect(glb.renderBusSpy.mock.calls[0][1]).toBe(SHUTTLE_BUS_WIDTH)
    // 旧2D描画は呼ばれない（側面文字が出ない）
    expect(h.textOps.some((o) => o.type === 'fillText' && o.text === 'SoKanKan')).toBe(false)
    expect(h.controller.getShuttleState()).not.toBeNull()
    expect(h.controller.getShuttleState()!.glb.state).toBe('ready')
  })

  it('composites the GLB sprite under the camera transform with the ground-origin anchor rect', () => {
    const glb = makeFakeShuttleGlbRenderer(
      { state: 'ready', error: null, url: 'x.glb' },
      { state: 'ready', error: null, url: 'x.glb' },
    )
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: glb.renderer })
    const drawImageCalls: unknown[][] = []
    ;(h.ctx as unknown as { drawImage: (...a: unknown[]) => void }).drawImage = (...a: unknown[]) => {
      drawImageCalls.push(a)
    }
    h.controller.fit()
    flushRaf()
    const spriteCalls = drawImageCalls.filter((c) => c[0] === glb.sprite)
    expect(spriteCalls.length).toBeGreaterThan(0)
    const snap = h.controller.getShuttleState()!
    const rect = shuttleGlbDrawRect(snap.point, snap.angle, SHUTTLE_BUS_WIDTH, 1)
    const args = spriteCalls[spriteCalls.length - 1]
    expect(Number(args[2])).toBe(0)
    expect(Number(args[3])).toBe(glb.sprite.width)
    expect(Number(args[5])).toBeCloseTo(rect.destX, 6)
    expect(Number(args[6])).toBeCloseTo(rect.destY, 6)
    expect(Number(args[7])).toBeCloseTo(rect.destW, 6)
    expect(Number(args[8])).toBeCloseTo(rect.destH, 6)
  })

  it('draws nothing for the bus while GLB is loading, and nothing (with recorded error) on error; destroy disposes the renderer', async () => {
    const loading = makeFakeShuttleGlbRenderer({ state: 'loading', error: null, url: null })
    const h1 = setupController(undefined, undefined, { shuttleGlbRenderer: loading.renderer })
    expect(loading.renderBusSpy).not.toHaveBeenCalled()
    expect(h1.textOps.some((o) => o.type === 'fillText' && o.text === 'SoKanKan')).toBe(false)
    expect(h1.controller.getShuttleState()!.glb.state).toBe('loading')
    h1.controller.destroy()
    expect(loading.disposeSpy).toHaveBeenCalledTimes(1)

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      const failing = makeFakeShuttleGlbRenderer(
        { state: 'loading', error: null, url: null },
        { state: 'error', error: '404 GLB not found', url: 'x.glb' },
      )
      const h2 = setupController(undefined, undefined, { shuttleGlbRenderer: failing.renderer })
      await Promise.resolve()
      await Promise.resolve()
      flushRaf()
      expect(failing.renderBusSpy).not.toHaveBeenCalled()
      expect(h2.textOps.some((o) => o.type === 'fillText' && o.text === 'SoKanKan')).toBe(false)
      expect(h2.controller.getShuttleState()!.glb).toMatchObject({
        state: 'error',
        error: '404 GLB not found',
      })
      expect(errSpy.mock.calls.some((c) => String(c[0]).includes('404 GLB not found'))).toBe(true)
      h2.controller.destroy()
      expect(failing.disposeSpy).toHaveBeenCalledTimes(1)
    } finally {
      errSpy.mockRestore()
    }
  })

  it('animates the bus along the route when reduced motion is off', () => {
    stubReducedMotion(false)
    const h = setupController()
    const initial = h.controller.getShuttleState()!
    expect(initial.reducedMotion).toBe(false)

    const end = runShuttleFrames(performance.now(), 60)
    const moved = h.controller.getShuttleState()!
    const dist = Math.hypot(moved.point.x - initial.point.x, moved.point.y - initial.point.y)
    expect(dist).toBeGreaterThan(20)
    expect(moved.s).toBeGreaterThan(0)
    // ループ継続中は次フレームが予約されている
    expect(rafQueue.length).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(0)
  })

  it('keeps the bus stationary at the first stop under prefers-reduced-motion', () => {
    stubReducedMotion(true)
    const h = setupController()
    const initial = h.controller.getShuttleState()!
    expect(initial.reducedMotion).toBe(true)
    expect(initial.running).toBe(false)

    runShuttleFrames(performance.now(), 30)
    const state = h.controller.getShuttleState()!
    expect(state.point.x).toBeCloseTo(initial.point.x, 9)
    expect(state.point.y).toBeCloseTo(initial.point.y, 9)
    expect(state.s).toBeCloseTo(0, 9)
    expect(state.speed).toBe(0)
    expect(rafQueue.length).toBe(0)
  })

  it('skips redraws (and offscreen GLB renders) while the bus dwells unchanged but keeps the rAF loop alive, then redraws once moving', () => {
    stubReducedMotion(false)
    const glb = makeFakeShuttleGlbRenderer(
      { state: 'ready', error: null, url: 'x.glb' },
      { state: 'ready', error: null, url: 'x.glb' },
    )
    setupController(undefined, undefined, { shuttleGlbRenderer: glb.renderer })
    const countBusDraws = () => glb.renderBusSpy.mock.calls.length
    const duringSetup = countBusDraws()
    expect(duringSetup).toBeGreaterThan(0)

    // 停車時間（2.5秒）内はバス位置・角度とも不変のため再描画されないが、ループは継続する。
    let t = runShuttleFrames(performance.now(), 10)
    expect(countBusDraws()).toBe(duringSetup)
    expect(rafQueue.length).toBeGreaterThan(0)

    // 停車を終えて動き出すと再描画が再開する。
    t = runShuttleFrames(t, 40)
    expect(countBusDraws()).toBeGreaterThan(duringSetup)
    expect(t).toBeGreaterThan(0)
  })

  it('stops advancing while the document is hidden and resumes when visible again', () => {
    stubReducedMotion(false)
    const h = setupController()
    let t = runShuttleFrames(performance.now(), 40)
    const beforeHide = h.controller.getShuttleState()!
    expect(beforeHide.s).toBeGreaterThan(0)

    setDocumentVisibility('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    t = runShuttleFrames(t, 20)
    const hidden = h.controller.getShuttleState()!
    expect(hidden.s).toBeCloseTo(beforeHide.s, 9)
    expect(hidden.point.x).toBeCloseTo(beforeHide.point.x, 9)
    expect(hidden.point.y).toBeCloseTo(beforeHide.point.y, 9)
    expect(hidden.running).toBe(false)

    setDocumentVisibility('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    runShuttleFrames(t, 20)
    const resumed = h.controller.getShuttleState()!
    expect(resumed.s).toBeGreaterThan(hidden.s)
  })

  it('skips redraws while the moving bus is off-screen, then resumes rendering on re-entry via fit()', () => {
    stubReducedMotion(false)
    const glb = makeFakeShuttleGlbRenderer(
      { state: 'ready', error: null, url: 'x.glb' },
      { state: 'ready', error: null, url: 'x.glb' },
    )
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: glb.renderer })
    const countSoKanKan = () => glb.renderBusSpy.mock.calls.length

    // バスを走らせてから、現在地から最も遠い建物へフォーカスしてバスを画面外へ置く。
    let t = runShuttleFrames(performance.now(), 40)
    const moving = h.controller.getShuttleState()!
    expect(moving.s).toBeGreaterThan(0)
    const geometry = buildFinal25DGeometry(h.data)
    let farthestBid = ''
    let farthestDist = -1
    for (const g of geometry.byBid.values()) {
      const cx = (g.roofBBox.minX + g.roofBBox.maxX) / 2
      const cy = (g.roofBBox.minY + g.roofBBox.maxY) / 2
      const d = Math.hypot(cx - moving.point.x, cy - moving.point.y)
      if (d > farthestDist) {
        farthestDist = d
        farthestBid = g.building.bid
      }
    }
    expect(farthestBid).not.toBe('')
    expect(h.controller.focusBuilding(farthestBid)).toBe(true)
    // フォーカス時の強制描画1回で落ち着かせる。
    t = runShuttleFrames(t, 3)
    const settledCount = countSoKanKan()
    const settledS = h.controller.getShuttleState()!.s

    // 画面外を走る間もモーションは進むが、再描画はされない（rAF予約は継続）。
    t = runShuttleFrames(t, 20)
    expect(h.controller.getShuttleState()!.s).toBeGreaterThan(settledS)
    expect(countSoKanKan()).toBe(settledCount)
    expect(rafQueue.length).toBeGreaterThan(0)

    // 再入: fit() で全体表示に戻すと強制描画され、動きながらの再描画が再開する。
    h.controller.fit()
    t = runShuttleFrames(t, 3)
    expect(countSoKanKan()).toBeGreaterThan(settledCount)
    const reenteredCount = countSoKanKan()
    // 新ルートでは SFC-IV 停留所（看護の次）が近く、再入直後に2.5秒の停車中となる場合がある。
    // 停車中は再描画を省く仕様のため、停車が明けて走行中の再描画が再開するまで進める。
    t = runShuttleFrames(t, 40)
    expect(countSoKanKan()).toBeGreaterThan(reenteredCount)
    expect(t).toBeGreaterThan(0)
  })

  it('force-redraws during dwell when labels refresh or the camera zooms (dwell skip does not swallow requests)', () => {
    stubReducedMotion(false)
    const glb = makeFakeShuttleGlbRenderer(
      { state: 'ready', error: null, url: 'x.glb' },
      { state: 'ready', error: null, url: 'x.glb' },
    )
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: glb.renderer })
    const countSoKanKan = () => glb.renderBusSpy.mock.calls.length
    const duringSetup = countSoKanKan()
    expect(duringSetup).toBeGreaterThan(0)

    // 停車中（開始直後〜2.5秒）: 変化がないため再描画されない。
    let t = runShuttleFrames(performance.now(), 10)
    expect(h.controller.getShuttleState()!.state).toBe('dwell')
    expect(countSoKanKan()).toBe(duringSetup)

    // ラベル配置の更新（refreshLabels）は描画キー外の変化だが、強制描画で1回だけ描かれる。
    h.controller.refreshLabels()
    t = runShuttleFrames(t, 1)
    expect(countSoKanKan()).toBe(duringSetup + 1)
    // その後も停車中は再びスキップされ、ループは継続する。
    t = runShuttleFrames(t, 5)
    expect(h.controller.getShuttleState()!.state).toBe('dwell')
    expect(countSoKanKan()).toBe(duringSetup + 1)
    expect(rafQueue.length).toBeGreaterThan(0)

    // ズーム（カメラ変化）も停車中に即時描画される。
    h.controller.zoomBy(1.2)
    t = runShuttleFrames(t, 1)
    expect(countSoKanKan()).toBe(duringSetup + 2)
    expect(h.controller.getShuttleState()!.state).toBe('dwell')
  })

  it('bakes the connector road ribbon only (no junction) and stop markers into drawFinal25DBase with the existing road fill', () => {
    const data = rawMapData()
    const roadFill = data.ground.roads[0].fill
    const expectedRoadFills = data.ground.roads.filter((r) => r.fill === roadFill).length
    const ops: RecordedDrawOp[] = []
    const textOps: ViewTextOp[] = []
    const ctx = createRecordingViewCtx(ops, textOps)
    drawFinal25DBase(ctx, data)
    // リボンのみ（交差点なし）が同色で追加され、キャッシュ再構築でも残る
    const roadColoredFills = ops.filter((o) => o.type === 'fill' && o.fillStyle === roadFill).length
    expect(roadColoredFills).toBe(expectedRoadFills + 1)
    // 4停留所マーカー円（外側リング7px・内側4.5px）は静的レイヤーに残る
    const allFills = ops.filter((o) => o.type === 'fill')
    // 地面質感2249件（背景302＋緑365＋道路1448＋運動134）＋地上301＋シャトル9＋影81
    // ＋建物2390（接触影434＋壁434＋帯868（基本434＋overlay434）＋屋根81＋屋根speckle573）= 5030
    expect(allFills).toHaveLength(5030)
    const markerInnerFills = allFills.filter((o) => o.fillStyle === '#2f6f5e')
    expect(markerInnerFills).toHaveLength(SHUTTLE_STOPS.length)
    // 停留所ラベルは静的レイヤーに描かれない（画面空間の最終ラベル層へ移動）
    for (const stop of SHUTTLE_STOPS) {
      expect(
        textOps.some((o) => o.text === stop.label),
        `stop label ${stop.id} must not be baked into drawFinal25DBase`,
      ).toBe(false)
    }
    expect(fillTexts(textOps)).toHaveLength(0)
  })

  it('renders all four shuttle stop labels after building labels via drawShuttleStopLabels in screen space', () => {
    const glb = makeFakeShuttleGlbRenderer(
      { state: 'ready', error: null, url: 'x.glb' },
      { state: 'ready', error: null, url: 'x.glb' },
    )
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: glb.renderer })
    // 1回分の描画だけを検証するため、textOps をクリアして強制再描画する。
    h.textOps.length = 0
    h.controller.refreshLabels()
    flushRaf()

    const cam = h.controller.getCamera()!
    const fills = fillTexts(h.textOps)
    const buildingTexts = new Set(h.labels.overview.map((l) => l.text))
    const OFFSETS: Record<string, { x: number; y: number }> = {
      nursing: { x: 0, y: -16 },
      'sfc-iv': { x: 0, y: -16 },
      'main-hall': { x: 0, y: 20 },
      delta: { x: 0, y: 19 },
    }
    const fontPx = Math.max(13, Math.min(18, 13 * cam.scale))
    const minDy = fontPx + 6
    const expected = SHUTTLE_STOPS.map((stop) => {
      const off = OFFSETS[stop.id]
      const stopScreen = mapToCanvas(cam, VIEWPORT, stop.point)
      const base = mapToCanvas(cam, VIEWPORT, {
        x: stop.point.x + off.x,
        y: stop.point.y + off.y,
      })
      let sy = base.y
      if (off.y > 0) sy = Math.max(base.y, stopScreen.y + minDy)
      else if (off.y < 0) sy = Math.min(base.y, stopScreen.y - minDy)
      return { stop, stopScreen, x: base.x, y: sy, offY: off.y }
    })

    const stopOpIndices = new Set<number>()
    const matchedOps: ViewTextOp[] = []
    for (const exp of expected) {
      const matches = fills
        .map((o, i) => ({ o, i }))
        .filter(
          ({ o }) =>
            o.text === exp.stop.label &&
            Math.abs(o.x - exp.x) < 1e-6 &&
            Math.abs(o.y - exp.y) < 1e-6,
        )
      expect(matches.length, `stop label ${exp.stop.id} drawn at screen-space position`).toBeGreaterThanOrEqual(1)
      for (const m of matches) {
        stopOpIndices.add(m.i)
        matchedOps.push(m.o)
      }
    }
    expect(matchedOps).toHaveLength(SHUTTLE_STOPS.length)

    const buildingLabelIndices = fills
      .map((o, i) => (buildingTexts.has(o.text) && !stopOpIndices.has(i) ? i : -1))
      .filter((i) => i >= 0)
    expect(buildingLabelIndices.length).toBeGreaterThan(0)
    const lastBuildingIndex = Math.max(...buildingLabelIndices)
    for (const idx of stopOpIndices) {
      expect(idx, 'shuttle stop label must be drawn after building labels').toBeGreaterThan(lastBuildingIndex)
    }

    // delta と main-hall は停車点の画面 y より下。
    for (const id of ['delta', 'main-hall'] as const) {
      const exp = expected.find((e) => e.stop.id === id)!
      expect(exp.offY).toBeGreaterThan(0)
      const op = matchedOps.find((o) => o.text === exp.stop.label)!
      expect(op.y, `${id} label below its stop marker`).toBeGreaterThan(exp.stopScreen.y)
    }
  })
})

describe('Task 3 shuttle bus tap selection in Final25DViewController', () => {
  function makeReadyGlb(): FakeShuttleGlb {
    return makeFakeShuttleGlbRenderer(
      { state: 'ready', error: null, url: 'x.glb' },
      { state: 'ready', error: null, url: 'x.glb' },
    )
  }

  function shuttleHitScreenRect(h: ControllerHarness): {
    cx: number
    cy: number
    halfW: number
    halfH: number
  } {
    const cam = h.controller.getCamera()!
    const snap = h.controller.getShuttleState()!
    const r = shuttleGlbDrawRect(snap.point, snap.angle, SHUTTLE_BUS_WIDTH, 1)
    const tl = mapToCanvas(cam, VIEWPORT, { x: r.destX, y: r.destY })
    const br = mapToCanvas(cam, VIEWPORT, { x: r.destX + r.destW, y: r.destY + r.destH })
    const cx = (tl.x + br.x) / 2
    const cy = (tl.y + br.y) / 2
    const halfW = Math.max(Math.abs(br.x - tl.x) / 2, 22)
    const halfH = Math.max(Math.abs(br.y - tl.y) / 2, 22)
    return { cx, cy, halfW, halfH }
  }

  it('calls onSelect(null) then onSelectShuttle once when the ready GLB bus center is tapped', () => {
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: makeReadyGlb().renderer })
    const { cx, cy } = shuttleHitScreenRect(h)
    const order: string[] = []
    h.onSelect.mockImplementation(() => order.push('onSelect'))
    h.onSelectShuttle.mockImplementation(() => order.push('onSelectShuttle'))
    tapAt(h.canvas, cx, cy)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenCalledWith(null)
    expect(h.onSelectShuttle).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['onSelect', 'onSelectShuttle'])
  })

  it('hits within the expanded 44px tap box (22px half extents) and misses 23px or more away', () => {
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: makeReadyGlb().renderer })
    const { cx, cy, halfW, halfH } = shuttleHitScreenRect(h)
    expect(halfW).toBe(22)
    expect(halfH).toBe(22)
    tapAt(h.canvas, cx + 21, cy)
    expect(h.onSelectShuttle).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenLastCalledWith(null)
    tapAt(h.canvas, cx, cy + 21)
    expect(h.onSelectShuttle).toHaveBeenCalledTimes(2)
    tapAt(h.canvas, cx + Math.max(23, halfW + 1), cy)
    expect(h.onSelectShuttle).toHaveBeenCalledTimes(2)
    tapAt(h.canvas, cx, cy + Math.max(23, halfH + 1))
    expect(h.onSelectShuttle).toHaveBeenCalledTimes(2)
  })

  it('does not select the shuttle while the GLB renderer is loading', () => {
    const loading = makeFakeShuttleGlbRenderer({ state: 'loading', error: null, url: null })
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: loading.renderer })
    const { cx, cy } = shuttleHitScreenRect(h)
    tapAt(h.canvas, cx, cy)
    expect(h.onSelectShuttle).not.toHaveBeenCalled()
    expect(h.onSelect).toHaveBeenCalledTimes(1)
  })

  it('preempts building roofs inside the shuttle tap rect (bus wins over roof picking)', () => {
    const h = setupController(undefined, undefined, { shuttleGlbRenderer: makeReadyGlb().renderer })
    const { cx, cy, halfW, halfH } = shuttleHitScreenRect(h)
    const cam = h.controller.getCamera()!
    const geometry = buildFinal25DGeometry(h.data)
    const picker = createFinal25DPicker(h.data.meta.projection.params, geometry)
    let roofPoint: { x: number; y: number; bid: string } | null = null
    for (let dy = -halfH + 1; dy <= halfH - 1 && !roofPoint; dy += 1) {
      for (let dx = -halfW + 1; dx <= halfW - 1; dx += 1) {
        const x = cx + dx
        const y = cy + dy
        const mapPt = canvasToMap(cam, VIEWPORT, { x, y })
        const hit = picker.pickAtScreen(mapPt.x, mapPt.y)
        if (hit) {
          roofPoint = { x, y, bid: hit.bid }
          break
        }
      }
    }
    expect(roofPoint).not.toBeNull()
    tapAt(h.canvas, roofPoint!.x, roofPoint!.y)
    expect(h.onSelect).toHaveBeenCalledTimes(1)
    expect(h.onSelect).toHaveBeenCalledWith(null)
    expect(h.onSelect).not.toHaveBeenCalledWith(roofPoint!.bid)
    expect(h.onSelectShuttle).toHaveBeenCalledTimes(1)
  })

  it('touch tap on a moving bus uses the hit result captured at tap time, not 280ms later', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      stubReducedMotion(false)
      const h = setupController(undefined, undefined, { shuttleGlbRenderer: makeReadyGlb().renderer })
      // 停車(2.5s)＋加速を抜けて巡航速度へ。
      let t = runShuttleFrames(performance.now(), 60)
      for (let i = 0; i < 400 && h.controller.getShuttleState()!.speed <= 50; i += 1) {
        t = runShuttleFrames(t, 1)
      }
      const moving = h.controller.getShuttleState()!
      expect(moving.speed).toBeGreaterThan(50)
      const before = shuttleHitScreenRect(h)
      tapWithPointer(h.canvas, before.cx, before.cy, 'touch')
      // 280msのシングルタップ遅延中にバスがタップ地点から離れるまで進める。
      let after = before
      for (let i = 0; i < 500; i += 1) {
        t = runShuttleFrames(t, 1)
        after = shuttleHitScreenRect(h)
        if (Math.hypot(after.cx - before.cx, after.cy - before.cy) > 30) break
      }
      expect(Math.hypot(after.cx - before.cx, after.cy - before.cy)).toBeGreaterThan(22)
      vi.advanceTimersByTime(300)
      expect(h.onSelect).toHaveBeenCalledTimes(1)
      expect(h.onSelect).toHaveBeenCalledWith(null)
      expect(h.onSelectShuttle).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('touch tap at the previous bus position after the bus moved away does not select the bus', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      stubReducedMotion(false)
      const h = setupController(undefined, undefined, { shuttleGlbRenderer: makeReadyGlb().renderer })
      let t = runShuttleFrames(performance.now(), 60)
      const previous = shuttleHitScreenRect(h)
      let current = previous
      for (let i = 0; i < 500; i += 1) {
        t = runShuttleFrames(t, 1)
        current = shuttleHitScreenRect(h)
        if (Math.hypot(current.cx - previous.cx, current.cy - previous.cy) > 30) break
      }
      expect(t).toBeGreaterThan(0)
      expect(Math.hypot(current.cx - previous.cx, current.cy - previous.cy)).toBeGreaterThan(22)
      tapWithPointer(h.canvas, previous.cx, previous.cy, 'touch')
      vi.advanceTimersByTime(300)
      expect(h.onSelectShuttle).not.toHaveBeenCalled()
      expect(h.onSelect).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
