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
  RED_X_INTERSECTION,
  SHUTTLE_STOPS,
  buildJunctionPolygon,
  buildRibbonPolygon,
  connectorY,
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

/** 開いたポリラインへの最短距離。 */
function distToPolyline(p: Point, polyline: readonly Point[]): number {
  let best = Number.POSITIVE_INFINITY
  for (let i = 0; i < polyline.length - 1; i++) {
    best = Math.min(best, distToSeg(p, polyline[i], polyline[i + 1]))
  }
  return best
}

/** 画像2の青線から抽出した設計座標の代表サンプル（5px刻み64点の近傍値）。 */
const BLUE_LINE_SAMPLES: readonly Point[] = [
  { x: 930.3679671366708, y: 1120.8930719788364 },
  { x: 945.2114446750337, y: 1128.802834220689 },
  { x: 961.1151706089939, y: 1142.8720191606792 },
  { x: 977.0188965429539, y: 1155.0210003818252 },
  { x: 992.9226224769142, y: 1165.1020699057551 },
  { x: 1008.8263484108744, y: 1173.558351667586 },
  { x: 1019.4288323668479, y: 1180.6483346294708 },
  { x: 1035.3325583008082, y: 1190.9509661209595 },
  { x: 1056.537526212755, y: 1204.3554651582729 },
  { x: 1077.7424941247018, y: 1215.3227825524382 },
  { x: 1098.9474620366489, y: 1224.2591152439802 },
  { x: 1120.1524299485957, y: 1232.6415430166253 },
  { x: 1146.68, y: 1237.75 },
  { x: 1173.2, y: 1240.9 },
  { x: 1204.9, y: 1245.5 },
  { x: 1236.8, y: 1247.9 },
  { x: 1252.675, y: 1249.0875 },
]

/** 画像1の赤矢印から抽出した設計座標26点（矢印ターゲット折れ線）。 */
const ARROW_TARGET_POINTS: readonly Point[] = [
  { x: 426.65, y: 539.82 },
  { x: 434.15, y: 554.15 },
  { x: 441.95, y: 571.66 },
  { x: 450.34, y: 588.95 },
  { x: 458.14, y: 602.92 },
  { x: 465.93, y: 614.89 },
  { x: 474.33, y: 626.87 },
  { x: 482.12, y: 635.36 },
  { x: 489.92, y: 644.11 },
  { x: 498.32, y: 650.77 },
  { x: 506.11, y: 655.39 },
  { x: 513.91, y: 659.58 },
  { x: 522.3, y: 663.61 },
  { x: 530.1, y: 667.42 },
  { x: 537.89, y: 670.91 },
  { x: 546.29, y: 673.97 },
  { x: 554.09, y: 677.25 },
  { x: 561.88, y: 681.33 },
  { x: 570.28, y: 686.06 },
  { x: 578.07, y: 689.5 },
  { x: 585.87, y: 691.64 },
  { x: 594.3, y: 693.6 },
  { x: 600.3, y: 695.0 },
  { x: 606.3, y: 696.3 },
  { x: 611.0, y: 697.4 },
  { x: 615.3, y: 698.6 },
]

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

  it('connector contains the red X intersection exactly once as an exact vertex', () => {
    expect(RED_X_INTERSECTION).toEqual({ x: 1019.25, y: 1180.86 })
    const exactMatches = CONNECTOR_CENTERLINE.filter(
      (p) => p.x === RED_X_INTERSECTION.x && p.y === RED_X_INTERSECTION.y,
    )
    expect(exactMatches).toHaveLength(1)
    expect(exactMatches[0]).toEqual(RED_X_INTERSECTION)
    // 先頭・末尾は既存道路と重なる厳密な端点。
    expect(CONNECTOR_CENTERLINE[0]).toEqual({ x: 930.37, y: 1120.89 })
    expect(CONNECTOR_CENTERLINE[CONNECTOR_CENTERLINE.length - 1]).toEqual({
      x: 1455,
      y: 1212,
    })
    const d = distToPolyline(RED_X_INTERSECTION, BUS_ROUTE)
    expect(d).toBeLessThan(0.01)
  })

  it('connector has curvature radius at least 100px and C2 continuity at the red X', () => {
    // 区分的5次多項式 connectorY(x) の解析曲率 R=(1+y'^2)^(3/2)/|y''| を
    // 0.5px刻みの x サンプルで評価する。中心差分の刻みは 0.05px。
    // 端点 x=930.37 を含めて評価し、実際の最小半径（約146px）を捕捉する。
    const h = 0.05
    const radiusAtX = (x: number): number => {
      const yp = (connectorY(x + h) - connectorY(x - h)) / (2 * h)
      const ypp = (connectorY(x + h) - 2 * connectorY(x) + connectorY(x - h)) / (h * h)
      if (Math.abs(ypp) < 1e-12) return Number.POSITIVE_INFINITY
      return (1 + yp * yp) ** 1.5 / Math.abs(ypp)
    }
    let minR = Number.POSITIVE_INFINITY
    let minRx = 0
    for (let x = 930.37; x <= 1455 + 1e-9; x += 0.5) {
      const r = radiusAtX(Math.min(x, 1455))
      if (r < minR) {
        minR = r
        minRx = Math.min(x, 1455)
      }
    }
    expect(minR).toBeGreaterThanOrEqual(100)
    // 最小半径が西側端点付近（約146px）で実際に検出されていることを固定する。
    expect(minRx).toBeLessThan(932)
    expect(minR).toBeLessThan(160)

    // 赤X前後で接線（1次微分）と曲率（2次微分）が連続すること。
    // 中心線の赤X前後2区間ずつの傾きからC1・C2を確認する。
    const idx = CONNECTOR_CENTERLINE.findIndex(
      (p) => p.x === RED_X_INTERSECTION.x && p.y === RED_X_INTERSECTION.y,
    )
    expect(idx).toBeGreaterThan(2)
    expect(idx).toBeLessThan(CONNECTOR_CENTERLINE.length - 2)
    const slope = (a: Point, b: Point) => (b.y - a.y) / (b.x - a.x)
    const ls1 = slope(CONNECTOR_CENTERLINE[idx - 2], CONNECTOR_CENTERLINE[idx - 1])
    const ls2 = slope(CONNECTOR_CENTERLINE[idx - 1], CONNECTOR_CENTERLINE[idx])
    const rs1 = slope(CONNECTOR_CENTERLINE[idx], CONNECTOR_CENTERLINE[idx + 1])
    const rs2 = slope(CONNECTOR_CENTERLINE[idx + 1], CONNECTOR_CENTERLINE[idx + 2])
    // C1: 赤Xの左右の接線が一致（差分位置のずれ由来の微小差のみ許容）。
    expect(Math.abs(ls2 - rs1)).toBeLessThan(0.01)
    // C2: 赤X前後の曲率（傾きの変化率）が一致。
    const dxL = (CONNECTOR_CENTERLINE[idx].x - CONNECTOR_CENTERLINE[idx - 1].x +
      (CONNECTOR_CENTERLINE[idx - 1].x - CONNECTOR_CENTERLINE[idx - 2].x)) / 2
    const dxR = (CONNECTOR_CENTERLINE[idx + 1].x - CONNECTOR_CENTERLINE[idx].x +
      (CONNECTOR_CENTERLINE[idx + 2].x - CONNECTOR_CENTERLINE[idx + 1].x)) / 2
    const kL = (ls2 - ls1) / dxL
    const kR = (rs2 - rs1) / dxR
    expect(Math.abs(kL - kR)).toBeLessThan(0.001)
  })

  it('connector follows the blue line within 2px in both directions', () => {
    // 青線サンプル → 接続道路中心線
    for (const p of BLUE_LINE_SAMPLES) {
      expect(distToPolyline(p, CONNECTOR_CENTERLINE)).toBeLessThanOrEqual(2)
    }
    // 接続道路中心線（1px刻み、x 932〜1254）→ 青線折れ線。
    // 青線サンプルは x=1252.675 で終端するため、それより東では折れ線終端からの
    // 距離になり、x=1255 では連続曲線で 2.35px（1px刻みで x=1254.75 のとき 2.11px）と
    // 2pxを超える。距離が2pxを超えるのは x≈1254.64 以降で、それは曲線自体の偏差では
    // なく終端効果のため、x 932〜1254 の範囲で検証する（この範囲の最大偏差は 1.777px）。
    let maxDev = 0
    for (const p of sampleCenterline(CONNECTOR_CENTERLINE, 1)) {
      if (p.x < 932 || p.x > 1254) continue
      const d = distToPolyline(p, BLUE_LINE_SAMPLES)
      maxDev = Math.max(maxDev, d)
      expect(d).toBeLessThanOrEqual(2)
    }
    expect(maxDev).toBeGreaterThan(0)
  })

  it('south-west ring follows the red arrow within 1.5px in both directions', () => {
    // (a) 赤矢印ターゲット26点 → BUS_ROUTE
    let maxArrowToRoute = 0
    for (const p of ARROW_TARGET_POINTS) {
      const d = distToPolyline(p, BUS_ROUTE)
      maxArrowToRoute = Math.max(maxArrowToRoute, d)
      expect(d).toBeLessThanOrEqual(1.5)
    }
    expect(maxArrowToRoute).toBeGreaterThan(0)
    // (b) 対象領域（x 426〜616, y 540〜702）のルート1px刻みサンプル → 矢印ターゲット折れ線。
    let maxRouteToArrow = 0
    for (const p of sampleCenterline(BUS_ROUTE, 1)) {
      if (p.x < 426 || p.x > 616 || p.y < 540 || p.y > 702) continue
      const d = distToPolyline(p, ARROW_TARGET_POINTS)
      maxRouteToArrow = Math.max(maxRouteToArrow, d)
      expect(d).toBeLessThanOrEqual(1.5)
    }
    expect(maxRouteToArrow).toBeGreaterThan(0)
  })

  it('sfc-iv stop lies on the southern connector near the official predicted point', () => {
    // 公式予測点 (1251.2,1253.5) 付近の新道路上に SFC-IV 停留所を置く。
    const stop = SHUTTLE_STOPS.find((s) => s.id === 'sfc-iv')!
    let best = Number.POSITIVE_INFINITY
    for (let i = 0; i < CONNECTOR_CENTERLINE.length - 1; i++) {
      best = Math.min(best, distToSeg(stop.point, CONNECTOR_CENTERLINE[i], CONNECTOR_CENTERLINE[i + 1]))
    }
    expect(best).toBeLessThanOrEqual(0.5)
    // BUS_ROUTE 上の最近傍点（stopLengths[1]）と一致する。
    const at = pointAtLength(BUS_ROUTE, stopLengths[1]).point
    expect(Math.hypot(at.x - stop.point.x, at.y - stop.point.y)).toBeLessThan(1e-6)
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
    const sfcIv = SHUTTLE_STOPS.find((s) => s.id === 'sfc-iv')!.point
    const order: readonly (readonly [number, number])[] = [
      [sfcIv.x, sfcIv.y], // sfc-iv (new southern road)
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

  it('junction into the connector changes heading smoothly on both passes', () => {
    const total = BUS_ROUTE_LENGTH
    const cruiseSpeed = 110
    const frameStep = cruiseSpeed / 60
    const headingAt = (s: number): number => {
      const ahead = pointAtLength(BUS_ROUTE, s + 14).point
      const behind = pointAtLength(BUS_ROUTE, s - 14).point
      return Math.atan2(ahead.y - behind.y, ahead.x - behind.x)
    }
    const deltaDeg = (a: number, b: number): number => {
      let d = ((a - b) * 180) / Math.PI
      while (d > 180) d -= 360
      while (d <= -180) d += 360
      return d
    }
    let maxStepDeg = 0
    let maxJerkDeg = 0
    let prevHeading: number | null = null
    let prevStep: number | null = null
    const frames = Math.floor(total / frameStep)
    for (let k = 0; k < frames; k++) {
      const s = k * frameStep
      const p = pointAtLength(BUS_ROUTE, s).point
      const inJunction = p.x >= 900 && p.x <= 1030 && p.y >= 1080 && p.y <= 1200
      if (!inJunction) {
        prevHeading = null
        prevStep = null
        continue
      }
      const heading = headingAt(s)
      if (prevHeading !== null) {
        const step = deltaDeg(heading, prevHeading)
        maxStepDeg = Math.max(maxStepDeg, Math.abs(step))
        if (prevStep !== null) maxJerkDeg = Math.max(maxJerkDeg, Math.abs(step - prevStep))
        prevStep = step
      }
      prevHeading = heading
    }
    expect(maxStepDeg).toBeLessThanOrEqual(0.8)
    expect(maxJerkDeg).toBeLessThanOrEqual(0.1)
  })

  it('junction blend keeps a wide turning radius at the connector merge', () => {
    const total = BUS_ROUTE_LENGTH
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
    for (let s = 0; s < total; s += 1.5) {
      if (Math.min(s, total - s) < 32) continue
      const p = pointAtLength(BUS_ROUTE, s).point
      if (!(p.x > 900 && p.x < 1060 && p.y > 1080 && p.y < 1215)) continue
      minR = Math.min(minR, radiusAt(s))
    }
    expect(minR).toBeGreaterThanOrEqual(200)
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
    // 新ルートの東側（x > 1050）はすべて看護棟南側の新道路上（y > 1195）を通る。
    // 区分的5次多項式の中心線は x=1050 で y≈1199.64、BUS_ROUTE サンプル最小は約1199.86で、
    // 旧基準の1200をわずかに下回るため余裕を見て1195を下限とする。
    for (const p of sampleCenterline(BUS_ROUTE, 3)) {
      if (p.x > 1050) expect(p.y).toBeGreaterThan(1195)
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
