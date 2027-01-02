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
  pointInRings,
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

type PathStyle = { fill?: string | CanvasGradient; stroke?: string; strokeWidth?: number }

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

// ---------------------------------------------------------------------------
// 地面の質感（決定論的speckle・パッチ・境界 stroke）。
// Math.random は使わずシード付き疑似乱数（mulberry32）で毎回同じ配置にする。
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let s = seed | 0
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hashSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  }
  return h >>> 0
}

/** #rrggbb（3桁形式も可）を channel 係数でスケールする。非hexは null。 */
function scaleHexColor(
  hex: string,
  fr: number,
  fg: number,
  fb: number,
): string | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  let digits = m[1]
  if (digits.length === 3) {
    digits = digits
      .split('')
      .map((c) => c + c)
      .join('')
  }
  const ch = (v: number, f: number): string =>
    Math.max(0, Math.min(255, Math.round(v * f)))
      .toString(16)
      .padStart(2, '0')
  return `#${ch(parseInt(digits.slice(0, 2), 16), fr)}${ch(parseInt(digits.slice(2, 4), 16), fg)}${ch(parseInt(digits.slice(4, 6), 16), fb)}`
}

/** #hex / rgb(r,g,b) を #rrggbb へ正規化する（質感色の導出用）。非対応形式は null。 */
function fillColorToHex(fill: string): string | null {
  const hex = scaleHexColor(fill, 1, 1, 1)
  if (hex) return hex
  const m = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(fill.trim())
  if (!m) return null
  const ch = (v: string): string =>
    Math.max(0, Math.min(255, Math.round(Number(v))))
      .toString(16)
      .padStart(2, '0')
  return `#${ch(m[1])}${ch(m[2])}${ch(m[3])}`
}

/**
 * #hex / rgb(r,g,b) の色を factor 倍して #rrggbb で返す純粋関数。
 * 解釈できない色形式や非有限 factor の場合は入力色をそのまま返す。
 */
export function shadeFinal25DColor(color: string, factor: number): string {
  if (!Number.isFinite(factor)) return color
  const hex = fillColorToHex(color)
  if (!hex) return color
  return scaleHexColor(hex, factor, factor, factor) ?? color
}

/** clip が使える環境でのみ形状内にクリップする（無ければ pointInRings 側で担保）。 */
function clipToPath(ctx: CanvasRenderingContext2D, d: string): boolean {
  if (typeof ctx.clip !== 'function') return false
  try {
    if (typeof Path2D !== 'undefined') {
      ctx.clip(new Path2D(d))
    } else {
      ctx.beginPath()
      for (const ring of parsePathRings(d)) {
        if (ring.length === 0) continue
        ctx.moveTo(ring[0].x, ring[0].y)
        for (let i = 1; i < ring.length; i += 1) ctx.lineTo(ring[i].x, ring[i].y)
        ctx.closePath()
      }
      ctx.clip()
    }
    return true
  } catch {
    return false
  }
}

function clipToRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  if (typeof ctx.clip !== 'function') return
  try {
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + w, y)
    ctx.lineTo(x + w, y + h)
    ctx.lineTo(x, y + h)
    ctx.closePath()
    ctx.clip()
  } catch {
    // クリップ不可でもパッチ中心は矩形内にあるため描画は継続する
  }
}

/** 小さな四角speckleを1つ fill する（globalAlpha は必ず戻す）。 */
function fillSquare(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
  alpha: number,
): void {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + size, y)
  ctx.lineTo(x + size, y + size)
  ctx.lineTo(x, y + size)
  ctx.closePath()
  ctx.fillStyle = color
  ctx.globalAlpha = alpha
  ctx.fill()
  ctx.globalAlpha = 1
}

const BG_PATCH_COUNT = 22
const BG_SPECKLE_COUNT = 280
const BG_FALLBACK = '#eceee2'

/**
 * 背景（アイボリー一色）に色ムラを付ける: 大きな弱いパッチ＋細かいspeckle。
 * 基本色は入力 fill（現行 #eceee2 系）から大きく逸脱しない（channel ±6%以内）。
 */
function drawBackgroundTexture(
  ctx: CanvasRenderingContext2D,
  rect: readonly [number, number, number, number],
  baseFill: string,
): void {
  const [x, y, w, h] = rect
  if (!(w > 0) || !(h > 0)) return
  const base = scaleHexColor(baseFill, 1, 1, 1) ?? BG_FALLBACK
  const rng = mulberry32(0x9e3779b1)
  ctx.save()
  clipToRect(ctx, x, y, w, h)

  const patchFactors: readonly (readonly [number, number, number])[] = [
    [0.96, 0.97, 0.96],
    [1.03, 1.03, 1.02],
    [0.94, 0.95, 0.93],
    [1.02, 1.01, 1.0],
  ]
  const patchColors = patchFactors.map(
    (f) => scaleHexColor(base, f[0], f[1], f[2]) ?? base,
  )
  for (let i = 0; i < BG_PATCH_COUNT; i += 1) {
    const cx = x + rng() * w
    const cy = y + rng() * h
    const radius = 70 + rng() * 150
    const color =
      patchColors[Math.min(patchColors.length - 1, Math.floor(rng() * patchColors.length))]
    const alpha = 0.35 + rng() * 0.3
    const verts = 9
    ctx.beginPath()
    for (let v = 0; v < verts; v += 1) {
      const ang = (v / verts) * Math.PI * 2
      const r = radius * (0.65 + rng() * 0.6)
      const px = cx + Math.cos(ang) * r
      const py = cy + Math.sin(ang) * r
      if (v === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fillStyle = color
    ctx.globalAlpha = alpha
    ctx.fill()
    ctx.globalAlpha = 1
  }

  const speckleFactors: readonly (readonly [number, number, number])[] = [
    [0.93, 0.94, 0.92],
    [1.04, 1.04, 1.03],
    [0.97, 0.98, 0.95],
    [1.01, 1.02, 1.05],
  ]
  const speckleColors = speckleFactors.map(
    (f) => scaleHexColor(base, f[0], f[1], f[2]) ?? base,
  )
  for (let i = 0; i < BG_SPECKLE_COUNT; i += 1) {
    const px = x + rng() * w
    const py = y + rng() * h
    const size = 1.5 + rng() * 3
    const color =
      speckleColors[
        Math.min(speckleColors.length - 1, Math.floor(rng() * speckleColors.length))
      ]
    const alpha = 0.5 + rng() * 0.4
    fillSquare(ctx, px, py, size, color, alpha)
  }
  ctx.restore()
  ctx.globalAlpha = 1
}

type TextureLayer = {
  // channel 係数（呼び出し側で ±10% 以内に収める）
  factors: readonly [number, number, number]
  weight: number
  sizeMin: number
  sizeMax: number
  alpha: number
}

// 緑地: 明/暗の緑＋土色（暖色寄り）＋落ち葉色（少量）。全て #8fc79b の channel ±10%以内。
const GREEN_TEXTURE_LAYERS: readonly TextureLayer[] = [
  { factors: [1.1, 1.05, 1.1], weight: 0.2, sizeMin: 2, sizeMax: 3.6, alpha: 0.75 },
  { factors: [1.04, 1.02, 1.04], weight: 0.24, sizeMin: 2, sizeMax: 3.4, alpha: 0.7 },
  { factors: [0.9, 0.94, 0.9], weight: 0.22, sizeMin: 2, sizeMax: 3.6, alpha: 0.75 },
  { factors: [0.9, 0.9, 0.9], weight: 0.14, sizeMin: 2.2, sizeMax: 4, alpha: 0.7 },
  { factors: [1.1, 0.92, 0.9], weight: 0.1, sizeMin: 2.6, sizeMax: 4.4, alpha: 0.8 },
  { factors: [1.1, 0.98, 0.9], weight: 0.1, sizeMin: 2.6, sizeMax: 4.4, alpha: 0.8 },
]

// 運動施設: 薄い質感のみ（自身の fill から channel ±10%以内、alpha 低め）。
const SPORTS_TEXTURE_LAYERS: readonly TextureLayer[] = [
  { factors: [0.94, 0.94, 0.92], weight: 0.34, sizeMin: 2, sizeMax: 3.4, alpha: 0.45 },
  { factors: [1.06, 1.05, 1.04], weight: 0.33, sizeMin: 2, sizeMax: 3.4, alpha: 0.45 },
  { factors: [1.03, 0.97, 0.95], weight: 0.17, sizeMin: 2.2, sizeMax: 3.8, alpha: 0.4 },
  { factors: [0.97, 1.02, 1.06], weight: 0.16, sizeMin: 2.2, sizeMax: 3.8, alpha: 0.4 },
]

const GREEN_BORDER_STROKE = 'rgba(46,74,52,0.35)'
const SPORTS_BORDER_STROKE = 'rgba(88,78,44,0.35)'

// 道路・通路: 既存 fill family ごとに舗装/アスファルト質感speckle＋縁石相当の薄い縁影。
// 色相は fill family のまま（channel ±10%以内・暗くしすぎない）。白線類は引かない（質感と縁のみ）。
const ROAD_TEXTURE_LAYERS_BY_FILL: Readonly<Record<string, readonly TextureLayer[]>> = {
  // 明るい舗装 #fbfaf5: 暖色寄りの薄い汚れ・粒を重ねて「白い線」感を解消する
  '#fbfaf5': [
    { factors: [0.92, 0.92, 0.9], weight: 0.3, sizeMin: 2, sizeMax: 3.4, alpha: 0.55 },
    { factors: [0.96, 0.95, 0.92], weight: 0.3, sizeMin: 1.8, sizeMax: 3.2, alpha: 0.5 },
    { factors: [1.0, 0.98, 0.94], weight: 0.2, sizeMin: 1.8, sizeMax: 3, alpha: 0.5 },
    { factors: [0.9, 0.9, 0.88], weight: 0.2, sizeMin: 2.2, sizeMax: 3.6, alpha: 0.45 },
  ],
  // 灰色舗装 rgb(222,224,225): 明暗＋暖/寒の粒でアスファルト感を出す
  'rgb(222,224,225)': [
    { factors: [0.9, 0.9, 0.9], weight: 0.3, sizeMin: 2, sizeMax: 3.4, alpha: 0.55 },
    { factors: [1.07, 1.07, 1.06], weight: 0.25, sizeMin: 1.8, sizeMax: 3.2, alpha: 0.5 },
    { factors: [0.94, 0.92, 0.9], weight: 0.25, sizeMin: 2, sizeMax: 3.4, alpha: 0.5 },
    { factors: [1.02, 1.04, 1.07], weight: 0.2, sizeMin: 1.8, sizeMax: 3, alpha: 0.45 },
  ],
  // 青み舗装 rgb(186,226,248): 青の色相を保ったまま明暗の粒を散らす
  'rgb(186,226,248)': [
    { factors: [0.92, 0.95, 0.98], weight: 0.3, sizeMin: 2, sizeMax: 3.4, alpha: 0.55 },
    { factors: [1.06, 1.04, 1.02], weight: 0.25, sizeMin: 1.8, sizeMax: 3.2, alpha: 0.5 },
    { factors: [0.9, 0.93, 0.95], weight: 0.25, sizeMin: 2, sizeMax: 3.4, alpha: 0.5 },
    { factors: [0.98, 1.0, 1.04], weight: 0.2, sizeMin: 1.8, sizeMax: 3, alpha: 0.45 },
  ],
}
const ROAD_DEFAULT_TEXTURE_LAYERS: readonly TextureLayer[] =
  ROAD_TEXTURE_LAYERS_BY_FILL['rgb(222,224,225)']
const ROAD_BORDER_BY_FILL: Readonly<Record<string, string>> = {
  '#fbfaf5': 'rgba(150,145,132,0.45)',
  'rgb(222,224,225)': 'rgba(128,130,130,0.45)',
  'rgb(186,226,248)': 'rgba(96,128,150,0.45)',
}
const ROAD_DEFAULT_BORDER_STROKE = 'rgba(130,128,120,0.45)'
const ROAD_BORDER_WIDTH = 2

function normalizeFillKey(fill: string): string {
  return fill.replace(/\s+/g, '').toLowerCase()
}
function roadTextureLayersFor(fill: string): readonly TextureLayer[] {
  return ROAD_TEXTURE_LAYERS_BY_FILL[normalizeFillKey(fill)] ?? ROAD_DEFAULT_TEXTURE_LAYERS
}
function roadBorderFor(fill: string): string {
  return ROAD_BORDER_BY_FILL[normalizeFillKey(fill)] ?? ROAD_DEFAULT_BORDER_STROKE
}

// 水面（鴨池）: ベタ青ではなく縦グラデーション（浅い水色→深い青緑）＋水際＋波紋。
const WATER_BORDER_STROKE = 'rgba(28,92,120,0.55)'
const WATER_BORDER_WIDTH = 2.5
const WATER_RIPPLE_STROKE = 'rgba(220,245,255,0.65)'
const WATER_RIPPLE_WIDTH = 1.8

type RingsBBox = { minX: number; minY: number; maxX: number; maxY: number }

function ringsBBox(rings: readonly (readonly { x: number; y: number }[])[]): RingsBBox | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of rings) {
    for (const p of ring) {
      if (p.x < minX) minX = p.x
      if (p.y < minY) minY = p.y
      if (p.x > maxX) maxX = p.x
      if (p.y > maxY) maxY = p.y
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null
  return { minX, minY, maxX, maxY }
}

/**
 * 1形状の内部に決定論的speckleを散らす。
 * 点は形状bbox内で棄却サンプリングし pointInRings で内側のみ採用する。
 * clip が使える環境ではさらに形状内にクリップする。
 */
function drawShapeTexture(
  ctx: CanvasRenderingContext2D,
  shape: { d: string; fill: string },
  layers: readonly TextureLayer[],
  opts: { seedSalt: number; minCount: number; maxCount: number; perArea: number },
): void {
  const rings = parsePathRings(shape.d)
  if (rings.length === 0) return
  const bbox = ringsBBox(rings)
  if (!bbox) return
  const { minX, minY } = bbox
  const bw = bbox.maxX - bbox.minX
  const bh = bbox.maxY - bbox.minY
  if (!(bw > 0) || !(bh > 0)) return
  const area = bw * bh
  const target = Math.max(
    opts.minCount,
    Math.min(opts.maxCount, Math.round(area / opts.perArea)),
  )
  const rng = mulberry32((hashSeed(shape.d) ^ opts.seedSalt) >>> 0)
  const layerColors = layers.map(
    (l) => scaleHexColor(shape.fill, l.factors[0], l.factors[1], l.factors[2]) ?? shape.fill,
  )
  const pickLayer = (): number => {
    let r = rng()
    for (let i = 0; i < layers.length; i += 1) {
      r -= layers[i].weight
      if (r <= 0) return i
    }
    return layers.length - 1
  }

  ctx.save()
  clipToPath(ctx, shape.d)
  for (let i = 0; i < target; i += 1) {
    let px = 0
    let py = 0
    let accepted = false
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const cx = minX + rng() * bw
      const cy = minY + rng() * bh
      if (pointInRings({ x: cx, y: cy }, rings)) {
        px = cx
        py = cy
        accepted = true
        break
      }
    }
    if (!accepted) continue
    const li = pickLayer()
    const layer = layers[li]
    const size = layer.sizeMin + rng() * (layer.sizeMax - layer.sizeMin)
    fillSquare(ctx, px, py, size, layerColors[li], layer.alpha)
  }
  ctx.restore()
  ctx.globalAlpha = 1
}

/** 緑地と舗装の境界を自然にする半透明の暗い縁stroke。 */
function drawGroundBorder(
  ctx: CanvasRenderingContext2D,
  d: string,
  stroke: string,
  strokeWidth: number,
): void {
  drawPath(ctx, d, { stroke, strokeWidth })
}

/**
 * 水面1形状を描く: 形状でクリップされた縦グラデーションfill（浅い水色→深い青緑）
 * ＋水際ストローク＋少量の波紋arc。アニメーションはしない（静的キャッシュと整合）。
 * createLinearGradient が無い環境では従来のベタfillへフォールバックし、fill件数は同じにする。
 */
function drawWaterShape(
  ctx: CanvasRenderingContext2D,
  shape: { d: string; fill: string },
): void {
  const rings = parsePathRings(shape.d)
  const bbox = rings.length > 0 ? ringsBBox(rings) : null
  const baseHex = fillColorToHex(shape.fill)

  let gradient: CanvasGradient | null = null
  if (bbox && baseHex && typeof ctx.createLinearGradient === 'function') {
    try {
      const g = ctx.createLinearGradient(0, bbox.minY, 0, bbox.maxY)
      if (g && typeof g.addColorStop === 'function') {
        const light = scaleHexColor(baseHex, 1.22, 1.14, 1.06) ?? baseHex
        const mid = scaleHexColor(baseHex, 0.78, 0.96, 1.0) ?? baseHex
        const deep = scaleHexColor(baseHex, 0.38, 0.84, 0.82) ?? baseHex
        g.addColorStop(0, light)
        g.addColorStop(0.45, baseHex)
        g.addColorStop(0.75, mid)
        g.addColorStop(1, deep)
        gradient = g
      }
    } catch {
      gradient = null
    }
  }

  drawPath(ctx, shape.d, { fill: gradient ?? shape.fill })
  drawGroundBorder(ctx, shape.d, WATER_BORDER_STROKE, WATER_BORDER_WIDTH)

  if (!bbox || rings.length === 0) return
  if (typeof ctx.arc !== 'function') return
  const bw = bbox.maxX - bbox.minX
  const bh = bbox.maxY - bbox.minY
  if (!(bw > 0) || !(bh > 0)) return
  const count = Math.max(2, Math.min(10, Math.round((bw * bh) / 1200)))
  const rng = mulberry32((hashSeed(shape.d) ^ 0x57415452) >>> 0)
  ctx.save()
  clipToPath(ctx, shape.d)
  for (let i = 0; i < count; i += 1) {
    let px = 0
    let py = 0
    let accepted = false
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const cx = bbox.minX + rng() * bw
      const cy = bbox.minY + rng() * bh
      if (pointInRings({ x: cx, y: cy }, rings)) {
        px = cx
        py = cy
        accepted = true
        break
      }
    }
    if (!accepted) continue
    const radius = 5 + rng() * 13
    const start = rng() * Math.PI * 2
    const sweep = 0.9 + rng() * 1.2
    ctx.beginPath()
    ctx.arc(px, py, radius, start, start + sweep)
    ctx.strokeStyle = WATER_RIPPLE_STROKE
    ctx.lineWidth = WATER_RIPPLE_WIDTH
    ctx.lineCap = 'round'
    ctx.stroke()
  }
  ctx.restore()
  ctx.globalAlpha = 1
}

// 屋根: 元の屋根色から channel ±5%以内の粒だけを控えめに重ねる（色相は変えない）。
const ROOF_TEXTURE_LAYERS: readonly TextureLayer[] = [
  { factors: [1.04, 1.03, 1.02], weight: 0.3, sizeMin: 1.8, sizeMax: 3.2, alpha: 0.45 },
  { factors: [0.95, 0.95, 0.95], weight: 0.35, sizeMin: 1.8, sizeMax: 3.2, alpha: 0.5 },
  { factors: [0.99, 0.98, 0.97], weight: 0.2, sizeMin: 1.6, sizeMax: 2.8, alpha: 0.4 },
  { factors: [1.02, 0.99, 0.96], weight: 0.15, sizeMin: 1.8, sizeMax: 3, alpha: 0.4 },
]
const BAND_OVERLAY_ALPHA = 0.35
const ROOF_PARAPET_WIDTH = 3
// 建物基部の接触影（AO相当）: 壁パスを南東へずらして壁の前に1パスで描く。
// 既存 shadows（#26332b・opacity 0.22）より薄くし、重なっても黒つぶれしない濃度にする。
const CONTACT_SHADOW_FILL = '#26332b'
const CONTACT_SHADOW_ALPHA = 0.18
const CONTACT_SHADOW_OFFSET = 3

function parapetStrokeFor(roofColor: string): string {
  const hex = fillColorToHex(roofColor)
  if (!hex) return 'rgba(70,64,54,0.38)'
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r},${g},${b},0.38)`
}

/**
 * 建物1棟を接触影→壁→バンド→屋根の順で論理座標に描く。
 * 接触影は全壁パスを南東へ CONTACT_SHADOW_OFFSET だけずらした薄い暗色fillで、
 * 壁の直前に1パスだけ描く（既存 shadows レイヤーとは別に建物基部を接地させる）。
 * 色調ゆらぎは bid ハッシュ由来で wall/band/roof それぞれ ±5%以内
 * （壁は最明部が現行JSON色を超えないよう 0.95〜1.0 に収める）。
 * 壁は上部明→下部暗の垂直グラデーション、屋根は控えめなspeckle＋半透明パラペット、
 * bandは既存形状への暗色overlayのみ（窓・設備の新規追加なし）。
 */
export function drawFinal25DBuilding(ctx: CanvasRenderingContext2D, b: Final25DBuilding): void {
  const rng = mulberry32(hashSeed(b.bid))
  const wallFactor = 0.95 + rng() * 0.05
  const bandFactor = 0.95 + rng() * 0.1
  const roofFactor = 0.95 + rng() * 0.1
  const wallTop = shadeFinal25DColor(b.colors.wall, wallFactor)
  const wallBaseHex = fillColorToHex(b.colors.wall)
  const wallBottom = shadeFinal25DColor(b.colors.wall, wallFactor * 0.86)
  // 接触影: save/restore で囲み、translate は feature-detect（無い環境では無ずらしで描く）。
  ctx.save()
  ctx.globalAlpha = CONTACT_SHADOW_ALPHA
  if (typeof ctx.translate === 'function') {
    try {
      ctx.translate(CONTACT_SHADOW_OFFSET, CONTACT_SHADOW_OFFSET)
    } catch {
      // ずれなくても壁に覆われるだけで、描画自体は継続する
    }
  }
  for (const d of b.walls) drawPath(ctx, d, { fill: CONTACT_SHADOW_FILL })
  ctx.restore()
  ctx.globalAlpha = 1
  for (const d of b.walls) {
    let fill: string | CanvasGradient = wallTop
    const rings = parsePathRings(d)
    const bbox = rings.length > 0 ? ringsBBox(rings) : null
    if (bbox && wallBaseHex && typeof ctx.createLinearGradient === 'function') {
      try {
        const g = ctx.createLinearGradient(0, bbox.minY, 0, bbox.maxY)
        if (g && typeof g.addColorStop === 'function') {
          g.addColorStop(0, wallTop)
          g.addColorStop(1, wallBottom)
          fill = g
        }
      } catch {
        fill = wallTop
      }
    }
    drawPath(ctx, d, { fill })
  }
  const bandColor = shadeFinal25DColor(b.colors.band, bandFactor)
  const bandOverlayColor = shadeFinal25DColor(b.colors.band, bandFactor * 0.9)
  for (const d of b.bands) {
    drawPath(ctx, d, { fill: bandColor })
    ctx.save()
    ctx.globalAlpha = BAND_OVERLAY_ALPHA
    drawPath(ctx, d, { fill: bandOverlayColor })
    ctx.restore()
    ctx.globalAlpha = 1
  }
  const roofColor = shadeFinal25DColor(b.colors.roof, roofFactor)
  const roofTextureBase = fillColorToHex(b.colors.roof) ?? roofColor
  const parapetStroke = parapetStrokeFor(roofColor)
  for (const d of b.roofs) {
    drawPath(ctx, d, {
      fill: roofColor,
      stroke: b.colors.stroke,
      strokeWidth: b.colors.strokeWidth,
    })
    drawShapeTexture(ctx, { d, fill: roofTextureBase }, ROOF_TEXTURE_LAYERS, {
      seedSalt: 0x524f4f46,
      minCount: 4,
      maxCount: 20,
      perArea: 350,
    })
    drawPath(ctx, d, { stroke: parapetStroke, strokeWidth: ROOF_PARAPET_WIDTH })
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
  // 地表の色ムラ（大きな弱いパッチ＋細かいspeckle）。基本色は bg.fill のまま。
  drawBackgroundTexture(ctx, bg.rect, bg.fill)

  const drawShapes = (shapes: readonly { d: string; fill: string }[]): void => {
    for (const s of shapes) drawPath(ctx, s.d, { fill: s.fill })
  }
  // 緑地: 既存fillの上に決定論的speckle＋半透明の暗い縁stroke。
  drawShapes(data.ground.green_areas)
  for (const s of data.ground.green_areas) {
    drawShapeTexture(ctx, s, GREEN_TEXTURE_LAYERS, {
      seedSalt: 0x47524545,
      minCount: 14,
      maxCount: 200,
      perArea: 220,
    })
    drawGroundBorder(ctx, s.d, GREEN_BORDER_STROKE, 2.5)
  }
  // 道路・通路: 既存fillの上に fill family 別の舗装speckle＋縁石相当の薄い縁影。
  // 色相は既存fillのまま（暗くしすぎない）。白線・中央線様のものは引かない。
  const drawPavedShapes = (shapes: readonly { d: string; fill: string }[]): void => {
    drawShapes(shapes)
    for (const s of shapes) {
      drawShapeTexture(
        ctx,
        { d: s.d, fill: fillColorToHex(s.fill) ?? s.fill },
        roadTextureLayersFor(s.fill),
        { seedSalt: 0x524f4144, minCount: 2, maxCount: 40, perArea: 500 },
      )
      drawGroundBorder(ctx, s.d, roadBorderFor(s.fill), ROAD_BORDER_WIDTH)
    }
  }
  drawPavedShapes(data.ground.roads)
  drawPavedShapes(data.ground.paths)
  // 水面: 縦グラデーション＋水際＋波紋（ベタ青をやめる。アニメーションなし）。
  for (const s of data.ground.water) drawWaterShape(ctx, s)
  // 運動施設: 薄い質感speckleのみ＋半透明の暗い縁stroke。
  drawShapes(data.ground.sports_facilities)
  for (const s of data.ground.sports_facilities) {
    drawShapeTexture(ctx, s, SPORTS_TEXTURE_LAYERS, {
      seedSalt: 0x53504f54,
      minCount: 10,
      maxCount: 48,
      perArea: 500,
    })
    drawGroundBorder(ctx, s.d, SPORTS_BORDER_STROKE, 2.5)
  }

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

