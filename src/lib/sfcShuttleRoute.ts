// 鴨池急行 SoKanKan（公式シャトルバス）の接続道路・循環ルート定義。
// 座標はすべてマップ設計座標（1655x1408、`ground.roads[].d` と同じ画面座標系）。
// 元JSON（public/maps/sfc-final-2.5d.json）は変更しない。
//
// Phase A/B 解析（2026-12-25、JSON実測）:
// - 看護医療学部棟 B080 フットプリント（設計座標）bbox は x1420.8-1581.8, y1056.6-1194.4。
//   直近の既存道路は北側の道路291（bbox x1385.7-1514.1, y1032.8-1051.6、面幅18.82px）で、
//   フットプリントから5.0px。道路293（x971.2-1093.9, y988.2-1007.1、面幅18.82px）も同じ
//   画面水平スタブで、東端中心 (1092.95, 997.65) と道路291西端中心 (1386.65, 1042.18) の
//   欠落区間は約296px。道路293西端中心 (972.2, 997.65) から本キャンパス側道路279
//   （四角形 (904.93,1039.27) (877.83,1001.93) (893.23,985.37) (920.32,1022.72)）
//   までの最短間隔は約58px（頂点 (920.32,1022.72) まで）。
// - 接続道路幅 18.82px は道路291/293 の実測面幅（y範囲差）に合わせた。
// - 中心線サンプル（3px刻み）は全建物フットプリント（planeFootprint を
//   planeToScreen で設計座標化）・水域ポリゴンと干渉しないことをテストで固定する。
// - 接続中心線の西端 (899, 1012) は道路279内部、看護側端点 (1490, 1042.2) は
//   道路291内部かつ B080 フットプリントから約14.5px。
//
// 修正ラウンド（Task 4検証の指摘対応、JSON実測）:
// - 往路SE区間（旧頂点 (862,962) (837,902) (827,842) (802,787)）は道路97の
//   南東ストリップの東側緑地にはみ出していた（最大15.49px）。道路97ストリップ
//   （y毎の道路区間の中心）の実測中心線へ頂点を置換し、サンプル最大距離を約1.2pxへ
//   低下させた（全体テストで固定）。
// - 道路279西端 (877.83,1001.93) と道路97ストリップ東縁の間には約11pxの緑地があり、
//   道路63/64・警備所B078フットプリントを避ける南側迂回では建物に干渉するため、
//   接続中心線を西へ延長して (856, 1025)（道路97内部）まで新設リボンで埋めた。
//   延長区間は B078 フットプリント（x885.7-905.0, y1023.6-1052.7）の北側を通る。
// - デルタ館接近部（旧 (692,272)->(657,237) 直結、最大3.27px外れ）も
//   (663,262) (660,250) を経由させて道路上に収めた。
//
// 未確認事項（公式資料に無いため推定として明記）:
// - 正確な道路中心線・停留所の路肩位置・車両寸法は公式資料に記載がなく未確認。
//   中心線は既存道路ポリゴン追跡（道路279→楕円道路97/95→道路117）に基づく推定。
// - SFC-IV 建物自体は現行2.5D JSON で形状未割当（pending_no_building_geometry）だが、
//   公式ガイドp.33のFマーカー・公式シャトル案内画像②・Kanachu平面ルート図・
//   OSMランドマーク変換（artifacts/sfc-shuttle-final/stop-position-verification.json）から、
//   停留所は看護と本キャンパスを結ぶ南北道路（接続道路）上の位置と整合するため、
//   旧位置（道路97南東ストリップ上）から接続道路中心線上の派生点へ修正した（2026-12-25監査）。
//   これは公式座標による確定ではなく、道路トポロジーと変換推定との整合に基づく推定である。
//   建物の正確な位置・路肩位置は未確認のままである。
// - 本館停留所 (765, 592) は B057（α館・本館）東側入口候補 EC076 の
//   exteriorConnection (776.8, 604.3) 近傍の推定位置。デルタ館停留所 (657, 237) は
//   B008 入口 EC005 の exteriorConnection (644.6, 244.1) 近傍で道路117上。
// - 看護医療学部停留所は北側道路291上。建物入口 EC093 (1480.0, 1166.3) 自体は
//   南西側の道路137内にあり、停留所の正確な路肩位置は未確認。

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
  { id: 'sfc-iv', label: 'SFC-IV', point: { x: 1235.2, y: 1019.3 } },
  { id: 'main-hall', label: '本館', point: { x: 765, y: 592 } },
  { id: 'delta', label: 'デルタ館', point: { x: 657, y: 237 } },
]

/** 接続道路の面幅（設計px）。道路291/293 の実測面幅18.82px。 */
export const CONNECTOR_WIDTH = 18.82

/**
 * 新設接続道路の中心線（道路97南東ストリップ内部 (856, 1025) → 道路279西端 →
 * 道路279内部 (899, 1012) → 交差点 (972.2, 997.65) → 既存道路293上 →
 * 欠落区間 → 既存道路291上 → 看護側端点）。
 * 西端の延長区間は道路279と道路97ストリップの間の約11pxの緑地を埋める。
 * 既存スタブ293上を重ねる区間を含むが、同幅・同色で描画されるため隙間は生じない。
 */
export const CONNECTOR_CENTERLINE: readonly Point[] = [
  { x: 856, y: 1025 },
  { x: 878, y: 1002 },
  { x: 899, y: 1012 },
  { x: 940, y: 1002 },
  { x: 972.2, y: 997.65 },
  { x: 1030, y: 997.65 },
  { x: 1090, y: 997.65 },
  { x: 1240, y: 1020 },
  { x: 1386.65, y: 1042.18 },
  { x: 1490, y: 1042.2 },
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
 * 看護停留所からデルタ館停留所までの往路中心線。
 * 接続道路（逆向き）→ 道路279 → 楕円道路97/95 南東縁 → 本館東側 → 楕円北西 →
 * 道路117上のデルタ館停留所。各頂点は既存道路ポリゴン上またはその近傍で、
 * サンプル点が建物フットプリント・水域と干渉しないことを解析で確認済み。
 */
const OUTBOUND_ROUTE: readonly Point[] = [
  { x: 1490, y: 1042.2 },
  { x: 1386.65, y: 1042.18 },
  { x: 1240, y: 1020 },
  { x: 1235.2, y: 1019.3 },
  { x: 1090, y: 997.65 },
  { x: 1030, y: 997.65 },
  { x: 972.2, y: 997.65 },
  { x: 940, y: 1002 },
  { x: 899, y: 1012 },
  { x: 878, y: 1002 },
  { x: 856, y: 1025 },
  { x: 846, y: 1000 },
  { x: 837, y: 975 },
  { x: 829, y: 950 },
  { x: 822, y: 925 },
  { x: 815, y: 900 },
  { x: 807, y: 875 },
  { x: 800, y: 850 },
  { x: 792, y: 825 },
  { x: 781, y: 800 },
  { x: 765, y: 775 },
  { x: 749, y: 750 },
  { x: 772, y: 732 },
  { x: 782, y: 672 },
  { x: 785, y: 630 },
  { x: 765, y: 592 },
  { x: 757, y: 540 },
  { x: 757, y: 470 },
  { x: 770, y: 430 },
  { x: 770, y: 365 },
  { x: 750, y: 310 },
  { x: 692, y: 272 },
  { x: 663, y: 262 },
  { x: 660, y: 250 },
  { x: 657, y: 237 },
]

/**
 * 閉ループ中心線。往路を走行後、同じ中心線を逆走して看護停留所へ戻る
 * （ワープなしの循環）。末尾は先頭点と一致する。
 */
export const BUS_ROUTE: readonly Point[] = [
  ...OUTBOUND_ROUTE,
  ...OUTBOUND_ROUTE.slice(0, -1).reverse(),
  OUTBOUND_ROUTE[0],
]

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
