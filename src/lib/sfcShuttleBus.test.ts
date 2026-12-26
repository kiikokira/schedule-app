/// <reference types="vite/client" />
import { describe, expect, it, vi } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import { validateFinal25DMapData } from './sfcFinal25DData'
import { planeToScreen, pointInRings, type Point } from './sfcFinal25DProjection'
import {
  BUS_ROUTE,
  BUS_ROUTE_LENGTH,
  SHUTTLE_STOPS,
  pointAtLength,
  stopLengths,
} from './sfcShuttleRoute'
import {
  SHUTTLE_BUS_HEIGHT,
  SHUTTLE_BUS_LENGTH,
  SHUTTLE_BUS_TEXT_FONT_FRACTION,
  SHUTTLE_BUS_TEXT_FONT_MAX_FRACTION,
  SHUTTLE_BUS_TEXT_MIN_SCREEN_PX,
  SHUTTLE_BUS_WIDTH,
  SHUTTLE_CURVE_SPEED_FACTOR,
  SHUTTLE_DWELL_SEC,
  createShuttleMotion,
  drawShuttleBus,
  drawShuttleGlbBus,
  shuttleBusTextFontSizePx,
  shuttleGlbDrawRect,
} from './sfcShuttleBus'
import {
  computeShuttleGlbPlacement,
  computeShuttleGlbSprite,
  SHUTTLE_GLB_MODEL_BBOX,
  type ShuttleGlbRenderer,
  type ShuttleGlbStateSnapshot,
} from './sfcShuttleGlb'
import { CONNECTOR_WIDTH } from './sfcShuttleRoute'

const DT = 1 / 60

/** 単一ループ4停留所（看護→SFC-IV→本館→デルタ、wrap・昇順・重複排除）の期待弧長列。 */
function expectedLoopStopLengths(): number[] {
  const wrap = (s: number) => ((s % BUS_ROUTE_LENGTH) + BUS_ROUTE_LENGTH) % BUS_ROUTE_LENGTH
  return stopLengths.map(wrap).sort((a, b) => a - b)
}

const mapData = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const projectionParams = mapData.meta.projection.params
const buildingFootprints = mapData.buildings.map((b) => {
  const rings = b.planeFootprint.map((ring) =>
    ring.map(([xSvg, ySvg]) => planeToScreen(xSvg, ySvg, projectionParams)),
  )
  let minX = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const ring of rings) {
    for (const p of ring) {
      minX = Math.min(minX, p.x)
      maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y)
      maxY = Math.max(maxY, p.y)
    }
  }
  return { bid: b.bid, rings, bbox: { minX, maxX, minY, maxY } }
})

/** 2つの線分の交差・接触判定（端点接触・共線重なりを含む）。 */
function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const orient = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const sgn = (v: number) => (Math.abs(v) <= 1e-12 ? 0 : v > 0 ? 1 : -1)
  const onSeg = (p: Point, q: Point, r: Point) =>
    r.x >= Math.min(p.x, q.x) - 1e-9 &&
    r.x <= Math.max(p.x, q.x) + 1e-9 &&
    r.y >= Math.min(p.y, q.y) - 1e-9 &&
    r.y <= Math.max(p.y, q.y) + 1e-9
  const s1 = sgn(orient(a, b, c))
  const s2 = sgn(orient(a, b, d))
  const s3 = sgn(orient(c, d, a))
  const s4 = sgn(orient(c, d, b))
  if (s1 !== 0 && s2 !== 0 && s3 !== 0 && s4 !== 0) return s1 !== s2 && s3 !== s4
  if (s1 === 0 && onSeg(a, b, c)) return true
  if (s2 === 0 && onSeg(a, b, d)) return true
  if (s3 === 0 && onSeg(c, d, a)) return true
  if (s4 === 0 && onSeg(c, d, b)) return true
  return false
}

function angleDelta(a: number, b: number): number {
  let d = a - b
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return Math.abs(d)
}

describe('createShuttleMotion', () => {
  it('visits the four loop stops once each in official order, ~2.5s each', () => {
    expect(SHUTTLE_STOPS.map((s) => s.id)).toEqual([
      'nursing',
      'sfc-iv',
      'main-hall',
      'delta',
    ])
    const loopStops = expectedLoopStopLengths()
    // 単一ループ4停留所（看護→SFC-IV→本館→デルタ）。看護は s=0 で wrap により 0。
    expect(loopStops).toHaveLength(4)
    expect(loopStops[0]).toBeCloseTo(stopLengths[0], 6)
    expect(loopStops[1]).toBeCloseTo(stopLengths[1], 6)
    expect(loopStops[2]).toBeCloseTo(stopLengths[2], 6)
    expect(loopStops[3]).toBeCloseTo(stopLengths[3], 6)

    const step = 1 / 30
    const motion = createShuttleMotion()
    const dwellStops: { stopIndex: number; dwellSec: number; s: number }[] = []
    let inDwell = false
    let dwellStartS = 0
    let dwellTime = 0
    // 看護→SFC-IV→本館→デルタ→看護の5回停車をシミュレーションする。
    for (let t = 0; t < 300; t += step) {
      const r = motion.update(step)
      if (r.state === 'dwell' && !inDwell) {
        inDwell = true
        dwellStartS = r.s
        dwellTime = step
      } else if (r.state === 'dwell') {
        dwellTime += step
        // 停車中は弧長が停留所位置に固定され、速度は0。
        expect(Math.abs(r.s - dwellStartS)).toBeLessThan(1e-9)
        expect(r.speed).toBe(0)
      } else if (inDwell) {
        inDwell = false
        const wrapped = ((dwellStartS % BUS_ROUTE_LENGTH) + BUS_ROUTE_LENGTH) % BUS_ROUTE_LENGTH
        const stopIndex = loopStops.findIndex(
          (s) => Math.abs(s - wrapped) < 1e-6 || Math.abs(s - wrapped - BUS_ROUTE_LENGTH) < 1e-6,
        )
        dwellStops.push({ stopIndex, dwellSec: dwellTime, s: dwellStartS })
        // 看護→SFC-IV→本館→デルタ→看護の5回停車。
        if (dwellStops.length >= 5) break
      }
    }
    expect(dwellStops.map((d) => d.stopIndex)).toEqual([0, 1, 2, 3, 0])
    for (const d of dwellStops) {
      expect(d.dwellSec).toBeGreaterThanOrEqual(SHUTTLE_DWELL_SEC - step * 2)
      expect(d.dwellSec).toBeLessThanOrEqual(SHUTTLE_DWELL_SEC + step * 2)
      expect(d.stopIndex).toBeGreaterThanOrEqual(0)
      // 停車位置はループ停留所弧長ちょうど。
      expect(Math.abs(loopStops[d.stopIndex] - ((d.s % BUS_ROUTE_LENGTH) + BUS_ROUTE_LENGTH) % BUS_ROUTE_LENGTH)).toBeLessThan(1e-6)
    }
    expect(SHUTTLE_DWELL_SEC).toBeCloseTo(2.5, 9)
  })

  it('decelerates smoothly to speed 0 exactly at each loop stop length', () => {
    const loopStops = expectedLoopStopLengths()
    const motion = createShuttleMotion({ dwellSec: 0.01 })
    const reached = new Set<number>()
    let prevSpeed: number | null = null
    let maxDecelStep = 0
    for (let t = 0; t < 300 && reached.size < loopStops.length; t += DT) {
      const before = motion.update(0)
      const r = motion.update(DT)
      if (prevSpeed !== null && before.state !== 'dwell' && r.state !== 'dwell') {
        maxDecelStep = Math.max(maxDecelStep, Math.abs(r.speed - prevSpeed))
      }
      prevSpeed = r.speed
      if (r.state === 'dwell') {
        const idx = loopStops.findIndex((s) => Math.abs(s - r.s) < 1e-6)
        if (idx >= 0 && !reached.has(idx)) {
          reached.add(idx)
          expect(r.speed).toBe(0)
          // 各停留所は停留所座標と一致する。
          let best = Number.POSITIVE_INFINITY
          for (const stop of SHUTTLE_STOPS) {
            best = Math.min(best, Math.hypot(r.point.x - stop.point.x, r.point.y - stop.point.y))
          }
          expect(best).toBeLessThan(1e-6)
        }
      }
    }
    expect([...reached].sort((a, b) => a - b)).toEqual(loopStops.map((_, i) => i))
    // 滑らかな減速：1ステップ(1/60s)で速度が急に落ちない。
    expect(maxDecelStep).toBeLessThan(5)
  })

  it('keeps moving bus footprint clear of every building and slows for curves', () => {
    expect(SHUTTLE_CURVE_SPEED_FACTOR).toBe(1.8)
    // 曲率半径: BUS_ROUTE を3px刻みでサンプルし、±9pxの進行角変化から算出する。
    // s=0付近32pxは看護折り返しのため除外（Infinity）。
    const total = BUS_ROUTE_LENGTH
    const radiusAt = (s: number): number => {
      const wrapped = ((s % total) + total) % total
      if (Math.min(wrapped, total - wrapped) < 32) return Number.POSITIVE_INFINITY
      const a = pointAtLength(BUS_ROUTE, wrapped - 9).point
      const b = pointAtLength(BUS_ROUTE, wrapped).point
      const c = pointAtLength(BUS_ROUTE, wrapped + 9).point
      const h1 = Math.atan2(b.y - a.y, b.x - a.x)
      const h2 = Math.atan2(c.y - b.y, c.x - b.x)
      let dh = Math.abs(h2 - h1)
      if (dh > Math.PI) dh = 2 * Math.PI - dh
      return dh < 1e-4 ? Number.POSITIVE_INFINITY : 18 / dh
    }

    const halfL = SHUTTLE_BUS_LENGTH / 2
    const halfW = SHUTTLE_BUS_WIDTH / 2
    const rectCorners = (p: Point, angle: number): Point[] => {
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      return [
        [-halfL, -halfW],
        [halfL, -halfW],
        [halfL, halfW],
        [-halfL, halfW],
      ].map(([lx, ly]) => ({ x: p.x + lx * cos - ly * sin, y: p.y + lx * sin + ly * cos }))
    }
    const rectHitsBuilding = (
      corners: Point[],
      p: Point,
      angle: number,
      rings: readonly (readonly Point[])[],
    ): boolean => {
      // 1) 矩形頂点のポリゴン内包
      for (const c of corners) if (pointInRings(c, rings as Point[][])) return true
      // 2) ポリゴン頂点の矩形内包
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      for (const ring of rings) {
        for (const v of ring) {
          const dx = v.x - p.x
          const dy = v.y - p.y
          const lx = cos * dx + sin * dy
          const ly = -sin * dx + cos * dy
          if (Math.abs(lx) <= halfL && Math.abs(ly) <= halfW) return true
        }
      }
      // 3) 辺同士の交差
      for (let i = 0; i < 4; i++) {
        const a = corners[i]
        const b = corners[(i + 1) % 4]
        for (const ring of rings) {
          for (let j = 0; j < ring.length; j++) {
            if (segmentsIntersect(a, b, ring[j], ring[(j + 1) % ring.length])) return true
          }
        }
      }
      return false
    }

    const loopStops = expectedLoopStopLengths()
    // 実停車時間(2.5s)で評価する。dwellSec を短縮すると看護折り返しの180°旋回が
    // 停車中に終わらず走行中のスナップショットへ漏れ、現行踏襲の折り返し回転として
    // 建物(B080)に接触するため（折り返し回転は停車中の現行挙動を対象外とする）。
    const motion = createShuttleMotion()
    const collisions: { s: number; bid: string }[] = []
    const overspeed: { s: number; speed: number; limit: number }[] = []
    const dwellVisits: number[] = [0]
    let prev = motion.update(0)
    for (let t = 0; t < 400; t += DT) {
      const r = motion.update(DT)
      if (r.state === 'dwell' && prev.state !== 'dwell') {
        dwellVisits.push(
          loopStops.findIndex(
            (s) => Math.abs(s - (((r.s % total) + total) % total)) < 1e-6,
          ),
        )
      }
      prev = r
      if (r.state !== 'dwell' && r.speed > 1) {
        // 1) 車体矩形が全建物フットプリントと交差しない。
        const corners = rectCorners(r.point, r.angle)
        let minX = Number.POSITIVE_INFINITY
        let maxX = Number.NEGATIVE_INFINITY
        let minY = Number.POSITIVE_INFINITY
        let maxY = Number.NEGATIVE_INFINITY
        for (const c of corners) {
          minX = Math.min(minX, c.x)
          maxX = Math.max(maxX, c.x)
          minY = Math.min(minY, c.y)
          maxY = Math.max(maxY, c.y)
        }
        for (const b of buildingFootprints) {
          if (minX > b.bbox.maxX || b.bbox.minX > maxX || minY > b.bbox.maxY || b.bbox.minY > maxY) {
            continue
          }
          if (rectHitsBuilding(corners, r.point, r.angle, b.rings)) {
            collisions.push({ s: r.s, bid: b.bid })
          }
        }
        // 2) 走行中の速度が曲率半径から求めた上限 2.2*R を超えない（余裕 +2px/s）。
        const limit = 2.2 * radiusAt(r.s)
        if (r.speed > limit + 2) {
          overspeed.push({ s: r.s, speed: r.speed, limit })
        }
      }
    }
    expect(collisions).toEqual([])
    expect(overspeed).toEqual([])
    // 3) 1周に必要な停車（5回）をすべて訪問する（最大400秒）。
    expect(dwellVisits.length).toBeGreaterThanOrEqual(5)
    expect(dwellVisits.slice(0, 5)).toEqual([0, 1, 2, 3, 0])
  })

  it('keeps the heading eastbound through the final approach to nursing and turns only during dwell', () => {
    const total = BUS_ROUTE_LENGTH
    const from = pointAtLength(BUS_ROUTE, total - 10).point
    const to = pointAtLength(BUS_ROUTE, total).point
    const incomingEastbound = Math.atan2(to.y - from.y, to.x - from.x)
    const motion = createShuttleMotion()
    let checked = 0
    let arrived = false
    for (let t = 0; t < 400 && !arrived; t += DT) {
      const r = motion.update(DT)
      if (r.state !== 'dwell' && r.s > total - 10) {
        checked++
        expect(angleDelta(r.angle, incomingEastbound)).toBeLessThan(0.15)
      }
      if (r.state === 'dwell' && r.s < 1e-6 && checked > 0) arrived = true
    }
    expect(checked).toBeGreaterThan(0)
    expect(arrived).toBe(true)
  })

  it('limits the per-step angle change (no sudden turns)', () => {
    const motion = createShuttleMotion()
    let prevAngle: number | null = null
    let maxDelta = 0
    for (let t = 0; t < 120; t += DT) {
      const r = motion.update(DT)
      if (prevAngle !== null) maxDelta = Math.max(maxDelta, angleDelta(r.angle, prevAngle))
      prevAngle = r.angle
      expect(Number.isFinite(r.angle)).toBe(true)
      expect(Number.isFinite(r.point.x)).toBe(true)
      expect(Number.isFinite(r.point.y)).toBe(true)
    }
    expect(maxDelta).toBeLessThan(0.08)
    expect(maxDelta).toBeGreaterThan(0)
  })

  it('update(0) is a no-op snapshot', () => {
    const motion = createShuttleMotion()
    const a = motion.update(0)
    const b = motion.update(0)
    expect(b.s).toBe(a.s)
    expect(b.angle).toBe(a.angle)
    expect(b.state).toBe('dwell')
  })
})

function createMockCtx() {
  const calls: string[] = []
  const fn = (name: string) =>
    vi.fn((..._args: unknown[]) => {
      calls.push(name)
      return undefined
    })
  const ctx = {
    save: fn('save'),
    restore: fn('restore'),
    translate: fn('translate'),
    rotate: fn('rotate'),
    beginPath: fn('beginPath'),
    moveTo: fn('moveTo'),
    lineTo: fn('lineTo'),
    closePath: fn('closePath'),
    fill: fn('fill'),
    stroke: fn('stroke'),
    arc: fn('arc'),
    fillText: fn('fillText'),
    strokeText: fn('strokeText'),
    fillRect: fn('fillRect'),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: '',
    globalAlpha: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, raw: ctx }
}

describe('drawShuttleBus', () => {
  it('draws without throwing against a mock ctx and calls fillText with SoKanKan', () => {
    const { ctx, calls, raw } = createMockCtx()
    expect(() => drawShuttleBus(ctx, { x: 400, y: 300 }, 0.3, 1)).not.toThrow()
    expect(calls.length).toBeGreaterThan(10)
    expect(raw.fillText).toHaveBeenCalled()
    const texts = (raw.fillText as unknown as { mock: { calls: unknown[][] } }).mock.calls.map(
      (c) => String(c[0]),
    )
    expect(texts).toContain('SoKanKan')
    // 屋根・側面・タイヤ等の複数要素を描くため arc と fill も呼ばれる。
    expect(calls).toContain('arc')
    expect(calls).toContain('fill')
  })

  it('keeps every wheel arc within the CONNECTOR_WIDTH body width (no protrusion)', () => {
    const { ctx, raw } = createMockCtx()
    drawShuttleBus(ctx, { x: 400, y: 300 }, 0, 1)
    const arcCalls = (raw.arc as unknown as { mock: { calls: unknown[][] } }).mock.calls
    expect(arcCalls.length).toBeGreaterThan(0)
    const halfW = SHUTTLE_BUS_WIDTH / 2
    for (const call of arcCalls) {
      // ローカル座標でのタイヤ円（中心y ± 半径）が車幅半分を超えない。
      const cy = Number(call[1])
      const r = Number(call[2])
      expect(Math.abs(cy) + r).toBeLessThanOrEqual(halfW + 1e-9)
    }
    // タイヤ（外円）自体は描かれていること（ハブの小円より大きい円が存在）。
    expect(arcCalls.some((c) => Number(c[2]) > SHUTTLE_BUS_WIDTH * 0.2)).toBe(true)
  })

  it('draws the front windshield only when the front face is visible', () => {
    // 南向き（前面が見える）では前面ガラス分だけ fill が1つ多い。
    // 北向きでは前面は屋根の陰に隠れるため、ガラスを描くと屋根上に浮いてしまう。
    const south = createMockCtx()
    drawShuttleBus(south.ctx, { x: 100, y: 100 }, Math.PI / 2, 1)
    const north = createMockCtx()
    drawShuttleBus(north.ctx, { x: 100, y: 100 }, -Math.PI / 2, 1)
    const fills = (calls: string[]) => calls.filter((n) => n === 'fill').length
    expect(fills(south.calls)).toBe(fills(north.calls) + 1)
  })

  it('pins the drawn body dimensions (width = connector width, length ratio 2.3)', () => {
    expect(SHUTTLE_BUS_WIDTH).toBe(CONNECTOR_WIDTH)
    expect(SHUTTLE_BUS_LENGTH / SHUTTLE_BUS_WIDTH).toBeCloseTo(2.3, 9)
    expect(SHUTTLE_BUS_TEXT_FONT_FRACTION).toBeGreaterThan(0.34)
  })

  it('sizes the side text from the helper: natural fraction, screen-minimum boost, hard cap', () => {
    const natural = SHUTTLE_BUS_HEIGHT * SHUTTLE_BUS_TEXT_FONT_FRACTION
    const capped = SHUTTLE_BUS_HEIGHT * SHUTTLE_BUS_TEXT_FONT_MAX_FRACTION
    expect(shuttleBusTextFontSizePx(SHUTTLE_BUS_HEIGHT)).toBeCloseTo(natural, 9)
    // 中間ズーム: 画面上最低11pxへ拡大される（上限内）。
    expect(shuttleBusTextFontSizePx(SHUTTLE_BUS_HEIGHT, 2)).toBeCloseTo(
      SHUTTLE_BUS_TEXT_MIN_SCREEN_PX / 2,
      9,
    )
    expect(shuttleBusTextFontSizePx(SHUTTLE_BUS_HEIGHT, 2)).toBeGreaterThan(natural)
    // 低倍率（全体表示）では要求が上限を超えても側面高さで止まる。
    expect(shuttleBusTextFontSizePx(SHUTTLE_BUS_HEIGHT, 0.5)).toBeCloseTo(capped, 9)
    // 高倍率では既定サイズで十分（画面下限に届く）ため拡大しない。
    expect(shuttleBusTextFontSizePx(SHUTTLE_BUS_HEIGHT, 4)).toBeCloseTo(natural, 9)
    // 無効な screenScale / 車高でも既定サイズにフォールバックする。
    expect(shuttleBusTextFontSizePx(SHUTTLE_BUS_HEIGHT, Number.NaN)).toBeCloseTo(natural, 9)
    expect(shuttleBusTextFontSizePx(Number.NaN)).toBeCloseTo(natural, 9)
  })

  it('draws the side text at the legible size with a halo stroke', () => {
    const { ctx, raw } = createMockCtx()
    drawShuttleBus(ctx, { x: 400, y: 300 }, 0, 1)
    const parseFontPx = (font: string) => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? NaN)
    const naturalFont = parseFontPx(String(raw.font))
    expect(naturalFont).toBeCloseTo(SHUTTLE_BUS_HEIGHT * SHUTTLE_BUS_TEXT_FONT_FRACTION, 6)
    // ハロー: strokeText でも SoKanKan が描かれる。
    const strokeTexts = (
      raw.strokeText as unknown as { mock: { calls: unknown[][] } }
    ).mock.calls.map((c) => String(c[0]))
    expect(strokeTexts).toContain('SoKanKan')

    // screenScale=2 では画面下限まで拡大する（旧固定サイズ 3.06px より大きい）。
    const zoomed = createMockCtx()
    drawShuttleBus(zoomed.ctx, { x: 400, y: 300 }, 0, 1, 2)
    const zoomedFont = parseFontPx(String(zoomed.raw.font))
    expect(zoomedFont).toBeGreaterThan(SHUTTLE_BUS_HEIGHT * 0.34)
    expect(zoomedFont).toBeCloseTo(SHUTTLE_BUS_TEXT_MIN_SCREEN_PX / 2, 6)
  })

  it('draws at other angles and zero/invalid scale without throwing', () => {
    const { ctx } = createMockCtx()
    for (const angle of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI * 0.99]) {
      expect(() => drawShuttleBus(ctx, { x: 100, y: 100 }, angle, 2)).not.toThrow()
    }
    expect(() => drawShuttleBus(ctx, { x: 100, y: 100 }, 0, 0)).not.toThrow()
  })
})

describe('drawShuttleGlbBus / shuttleGlbDrawRect (Task 2 anchor)', () => {
  function fakeRenderer(
    snapshot: ShuttleGlbStateSnapshot,
    sprite: HTMLCanvasElement | null,
  ): ShuttleGlbRenderer & {
    renderBusSpy: ReturnType<typeof vi.fn>
  } {
    const renderBusSpy = vi.fn(() => sprite)
    return {
      load: vi.fn(async () => snapshot),
      renderBus: renderBusSpy as ShuttleGlbRenderer['renderBus'],
      dispose: vi.fn(),
      getState: () => ({ ...snapshot }),
      renderBusSpy,
    }
  }

  it('anchors the sprite ground origin exactly at point for many headings (not sprite center)', () => {
    const point = { x: 400, y: 300 }
    for (const angle of [0, 0.7, Math.PI / 2, Math.PI, -1.2, 2.9]) {
      const rect = shuttleGlbDrawRect(point, angle, SHUTTLE_BUS_WIDTH, 2)
      const placement = computeShuttleGlbPlacement(angle, SHUTTLE_BUS_WIDTH, SHUTTLE_GLB_MODEL_BBOX)
      const sprite = computeShuttleGlbSprite(placement, SHUTTLE_GLB_MODEL_BBOX, 2)
      // スプライト左端は screen設計x = center-halfW。接地点(0,0)の左端からのオフセット = halfW-center.x
      expect(rect.destX + (sprite.halfWidthDesign - sprite.centerScreenDesign.x)).toBeCloseTo(point.x, 9)
      expect(rect.destY + (sprite.halfHeightDesign - sprite.centerScreenDesign.y)).toBeCloseTo(point.y, 9)
      expect(rect.destW).toBeCloseTo(sprite.designWidthPx, 9)
      expect(rect.destH).toBeCloseTo(sprite.designHeightPx, 9)
      // 屋根が上方へ伸びる分、中心は接地点より上（destY < point.y < destY+destH、中心は接地点ではない）
      expect(point.y - rect.destY).toBeGreaterThan(rect.destH / 2)
    }
  })

  it('draws the GLB sprite via drawImage only when ready; loading/error draw nothing and never call renderBus 2D fallback', () => {
    const sprite = document.createElement('canvas')
    sprite.width = 80
    sprite.height = 40
    const ready = fakeRenderer({ state: 'ready', error: null, url: 'x.glb' }, sprite)
    const { ctx, raw } = createMockCtx()
    ;(raw as unknown as { drawImage: ReturnType<typeof vi.fn> }).drawImage = vi.fn()
    const withDraw = ctx as CanvasRenderingContext2D
    expect(drawShuttleGlbBus(withDraw, ready, { x: 10, y: 20 }, 0.5, SHUTTLE_BUS_WIDTH, 1)).toBe(true)
    expect(ready.renderBusSpy).toHaveBeenCalledWith(0.5, SHUTTLE_BUS_WIDTH, 1)
    const drawImage = (raw as unknown as { drawImage: ReturnType<typeof vi.fn> }).drawImage
    expect(drawImage).toHaveBeenCalledTimes(1)
    const args = drawImage.mock.calls[0] as unknown[]
    expect(args[0]).toBe(sprite)
    expect(args[1]).toBe(0)
    expect(args[2]).toBe(0)
    expect(args[3]).toBe(sprite.width)
    expect(args[4]).toBe(sprite.height)
    const rect = shuttleGlbDrawRect({ x: 10, y: 20 }, 0.5, SHUTTLE_BUS_WIDTH, 1)
    expect(Number(args[5])).toBeCloseTo(rect.destX, 9)
    expect(Number(args[6])).toBeCloseTo(rect.destY, 9)
    expect(Number(args[7])).toBeCloseTo(rect.destW, 9)
    expect(Number(args[8])).toBeCloseTo(rect.destH, 9)

    for (const snap of [
      { state: 'loading', error: null, url: 'x.glb' },
      { state: 'error', error: 'boom', url: 'x.glb' },
      { state: 'idle', error: null, url: null },
    ] as ShuttleGlbStateSnapshot[]) {
      const r = fakeRenderer(snap, sprite)
      drawImage.mockClear()
      expect(drawShuttleGlbBus(withDraw, r, { x: 10, y: 20 }, 0.5, SHUTTLE_BUS_WIDTH, 1)).toBe(false)
      expect(r.renderBusSpy).not.toHaveBeenCalled()
      expect(drawImage).not.toHaveBeenCalled()
    }
  })
})
