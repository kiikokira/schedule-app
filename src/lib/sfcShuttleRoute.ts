// 鴨池急行 SoKanKan（公式シャトルバス）の接続道路・循環ルート定義。
// 座標はすべてマップ設計座標（1655x1408、`ground.roads[].d` と同じ画面座標系）。
//
// ルート方針（2026-12-28 赤矢印追従・接続道路平滑化）:
// - バスは構内外周を一方向に一周する単一閉ループ（看護医療学部 → SFC-IV →
//   本館 → デルタ館 → 看護医療学部）を走る。
// - 看護医療学部棟の北側を通る旧接続道路（JSON 道路279/291/293 と旧リボン・旧交差点）は
//   廃止し、洗面所付近〜看護棟南側へ新道路を設ける。
// - 新接続道路（CONNECTOR_CENTERLINE）は、画像2の青線に沿う南部道路を
//   赤線2本の交点（赤X = RED_X_INTERSECTION、1019.25,1180.86）まわりで
//   区分的5次多項式（赤XでC2接続）として定義し、約3px刻みでサンプリングする。
//   赤Xは厳密な頂点として1回だけ含まれる。
//   始点 (930.37,1120.89) は道路97内部、終点 (1455,1212) は看護医療学部棟B080南西側の
//   道路137内部に置く。幅は既存道路と同幅の CONNECTOR_WIDTH。
// - 走行ループ（BUS_ROUTE）は、接続道路 CONNECTOR_CENTERLINE[9]（合流頂点）から分岐する
//   新道路逆順・合流ベジェ曲線と道路97アプローチを含む逆順区間（重複除外）・
//   既存の北進トランク/R24円弧/外周リング/R30円弧/南進トランク・
//   道路97アプローチ正順（外周接続点→合流開始点→合流ベジェ曲線）・
//   合流頂点より東の新道路正順からなる制御点列へ
//   Chaikin法（2回、端点固定）を適用して生成する。末尾は先頭 (1455,1212) と一致する閉ループ。
// - 南西側の外周リングは、画像1の赤矢印から抽出したARROW 26点へ差し替える
//   （旧 SSW の膨らんだ区間と、赤矢印より北にずれていた旧後続3点を廃止）。
// - 停留所は看護 (1455,1212)・SFC-IV (1251.5231762415403,1248.6006080291056)・
//   本館 (818.124204,622.401035)・デルタ館 (638.939993784,271.245832038)。
//   sfc-iv / delta は BUS_ROUTE 上の最近傍点（1e-9精度）。
//
// 未確認事項（公式資料に無いため推定として明記）:
// - 構内リングは道路95/97の外周帯から内側14pxオフセットした中心線の推定。
//   公式のバス走行レーン・路肩位置・正確な道路中心線・車両寸法は未確認。
// - 本館・デルタ館停留所はリング中心線上（道路上）の最近傍点（推定）。
// - SFC-IV 停留所は公式予測点 (1251.2,1253.5) 付近の新道路上に置く。
// - 看護医療学部停留所は新道路終点 (1455,1212)。看護の折り返し（停車中の180°旋回）は
//   現行踏襲で、実際の折り返し場所（ロータリー等）は未確認。

import type { Point } from './sfcFinal25DProjection'

export type ShuttleStopId = 'nursing' | 'sfc-iv' | 'main-hall' | 'delta'

export type ShuttleStop = {
  id: ShuttleStopId
  label: string
  point: Point
}

/** 公式停車順（慶應公式シャトルバス案内）: 看護医療学部 → SFC-IV → 本館 → デルタ館。 */
export const SHUTTLE_STOPS: readonly ShuttleStop[] = [
  { id: 'nursing', label: '看護医療学部', point: { x: 1455, y: 1212 } },
  // sfc-iv / delta は BUS_ROUTE 上の最近傍点（1e-9精度）。停留所点がルート上に乗ることを保証する。
  // sfc-iv は区分的5次多項式へ変更後の BUS_ROUTE 上の最近傍点（旧Chaikin中心線の点から更新）。
  { id: 'sfc-iv', label: 'SFC-IV', point: { x: 1251.5231762415403, y: 1248.6006080291056 } },
  { id: 'main-hall', label: '本館', point: { x: 818.124204, y: 622.401035 } },
  { id: 'delta', label: 'デルタ館', point: { x: 638.939993784, y: 271.245832038 } },
]

/** 接続道路の面幅（設計px）。既存道路と同幅の18.82px。 */
export const CONNECTOR_WIDTH = 18.82

/** 赤線2本の交点（赤X）。接続道路の厳密な共有頂点。 */
export const RED_X_INTERSECTION: Point = { x: 1019.25, y: 1180.86 }

/** 新設南部接続道路の始点・終点（既存道路97/137と重なる厳密な端点）。 */
const CONNECTOR_START: Point = { x: 930.37, y: 1120.89 }
const CONNECTOR_END: Point = { x: 1455, y: 1212 }

/** 赤X（x=1019.25）でC2接続する区分的5次多項式の係数。 */
const CONNECTOR_COEFFS = {
  s: 0.6129264069056178,
  a2: 0.0015015651442625345,
  a3: 0.00030001970656006843,
  a4: 0.000009110315043302394,
  b3: -0.00018739008477472192,
  b4: 0.0000037959973837740764,
  b5: -0.00000003949919654717423,
  b6: 0.00000000017609642173274653,
} as const

/** 区分的5次多項式による接続道路の y(x)。西側（x<=赤X）と東側（x>=赤X）で C2 接続。 */
export function connectorY(x: number): number {
  const dx = x - RED_X_INTERSECTION.x
  const { s, a2, a3, a4, b3, b4, b5, b6 } = CONNECTOR_COEFFS
  const common = s * dx + (a2 * dx ** 2) / 2
  if (dx <= 0) {
    return (
      RED_X_INTERSECTION.y +
      common +
      (a3 * dx ** 3) / 6 +
      (a4 * dx ** 4) / 24
    )
  }
  return (
    RED_X_INTERSECTION.y +
    common +
    (b3 * dx ** 3) / 6 +
    (b4 * dx ** 4) / 24 +
    (b5 * dx ** 5) / 120 +
    (b6 * dx ** 6) / 720
  )
}

/**
 * 新設南部接続道路の中心線（西→東、約3px刻み）。
 * 始点 (930.37,1120.89) は道路97内部、終点 (1455,1212) は看護医療学部棟B080南西側の道路137内部。
 * 赤X（1019.25,1180.86）を厳密な頂点として1回だけ含み、その前後を区分的5次多項式で
 * サンプリングする（赤X前後で接線・曲率が連続）。
 */
export const CONNECTOR_CENTERLINE: readonly Point[] = (() => {
  const pts: Point[] = [{ ...CONNECTOR_START }]
  const step = 3
  const xX = RED_X_INTERSECTION.x
  let x = CONNECTOR_START.x + step
  while (x < xX - 1e-9) {
    pts.push({ x, y: connectorY(x) })
    x += step
  }
  pts.push(RED_X_INTERSECTION)
  x = xX + step
  while (x < CONNECTOR_END.x - 1e-9) {
    pts.push({ x, y: connectorY(x) })
    x += step
  }
  pts.push({ ...CONNECTOR_END })
  return pts
})()

/**
 * 道路97内のアプローチ制御点（11点、外周接続点→合流開始点）。B079/B078 を避け道路97左側の帯に沿う。
 */
const ROAD97_APPROACH_CONTROL_POINTS: readonly Point[] = [
  { x: 838.877, y: 979.994 }, { x: 848, y: 1004 }, { x: 858, y: 1030 }, { x: 868, y: 1044 },
  { x: 876, y: 1052 }, { x: 881, y: 1058 }, { x: 885, y: 1064 }, { x: 889, y: 1070 },
  { x: 893, y: 1076 }, { x: 898, y: 1083 }, { x: 905, y: 1092 },
]

/** 接続道路の進行角が最大となる合流頂点のインデックス（C[9] = 957.37, 1139.5245871321565）。 */
const CONNECTOR_MERGE_INDEX = 9

/**
 * 道路97アプローチから接続道路へ滑らかに合流する3次ベジェ曲線の密サンプル制御点（28点、弧長2.5px刻み）。
 * P0=(905,1092)（直前区間 (898,1083)→P0 の向き 52.125°）、
 * C1=(921.4885330465958,1113.1995424884803)、C2=(934.5623065914767,1122.7913374024743)、
 * P3=CONNECTOR_CENTERLINE[9]=(957.37,1139.5245871321565)（C[8]→C[9] の向き 36.266°）。
 * P3 で曲率が0になるよう C1 の長さを 26.85688596523358、C2 の長さを P0-P3 間距離の0.4倍に取る。
 */
const JUNCTION_BLEND_CONTROL_POINTS: readonly Point[] = [
  { x: 906.568, y: 1093.994 },
  { x: 908.158, y: 1095.97 },
  { x: 909.771, y: 1097.927 },
  { x: 911.408, y: 1099.863 },
  { x: 913.072, y: 1101.778 },
  { x: 914.762, y: 1103.669 },
  { x: 916.48, y: 1105.535 },
  { x: 918.225, y: 1107.374 },
  { x: 919.999, y: 1109.187 },
  { x: 921.801, y: 1110.972 },
  { x: 923.63, y: 1112.729 },
  { x: 925.485, y: 1114.458 },
  { x: 927.366, y: 1116.159 },
  { x: 929.271, y: 1117.834 },
  { x: 931.198, y: 1119.483 },
  { x: 933.145, y: 1121.108 },
  { x: 935.11, y: 1122.712 },
  { x: 937.091, y: 1124.296 },
  { x: 939.085, y: 1125.862 },
  { x: 941.092, y: 1127.414 },
  { x: 943.108, y: 1128.952 },
  { x: 945.132, y: 1130.48 },
  { x: 947.163, y: 1131.999 },
  { x: 949.199, y: 1133.512 },
  { x: 951.239, y: 1135.019 },
  { x: 953.281, y: 1136.523 },
  { x: 955.325, y: 1138.024 },
  { x: 957.37, y: 1139.5245871321565 },
]

/** 道路97内のアプローチ中心線（156点、外周接続点→合流開始点→合流ベジェ曲線終点）。 */
const ROAD97_APPROACH_CENTERLINE: readonly Point[] = chaikinOpen(
  [...ROAD97_APPROACH_CONTROL_POINTS, ...JUNCTION_BLEND_CONTROL_POINTS],
  2,
)

/**
 * 南西側の赤矢印差し替え制御点（26点）。画像1の赤矢印から抽出した設計座標。
 * (425.5,524.2) の直後から挿入し、既存リングの (659.7,703.5) へ直接つなぐ。
 */
const ARROW_CONTROL_POINTS: readonly Point[] = [
  { x: 426.65, y: 539.82 }, { x: 434.15, y: 554.15 }, { x: 441.95, y: 571.66 },
  { x: 450.34, y: 588.95 }, { x: 458.14, y: 602.92 }, { x: 465.93, y: 614.89 },
  { x: 474.33, y: 626.87 }, { x: 482.12, y: 635.36 }, { x: 489.92, y: 644.11 },
  { x: 498.32, y: 650.77 }, { x: 506.11, y: 655.39 }, { x: 513.91, y: 659.58 },
  { x: 522.3, y: 663.61 }, { x: 530.1, y: 667.42 }, { x: 537.89, y: 670.91 },
  { x: 546.29, y: 673.97 }, { x: 554.09, y: 677.25 }, { x: 561.88, y: 681.33 },
  { x: 570.28, y: 686.06 }, { x: 578.07, y: 689.5 }, { x: 585.87, y: 691.64 },
  { x: 594.3, y: 693.6 }, { x: 600.3, y: 695.0 }, { x: 606.3, y: 696.3 },
  { x: 611.0, y: 697.4 }, { x: 615.3, y: 698.6 },
]

/**
 * 既存の北進トランク→北東R24円弧→外周リング→南東R30円弧→南進トランクの制御点（107点）。
 * 南西側は ARROW_CONTROL_POINTS（26点）に差し替え、旧後続3点を削除して
 * ターゲット終点 (615.3,698.6) から (659.7,703.5) へ直接つなぐ。その他の点は現行値維持。
 * 末尾の (837,975) から道路97アプローチ（外周接続点 (838.877,979.994)）へ続く。
 */
const RING_AND_TRUNK_CONTROL_POINTS: readonly Point[] = [
  { x: 829, y: 950 },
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
  { x: 416.3, y: 493.7 }, { x: 425.5, y: 524.2 },
  ...ARROW_CONTROL_POINTS,
  { x: 659.7, y: 703.5 }, { x: 686.5, y: 711.2 }, { x: 726.667, y: 723.162 }, { x: 728.893, y: 723.911 },
  { x: 731.054, y: 724.832 }, { x: 733.135, y: 725.92 }, { x: 735.126, y: 727.167 }, { x: 737.012, y: 728.565 },
  { x: 738.784, y: 730.107 }, { x: 740.429, y: 731.783 }, { x: 741.938, y: 733.582 }, { x: 743.302, y: 735.494 },
  { x: 744.512, y: 737.507 }, { x: 745.561, y: 739.608 }, { x: 746.443, y: 741.785 }, { x: 753, y: 760 },
  { x: 760, y: 770 }, { x: 765, y: 775 }, { x: 781, y: 800 }, { x: 792, y: 825 },
  { x: 800, y: 850 }, { x: 807, y: 875 }, { x: 815, y: 900 }, { x: 822, y: 925 },
  { x: 829, y: 950 }, { x: 837, y: 975 },
]

/**
 * 走行ループの制御点列（走行順、非export）。
 * 接続道路中心線の合流頂点以西の逆順（看護→合流頂点 C[9]）→
 * 道路97アプローチ逆順（合流頂点の重複を除外し外周接続点まで）→
 * 既存の北進トランク/R24円弧/外周リング/R30円弧/南進トランク→
 * 道路97アプローチ正順（外周接続点→合流開始点→合流ベジェ曲線終点 C[9]）→
 * 接続道路中心線の合流頂点より東の正順（C[10]→看護）。
 * 末尾の次に先頭 (1455,1212) を複製して開いた列を閉じる。
 */
const LOOP_CONTROL_POINTS: readonly Point[] = [
  ...[...CONNECTOR_CENTERLINE.slice(CONNECTOR_MERGE_INDEX)].reverse(),
  ...[...ROAD97_APPROACH_CENTERLINE].reverse().slice(1),
  ...RING_AND_TRUNK_CONTROL_POINTS,
  ...ROAD97_APPROACH_CENTERLINE,
  ...CONNECTOR_CENTERLINE.slice(CONNECTOR_MERGE_INDEX + 1),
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
 * 外周一方向ループの中心線（Chaikin 2回で2288点、全長約3467px、閉ループ）。
 * 看護医療学部 (1455,1212) を始点・終点とし、末尾は先頭と一致する（ワープなしの循環）。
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
