// 鴨池急行 SoKanKan（公式シャトルバス）の接続道路・循環ルート定義。
// 座標はすべてマップ設計座標（1655x1408、`ground.roads[].d` と同じ画面座標系）。
// 元JSON（public/maps/sfc-final-2.5d.json）・既存道路形状・建物データ・GLBは変更しない。
//
// ルート方針（2026-12-26 周回ルート化）:
// - バスは構内外周を一方向に一周する単一閉ループ（看護医療学部 → 接続道路西行 →
//   構内東側を北上 → 北側を西行（デルタ館前）→ 西側を南下 → 南側を東行 →
//   接続道路東行 → 看護医療学部）を走る。
// - 接続道路（CONNECTOR_CENTERLINE、43点）は西端を道路97・279へR24アーク＋R20フィレットで
//   なめらかに合流させ、先頭は道路97内部、末尾 (1490,1042.2) は道路291内部に置く。
//   既存道路293/291相当の欠落区間を同幅リボンで埋め、既存道路形状・JSONは変更しない。
// - 走行ループ（BUS_ROUTE、704点）は、接続道路中心線の逆順・テール北進・北東R24円弧・
//   リング外周（道路95/97の外周帯の内側14pxオフセット）・南東R30円弧・テール南進・
//   西合流R24アーク逆順・接続道路本体からなる175点の制御点列（LOOP_CONTROL_POINTS）へ
//   Chaikin法（2回、端点固定）を適用して生成する。末尾は先頭 (1490,1042.2) と一致する閉ループ。
// - 解析確認済み（2026-12-26）: 中心線サンプルは既存道路または新設リボン上にあり、
//   建物フットプリント・水域と干渉しない（建物最小クリアランス13.88px）。
// - 停留所は看護 (1490,1042.2)・SFC-IV (1235.200780063,1019.294758938)・
//   本館 (818.124204,622.401035)・デルタ館 (638.939993784,271.245832038)。
//   sfc-iv / delta は BUS_ROUTE 上の最近傍点（1e-9精度）。
//
// 未確認事項（公式資料に無いため推定として明記）:
// - 構内リングは道路95/97の外周帯から内側14pxオフセットした中心線の推定。
//   公式のバス走行レーン・路肩位置・正確な道路中心線・車両寸法は未確認。
// - 本館・デルタ館停留所はリング中心線上（道路上）の最近傍点へ移設（推定）。
//   入口至近（本館 EC076 exteriorConnection (776.8,604.3)、デルタ館 EC005
//   exteriorConnection (644.6,244.1)）へは建物干渉のため寄せられない。
// - SFC-IV 建物自体は現行2.5D JSON で形状未割当（pending_no_building_geometry）。
//   停留所は看護と本キャンパスを結ぶ接続道路中心線上の位置（公式ガイドp.33のFマーカー・
//   公式シャトル案内画像②・Kanachu平面ルート図・OSMランドマーク変換から推定）。
// - 看護医療学部停留所は道路291上。停留所の正確な路肩位置は未確認。
//   看護の折り返し（停車中の180°旋回）は現行踏襲で、実際の折り返し場所（ロータリー等）は未確認。

import type { Point } from './sfcFinal25DProjection'

export type ShuttleStopId = 'nursing' | 'sfc-iv' | 'main-hall' | 'delta'

export type ShuttleStop = {
  id: ShuttleStopId
  label: string
  point: Point
}

/** 公式停車順（慶應公式シャトルバス案内）: 看護医療学部 → SFC-IV → 本館 → デルタ館。 */
export const SHUTTLE_STOPS: readonly ShuttleStop[] = [
  { id: 'nursing', label: '看護医療学部', point: { x: 1490, y: 1042.2 } },
  // sfc-iv / delta は BUS_ROUTE 上の最近傍点（1e-9精度）。停留所点がルート上に乗ることを保証する。
  { id: 'sfc-iv', label: 'SFC-IV', point: { x: 1235.200780063, y: 1019.294758938 } },
  { id: 'main-hall', label: '本館', point: { x: 818.124204, y: 622.401035 } },
  { id: 'delta', label: 'デルタ館', point: { x: 638.939993784, y: 271.245832038 } },
]

/** 接続道路の面幅（設計px）。道路291/293 の実測面幅18.82px。 */
export const CONNECTOR_WIDTH = 18.82

/**
 * 新設接続道路の中心線（43点、西→東）。
 * 先頭は道路97内部の西合流R24アーク北端、末尾 (1490,1042.2) は道路291内部。
 * 西端は道路97・279へ直接なめらかに合流するR24アーク＋R20フィレットで、
 * 道路97・279・291と接触する。既存道路293/291相当の欠落区間を同幅リボンで埋める。
 */
export const CONNECTOR_CENTERLINE: readonly Point[] = [
  { x: 838.877, y: 979.994 }, { x: 839.725, y: 981.688 }, { x: 840.703, y: 983.309 }, { x: 841.805, y: 984.848 },
  { x: 843.026, y: 986.295 }, { x: 844.357, y: 987.642 }, { x: 845.79, y: 988.879 }, { x: 847.316, y: 990 },
  { x: 848.926, y: 990.997 }, { x: 850.609, y: 991.864 }, { x: 852.356, y: 992.595 }, { x: 854.154, y: 993.187 },
  { x: 854.154, y: 993.187 }, { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 },
  { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 },
  { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 },
  { x: 894.865, y: 1004.819 }, { x: 895.684, y: 1005.034 }, { x: 896.512, y: 1005.215 }, { x: 897.346, y: 1005.36 },
  { x: 898.186, y: 1005.47 }, { x: 899.03, y: 1005.544 }, { x: 899.877, y: 1005.582 }, { x: 900.724, y: 1005.585 },
  { x: 901.57, y: 1005.551 }, { x: 902.415, y: 1005.482 }, { x: 903.255, y: 1005.377 }, { x: 940, y: 1000 },
  { x: 972.2, y: 997.65 }, { x: 1030, y: 997.65 }, { x: 1090, y: 997.65 }, { x: 1235.2, y: 1019.3 },
  { x: 1240, y: 1020 }, { x: 1386.65, y: 1042.18 }, { x: 1490, y: 1042.2 },
]

/** 接続道路と既存道路293が交わる交差点中心（設計座標）。 */
export const CONNECTOR_JUNCTION: Point = { x: 972.2, y: 997.65 }

/**
 * 交差点ポリゴンの半径（設計px）。
 * 幅全量（旧値）では交差点円がリボン縁から半径−半幅=9.41pxはみ出すことを
 * 実測した（頂点 (972.2, 978.83)）。半幅にすると円はリボン縁に接し、
 * はみ出しが消える。接続性はリボン単体でも閉じるため影響しない
 * （artifacts/sfc-shuttle-final/road-connectivity-verification.json 参照）。
 */
export const JUNCTION_RADIUS = CONNECTOR_WIDTH / 2

/**
 * 走行ループの制御点列（175点、走行順、非export）。
 * 接続道路中心線の逆順（看護→西行）→テール北進→北東接続R24円弧→
 * リング外周（道路95/97の外周帯の内側14pxオフセット。東側北上→北側西行→
 * 西側南下→南側東行）→南東接続R30円弧→テール南進→西合流R24アーク逆順→
 * 接続道路本体。末尾の次に先頭 (1490,1042.2) を複製して開いた列を閉じる。
 */
const LOOP_CONTROL_POINTS: readonly Point[] = [
  { x: 1490, y: 1042.2 }, { x: 1386.65, y: 1042.18 }, { x: 1240, y: 1020 }, { x: 1235.2, y: 1019.3 },
  { x: 1090, y: 997.65 }, { x: 1030, y: 997.65 }, { x: 972.2, y: 997.65 }, { x: 940, y: 1000 },
  { x: 903.255, y: 1005.377 }, { x: 902.415, y: 1005.482 }, { x: 901.57, y: 1005.551 }, { x: 900.724, y: 1005.585 },
  { x: 899.877, y: 1005.582 }, { x: 899.03, y: 1005.544 }, { x: 898.186, y: 1005.47 }, { x: 897.346, y: 1005.36 },
  { x: 896.512, y: 1005.215 }, { x: 895.684, y: 1005.034 }, { x: 894.865, y: 1004.819 }, { x: 878, y: 1000 },
  { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 },
  { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 },
  { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 854.154, y: 993.187 }, { x: 854.154, y: 993.187 },
  { x: 852.356, y: 992.595 }, { x: 850.609, y: 991.864 }, { x: 848.926, y: 990.997 }, { x: 847.316, y: 990 },
  { x: 845.79, y: 988.879 }, { x: 844.357, y: 987.642 }, { x: 843.026, y: 986.295 }, { x: 841.805, y: 984.848 },
  { x: 840.703, y: 983.309 }, { x: 839.725, y: 981.688 }, { x: 838.877, y: 979.994 }, { x: 829, y: 950 },
  { x: 822, y: 925 }, { x: 815, y: 900 }, { x: 807, y: 875 }, { x: 800, y: 850 },
  { x: 792, y: 825 }, { x: 781, y: 800 }, { x: 765, y: 775 }, { x: 760, y: 770 },
  { x: 757.857, y: 766.939 }, { x: 756.678, y: 765.078 }, { x: 755.674, y: 763.117 }, { x: 754.855, y: 761.072 },
  { x: 754.226, y: 758.961 }, { x: 753.794, y: 756.801 }, { x: 753.562, y: 754.61 }, { x: 753.531, y: 752.408 },
  { x: 753.702, y: 750.211 }, { x: 754.075, y: 748.04 }, { x: 754.644, y: 745.912 }, { x: 755.407, y: 743.845 },
  { x: 756.355, y: 741.857 }, { x: 788.1, y: 682.5 }, { x: 797.7, y: 665.1 }, { x: 811.9, y: 636.6 },
  { x: 824.7, y: 607.4 }, { x: 835.4, y: 577.4 }, { x: 843.2, y: 546.5 }, { x: 849.1, y: 515.2 },
  { x: 852.9, y: 483.6 }, { x: 853.6, y: 451.8 }, { x: 850.8, y: 420.1 }, { x: 841.3, y: 390.2 },
  { x: 823.5, y: 364.2 }, { x: 801.2, y: 341.4 }, { x: 776.4, y: 321.7 }, { x: 748.3, y: 307 },
  { x: 719, y: 294.7 }, { x: 689.1, y: 283.8 }, { x: 658.4, y: 275.3 }, { x: 627.2, y: 268.8 },
  { x: 595.7, y: 264 }, { x: 563.9, y: 262.1 }, { x: 532, y: 262.6 }, { x: 500.3, y: 265.8 },
  { x: 469.1, y: 272.1 }, { x: 440.8, y: 285 }, { x: 419.9, y: 307.9 }, { x: 406.8, y: 336.6 },
  { x: 401, y: 367.7 }, { x: 400.7, y: 399.5 }, { x: 403.8, y: 431.2 }, { x: 409.1, y: 462.6 },
  { x: 416.3, y: 493.7 }, { x: 425.5, y: 524.2 }, { x: 437.4, y: 553.7 }, { x: 451.3, y: 582.4 },
  { x: 463.7, y: 611.5 }, { x: 468.9, y: 642.3 }, { x: 481.6, y: 659.8 }, { x: 508.3, y: 660.4 },
  { x: 537, y: 669.6 }, { x: 566.9, y: 680.2 }, { x: 597.8, y: 688 }, { x: 628.7, y: 695.8 },
  { x: 659.7, y: 703.5 }, { x: 686.5, y: 711.2 }, { x: 726.667, y: 723.162 }, { x: 728.893, y: 723.911 },
  { x: 731.054, y: 724.832 }, { x: 733.135, y: 725.92 }, { x: 735.126, y: 727.167 }, { x: 737.012, y: 728.565 },
  { x: 738.784, y: 730.107 }, { x: 740.429, y: 731.783 }, { x: 741.938, y: 733.582 }, { x: 743.302, y: 735.494 },
  { x: 744.512, y: 737.507 }, { x: 745.561, y: 739.608 }, { x: 746.443, y: 741.785 }, { x: 753, y: 760 },
  { x: 760, y: 770 }, { x: 765, y: 775 }, { x: 781, y: 800 }, { x: 792, y: 825 },
  { x: 800, y: 850 }, { x: 807, y: 875 }, { x: 815, y: 900 }, { x: 822, y: 925 },
  { x: 829, y: 950 }, { x: 837, y: 975 }, { x: 838.877, y: 979.994 }, { x: 839.725, y: 981.688 },
  { x: 840.703, y: 983.309 }, { x: 841.805, y: 984.848 }, { x: 843.026, y: 986.295 }, { x: 844.357, y: 987.642 },
  { x: 845.79, y: 988.879 }, { x: 847.316, y: 990 }, { x: 848.926, y: 990.997 }, { x: 850.609, y: 991.864 },
  { x: 852.356, y: 992.595 }, { x: 854.154, y: 993.187 }, { x: 878, y: 1000 }, { x: 878, y: 1000 },
  { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 },
  { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 }, { x: 878, y: 1000 },
  { x: 878, y: 1000 }, { x: 894.865, y: 1004.819 }, { x: 895.684, y: 1005.034 }, { x: 896.512, y: 1005.215 },
  { x: 897.346, y: 1005.36 }, { x: 898.186, y: 1005.47 }, { x: 899.03, y: 1005.544 }, { x: 899.877, y: 1005.582 },
  { x: 900.724, y: 1005.585 }, { x: 901.57, y: 1005.551 }, { x: 902.415, y: 1005.482 }, { x: 903.255, y: 1005.377 },
  { x: 940, y: 1000 }, { x: 972.2, y: 997.65 }, { x: 1030, y: 997.65 }, { x: 1090, y: 997.65 },
  { x: 1235.2, y: 1019.3 }, { x: 1240, y: 1020 }, { x: 1386.65, y: 1042.18 },
]

/** 端点を固定したChaikin法（各線分を1/4・3/4の2点へ分割）で開いた列を平滑化する。 */
function chaikinOpen(pts: readonly Point[], iterations = 2): Point[] {
  let out: Point[] = pts.map((p) => ({ ...p }))
  for (let it = 0; it < iterations; it++) {
    const next: Point[] = [out[0]]
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i]
      const b = out[i + 1]
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y })
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y })
    }
    next.push(out[out.length - 1])
    out = next
  }
  return out
}

const LOOP_CLOSED_CONTROL: readonly Point[] = [...LOOP_CONTROL_POINTS, LOOP_CONTROL_POINTS[0]]

/**
 * 外周一方向ループの中心線（Chaikin 2回で704点、閉ループ）。
 * 看護医療学部 (1490,1042.2) を始点・終点とし、末尾は先頭と一致する（ワープなしの循環）。
 */
export const BUS_ROUTE: readonly Point[] = chaikinOpen(LOOP_CLOSED_CONTROL, 2)

function segmentLength(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

/** ポリライン（閉ループ場合は末尾の先頭点込み）の弧長合計。 */
export function routeLength(route: readonly Point[]): number {
  let total = 0
  for (let i = 0; i < route.length - 1; i++) total += segmentLength(route[i], route[i + 1])
  return total
}

export const BUS_ROUTE_LENGTH = routeLength(BUS_ROUTE)

function isClosedRoute(route: readonly Point[]): boolean {
  if (route.length < 2) return false
  const first = route[0]
  const last = route[route.length - 1]
  return Math.hypot(first.x - last.x, first.y - last.y) < 1e-9
}

/**
 * 弧長 s における位置と進行方向の角度（rad、画面座標で atan2(dy, dx)）。
 * 閉ループルートでは s を全長で剰余を取る。開いたポリラインでは [0, 全長] にクランプする。
 */
export function pointAtLength(
  route: readonly Point[],
  s: number,
): { point: Point; angle: number } {
  if (route.length === 0) return { point: { x: 0, y: 0 }, angle: 0 }
  if (route.length === 1) return { point: { ...route[0] }, angle: 0 }
  const total = routeLength(route)
  if (total <= 0) return { point: { ...route[0] }, angle: 0 }
  let target = s
  if (isClosedRoute(route)) {
    target = ((s % total) + total) % total
  } else {
    target = Math.max(0, Math.min(total, s))
  }
  let acc = 0
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i]
    const b = route[i + 1]
    const len = segmentLength(a, b)
    if (len === 0) continue
    if (target <= acc + len || i === route.length - 2) {
      const t = Math.max(0, Math.min(1, (target - acc) / len))
      return {
        point: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      }
    }
    acc += len
  }
  const last = route[route.length - 1]
  const prev = route[route.length - 2]
  return { point: { ...last }, angle: Math.atan2(last.y - prev.y, last.x - prev.x) }
}

function projectPointToRouteLength(route: readonly Point[], p: Point): number {
  let bestDist = Number.POSITIVE_INFINITY
  let bestLength = 0
  let acc = 0
  for (let i = 0; i < route.length - 1; i++) {
    const a = route[i]
    const b = route[i + 1]
    const len = segmentLength(a, b)
    if (len > 0) {
      const dx = b.x - a.x
      const dy = b.y - a.y
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len)))
      const dist = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
      if (dist < bestDist) {
        bestDist = dist
        bestLength = acc + t * len
      }
    }
    acc += len
  }
  return bestLength
}

/** BUS_ROUTE 上の各停留所の弧長位置（公式順、単調増加）。 */
export const stopLengths: readonly number[] = SHUTTLE_STOPS.map((stop) =>
  projectPointToRouteLength(BUS_ROUTE, stop.point),
)

/**
 * 中心線から一定幅のリボンポリゴンを生成する。
 * 頂点ではマイター接合（鋭角時はベベルに落とすためマイター長を制限）し、
 * 両端は進行方向に垂直な直線で閉じる。返りは左側→右側逆順の単一リング。
 */
export function buildRibbonPolygon(centerline: readonly Point[], width: number): Point[] {
  if (centerline.length === 0) return []
  if (centerline.length === 1) {
    const c = centerline[0]
    const h = width / 2
    return [
      { x: c.x - h, y: c.y },
      { x: c.x + h, y: c.y },
      { x: c.x + h, y: c.y },
      { x: c.x - h, y: c.y },
    ]
  }
  const half = width / 2
  const left: Point[] = []
  const right: Point[] = []
  const n = centerline.length
  for (let i = 0; i < n; i++) {
    const prev = centerline[Math.max(0, i - 1)]
    const next = centerline[Math.min(n - 1, i + 1)]
    let dx = next.x - prev.x
    let dy = next.y - prev.y
    const len = Math.hypot(dx, dy)
    if (len === 0) {
      dx = 1
      dy = 0
    } else {
      dx /= len
      dy /= len
    }
    // マイター方向（隣接する法線和）とマイター長
    const p = centerline[i]
    let mx = -dy
    let my = dx
    if (i > 0 && i < n - 1) {
      const d1x = p.x - prev.x
      const d1y = p.y - prev.y
      const l1 = Math.hypot(d1x, d1y) || 1
      const d2x = next.x - p.x
      const d2y = next.y - p.y
      const l2 = Math.hypot(d2x, d2y) || 1
      const n1x = -d1y / l1
      const n1y = d1x / l1
      const n2x = -d2y / l2
      const n2y = d2x / l2
      mx = n1x + n2x
      my = n1y + n2y
      const mLen = Math.hypot(mx, my)
      if (mLen > 1e-9) {
        mx /= mLen
        my /= mLen
        // マイター長 = half / cos(半角)。上限4倍でベベル相当に抑える。
        const cosHalf = Math.max(0.25, (mx * n1x + my * n1y))
        const miterLen = half / cosHalf
        left.push({ x: p.x + mx * miterLen, y: p.y + my * miterLen })
        right.push({ x: p.x - mx * miterLen, y: p.y - my * miterLen })
        continue
      }
    }
    left.push({ x: p.x + mx * half, y: p.y + my * half })
    right.push({ x: p.x - mx * half, y: p.y - my * half })
  }
  return [...left, ...right.reverse()]
}

/** 交差点中心を中心とする正多角形（円近似）のポリゴンを生成する。 */
export function buildJunctionPolygon(center: Point, radius: number): Point[] {
  const segments = 32
  const pts: Point[] = []
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2
    pts.push({ x: center.x + Math.cos(a) * radius, y: center.y + Math.sin(a) * radius })
  }
  return pts
}
