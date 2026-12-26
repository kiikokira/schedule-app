// SFC 2.5D（Phase 3-C B案確定）の投影・カメラ・ポリゴン判定（DOM/Canvas非依存の純粋関数）。
// 投影パラメータは完成済みJSON（sfc-final-2.5d.json）の meta.projection.params をそのまま使う。
// 形状・位置・回転・tilt・scale をアプリ側で変更してはならない。表示フィットはカメラ側で行う。

export type Point = { x: number; y: number }

export type Final25DProjectionParams = {
  theta_deg: number
  tilt: number
  scale: number
  /** 投影後の画面座標系で追加する時計回り回転（度）。無指定は0。 */
  rotation_deg?: number
  origin: { ox: number; oy: number }
  canvas: { w: number; h: number }
}

export type Final25DScreenPoint = { x: number; y: number }
export type Final25DWorldPoint = { xw: number; yw: number }
export type Final25DPlanePoint = { xSvg: number; ySvg: number }

function trig(p: Final25DProjectionParams): { cos: number; sin: number; rcos: number; rsin: number } {
  const t = (p.theta_deg * Math.PI) / 180
  const r = (((p.rotation_deg ?? 0) as number) * Math.PI) / 180
  return { cos: Math.cos(t), sin: Math.sin(t), rcos: Math.cos(r), rsin: Math.sin(r) }
}

/** world（x=東, y=北）→ 2.5Dスクリーン座標（並行投影・単一アフィン＋画面回転）。 */
export function worldToScreen(xw: number, yw: number, p: Final25DProjectionParams): Final25DScreenPoint {
  const { cos, sin, rcos, rsin } = trig(p)
  const baseX = p.scale * (xw * cos - yw * sin)
  const baseY = -p.scale * p.tilt * (xw * sin + yw * cos)
  return {
    x: baseX * rcos - baseY * rsin + p.origin.ox,
    y: baseX * rsin + baseY * rcos + p.origin.oy,
  }
}

/** 2.5Dスクリーン座標 → world（逆変換）。 */
export function screenToWorld(x: number, y: number, p: Final25DProjectionParams): Final25DWorldPoint {
  const { cos, sin, rcos, rsin } = trig(p)
  const dx = x - p.origin.ox
  const dy = y - p.origin.oy
  const baseX = dx * rcos + dy * rsin
  const baseY = -dx * rsin + dy * rcos
  const a = baseX / p.scale
  const b = -baseY / (p.scale * p.tilt)
  return {
    xw: a * cos + b * sin,
    yw: -a * sin + b * cos,
  }
}

/** クリーンSVG平面座標（y下向き）→ world。xw = y_svg, yw = x_svg。 */
export function planeToWorld(xSvg: number, ySvg: number): Final25DWorldPoint {
  return { xw: ySvg, yw: xSvg }
}

/** world → クリーンSVG平面座標。x_svg = yw, y_svg = xw。 */
export function worldToPlane(w: Final25DWorldPoint): Final25DPlanePoint {
  return { xSvg: w.yw, ySvg: w.xw }
}

export function planeToScreen(xSvg: number, ySvg: number, p: Final25DProjectionParams): Final25DScreenPoint {
  const w = planeToWorld(xSvg, ySvg)
  return worldToScreen(w.xw, w.yw, p)
}

export function screenToPlane(x: number, y: number, p: Final25DProjectionParams): Final25DPlanePoint {
  return worldToPlane(screenToWorld(x, y, p))
}

/**
 * 画面上の北方向（world +yw）の角度（rad）。スクリーン上向きを0とし、時計回りが正。
 * 投影式から直接導出する（JSONメタの説明文ではなく順変換式を正とする）。
 */
export function northScreenAngleRad(p: Final25DProjectionParams): number {
  const o = worldToScreen(0, 0, p)
  const n = worldToScreen(0, 1, p)
  return Math.atan2(n.x - o.x, -(n.y - o.y))
}

/** パス文字列（絶対M/L/Z）をリング配列に分解する。データはM/L/Zのみ使用。 */
export function parsePathRings(d: string): Point[][] {
  const rings: Point[][] = []
  const parts = d.split(/(?=[Mm])/)
  for (const part of parts) {
    const pts: Point[] = []
    for (const m of part.matchAll(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)) {
      pts.push({ x: Number(m[1]), y: Number(m[2]) })
    }
    if (pts.length > 0) rings.push(pts)
  }
  return rings
}

/** 単一リングに対する even-odd の内外判定。 */
export function pointInRing(pt: Point, ring: readonly Point[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x
    const yi = ring[i].y
    const xj = ring[j].x
    const yj = ring[j].y
    if (yi > pt.y !== yj > pt.y) {
      const xCross = ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi
      if (pt.x < xCross) inside = !inside
    }
  }
  return inside
}

/** 複数リング（even-odd）の内外判定。穴あき・複数パーツをそのまま扱う。 */
export function pointInRings(pt: Point, rings: readonly Point[][]): boolean {
  let inside = false
  for (const ring of rings) {
    if (ring.length >= 3 && pointInRing(pt, ring)) inside = !inside
  }
  return inside
}

// ---------------------------------------------------------------------------
// カメラ（表示フィット・パン・ズーム）。カメラは投影パラメータを変更しない。
// scale は「論理マップpx（1626x1462系）あたりのCSS px」。
// ---------------------------------------------------------------------------

export type Final25DViewport = { width: number; height: number }
export type Final25DCamera = { cx: number; cy: number; scale: number; fitScale: number }

/**
 * フィット時の余白（CSS px）。
 * 旧8pxでは看護医療学部棟ラベル（アンカー design x=1486.4、地図右端1655の
 * 近傍）が画面右端に接した。ラベルは画面空間で最小12pxフォントにより
 * 描画され（横補償の対象外）、「看護医療学部棟」7字で半幅+pad ≒45px。
 * 最も厳しい想定サイズ375px幅（縦）で、ラベル箱右端に8px以上の余白を
 * 確保するには padding ≥ 18.6px が必要（anchor右端オフセット =
 * (1486.4-1655/2) * (375-2p)/1655 = 0.398*(375-2p) ≤ 375/2-45-8）。
 * 20pxとすると375px幅で余白約9px、390px幅で約11px。幅優先フィットでは
 * 従来比約6%の縮小に留まり、全体の視認性は保たれる。
 */
export const FINAL25D_FIT_PADDING = 20
export const FINAL25D_MAX_ZOOM_FACTOR = 4
/**
 * 横潰れ補正率（カメラ/描画層のみ。焼き込み形状・投影パラメータは不変）。
 * 本番パラメータ（theta=-12, tilt=0.78, scale=2, rotation_deg=74.7565535803123）で
 * worldToScreen の東軸長（worldToScreen(1,0)-worldToScreen(0,0) ≈ 1.983）/
 * 北軸長（worldToScreen(0,1)-worldToScreen(0,0) ≈ 1.582）= 1.253830527708。
 * 焼き込み投影は北軸が画面+X方向に短く、フットプリントが縦長＝横に押しつぶされて見えるため、
 * カメラのx方向のみこの率で伸ばして正方形に近づける。
 */
export const FINAL25D_HORIZONTAL_COMPENSATION = 1.253830527708
/**
 * これ以下（fit比）は全体表示用 overview、超えると詳細表示用 detail。
 * production JSON は 4/7 ラベル、Phase 9 の全80棟ラベルでは overview/detail とも80候補を
 * 描画時にビューポート外除外・重なり回避して配置する。
 */
export const FINAL25D_DETAIL_ZOOM_THRESHOLD = 1.6

function clamp(v: number, lo: number, hi: number): number {
  if (v < lo) return lo
  if (v > hi) return hi
  return v
}

export function computeFitScale(
  mapW: number,
  mapH: number,
  viewport: Final25DViewport,
  padding = FINAL25D_FIT_PADDING,
): number {
  const vw = Math.max(1, viewport.width - padding * 2)
  const vh = Math.max(1, viewport.height - padding * 2)
  return Math.min(vw / (mapW * FINAL25D_HORIZONTAL_COMPENSATION), vh / mapH)
}

/** キャンパス全体（看護医療学部棟を含む 1626x1462 の全範囲）が収まる初期カメラ。 */
export function fitCamera(
  mapW: number,
  mapH: number,
  viewport: Final25DViewport,
  padding = FINAL25D_FIT_PADDING,
): Final25DCamera {
  const fitScale = computeFitScale(mapW, mapH, viewport, padding)
  return { cx: mapW / 2, cy: mapH / 2, scale: fitScale, fitScale }
}

/** 縮小率の下限（fit）・上限（fit*4）と、地図が画面から大きくはみ出さない中心範囲を適用する。 */
export function clampCamera(
  cam: Final25DCamera,
  mapW: number,
  mapH: number,
  viewport: Final25DViewport,
  padding = FINAL25D_FIT_PADDING,
): Final25DCamera {
  const fitScale = computeFitScale(mapW, mapH, viewport, padding)
  const rawScale = Number.isFinite(cam.scale) && cam.scale > 0 ? cam.scale : fitScale
  const scale = clamp(rawScale, fitScale, fitScale * FINAL25D_MAX_ZOOM_FACTOR)
  const halfW = viewport.width / (2 * scale * FINAL25D_HORIZONTAL_COMPENSATION)
  const halfH = viewport.height / (2 * scale)
  const cx = mapW <= halfW * 2 ? mapW / 2 : clamp(Number.isFinite(cam.cx) ? cam.cx : mapW / 2, halfW, mapW - halfW)
  const cy = mapH <= halfH * 2 ? mapH / 2 : clamp(Number.isFinite(cam.cy) ? cam.cy : mapH / 2, halfH, mapH - halfH)
  return { cx, cy, scale, fitScale }
}

export function mapToCanvas(cam: Final25DCamera, viewport: Final25DViewport, p: Point): Point {
  return {
    x: (p.x - cam.cx) * cam.scale * FINAL25D_HORIZONTAL_COMPENSATION + viewport.width / 2,
    y: (p.y - cam.cy) * cam.scale + viewport.height / 2,
  }
}

export function canvasToMap(cam: Final25DCamera, viewport: Final25DViewport, p: Point): Point {
  return {
    x: cam.cx + (p.x - viewport.width / 2) / (cam.scale * FINAL25D_HORIZONTAL_COMPENSATION),
    y: cam.cy + (p.y - viewport.height / 2) / cam.scale,
  }
}

export function panCamera(
  cam: Final25DCamera,
  dxCss: number,
  dyCss: number,
  mapW: number,
  mapH: number,
  viewport: Final25DViewport,
  padding = FINAL25D_FIT_PADDING,
): Final25DCamera {
  return clampCamera(
    {
      ...cam,
      cx: cam.cx - dxCss / (cam.scale * FINAL25D_HORIZONTAL_COMPENSATION),
      cy: cam.cy - dyCss / cam.scale,
    },
    mapW,
    mapH,
    viewport,
    padding,
  )
}

/** anchorCss（ビューポート左上原点）の下の地図点を固定したまま拡大縮小する。 */
export function zoomCameraAt(
  cam: Final25DCamera,
  factor: number,
  anchorCss: Point,
  mapW: number,
  mapH: number,
  viewport: Final25DViewport,
  padding = FINAL25D_FIT_PADDING,
): Final25DCamera {
  if (!Number.isFinite(factor) || factor <= 0) return clampCamera(cam, mapW, mapH, viewport, padding)
  const fitScale = computeFitScale(mapW, mapH, viewport, padding)
  const scale = clamp(cam.scale * factor, fitScale, fitScale * FINAL25D_MAX_ZOOM_FACTOR)
  const anchorMap = canvasToMap(cam, viewport, anchorCss)
  const cx =
    anchorMap.x - (anchorCss.x - viewport.width / 2) / (scale * FINAL25D_HORIZONTAL_COMPENSATION)
  const cy = anchorMap.y - (anchorCss.y - viewport.height / 2) / scale
  return clampCamera({ cx, cy, scale, fitScale }, mapW, mapH, viewport, padding)
}

/** 画面サイズ変更時：fit表示中は再フィット、それ以外は中心を維持してクランプし直す。 */
export function resizeCamera(
  cam: Final25DCamera,
  wasFit: boolean,
  mapW: number,
  mapH: number,
  viewport: Final25DViewport,
  padding = FINAL25D_FIT_PADDING,
): Final25DCamera {
  if (wasFit) return fitCamera(mapW, mapH, viewport, padding)
  const fitScale = computeFitScale(mapW, mapH, viewport, padding)
  return clampCamera({ ...cam, fitScale }, mapW, mapH, viewport, padding)
}

export function labelDensityForCamera(cam: Final25DCamera): 'overview' | 'detail' {
  return cam.scale <= cam.fitScale * FINAL25D_DETAIL_ZOOM_THRESHOLD ? 'overview' : 'detail'
}

/** 全体表示は labels.overview、拡大時は labels.detail（production JSON では4/7件、Phase 9 は各80件）。 */
export function labelsForCamera<T>(
  labels: { detail: readonly T[]; overview: readonly T[] },
  cam: Final25DCamera,
): readonly T[] {
  return labelDensityForCamera(cam) === 'overview' ? labels.overview : labels.detail
}
