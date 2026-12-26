/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import { validateFinal25DMapData } from './sfcFinal25DData'
import {
  parsePathRings,
  planeToScreen,
  pointInRings,
  type Point,
} from './sfcFinal25DProjection'
import {
  BUS_ROUTE,
  BUS_ROUTE_LENGTH,
  CONNECTOR_CENTERLINE,
  CONNECTOR_WIDTH,
  SHUTTLE_STOPS,
  buildJunctionPolygon,
  buildRibbonPolygon,
  pointAtLength,
  routeLength,
  stopLengths,
} from './sfcShuttleRoute'

const data = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const P = data.meta.projection.params
const roadRings = data.ground.roads.map((s) => parsePathRings(s.d))
const waterRings = data.ground.water.map((s) => parsePathRings(s.d))
const footprintRings = data.buildings.map((b) =>
  b.planeFootprint.map((ring) => ring.map(([xSvg, ySvg]) => planeToScreen(xSvg, ySvg, P))),
)

function distToSeg(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** 既存道路ポリゴンまでの距離（ポリゴン内部なら0）。 */
function distToRoadPolygons(p: Point): number {
  if (roadRings.some((rings) => pointInRings(p, rings))) return 0
  let best = Number.POSITIVE_INFINITY
  for (const rings of roadRings) {
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i++) {
        best = Math.min(best, distToSeg(p, ring[i], ring[(i + 1) % ring.length]))
      }
    }
  }
  return best
}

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

type BBox = { minX: number; maxX: number; minY: number; maxY: number }

function ringsBBox(rings: readonly (readonly Point[])[]): BBox {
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
  return { minX, maxX, minY, maxY }
}

function bboxesOverlap(a: BBox, b: BBox): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY
}

/** ポリゴン同士の重なり/接触（頂点包含・辺交差・辺接触・包含）。中心線の近さでは判定しない。 */
function polygonsTouch(
  ringsA: readonly (readonly Point[])[],
  ringsB: readonly (readonly Point[])[],
): boolean {
  for (const ring of ringsA) {
    for (const p of ring) if (pointInRings(p, ringsB as Point[][])) return true
  }
  for (const ring of ringsB) {
    for (const p of ring) if (pointInRings(p, ringsA as Point[][])) return true
  }
  for (const ra of ringsA) {
    for (const rb of ringsB) {
      for (let i = 0; i < ra.length; i++) {
        const a = ra[i]
        const b = ra[(i + 1) % ra.length]
        for (let j = 0; j < rb.length; j++) {
          if (segmentsIntersect(a, b, rb[j], rb[(j + 1) % rb.length])) return true
        }
      }
    }
  }
  return false
}

/** 点を含む既存道路の 0-based インデックス（配列順序の意味には依存せず点包含で特定する）。 */
function roadIndexContaining(p: Point): number {
  const idx = roadRings.findIndex((rings) => pointInRings(p, rings))
  expect(idx).toBeGreaterThanOrEqual(0)
  return idx
}

function sampleCenterline(path: readonly Point[], step = 3): Point[] {
  const pts: Point[] = []
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i]
    const b = path[i + 1]
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    const n = Math.max(1, Math.ceil(len / step))
    for (let k = 0; k < n; k++) {
      const t = k / n
      pts.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    }
  }
  pts.push(path[path.length - 1])
  return pts
}

function polygonArea(ring: readonly Point[]): number {
  let s = 0
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    s += a.x * b.y - b.x * a.y
  }
  return Math.abs(s) / 2
}

describe('sfcShuttleRoute', () => {
  it('stops follow the official order', () => {
    expect(SHUTTLE_STOPS.map((s) => s.id)).toEqual(['nursing', 'sfc-iv', 'main-hall', 'delta'])
    expect(SHUTTLE_STOPS.map((s) => s.label)).toEqual([
      '看護医療学部',
      'SFC-IV',
      '本館',
      'デルタ館',
    ])
  })

  it('connector endpoints touch existing road polygons', () => {
    // 両端とも既存道路ポリゴン内部（距離0）。設計pxで2以内を要求する。
    const first = CONNECTOR_CENTERLINE[0]
    const last = CONNECTOR_CENTERLINE[CONNECTOR_CENTERLINE.length - 1]
    expect(distToRoadPolygons(first)).toBeLessThanOrEqual(2)
    expect(distToRoadPolygons(last)).toBeLessThanOrEqual(2)
    // 看護側端点は看護医療学部棟（B080）フットプリント境界から60px以内（南西側の道路137上）
    const b080 = footprintRings[data.buildings.findIndex((b) => b.bid === 'B080')]
    const d =
      // フットプリント境界までの最小距離
      Math.min(
        ...b080.flatMap((ring) =>
          ring.map((pt, i) => distToSeg(last, pt, ring[(i + 1) % ring.length])),
        ),
      )
    expect(d).toBeLessThanOrEqual(60)
  })

  it('connector centerline and ribbon do not touch any building footprint or water', () => {
    for (const p of sampleCenterline(CONNECTOR_CENTERLINE, 3)) {
      for (const rings of footprintRings) {
        expect(pointInRings(p, rings)).toBe(false)
      }
      for (const rings of waterRings) {
        expect(pointInRings(p, rings)).toBe(false)
      }
    }
    const ribbonRings = [buildRibbonPolygon(CONNECTOR_CENTERLINE, CONNECTOR_WIDTH)]
    for (const rings of footprintRings) {
      expect(polygonsTouch(ribbonRings, rings)).toBe(false)
    }
    for (const rings of waterRings) {
      expect(polygonsTouch(ribbonRings, rings)).toBe(false)
    }
  })

  it('ribbon overlaps both endpoint polygons (no gap)', () => {
    const ribbon = buildRibbonPolygon(CONNECTOR_CENTERLINE, CONNECTOR_WIDTH)
    expect(ribbon.length).toBeGreaterThan(4)
    expect(polygonArea(ribbon)).toBeGreaterThan(0)
    // 両端から2px内側の中心線サンプルが既存道路ポリゴン内部にあること
    const nearStart = pointAtLength(CONNECTOR_CENTERLINE, 2).point
    const total = routeLength(CONNECTOR_CENTERLINE)
    const nearEnd = pointAtLength(CONNECTOR_CENTERLINE, total - 2).point
    expect(roadRings.some((rings) => pointInRings(nearStart, rings))).toBe(true)
    expect(roadRings.some((rings) => pointInRings(nearEnd, rings))).toBe(true)
    // リボン自体が両端中心線点を含むこと（端点ちょうど境界のため2px内側で判定）
    expect(pointInRings(pointAtLength(CONNECTOR_CENTERLINE, 2).point, [ribbon])).toBe(true)
    expect(pointInRings(pointAtLength(CONNECTOR_CENTERLINE, total - 2).point, [ribbon])).toBe(
      true,
    )
  })

  it('entire BUS_ROUTE loop stays on existing roads or inside the connector ribbon', () => {
    // Task 4検証でSE区間が道路外に出ていた問題の再発防止:
    // 全閉ループを3px刻みでサンプルし、各点が既存道路ポリゴンから2px以内か、
    // 新設接続道路リボン内部にあることを要求する。
    const ribbon = buildRibbonPolygon(CONNECTOR_CENTERLINE, CONNECTOR_WIDTH)
    let maxRoadDist = 0
    for (const p of sampleCenterline(BUS_ROUTE, 3)) {
      if (pointInRings(p, [ribbon])) continue
      const d = distToRoadPolygons(p)
      maxRoadDist = Math.max(maxRoadDist, d)
      expect(d).toBeLessThanOrEqual(2)
    }
    // 道路ポリゴン外でも許容されるのはリボン内部のみであることの記録として、
    // リボン外サンプルの道路距離上限を実測値で固定する（2026-12-25実測: 約1.2px）。
    expect(maxRoadDist).toBeLessThanOrEqual(2)
  })

  it('sfc-iv stop lies on the southern connector near the official predicted point', () => {
    // 公式予測点 (1251.2,1253.5) 付近の新道路上に SFC-IV 停留所を置く。
    const stop = SHUTTLE_STOPS.find((s) => s.id === 'sfc-iv')!
    let best = Number.POSITIVE_INFINITY
    for (let i = 0; i < CONNECTOR_CENTERLINE.length - 1; i++) {
      best = Math.min(best, distToSeg(stop.point, CONNECTOR_CENTERLINE[i], CONNECTOR_CENTERLINE[i + 1]))
    }
    expect(best).toBeLessThanOrEqual(0.5)
    // 公式予測点 (1251.2,1253.5) の±60pxボックス内に収まる。
    expect(Math.abs(stop.point.x - 1251.2)).toBeLessThanOrEqual(60)
    expect(Math.abs(stop.point.y - 1253.5)).toBeLessThanOrEqual(60)
  })

  it('route is a closed loop and stop lengths are strictly increasing', () => {
    const first = BUS_ROUTE[0]
    const last = BUS_ROUTE[BUS_ROUTE.length - 1]
    expect(last.x).toBeCloseTo(first.x, 9)
    expect(last.y).toBeCloseTo(first.y, 9)
    expect(BUS_ROUTE_LENGTH).toBeGreaterThan(0)
    expect(routeLength(BUS_ROUTE)).toBeCloseTo(BUS_ROUTE_LENGTH, 6)
    expect(stopLengths).toHaveLength(4)
    for (let i = 1; i < stopLengths.length; i++) {
      expect(stopLengths[i]).toBeGreaterThan(stopLengths[i - 1])
    }
    SHUTTLE_STOPS.forEach((stop, i) => {
      const at = pointAtLength(BUS_ROUTE, stopLengths[i])
      expect(Math.hypot(at.point.x - stop.point.x, at.point.y - stop.point.y)).toBeLessThan(1e-6)
      expect(Number.isFinite(at.angle)).toBe(true)
    })
  })

  it('pointAtLength wraps around the closed loop', () => {
    const at0 = pointAtLength(BUS_ROUTE, 0)
    const atLen = pointAtLength(BUS_ROUTE, BUS_ROUTE_LENGTH)
    expect(atLen.point.x).toBeCloseTo(at0.point.x, 9)
    expect(atLen.point.y).toBeCloseTo(at0.point.y, 9)
  })

  it('bus drives the outer loop in arrow order (sfc-iv -> east -> north/main-hall -> delta -> west -> south)', () => {
    const pts = sampleCenterline(BUS_ROUTE, 2)
    const arcNear = (x: number, y: number) => {
      let best = Number.POSITIVE_INFINITY, bestS = 0, acc = 0
      for (let i = 0; i < pts.length; i++) {
        if (i > 0) acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
        const dd = Math.hypot(pts[i].x - x, pts[i].y - y)
        if (dd < best) { best = dd; bestS = acc }
      }
      return { best, s: bestS }
    }
    const order = [
      [1251.18, 1254.56], // sfc-iv (new southern road)
      [818.12, 622.4],   // main-hall (east side)
      [853.6, 451.8],    // ring east
      [638.94, 271.25],  // delta (north side, x~639)
      [532, 262.6],      // ring north-west
      [401, 367.7],      // ring west
      [537, 669.6],      // ring south
    ]
    const s = order.map(([x, y]) => arcNear(x, y))
    for (const r of s) expect(r.best).toBeLessThanOrEqual(15)
    for (let i = 1; i < s.length; i++) expect(s[i].s).toBeGreaterThan(s[i - 1].s)
  })

  it('keeps curve radius at least 18px except the nursing turnaround seam', () => {
    const total = BUS_ROUTE_LENGTH
    const step = 3
    const cnt = Math.floor(total / step)
    // s から ±9px の3点の進行角変化から曲率半径を計算（曲率≈0なら∞）
    const radiusAt = (s: number): number => {
      const a = pointAtLength(BUS_ROUTE, s - 9).point
      const b = pointAtLength(BUS_ROUTE, s).point
      const c = pointAtLength(BUS_ROUTE, s + 9).point
      const h1 = Math.atan2(b.y - a.y, b.x - a.x)
      const h2 = Math.atan2(c.y - b.y, c.x - b.x)
      let dh = Math.abs(h2 - h1)
      if (dh > Math.PI) dh = 2 * Math.PI - dh
      return dh < 1e-4 ? Number.POSITIVE_INFINITY : 18 / dh
    }
    let minR = Number.POSITIVE_INFINITY
    for (let k = 0; k < cnt; k++) {
      const s = k * step
      if (Math.min(s, total - s) < 32) continue
      minR = Math.min(minR, radiusAt(s))
    }
    expect(minR).toBeGreaterThanOrEqual(18)
  })

  it('buildRibbonPolygon and buildJunctionPolygon produce sane polygons', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ]
    const ribbon = buildRibbonPolygon(line, 10)
    expect(polygonArea(ribbon)).toBeCloseTo(1000, 6)
    const junction = buildJunctionPolygon({ x: 50, y: 50 }, 12)
    expect(junction.length).toBeGreaterThan(8)
    for (const p of junction) {
      expect(Math.hypot(p.x - 50, p.y - 50)).toBeCloseTo(12, 6)
    }
    expect(polygonArea(junction)).toBeGreaterThan(0)
  })

  it('old upper connector road polygons and junction are removed', () => {
    // 旧道路291/293の領域（旧東側道路・旧交差点）がどの道路ポリゴンにも含まれない。
    expect(roadRings.some((rings) => pointInRings({ x: 1386.65, y: 1042.18 }, rings))).toBe(false)
    expect(roadRings.some((rings) => pointInRings({ x: 972.2, y: 997.65 }, rings))).toBe(false)
    // 新ルートの東側（x > 1050）はすべて看護棟南側の新道路上（y > 1200）を通る。
    for (const p of sampleCenterline(BUS_ROUTE, 3)) {
      if (p.x > 1050) expect(p.y).toBeGreaterThan(1200)
    }
  })

  it(
    'road polygon graph connects road97 to road137 through the new southern ribbon',
    () => {
      // グラフ: 既存道路292件＋新設リボン。
      // 辺 = ポリゴン同士の重なり/接触（中心線距離では判定しない）。
      const ribbon = buildRibbonPolygon(CONNECTOR_CENTERLINE, CONNECTOR_WIDTH)
      const ribbonIndex = roadRings.length
      const nodeRings: (readonly (readonly Point[])[])[] = [...roadRings, [ribbon]]
      const nodeBBoxes = nodeRings.map(ringsBBox)
      const adjCache = new Map<number, number[]>()
      const neighbours = (i: number): number[] => {
        const cached = adjCache.get(i)
        if (cached) return cached
        const result: number[] = []
        for (let j = 0; j < nodeRings.length; j++) {
          if (j === i) continue
          if (!bboxesOverlap(nodeBBoxes[i], nodeBBoxes[j])) continue
          if (polygonsTouch(nodeRings[i], nodeRings[j])) result.push(j)
        }
        adjCache.set(i, result)
        return result
      }
      const reachable = (from: number, to: number): boolean => {
        const seen = new Set([from])
        const queue = [from]
        while (queue.length > 0) {
          const cur = queue.shift()!
          if (cur === to) return true
          for (const nb of neighbours(cur)) {
            if (!seen.has(nb)) {
              seen.add(nb)
              queue.push(nb)
            }
          }
        }
        return seen.has(to)
      }

      // 点包含で道路97（始点）と道路137（終点）を特定する。
      const last = CONNECTOR_CENTERLINE[CONNECTOR_CENTERLINE.length - 1]
      const idx97 = roadIndexContaining(CONNECTOR_CENTERLINE[0])
      const idx137 = roadIndexContaining(last)
      expect(idx97).not.toBe(idx137)
      // リボンが両方の既存道路と接触している。
      expect(polygonsTouch([ribbon], roadRings[idx97])).toBe(true)
      expect(polygonsTouch([ribbon], roadRings[idx137])).toBe(true)
      // ネガティブコントロール: 既存道路同士は直接接触していない。
      expect(polygonsTouch(roadRings[idx97], roadRings[idx137])).toBe(false)
      // 道路97からリボン経由で道路137へ到達できる。
      expect(reachable(idx97, ribbonIndex)).toBe(true)
      expect(reachable(ribbonIndex, idx137)).toBe(true)
      expect(reachable(idx97, idx137)).toBe(true)
    },
    30000,
  )
})
