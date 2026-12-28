// 2.5DマップのCanvas2D描画（JSONデータ→Canvas、SVG再解析なし）。
// 静的レイヤー（背景・緑地・道路・水・運動施設・影・建物・必要時のみ設備）を
// 論理座標 1626x1462 に描き、オフスクリーンキャッシュへ使えるようにする。
// ラベルは常に画面空間（CSS px）で描き、拡大率に応じて overview/detail を切り替える。

import type { Final25DBuilding, Final25DLabel, Final25DMapData } from './sfcFinal25DData'
import type { Phase10LabelKind } from './sfcLabelPolicy'
import {
  labelDensityForCamera,
  labelsForCamera,
  mapToCanvas,
  parsePathRings,
  type Final25DCamera,
  type Final25DViewport,
} from './sfcFinal25DProjection'
import type { Final25DGeometry } from './sfcFinal25DPicking'
import {
  buildRibbonPolygon,
  CONNECTOR_CENTERLINE,
  CONNECTOR_WIDTH,
  SHUTTLE_STOPS,
  type ShuttleStopId,
} from './sfcShuttleRoute'

const FONT_STACK = '"Yu Gothic", "Yu Gothic UI", Meiryo, "MS Gothic", sans-serif'

// Phase 7 ラベル基本スタイル: 白文字＋黒縁取り。
// JSON の fill/halo 色は描画に使わず、Phase 10 の種別別スタイルで描く。
const LABEL_FILL_COLOR = '#ffffff'
const LABEL_STROKE_COLOR = '#000000'

type PathStyle = { fill?: string; stroke?: string; strokeWidth?: number }

function drawPath(ctx: CanvasRenderingContext2D, d: string, style: PathStyle): void {
  const hasPath2D = typeof Path2D !== 'undefined'
  if (hasPath2D) {
    const path = new Path2D(d)
    if (style.fill !== undefined) {
      ctx.fillStyle = style.fill
      ctx.fill(path)
    }
    if (style.stroke) {
      ctx.strokeStyle = style.stroke
      ctx.lineWidth = style.strokeWidth ?? 1
      ctx.lineJoin = 'round'
      ctx.stroke(path)
    }
    return
  }
  // Path2D が無い環境（一部テスト環境）向けのフォールバック。M/L/Z のみ対応。
  const rings = parsePathRings(d)
  ctx.beginPath()
  for (const ring of rings) {
    if (ring.length === 0) continue
    ctx.moveTo(ring[0].x, ring[0].y)
    for (let i = 1; i < ring.length; i += 1) ctx.lineTo(ring[i].x, ring[i].y)
    ctx.closePath()
  }
  if (style.fill !== undefined) {
    ctx.fillStyle = style.fill
    ctx.fill()
  }
  if (style.stroke) {
    ctx.strokeStyle = style.stroke
    ctx.lineWidth = style.strokeWidth ?? 1
    ctx.lineJoin = 'round'
    ctx.stroke()
  }
}

/** 建物1棟を壁→バンド→屋根の順で論理座標に描く。 */
export function drawFinal25DBuilding(ctx: CanvasRenderingContext2D, b: Final25DBuilding): void {
  for (const d of b.walls) drawPath(ctx, d, { fill: b.colors.wall })
  for (const d of b.bands) drawPath(ctx, d, { fill: b.colors.band })
  for (const d of b.roofs) {
    drawPath(ctx, d, {
      fill: b.colors.roof,
      stroke: b.colors.stroke,
      strokeWidth: b.colors.strokeWidth,
    })
  }
}

// SoKanKan南部接続道路の静的形状（モジュール読み込み時に1回だけ生成）。
const CONNECTOR_RIBBON = buildRibbonPolygon(CONNECTOR_CENTERLINE, CONNECTOR_WIDTH)
const SHUTTLE_STOP_MARKER_FILL = '#2f6f5e'
const SHUTTLE_STOP_MARKER_RING = '#ffffff'
const SHUTTLE_STOP_LABEL_FILL = '#1f3d34'

function drawShuttleConnectorLayer(
  ctx: CanvasRenderingContext2D,
  roadFill: string,
): void {
  const fillPolygon = (pts: readonly { x: number; y: number }[]): void => {
    if (pts.length === 0) return
    ctx.beginPath()
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].x, pts[i].y)
    ctx.closePath()
    ctx.fillStyle = roadFill
    ctx.fill()
  }
  // 既存道路97・137と同色・同幅で重ねるため、リボン端が既存道路と重なる部分にも隙間は生じない。
  fillPolygon(CONNECTOR_RIBBON)

  for (const stop of SHUTTLE_STOPS) {
    // マーカー中心は停車点そのもの（オフセットなし）。ラベルは画面空間の
    // drawShuttleStopLabels が最終ラベル層で描く（静的キャッシュには含めない）。
    const mx = stop.point.x
    const my = stop.point.y
    ctx.save()
    if (typeof ctx.arc === 'function') {
      ctx.beginPath()
      ctx.arc(mx, my, 7, 0, Math.PI * 2)
      ctx.fillStyle = SHUTTLE_STOP_MARKER_RING
      ctx.fill()
      ctx.beginPath()
      ctx.arc(mx, my, 4.5, 0, Math.PI * 2)
      ctx.fillStyle = SHUTTLE_STOP_MARKER_FILL
      ctx.fill()
    } else {
      ctx.fillStyle = SHUTTLE_STOP_MARKER_FILL
      ctx.fillRect(mx - 5, my - 5, 10, 10)
    }
    ctx.restore()
  }
}

// 停留所ラベル（画面空間・最終ラベル層）のスタイルと配置。
const SHUTTLE_STOP_LABEL_BASE_PX = 13
const SHUTTLE_STOP_LABEL_MIN_PX = 13
const SHUTTLE_STOP_LABEL_MAX_PX = 18
const SHUTTLE_STOP_LABEL_MIN_GAP = 6
const SHUTTLE_STOP_LABEL_OFFSETS: Readonly<Record<ShuttleStopId, { x: number; y: number }>> = {
  nursing: { x: 0, y: -16 },
  'sfc-iv': { x: 0, y: -16 },
  'main-hall': { x: 0, y: 20 },
  delta: { x: 0, y: 19 },
}

export function shuttleStopLabelFontSizePx(cam: Final25DCamera): number {
  return Math.max(
    SHUTTLE_STOP_LABEL_MIN_PX,
    Math.min(SHUTTLE_STOP_LABEL_MAX_PX, SHUTTLE_STOP_LABEL_BASE_PX * cam.scale),
  )
}

/**
 * シャトルバス停留所ラベルを画面空間の最終ラベル層に描く（建物・影・建物ラベルより前面）。
 * 基準位置は停車点の画面位置＋「設計オフセット × cam.scale」。
 * 低倍率でマーカーやバスに重ならないよう、指定方向（上/下）へ最低 fontPx + 6 px 押し出す。
 */
export function drawShuttleStopLabels(
  ctx: CanvasRenderingContext2D,
  cam: Final25DCamera,
  viewport: Final25DViewport,
): void {
  const fontPx = shuttleStopLabelFontSizePx(cam)
  const minDy = fontPx + SHUTTLE_STOP_LABEL_MIN_GAP
  ctx.save()
  ctx.font = `700 ${fontPx}px ${FONT_STACK}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = '#ffffff'
  ctx.fillStyle = SHUTTLE_STOP_LABEL_FILL
  for (const stop of SHUTTLE_STOPS) {
    const off = SHUTTLE_STOP_LABEL_OFFSETS[stop.id]
    const stopScreen = mapToCanvas(cam, viewport, stop.point)
    const base = mapToCanvas(cam, viewport, {
      x: stop.point.x + off.x,
      y: stop.point.y + off.y,
    })
    let sy = base.y
    if (off.y > 0) sy = Math.max(base.y, stopScreen.y + minDy)
    else if (off.y < 0) sy = Math.min(base.y, stopScreen.y - minDy)
    const sx = base.x
    if (typeof ctx.strokeText === 'function') ctx.strokeText(stop.label, sx, sy)
    ctx.fillText(stop.label, sx, sy)
  }
  ctx.restore()
}

export type Final25DDrawOptions = { showEquipment?: boolean }

/**
 * 静的レイヤーを論理座標（1626x1462）に描画する。
 * 順序は sfc-final-layer-spec.json / 最終SVGに準拠：
 * background → green_areas → roads → paths → water → sports_facilities → shadows
 * → buildings（建物ごとに walls → bands → roofs）→（設備ON時のみ）accessibility
 * → direction-markers → facilities。
 */
export function drawFinal25DBase(
  ctx: CanvasRenderingContext2D,
  data: Final25DMapData,
  opts: Final25DDrawOptions = {},
): void {
  ctx.save()
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'

  const bg = data.ground.background
  ctx.fillStyle = bg.fill
  ctx.fillRect(bg.rect[0], bg.rect[1], bg.rect[2], bg.rect[3])

  const drawShapes = (shapes: readonly { d: string; fill: string }[]): void => {
    for (const s of shapes) drawPath(ctx, s.d, { fill: s.fill })
  }
  drawShapes(data.ground.green_areas)
  drawShapes(data.ground.roads)
  drawShapes(data.ground.paths)
  drawShapes(data.ground.water)
  drawShapes(data.ground.sports_facilities)

  // SoKanKan南部接続道路＋停留所マーカー（既存道路の上・建物の下）。
  // 色は既存道路の fill（最初の道路に合わせる）に統一する。
  drawShuttleConnectorLayer(ctx, data.ground.roads[0]?.fill ?? '#fbfaf5')

  // 影は全建物の手前に一括描画（統一オフセット・統一色）
  ctx.globalAlpha = data.shadows.opacity
  for (const s of data.shadows.paths) drawPath(ctx, s.d, { fill: data.shadows.color })
  ctx.globalAlpha = 1

  // 建物は奥→手前（JSON配列順）。各建物内は壁→バンド→屋根の1組。
  for (const b of data.buildings) drawFinal25DBuilding(ctx, b)

  if (opts.showEquipment) {
    const eq = data.equipmentLayers
    drawShapes(eq.accessibility.paths)
    drawShapes(eq.direction_markers.paths)
    for (const item of eq.facilities.items) {
      for (const d of item.paths) drawPath(ctx, d, { fill: item.fill })
    }
  }

  ctx.restore()
}

// ---------------------------------------------------------------------------
// ラベル（画面空間・種別別スタイル・重なり回避・UI障害物回避）
// ---------------------------------------------------------------------------

export type Final25DRect = { left: number; top: number; right: number; bottom: number }

export type Final25DLabelKindStyle = {
  fill: string
  stroke: string
  fontWeight: number
  fontSizeScale: number
}

/**
 * Phase 10: ラベル種別ごとの描画スタイル。
 * 入力JSONの fill/halo 色は使わず、必ずこの定義で描く。
 */
export const LABEL_KIND_STYLES: Readonly<
  Record<Phase10LabelKind, Final25DLabelKindStyle>
> = {
  official: { fill: '#ffffff', stroke: '#000000', fontWeight: 700, fontSizeScale: 1 },
  candidate: { fill: '#fde68a', stroke: '#000000', fontWeight: 700, fontSizeScale: 0.94 },
  'candidate-group': {
    fill: '#fde68a',
    stroke: '#000000',
    fontWeight: 700,
    fontSizeScale: 0.9,
  },
  area: { fill: '#bae6fd', stroke: '#000000', fontWeight: 700, fontSizeScale: 0.88 },
  selected: { fill: '#fef08a', stroke: '#000000', fontWeight: 800, fontSizeScale: 0.96 },
  unknown: { fill: '#ffffff', stroke: '#000000', fontWeight: 700, fontSizeScale: 1 },
}

export function resolveLabelKindStyle(kind?: Phase10LabelKind): Final25DLabelKindStyle {
  if (kind && Object.prototype.hasOwnProperty.call(LABEL_KIND_STYLES, kind)) {
    return LABEL_KIND_STYLES[kind]
  }
  return LABEL_KIND_STYLES.official
}

// 最小12pxは可読性の下限として維持し、高ズーム時はラベル同士の衝突を抑えるため上限を設ける。
const MIN_LABEL_FONT_PX = 12
const MAX_LABEL_FONT_PX = 18
const DEFAULT_HALO_RATIO = 5 / 30
const DETAIL_SHIFT_LIMIT = 16

export function final25DLabelFontSizePx(cam: Final25DCamera, kind?: Phase10LabelKind): number {
  const scale = resolveLabelKindStyle(kind).fontSizeScale
  const size = 30 * cam.scale * scale
  return Math.max(MIN_LABEL_FONT_PX, Math.min(MAX_LABEL_FONT_PX, size))
}

export type Final25DPlacedLabel = {
  label: Final25DLabel
  sx: number
  sy: number
  fontSizePx: number
  width: number
  box: Final25DRect
  // anchor = 元の基準画面点（クランプ/シフト前）。displacementPx = hypot(sx-anchorX, sy-anchorY)。
  anchorX: number
  anchorY: number
  displacementPx: number
}

/** ラベル中心がアンカーから許容される最大距離（px）。これを超える配置は採用せず一時省略する。 */
export const MAX_LABEL_DISPLACEMENT_PX = 48
/** この距離を超えてずれたラベルにはアンカーへのリーダーラインを引く（fontSizePx × 係数）。 */
export const LEADER_LINE_DISPLACEMENT_RATIO = 0.9

type Box = Final25DRect

function boxesOverlap(a: Box, b: Box): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

function boxFullyInsideViewport(box: Box, viewport: Final25DViewport): boolean {
  return (
    box.left >= 0 &&
    box.right <= viewport.width &&
    box.top >= 0 &&
    box.bottom <= viewport.height
  )
}

// overview は [0,-1,1,-2,2] のみ（最大2段）。48px変位上限により、誤って別の建物に
// 紐付けられる遠いシフトは採用せず、代わりに一時省略する（detailズーム/選択で到達可能）。
const OVERVIEW_SHIFTS: readonly number[] = [0, -1, 1, -2, 2]
const DETAIL_SHIFTS: number[] = [0]
for (let i = 1; i <= DETAIL_SHIFT_LIMIT; i += 1) {
  DETAIL_SHIFTS.push(-i, i)
}

/**
 * ラベルを画面座標へ配置し、重なり・UI障害物を避けるため縦方向に少しずらす。
 * - 水平はクランプで枠全体をビューポート内へ収めようとし、収まらない幅のラベルは省略する。
 * - labelKind ごとのフォント倍率（最小12px・最大18px）で計測する。
 * - overview は [0,-1,1,-2,2]、detail は ±16 段の縦シフト候補だが、
 *   採用条件は全密度共通で「アンカーからの変位（中心間距離）<=48px」。
 * - 障害物矩形・既配置ラベルと重なる候補・枠全体がビューポート内に収まらない候補は採用しない。
 *   部分表示フォールバックは無い（欠けた文字を描かない）。条件を満たす候補が無ければ一時省略し、
 *   建物自体の選択可能性は消えない（detailズーム/パン/選択/一覧で到達可能）。
 * - 優先順位は入力順（selected -> official -> candidate -> area は生成側の並びと先頭移動で担保）。
 */
export function layoutFinal25DLabels(
  labels: readonly Final25DLabel[],
  cam: Final25DCamera,
  viewport: Final25DViewport,
  options: {
    measure?: (text: string, fontSizePx: number) => number
    density?: 'overview' | 'detail'
    obstacles?: readonly Final25DRect[]
  } = {},
): Final25DPlacedLabel[] {
  const measure = options.measure ?? ((text, fs) => [...text].length * fs)
  const shifts = options.density === 'overview' ? OVERVIEW_SHIFTS : DETAIL_SHIFTS
  const obstacles = options.obstacles ?? []
  const placedBoxes: Box[] = []
  const out: Final25DPlacedLabel[] = []
  for (const label of labels) {
    const fontSizePx = final25DLabelFontSizePx(cam, label.labelKind)
    const padX = Math.max(3, fontSizePx * 0.25)
    const padY = 3
    const base = mapToCanvas(cam, viewport, { x: label.x, y: label.y })
    const anchorX = base.x
    const anchorY = base.y
    const width = measure(label.text, fontSizePx)
    // 水平クランプ: 枠全体（width + 2*padX）がビューポートに収まらないラベルは省略する
    // （選択中ラベルも同様。ハイライトと情報パネルは残るため到達可能）。
    const totalWidth = width + padX * 2
    if (totalWidth > viewport.width) continue
    const minSx = padX + width / 2
    const maxSx = viewport.width - padX - width / 2
    const sx = Math.min(maxSx, Math.max(minSx, anchorX))
    // 縦シフト1段でラベル箱が重ならないよう、箱の高さ（1.25em + 上下pad）を基準にする。
    const shiftStep = fontSizePx * 1.25 + padY * 2 + 1
    let chosen: { sy: number; box: Box; displacementPx: number } | null = null
    for (const shift of shifts) {
      const sy = anchorY + shift * shiftStep
      const displacementPx = Math.hypot(sx - anchorX, sy - anchorY)
      if (displacementPx > MAX_LABEL_DISPLACEMENT_PX) continue
      const box: Box = {
        left: sx - width / 2 - padX,
        right: sx + width / 2 + padX,
        top: sy - fontSizePx - padY,
        bottom: sy + fontSizePx * 0.25 + padY,
      }
      // 枠全体が収まる候補のみ採用する（部分表示フォールバックなし＝欠けた文字を描かない）。
      if (!boxFullyInsideViewport(box, viewport)) continue
      if (obstacles.some((rect) => boxesOverlap(rect, box))) continue
      if (placedBoxes.some((b) => boxesOverlap(b, box))) continue
      chosen = { sy, box, displacementPx }
      break
    }
    if (!chosen) continue
    placedBoxes.push(chosen.box)
    out.push({
      label,
      sx,
      sy: chosen.sy,
      fontSizePx,
      width,
      box: chosen.box,
      anchorX,
      anchorY,
      displacementPx: chosen.displacementPx,
    })
  }
  return out
}

/**
 * 現在のズームに応じたラベル密度（overview/detail）で画面空間に描画する。
 * 選択建物のラベルが候補セットに含まれる場合は先頭へ移動して配置優先度を上げる。
 * 入力JSONの fill/halo や fontWeight ではなく、labelKind 別スタイルで描く
 * （labelKind なしの raw JSON ラベルは official 相当の白文字＋黒縁取り）。
 * 配置結果を返す。
 */
export function drawFinal25DLabels(
  ctx: CanvasRenderingContext2D,
  labels: { detail: Final25DLabel[]; overview: Final25DLabel[] },
  cam: Final25DCamera,
  viewport: Final25DViewport,
  options: {
    selectedBuildingId?: string | null
    obstacles?: readonly Final25DRect[]
  } = {},
): Final25DPlacedLabel[] {
  const baseSet = labelsForCamera(labels, cam)
  const selectedBuildingId = options.selectedBuildingId ?? null
  let set: readonly Final25DLabel[] = baseSet
  if (selectedBuildingId) {
    const selectedIndex = baseSet.findIndex((label) => label.buildingId === selectedBuildingId)
    if (selectedIndex > 0) {
      set = [
        baseSet[selectedIndex],
        ...baseSet.slice(0, selectedIndex),
        ...baseSet.slice(selectedIndex + 1),
      ]
    }
  }
  if (set.length === 0) return []
  const measure = (text: string, fontSizePx: number): number => {
    try {
      ctx.font = `700 ${fontSizePx}px ${FONT_STACK}`
      const m = ctx.measureText(text)
      if (m && typeof m.width === 'number' && Number.isFinite(m.width)) return m.width
    } catch {
      // テスト用の簡易ContextではmeasureTextが無い場合がある
    }
    return [...text].length * fontSizePx
  }
  const placed = layoutFinal25DLabels(set, cam, viewport, {
    measure,
    density: labelDensityForCamera(cam),
    obstacles: options.obstacles ?? [],
  })
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  // リーダーライン: アンカーから実質的にずれたラベルを、対象建物と線で結ぶ。
  // 文字より先に引くことで、線が文字の上に被らない。アンカーが画面外でもCanvasが自然にクリップする。
  for (const item of placed) {
    if (item.displacementPx <= item.fontSizePx * LEADER_LINE_DISPLACEMENT_RATIO) continue
    const edgeX = Math.min(item.box.right, Math.max(item.box.left, item.anchorX))
    const edgeY = Math.min(item.box.bottom, Math.max(item.box.top, item.anchorY))
    if (Math.hypot(item.anchorX - edgeX, item.anchorY - edgeY) < 1) continue
    ctx.beginPath()
    ctx.moveTo(edgeX, edgeY)
    ctx.lineTo(item.anchorX, item.anchorY)
    ctx.strokeStyle = '#000000'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 1
    ctx.stroke()
    if (typeof ctx.arc === 'function') {
      ctx.beginPath()
      ctx.arc(item.anchorX, item.anchorY, 2, 0, Math.PI * 2)
      ctx.fillStyle = '#000000'
      ctx.fill()
    }
  }
  for (const item of placed) {
    const { label, sx, sy, fontSizePx } = item
    const style = resolveLabelKindStyle(label.labelKind)
    ctx.font = `${style.fontWeight} ${fontSizePx}px ${FONT_STACK}`
    const ratio =
      label.fontSize > 0 && label.haloWidth > 0
        ? label.haloWidth / label.fontSize
        : DEFAULT_HALO_RATIO
    ctx.lineWidth = Math.max(2, fontSizePx * ratio)
    ctx.strokeStyle = style.stroke
    ctx.strokeText(label.text, sx, sy)
    ctx.fillStyle = style.fill
    ctx.fillText(label.text, sx, sy)
  }
  ctx.restore()
  return placed
}

/**
 * 配置済みラベルのヒットテスト（点が箱の内側なら該当ラベル）。
 * ラベルボックス外は null を返し、呼び出し側で屋根ピッキングへ委譲する。
 */
export function findPlacedLabelAt(
  placed: readonly Final25DPlacedLabel[],
  point: { x: number; y: number },
): Final25DPlacedLabel | null {
  for (const item of placed) {
    const { left, top, right, bottom } = item.box
    if (point.x >= left && point.x <= right && point.y >= top && point.y <= bottom) {
      return item
    }
  }
  return null
}

/** 選択建物の屋根輪郭をハイライト表示する（形状は変更しない）。 */
export function drawFinal25DSelection(
  ctx: CanvasRenderingContext2D,
  geometry: Final25DGeometry,
  selectedBid: string | null,
  cam: Final25DCamera,
  viewport: Final25DViewport,
): void {
  if (!selectedBid) return
  const g = geometry.byBid.get(selectedBid)
  if (!g) return
  ctx.save()
  ctx.lineJoin = 'round'
  for (const ring of g.roofPolygons) {
    if (ring.length < 2) continue
    ctx.beginPath()
    const first = mapToCanvas(cam, viewport, ring[0])
    ctx.moveTo(first.x, first.y)
    for (let i = 1; i < ring.length; i += 1) {
      const p = mapToCanvas(cam, viewport, ring[i])
      ctx.lineTo(p.x, p.y)
    }
    ctx.closePath()
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'
    ctx.lineWidth = 5
    ctx.stroke()
    ctx.strokeStyle = '#eab308'
    ctx.lineWidth = 2.5
    ctx.stroke()
  }
  ctx.restore()
}

/**
 * 既存 Scene インターフェース互換用（論理マップ座標系の drawLabels）。
 * 対話ビューは画面空間の drawFinal25DLabels を使う。
 */
export function drawFinal25DLogicalLabels(
  ctx: CanvasRenderingContext2D,
  labels: { detail: Final25DLabel[]; overview: Final25DLabel[] },
  view: { x: number; y: number; w: number; h: number },
  mapW: number,
): void {
  const set = view.w >= mapW * 0.72 ? labels.overview : labels.detail
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.lineJoin = 'round'
  for (const l of set) {
    if (l.x < view.x - 120 || l.x > view.x + view.w + 120 || l.y < view.y - 120 || l.y > view.y + view.h + 120) continue
    ctx.font = `700 30px ${FONT_STACK}`
    ctx.lineWidth = l.haloWidth
    ctx.strokeStyle = LABEL_STROKE_COLOR
    ctx.strokeText(l.text, l.x, l.y)
    ctx.fillStyle = LABEL_FILL_COLOR
    ctx.fillText(l.text, l.x, l.y)
  }
  ctx.restore()
}

