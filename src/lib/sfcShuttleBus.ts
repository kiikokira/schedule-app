// 鴨池急行 SoKanKan（公式シャトルバス）の走行計算と2.5D車両描画。
// ルート・停留所・道路幅は Task 1（src/lib/sfcShuttleRoute.ts）の同一データを消費する。
//
// 走行: 弧長 s ベースの単一ループ4停留所（看護→SFC-IV→本館→デルタ→看護）。
// 停留所ごとに滑らかに減速→停車（約2.5秒）→滑らかに発車する速度プロファイル
// （加速 dist / 定速 / 減速 dist）を内部サブステップで積分し、停留所ちょうどで
// 速度0・弧長ぴったりになるよう到着をスナップする。
// 曲率: ルートから事前計算した曲率速度上限テーブル（v = 1.8 * R、後方パス2周の先読み減速）で
//   カーブ手前から加速度上限内に減速し、1/60sステップでも速度が滑らかに変化する。
// 向き: 前後点からの接線（pointAtLength の前後サンプル）を求め、最大旋回速度で
//   追従するため急変しない（看護折り返しは停車中に旋回する）。
//
// 描画: 既存2.5Dマップ（public/maps/sfc-final-2.5d.json meta）と統一する。
//   - 建物の押し出しは画面垂直（dx=0, dy=+h downward）＝屋根は接地点から画面上方。
//     バスも接地点（フットプリント）をルート上の点とし、屋根を画面上方へ押し出す。
//   - 影は建物と同じ方向（+x,+y 右下、offsetPerHeight [0.34, 0.32]、色・不透明度も同じ）。
//   - 車体幅（接地点の幅）は既存道路面幅 CONNECTOR_WIDTH=18.82px に合わせる。
//     車輪も車幅内に収め（タイヤ外縁が接地点の辺を超えない）、車体が地面に埋まらない／浮かない。

import type { Point } from './sfcFinal25DProjection'
import {
  BUS_ROUTE,
  BUS_ROUTE_LENGTH,
  CONNECTOR_WIDTH,
  pointAtLength,
  stopLengths,
} from './sfcShuttleRoute'
import {
  computeShuttleGlbPlacement,
  computeShuttleGlbSprite,
  SHUTTLE_GLB_MODEL_BBOX,
  type ShuttleGlbRenderer,
} from './sfcShuttleGlb'

/** 停車時間（秒）。brief 指定の約2.5秒。 */
export const SHUTTLE_DWELL_SEC = 2.5
/** 巡航速度（設計px/秒）。 */
export const SHUTTLE_CRUISE_SPEED = 110
/** 加減速度（設計px/秒²）。滑らかな発車・減速プロファイル用。 */
export const SHUTTLE_ACCELERATION = 55
/** 最大旋回速度（rad/秒）。1ステップ(1/60s)あたりの角度変化の上限になる。 */
export const SHUTTLE_MAX_TURN_RATE = 2.2
/**
 * 曲率速度上限の余裕係数。最大旋回速度 SHUTTLE_MAX_TURN_RATE=2.2 に対する旋回追従の余裕。
 * 曲率半径 R のカーブでの速度上限は v = SHUTTLE_CURVE_SPEED_FACTOR * R。
 */
export const SHUTTLE_CURVE_SPEED_FACTOR = 1.8
/** 曲率速度上限テーブルのサンプル間隔（設計px）。 */
const CURVE_SAMPLE_STEP_PX = 3
/** 看護折り返し付近（s=0/L からこの距離以内）は曲率上限を課さない例外とする。 */
const CURVE_SEAM_EXEMPT_PX = 32
/** 接線を求める前後サンプルの弧長半幅（設計px）。 */
const TANGENT_HALF_WIDTH = 14
/** 積分サブステップ（秒）。大きな dt でも停車位置と角度上限を保つ。 */
const SUBSTEP_SEC = 1 / 120

export type ShuttleMotionState = 'dwell' | 'accelerating' | 'cruising' | 'decelerating'

export type ShuttleMotionSnapshot = {
  point: Point
  angle: number
  state: ShuttleMotionState
  s: number
  speed: number
}

export type ShuttleMotionOptions = {
  /** 巡航速度（設計px/秒）。省略時は SHUTTLE_CRUISE_SPEED。 */
  cruiseSpeed?: number
  /** 加減速度（設計px/秒²）。省略時は SHUTTLE_ACCELERATION。 */
  acceleration?: number
  /** 停車時間（秒）。省略時は SHUTTLE_DWELL_SEC。 */
  dwellSec?: number
  /** 開始弧長。省略時は看護医療学部停留所（s=0、停車状態から発車）。 */
  startS?: number
}

export type ShuttleMotion = {
  update: (dtSec: number) => ShuttleMotionSnapshot
}

function positiveFinite(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function wrapLength(s: number): number {
  if (BUS_ROUTE_LENGTH <= 0) return 0
  return ((s % BUS_ROUTE_LENGTH) + BUS_ROUTE_LENGTH) % BUS_ROUTE_LENGTH
}

/** 前方への循環距離（from から to まで進んだ弧長）。 */
function forwardDistance(from: number, to: number): number {
  if (BUS_ROUTE_LENGTH <= 0) return 0
  const d = wrapLength(to - from)
  return d
}

function shortestAngleDelta(from: number, to: number): number {
  let d = to - from
  while (d > Math.PI) d -= Math.PI * 2
  while (d <= -Math.PI) d += Math.PI * 2
  return d
}

/**
 * 前後点から求めた滑らかな接線角度。
 * 看護折り返しの継ぎ目付近では前後サンプルが同じ線分を往復して重なるため、
 * その場合は現在位置の局所接線（pointAtLength の angle）へフォールバックする。
 * これにより到着直前まで東向き（進入方向）を保ち、停車中（s=0）に西向きへ旋回する。
 */
function smoothedAngleAt(s: number): number {
  const ahead = pointAtLength(BUS_ROUTE, s + TANGENT_HALF_WIDTH).point
  const behind = pointAtLength(BUS_ROUTE, s - TANGENT_HALF_WIDTH).point
  const dx = ahead.x - behind.x
  const dy = ahead.y - behind.y
  if (Math.hypot(dx, dy) >= TANGENT_HALF_WIDTH * 0.5) return Math.atan2(dy, dx)
  return pointAtLength(BUS_ROUTE, s).angle
}

/**
 * 曲率速度上限テーブル（モジュールスコープで事前計算）。
 * ルートを3px刻みで再サンプルし、各点の曲率半径 R（±3サンプル≈±9pxの進行角変化から算出）を
 * 7点の曲率平均（R の調和平均）で平滑化、看護折り返し付近32pxを Infinity、
 * 上限を min(巡航, 1.8*R) とする。
 * 後方パス2周で、次のサンプルから加速度上限内で到達できる速度へ先読み減速する。
 * 巡航/加減速オプションには依存しない基準値（step 側で cruiseSpeed と per-step 加減速に追従）。
 */
const CURVE_SPEED_TABLE: { ds: number; limit: readonly number[] } = (() => {
  if (BUS_ROUTE_LENGTH <= 0) return { ds: 0, limit: [SHUTTLE_CRUISE_SPEED] }
  const m = Math.max(4, Math.floor(BUS_ROUTE_LENGTH / CURVE_SAMPLE_STEP_PX))
  const ds = BUS_ROUTE_LENGTH / m
  const samples: Point[] = []
  for (let k = 0; k < m; k++) samples.push(pointAtLength(BUS_ROUTE, k * ds).point)

  // 各 k で a=sample[k-3], b=sample[k], c=sample[k+3] の進行角差 dh（[0,π]）→ R=(6*ds)/dh。
  const radii: number[] = new Array(m)
  for (let k = 0; k < m; k++) {
    const a = samples[(k - 3 + m) % m]
    const b = samples[k]
    const c = samples[(k + 3) % m]
    const h1 = Math.atan2(b.y - a.y, b.x - a.x)
    const h2 = Math.atan2(c.y - b.y, c.x - b.x)
    let dh = Math.abs(h2 - h1)
    if (dh > Math.PI) dh = Math.PI * 2 - dh
    radii[k] = dh < 1e-5 ? Number.POSITIVE_INFINITY : (6 * ds) / dh
  }

  // ±3サンプル（7点）の曲率 1/R を移動平均して平滑化する（R の調和平均）。
  // R を算術平均すると曲がり始め/終わりの半径を過大評価し、1.8*R 上限がテストの
  // 2.2*R 上限をわずかに超える箇所が出るため、曲率平均で保守側に丸める。
  // 直線区間（Infinity）は平均から除外し、全て直線なら Infinity とする。
  const smooth: number[] = new Array(m)
  for (let k = 0; k < m; k++) {
    let curvatureSum = 0
    let count = 0
    for (let o = -3; o <= 3; o++) {
      const r = radii[(k + o + m) % m]
      if (Number.isFinite(r) && r > 0) {
        curvatureSum += 1 / r
        count++
      }
    }
    smooth[k] = curvatureSum > 0 && count > 0 ? count / curvatureSum : Number.POSITIVE_INFINITY
  }

  // 看護折り返し（s=0/L付近32px）は折り返し例外として R=Infinity、それ以外は v=1.8*R。
  const limit: number[] = new Array(m)
  for (let k = 0; k < m; k++) {
    const seamDist = Math.min(k, m - k) * ds
    const r = seamDist < CURVE_SEAM_EXEMPT_PX ? Number.POSITIVE_INFINITY : smooth[k]
    limit[k] = Math.min(SHUTTLE_CRUISE_SPEED, SHUTTLE_CURVE_SPEED_FACTOR * r)
  }

  // 後方パス2周で先読み減速: 次のサンプルから加速度上限内で到達できる速度に制限する。
  for (let pass = 0; pass < 2; pass++) {
    for (let k = m - 1; k >= 0; k--) {
      const next = limit[(k + 1) % m]
      limit[k] = Math.min(limit[k], Math.sqrt(next * next + 2 * SHUTTLE_ACCELERATION * ds))
    }
  }
  return { ds, limit }
})()

/** 弧長 s における曲率速度上限（現在サンプルと次サンプルの小さい方）。 */
function curveLimitAt(s: number): number {
  const { ds, limit } = CURVE_SPEED_TABLE
  if (!(ds > 0) || limit.length === 0) return SHUTTLE_CRUISE_SPEED
  const idx = Math.floor(wrapLength(s) / ds) % limit.length
  return Math.min(limit[idx], limit[(idx + 1) % limit.length])
}

/**
 * 状態を持つシャトルバス走行モーションを作る。
 * ルートは構内外周の単一閉ループ（看護→SFC-IV→本館→デルタ→看護）のため、
 * 停車弧長は `stopLengths` の4停留所のみ（wrap・昇順・重複排除）。
 * 順序は nursing → sfc-iv → main-hall → delta → nursing（ループ末）で、
 * 各停留所で減速→停車→発車し、曲率に応じた先読み減速でカーブ手前から速度を落とす。
 */
export function createShuttleMotion(options: ShuttleMotionOptions = {}): ShuttleMotion {
  const cruiseSpeed = positiveFinite(options.cruiseSpeed, SHUTTLE_CRUISE_SPEED)
  const acceleration = positiveFinite(options.acceleration, SHUTTLE_ACCELERATION)
  const dwellSec =
    typeof options.dwellSec === 'number' && Number.isFinite(options.dwellSec) && options.dwellSec >= 0
      ? options.dwellSec
      : SHUTTLE_DWELL_SEC

  // 単一ループ4停留所（復路ミラーは廃止）。看護は stopLengths[0]=0 なので stops[0]=0。
  const stops: number[] = []
  for (const rawStop of [...stopLengths].sort((a, b) => a - b)) {
    const stop = wrapLength(rawStop)
    if (stops.length === 0 || forwardDistance(stops[stops.length - 1], stop) > 1e-6) {
      stops.push(stop)
    }
  }
  if (stops.length === 0 || BUS_ROUTE_LENGTH <= 0) {
    // ルートが無い場合は原点に静止する縮退表示（通常は起きない）。
    const frozen: ShuttleMotionSnapshot = {
      point: { x: 0, y: 0 },
      angle: 0,
      state: 'dwell',
      s: 0,
      speed: 0,
    }
    return { update: () => ({ ...frozen, point: { ...frozen.point } }) }
  }

  const startS =
    typeof options.startS === 'number' && Number.isFinite(options.startS)
      ? wrapLength(options.startS)
      : 0

  // 現在の区間（発車停留所 → 次停留所）と区間内走行距離。
  let nextStopIndex = stops.findIndex((s) => forwardDistance(startS, s) > 1e-9)
  if (nextStopIndex < 0) nextStopIndex = 0
  const prevStopIndex = (nextStopIndex - 1 + stops.length) % stops.length
  let legLength = forwardDistance(stops[prevStopIndex], stops[nextStopIndex])
  if (legLength <= 0) legLength = BUS_ROUTE_LENGTH
  let legTraveled = forwardDistance(stops[prevStopIndex], startS)
  if (legTraveled > legLength) legTraveled = 0

  let s = startS
  let speed = 0
  let angle = smoothedAngleAt(s)
  // 開始位置が停留所ちょうどなら停車状態で始める（看護医療学部 s=0 が初期値）。
  const atStop = stops.some((stop) => Math.abs(forwardDistance(startS, stop)) < 1e-9)
  let state: ShuttleMotionState = atStop ? 'dwell' : 'cruising'
  let dwellElapsed = 0

  function peakSpeedForLeg(): number {
    // 三角形プロファイル（短い区間）でも上限に達する区間でも使える峰値速度。
    const triangular = Math.sqrt(Math.max(acceleration * legLength, 0))
    return Math.min(cruiseSpeed, triangular)
  }

  function snapshot(): ShuttleMotionSnapshot {
    return {
      point: pointAtLength(BUS_ROUTE, s).point,
      angle,
      state,
      s,
      speed: state === 'dwell' ? 0 : speed,
    }
  }

  function arriveAtStop(): void {
    s = stops[nextStopIndex]
    speed = 0
    state = 'dwell'
    dwellElapsed = 0
    nextStopIndex = (nextStopIndex + 1) % stops.length
    const departIndex = (nextStopIndex - 1 + stops.length) % stops.length
    legLength = forwardDistance(stops[departIndex], stops[nextStopIndex])
    if (legLength <= 0) legLength = BUS_ROUTE_LENGTH
    legTraveled = 0
  }

  function step(h: number): void {
    // 向きは接線へ最大旋回速度で追従（停車中も折り返し旋回に使う）。
    const targetAngle = smoothedAngleAt(s)
    const delta = shortestAngleDelta(angle, targetAngle)
    const maxTurn = SHUTTLE_MAX_TURN_RATE * h
    angle += Math.max(-maxTurn, Math.min(maxTurn, delta))

    if (state === 'dwell') {
      dwellElapsed += h
      speed = 0
      if (dwellElapsed >= dwellSec) {
        state = 'accelerating'
        dwellElapsed = 0
        legTraveled = 0
      }
      return
    }

    const peak = peakSpeedForLeg()
    const rampDist = (peak * peak) / (2 * acceleration)
    const remaining = Math.max(legLength - legTraveled, 0)
    let phaseSpeed: number
    if (remaining <= rampDist + 1e-9) {
      phaseSpeed = Math.sqrt(2 * acceleration * remaining)
      state = 'decelerating'
    } else if (legTraveled < rampDist) {
      phaseSpeed = Math.sqrt(2 * acceleration * Math.max(legTraveled, 0))
      // 発車直後は速度0から滑らかに立ち上げるため最小速度を与える。
      phaseSpeed = Math.max(phaseSpeed, Math.min(peak, acceleration * h))
      state = 'accelerating'
    } else {
      phaseSpeed = peak
      state = 'cruising'
    }
    // 曲率速度上限（オプションの巡航速度に追従）と停車プロファイルの小さい方を目標速度とし、
    // 速度変化を加速度上限内に収める。
    const cap = Math.max(0, Math.min(cruiseSpeed, curveLimitAt(s)))
    const targetSpeed = Math.min(phaseSpeed, cap)
    if (targetSpeed < speed) speed = Math.max(targetSpeed, speed - acceleration * h)
    else speed = Math.min(targetSpeed, speed + acceleration * h)

    const dsStep = speed * h
    if (dsStep >= remaining || remaining - dsStep < 0.05) {
      // 停留所ちょうどで止まるよう最終ステップをスナップする。
      legTraveled = legLength
      arriveAtStop()
      return
    }
    legTraveled += dsStep
    s = wrapLength(s + dsStep)
  }

  function update(dtSec: number): ShuttleMotionSnapshot {
    if (typeof dtSec !== 'number' || !Number.isFinite(dtSec) || dtSec <= 0) {
      return snapshot()
    }
    let remainingTime = dtSec
    while (remainingTime > 1e-12) {
      const h = Math.min(SUBSTEP_SEC, remainingTime)
      step(h)
      remainingTime -= h
    }
    return snapshot()
  }

  return { update }
}

// ---------------------------------------------------------------------------
// 2.5D車両描画
// ---------------------------------------------------------------------------

/** 車体幅（設計px）。既存道路面幅に合わせ、道路からはみ出さない。 */
export const SHUTTLE_BUS_WIDTH = CONNECTOR_WIDTH
/** 車体長（設計px）。幅の約2.3倍の自然な大学シャトルバス寸法感。 */
export const SHUTTLE_BUS_LENGTH = CONNECTOR_WIDTH * 2.3
/** 画面垂直押し出しの高さ（設計px）。建物の壁のように接地点から屋根を画面上方へ。 */
export const SHUTTLE_BUS_HEIGHT = 9
/** 側面文字の既定フォントサイズ（車高に対する割合）。旧 0.34 では実ズームで小文字が潰れたため拡大。 */
export const SHUTTLE_BUS_TEXT_FONT_FRACTION = 0.5
/** 側面文字フォントの上限（車高に対する割合）。側面の高さを超えて文字がはみ出さないための上限。 */
export const SHUTTLE_BUS_TEXT_FONT_MAX_FRACTION = 0.62
/**
 * 側面文字の画面上の最小フォントサイズ（CSS px、ラベルの最小12pxと同系統の下限）。
 * 車体を拡大しない範囲で、中間ズームでも判読できるサイズを保証する（上限でクランプされる）。
 */
export const SHUTTLE_BUS_TEXT_MIN_SCREEN_PX = 11

/**
 * 側面文字「SoKanKan」のフォントサイズ（設計px）。
 * 既定は車高×0.5。screenScale（カメラの画面倍率）が与えられれば
 * 画面上で最低 11px になるよう拡大するが、側面高さの上限（車高×0.62）で止めるため、
 * 低倍率（全体表示）で文字が車体からはみ出すことはない。
 */
export function shuttleBusTextFontSizePx(busHeightPx: number, screenScale?: number): number {
  const height = Number.isFinite(busHeightPx) && busHeightPx > 0 ? busHeightPx : SHUTTLE_BUS_HEIGHT
  const natural = height * SHUTTLE_BUS_TEXT_FONT_FRACTION
  const max = height * SHUTTLE_BUS_TEXT_FONT_MAX_FRACTION
  if (typeof screenScale === 'number' && Number.isFinite(screenScale) && screenScale > 0) {
    return Math.min(max, Math.max(natural, SHUTTLE_BUS_TEXT_MIN_SCREEN_PX / screenScale))
  }
  return natural
}

const SHADOW_COLOR = '#26332b'
const SHADOW_OPACITY = 0.22
// meta.shadow: offsetPerHeight [0.34, 0.32]、方向 +x,+y（右下）。
const SHADOW_OFFSET_PER_HEIGHT_X = 0.34
const SHADOW_OFFSET_PER_HEIGHT_Y = 0.32

const ROOF_FILL = '#e8e4da'
const SIDE_FILL = '#b7c4bb'
const END_FILL = '#9fb3a6'
const WINDOW_FILL = '#33424a'
const STRIPE_FILL = '#2f6f5e'
const TIRE_FILL = '#2b2b2b'
const TIRE_HUB_FILL = '#c9c9c9'
const BODY_STROKE = '#3f4a44'
const TEXT_FILL = '#1f3d34'
const TEXT_BAND_FILL = '#eef0e6'
const TEXT_HALO_FILL = '#f4f6ee'
const FONT_STACK = '"Yu Gothic", "Yu Gothic UI", Meiryo, "MS Gothic", sans-serif'

type Pt = { x: number; y: number }

function poly(ctx: CanvasRenderingContext2D, pts: readonly Pt[], fill: string, alpha = 1): void {
  if (pts.length === 0) return
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.closePath()
  ctx.globalAlpha = alpha
  ctx.fillStyle = fill
  ctx.fill()
  ctx.globalAlpha = 1
}

function strokePoly(ctx: CanvasRenderingContext2D, pts: readonly Pt[], lineWidth: number): void {
  if (pts.length === 0) return
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.closePath()
  ctx.strokeStyle = BODY_STROKE
  ctx.lineWidth = lineWidth
  ctx.stroke()
}

function circle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  fill: string,
): void {
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
}

/** 画面空間ベクトルを、回転済み（angle）ローカル座標へ変換する。 */
function screenToLocal(dx: number, dy: number, angle: number): Pt {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  // R(angle)^-1 * (dx, dy)
  return { x: c * dx + s * dy, y: -s * dx + c * dy }
}

/**
 * SoKanKan バスを2.5Dで描く。
 * point は接地点（フットプリント中心）、angle は進行方向（rad、画面 atan2 系）、
 * scale は設計px→描画単位の倍率（通常のマップ座標描画では1）。
 * screenScale はカメラの画面倍率（省略時は側面文字の下限拡大なし）。
 * 屋根は建物と同じく画面上方へ押し出し、影は右下へ落とす。
 */
export function drawShuttleBus(
  ctx: CanvasRenderingContext2D,
  point: Point,
  angle: number,
  scale: number,
  screenScale?: number,
): void {
  if (!ctx || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return
  const safeAngle = Number.isFinite(angle) ? angle : 0
  const safeScale =
    typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : 1

  const L = SHUTTLE_BUS_LENGTH * safeScale
  const W = SHUTTLE_BUS_WIDTH * safeScale
  const H = SHUTTLE_BUS_HEIGHT * safeScale
  const halfL = L / 2
  const halfW = W / 2

  // 接地点フットプリント（ローカル: x=進行方向, y=右手側）。
  const ground: Pt[] = [
    { x: -halfL, y: -halfW },
    { x: halfL, y: -halfW },
    { x: halfL, y: halfW },
    { x: -halfL, y: halfW },
  ]
  // 屋根: 建物と同じ画面垂直押し出し。画面上方 (0,-H) をローカルへ変換してオフセットする。
  const roofOffset = screenToLocal(0, -H, safeAngle)
  const roof: Pt[] = ground.map((p) => ({ x: p.x + roofOffset.x, y: p.y + roofOffset.y }))
  const shift = (pts: readonly Pt[], dx: number, dy: number): Pt[] =>
    pts.map((p) => ({ x: p.x + dx, y: p.y + dy }))

  ctx.save()
  ctx.translate(point.x, point.y)
  ctx.rotate(safeAngle)
  if (typeof ctx.lineJoin === 'string' || ctx.lineJoin !== undefined) ctx.lineJoin = 'round'

  // 影（建物と同じ右下方向・色・不透明度で、接地点フットプリントをずらして描く）。
  const shadowLocal = screenToLocal(
    SHADOW_OFFSET_PER_HEIGHT_X * H,
    SHADOW_OFFSET_PER_HEIGHT_Y * H,
    safeAngle,
  )
  poly(ctx, shift(ground, shadowLocal.x, shadowLocal.y), SHADOW_COLOR, SHADOW_OPACITY)

  // タイヤは車幅内に収める: 外縁（|中心y| + 半径）が接地点の辺（±halfW）を超えないよう内側に寄せる。
  const tireR = W * 0.24
  const wheelX = halfL * 0.62
  const wheelInsetY = halfW - tireR
  // 遠側タイヤ（屋根・側面より先に描く）。
  for (const wx of [wheelX, -wheelX]) {
    circle(ctx, wx, -wheelInsetY, tireR, TIRE_FILL)
  }

  // 画面下側を向く長側面（この面に窓と文字を置く）。cos(angle)>=0 で +y 側が画面下。
  const nearSign = Math.cos(safeAngle) >= 0 ? 1 : -1
  const longFace = (sign: number): Pt[] => {
    const y = sign * halfW
    return [
      { x: -halfL, y },
      { x: halfL, y },
      { x: halfL + roofOffset.x, y: roofOffset.y + y },
      { x: -halfL + roofOffset.x, y: roofOffset.y + y },
    ]
  }
  const farFace = longFace(-nearSign)
  const nearFace = longFace(nearSign)
  // 前後端面（押し出しの端面）。
  const endFace = (front: boolean): Pt[] => {
    const x = front ? halfL : -halfL
    return [
      { x, y: -halfW },
      { x, y: halfW },
      { x: x + roofOffset.x, y: halfW + roofOffset.y },
      { x: x + roofOffset.x, y: -halfW + roofOffset.y },
    ]
  }

  // 遠側・端面 → 屋根 → 近側面の順で重ね、押し出しプリズムらしくする。
  poly(ctx, farFace, SIDE_FILL)
  poly(ctx, endFace(true), END_FILL)
  poly(ctx, endFace(false), END_FILL)
  poly(ctx, roof, ROOF_FILL)
  strokePoly(ctx, roof, Math.max(0.5, safeScale))

  // 近側面（側面）: 下帯ストライプと窓ガラス。
  poly(ctx, nearFace, SIDE_FILL)
  strokePoly(ctx, nearFace, Math.max(0.5, safeScale))

  const lerpPt = (a: Pt, b: Pt, t: number): Pt => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  })
  // 側面下部の帯（窓より下）。面の底辺→上辺方向への割合で内挿する。
  const facePoint = (xFrom: number, xTo: number, upT: number): Pt[] => {
    const bottomA = { x: xFrom, y: nearSign * halfW }
    const bottomB = { x: xTo, y: nearSign * halfW }
    const topA = { x: xFrom + roofOffset.x, y: nearSign * halfW + roofOffset.y }
    const topB = { x: xTo + roofOffset.x, y: nearSign * halfW + roofOffset.y }
    return [lerpPt(bottomA, topA, upT), lerpPt(bottomB, topB, upT)]
  }
  const [stripeB0, stripeB1] = facePoint(-halfL * 0.98, halfL * 0.98, 0)
  const [stripeT0, stripeT1] = facePoint(-halfL * 0.98, halfL * 0.98, 0.1)
  poly(ctx, [stripeB0, stripeB1, stripeT1, stripeT0], STRIPE_FILL)

  // 文字帯: 側面中段の明色バンド。濃緑文字との対比を上げ、窓・タイヤと重ならない判読面を確保する。
  const [bandB0, bandB1] = facePoint(-halfL * 0.98, halfL * 0.98, 0.13)
  const [bandT0, bandT1] = facePoint(-halfL * 0.98, halfL * 0.98, 0.54)
  poly(ctx, [bandB0, bandB1, bandT1, bandT0], TEXT_BAND_FILL)

  // 窓ガラス: 側面上部に4分割で入れる（面に沿った平行四辺形）。文字帯と分離して上部に寄せる。
  const windowCount = 4
  for (let i = 0; i < windowCount; i++) {
    const t0 = 0.1 + (0.84 - 0.1) * (i / windowCount)
    const t1 = 0.1 + (0.84 - 0.1) * ((i + 1) / windowCount)
    const gap = 0.012
    const x0 = -halfL + L * (t0 + gap)
    const x1 = -halfL + L * (t1 - gap)
    const [b0, b1] = facePoint(x0, x1, 0.6)
    const [t0p, t1p] = facePoint(x0, x1, 0.9)
    poly(ctx, [b0, b1, t1p, t0p], WINDOW_FILL)
  }

  // 前面ガラス: 前端面の上部（進行方向側）。
  // 前端面が見えるのは屋根オフセットが進行方向と逆成分を持つとき（roofOffset.x < 0）のみ。
  // 北向き等で前面が屋根の陰に隠れる角度では、隠れた面のガラスを描くと屋根上に浮いてしまうため描かない。
  if (roofOffset.x < 0) {
    const x = halfL
    const inset = halfW * 0.18
    const b0 = { x, y: -halfW + inset }
    const b1 = { x, y: halfW - inset }
    const t0 = { x: x + roofOffset.x, y: -halfW + inset + roofOffset.y }
    const t1 = { x: x + roofOffset.x, y: halfW - inset + roofOffset.y }
    poly(ctx, [lerpPt(b0, t0, 0.35), lerpPt(b1, t1, 0.35), lerpPt(b1, t1, 0.8), lerpPt(b0, t0, 0.8)], WINDOW_FILL)
  }

  // 近側タイヤ（側面の上に重ねる。下端＝接地点の辺に接し、車幅内。遠側と同じくはみ出さない）。
  for (const wx of [wheelX, -wheelX]) {
    circle(ctx, wx, nearSign * wheelInsetY, tireR, TIRE_FILL)
    circle(ctx, wx, nearSign * wheelInsetY, tireR * 0.38, TIRE_HUB_FILL)
  }

  // 側面文字「SoKanKan」。西向きでは反転させ、画面上で読める向きに保つ。
  // サイズは車高比を主とし、screenScale があれば画面上11px下限まで拡大する（上限クランプ付き）。
  // 実測できる環境では文字幅が車長の74%を超えないよう縮小し、側面に収める。
  let textFontPx = Math.max(1, shuttleBusTextFontSizePx(H, screenScale))
  ctx.font = `700 ${textFontPx}px ${FONT_STACK}`
  if (typeof ctx.measureText === 'function') {
    const textWidth = ctx.measureText('SoKanKan').width
    const maxTextWidth = L * 0.74
    if (textWidth > maxTextWidth && textWidth > 0) {
      textFontPx = Math.max(1, (textFontPx * maxTextWidth) / textWidth)
      ctx.font = `700 ${textFontPx}px ${FONT_STACK}`
    }
  }
  ctx.fillStyle = TEXT_FILL
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const textCenterBottom = { x: 0, y: nearSign * halfW }
  // 文字帯の中央（底辺から面の上方向へ33%）。窓（60%〜）・下帯ストライプ（〜10%）と分離する。
  const textCenter = {
    x: textCenterBottom.x + roofOffset.x * 0.33,
    y: textCenterBottom.y + roofOffset.y * 0.33,
  }
  ctx.save()
  ctx.translate(textCenter.x, textCenter.y)
  if (Math.cos(safeAngle) < 0) ctx.rotate(Math.PI)
  // 明色ハローでタイヤ・帯端部と重なる文字端も判読できるようにする（ラベル描画と同じ手法）。
  ctx.strokeStyle = TEXT_HALO_FILL
  ctx.lineWidth = Math.max(0.5, textFontPx * 0.16)
  ctx.strokeText('SoKanKan', 0, 0)
  ctx.fillText('SoKanKan', 0, 0)
  ctx.restore()

  ctx.restore()
}

// ---------------------------------------------------------------------------
// GLB描画の入口（Task 2）。旧 drawShuttleBus は上記の通り残すが、ビューは
// こちらだけを使う。ready のときだけオフスクリーンGLBを描き、loading/error では
// 何も描かない（黙って2Dへ代替しない）。
// ---------------------------------------------------------------------------

export type ShuttleGlbDrawRect = {
  destX: number
  destY: number
  destW: number
  destH: number
}

/**
 * renderBus が返すスプライト（設計px系。サイズ=computeShuttleGlbSprite の
 * designWidthPx/designHeightPx × screenScale）の配置矩形を返す。
 *
 * アンカー導出: スプライト投影では接地点（モデル原点の地上投影）は画面設計座標の
 * 原点(0,0)で、スプライト中心は centerScreenDesign。スプライト左端の設計xは
 * center.x-halfW、右端 center.x+halfW（yも同様、y下向き）なので、接地点は
 * 左端から halfW-center.x 、上端から halfH-center.y の位置にある。
 * よって destX = point.x-(halfW-center.x)、destY = point.y-(halfH-center.y) とし、
 * destW/H = designWidthPx/designHeightPx（renderBus の screenScale は画素数にだけ効き、
 * 設計サイズは不変）とする。呼び出し側は既存カメラ変換の下でこの矩形に drawImage する。
 */
export function shuttleGlbDrawRect(
  point: Point,
  angle: number,
  groundWidthPx: number = SHUTTLE_BUS_WIDTH,
  screenScale: number = 1,
): ShuttleGlbDrawRect {
  const placement = computeShuttleGlbPlacement(angle, groundWidthPx, SHUTTLE_GLB_MODEL_BBOX)
  const sprite = computeShuttleGlbSprite(placement, SHUTTLE_GLB_MODEL_BBOX, screenScale)
  return {
    destX: point.x - (sprite.halfWidthDesign - sprite.centerScreenDesign.x),
    destY: point.y - (sprite.halfHeightDesign - sprite.centerScreenDesign.y),
    destW: sprite.designWidthPx,
    destH: sprite.designHeightPx,
  }
}

/**
 * GLBスプライトを、呼び出し時点の変換（ビュー側の設計空間カメラ変換）の下で point に
 * 接地して描く。renderer が ready でない間は renderBus を呼ばず false を返し、何も描かない。
 * ready で renderBus が null を返した場合は renderer 側で error 遷移済みのため false。
 */
export function drawShuttleGlbBus(
  ctx: CanvasRenderingContext2D,
  renderer: ShuttleGlbRenderer,
  point: Point,
  angle: number,
  groundWidthPx: number = SHUTTLE_BUS_WIDTH,
  screenScale: number = 1,
): boolean {
  if (!ctx || !renderer || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false
  if (typeof ctx.drawImage !== 'function') return false
  if (renderer.getState().state !== 'ready') return false
  const sprite = renderer.renderBus(angle, groundWidthPx, screenScale)
  if (!sprite || !(sprite.width > 0) || !(sprite.height > 0)) return false
  const rect = shuttleGlbDrawRect(point, angle, groundWidthPx, screenScale)
  ctx.drawImage(sprite, 0, 0, sprite.width, sprite.height, rect.destX, rect.destY, rect.destW, rect.destH)
  return true
}
