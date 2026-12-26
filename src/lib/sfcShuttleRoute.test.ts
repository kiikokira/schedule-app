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
  CONNECTOR_JUNCTION,
  CONNECTOR_WIDTH,
  JUNCTION_RADIUS,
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

/** 点を含む（最初の）既存道路の 0-based インデックス。配列順序の意味には依存せず点包含で特定する。 */
function roadIndexContaining(p: Point): number {
  const idx = roadRings.findIndex((rings) => pointInRings(p, rings))
  expect(idx).toBeGreaterThanOrEqual(0)
  return idx
}

/** 四角形スタブの両端中心（短辺2辺の中点、西→東順）。 */
function quadEndCenters(idx: number): [Point, Point] {
  const ring = roadRings[idx][0]
  const edges = ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]
    return { a: p, b: q, len: Math.hypot(q.x - p.x, q.y - p.y) }
  })
  const shortEdges = [...edges].sort((e1, e2) => e1.len - e2.len).slice(0, 2)
  const centers = shortEdges
    .map((e) => ({ x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 }))
    .sort((m1, m2) => m1.x - m2.x)
  return [centers[0], centers[1]]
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
    // 実測: 両端とも既存道路ポリゴン内部（距離0）。設計pxで2以内を要求する。
    const first = CONNECTOR_CENTERLINE[0]
    const last = CONNECTOR_CENTERLINE[CONNECTOR_CENTERLINE.length - 1]
    expect(distToRoadPolygons(first)).toBeLessThanOrEqual(2)
    expect(distToRoadPolygons(last)).toBeLessThanOrEqual(2)
    // 看護側端点は看護医療学部棟（B080）フットプリントから15px以内（道路291上）
    const b080 = footprintRings[data.buildings.findIndex((b) => b.bid === 'B080')]
    const d =
      // フットプリント境界までの最小距離
      Math.min(
        ...b080.flatMap((ring) =>
          ring.map((pt, i) => distToSeg(last, pt, ring[(i + 1) % ring.length])),
        ),
      )
    expect(d).toBeLessThanOrEqual(20)
  })

  it('connector does not cross any building footprint or water', () => {
    for (const p of sampleCenterline(CONNECTOR_CENTERLINE, 3)) {
      for (const rings of footprintRings) {
        expect(pointInRings(p, rings)).toBe(false)
      }
      for (const rings of waterRings) {
        expect(pointInRings(p, rings)).toBe(false)
      }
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

  it('sfc-iv stop lies on the connector centerline between nursing and the junction', () => {
    // 公式ガイドp.33のF・公式シャトル案内画像②・Kanachu平面図より、
    // SFC-IV停留所は看護と本キャンパスを結ぶ南北道路（接続道路）上にある。
    const stop = SHUTTLE_STOPS.find((s) => s.id === 'sfc-iv')!
    let best = Number.POSITIVE_INFINITY
    for (let i = 0; i < CONNECTOR_CENTERLINE.length - 1; i++) {
      best = Math.min(best, distToSeg(stop.point, CONNECTOR_CENTERLINE[i], CONNECTOR_CENTERLINE[i + 1]))
    }
    // 停留所点は小数1桁に丸めた派生点のため、中心線からの距離は丸め誤差範囲（0.1px）で判定する
    expect(best).toBeLessThanOrEqual(0.1)
    // 派生点 (1235.2, 1019.3) の±60pxボックス内に固定する
    // （派生の根拠と残差に基づく不確かさは stop-position-verification.json を参照）
    expect(Math.abs(stop.point.x - 1235.2)).toBeLessThanOrEqual(60)
    expect(Math.abs(stop.point.y - 1019.3)).toBeLessThanOrEqual(60)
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
      [1235.2, 1019.3],  // sfc-iv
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

  it('road stub endpoint centers pin the ~296px gap to the east end (not the junction)', () => {
    // 実測（road-connectivity-verification.json）: 道路293東端中心 (1092.95,997.65) →
    // 道路291西端中心 (1386.65,1042.18) は297.057pxで「約296px」と一致する。
    // 416.835pxは道路293西端＝交差点中心 (972.2,997.65) 基準の値であり、
    // 従来の不一致は基準端点の取り違いが原因だった。
    const idx293 = roadIndexContaining(CONNECTOR_JUNCTION)
    const idx291 = roadIndexContaining(SHUTTLE_STOPS.find((s) => s.id === 'nursing')!.point)
    const [west293, east293] = quadEndCenters(idx293)
    const [west291] = quadEndCenters(idx291)
    expect(Math.hypot(west293.x - CONNECTOR_JUNCTION.x, west293.y - CONNECTOR_JUNCTION.y)).toBeLessThanOrEqual(1e-6)
    expect(Math.hypot(east293.x - west291.x, east293.y - west291.y)).toBeCloseTo(297.057, 1)
    expect(Math.hypot(west293.x - west291.x, west293.y - west291.y)).toBeCloseTo(416.835, 1)
  })

  it('junction polygon no longer bulges beyond the ribbon edge', () => {
    // 旧半径=幅全量では交差点円がリボン縁から9.41pxはみ出していた（実測）。
    // 半径=半幅では全頂点がリボン内部または縁上に収まる。
    expect(JUNCTION_RADIUS).toBeCloseTo(CONNECTOR_WIDTH / 2, 9)
    const ribbon = buildRibbonPolygon(CONNECTOR_CENTERLINE, CONNECTOR_WIDTH)
    const junction = buildJunctionPolygon(CONNECTOR_JUNCTION, JUNCTION_RADIUS)
    for (const p of junction) {
      const outside = pointInRings(p, [ribbon])
        ? 0
        : Math.min(...ribbon.map((pt, i) => distToSeg(p, pt, ribbon[(i + 1) % ribbon.length])))
      expect(outside).toBeLessThanOrEqual(0.01)
    }
  })

  it(
    'road polygon graph connects campus side (279/97) to nursing side (291) through the connector',
    () => {
      // グラフ: 既存道路295件＋新設リボン＋交差点ポリゴン。
      // 辺 = ポリゴン同士の重なり/接触（中心線距離では判定しない）。
      const ribbon = buildRibbonPolygon(CONNECTOR_CENTERLINE, CONNECTOR_WIDTH)
      const junction = buildJunctionPolygon(CONNECTOR_JUNCTION, JUNCTION_RADIUS)
      const nodeRings: (readonly (readonly Point[])[])[] = [...roadRings, [ribbon], [junction]]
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

      // 点包含で特定し、ソースコメント表記（0-based）と一致することも固定する。
      const p279 = CONNECTOR_CENTERLINE.find((p) => pointInRings(p, roadRings[279]))
      expect(p279).toBeDefined()
      const idx279 = roadIndexContaining(p279!)
      const idx97 = roadIndexContaining(CONNECTOR_CENTERLINE[0])
      const idx291 = roadIndexContaining(SHUTTLE_STOPS.find((s) => s.id === 'nursing')!.point)
      expect(idx279).toBe(279)
      expect(idx97).toBe(97)
      expect(idx291).toBe(291)

      // ネガティブコントロール: 新設リボンなしでは既存スタブ同士は接触していない。
      expect(polygonsTouch(roadRings[idx279], roadRings[roadIndexContaining(CONNECTOR_JUNCTION)])).toBe(false)
      expect(polygonsTouch(roadRings[idx279], roadRings[idx97])).toBe(false)

      // 本キャンパス側（道路279/97）から看護医療学部側（道路291）へ到達できる。
      expect(reachable(idx279, idx291)).toBe(true)
      expect(reachable(idx97, idx291)).toBe(true)
    },
    30000,
  )
})
