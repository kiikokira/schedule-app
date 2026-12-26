// SoKanKan 公式シャトルバスGLB（public/models/sfc-shuttle/sokankan-simple-lowpoly.glb）の
// オフスクリーン描画モジュール。
//
// モデル検査結果（2026-12-26 バイナリ解析。本文書末尾のレポート参照）:
//   - GLBネイティブ軸: x=前方(長さ6.88) / y=側方(幅2.44, ミラー含む) / z=上方(高さ3.21)。
//     前方は +x（前方バンパー・ヘッドライト・フロントガラス・行先表示はすべて x≈+3.3、二輪軸も
//     前軸x=+2.15・後軸x=-2.25）。接地はタイヤ下端 z=0.10。
//   - テクスチャは側面ロゴ×2・行先表示の3枚（PNG 1024x256 / 1024x256 / 1024x220）のみ。
//     残りは単色PBRマテリアル（計12素材）。三角形926、ノード56（ルート world ＋ メッシュ55、変換なし＝頂点座標が配置済み）。
//
// カメラ導出（マップ斜投影への整合。public/maps/sfc-final-2.5d.json meta.projection.params）:
//   地上平面の写像は行列 M（東=xw, 北=yw → 画面, y下向き）:
//     baseX = s*(xw*cosθ - yw*sinθ); baseY = -s*tilt*(xw*sinθ + yw*cosθ)   (θ=-12°, tilt=0.78, s=2)
//     screen = R(φ) * base, φ=74.7566°。北は画面右 (dx≈1.5816, dy=0)、建物は画面垂直に押し出す。
//   M の2行は角度82.76°をなし非直交であるため、純粋な回転だけのカメラ（＋軸スケール）では
//   「地上平面=M」「垂直は画面垂直」を同時に満たせない（行同士の内積が残る剪断成分がある）。
//   そこで直交カメラの射影行列に斜投影成分を持たせ、正確に次を実現する:
//     画面x行 = M第1行（東・北成分のみ、上下成分0 → 垂直は横に倒れない）
//     画面y行 = -M第2行（東・北成分） + 垂直成分 vUp（上下成分 → 垂直は画面垂直に伸びる）
//     深度行 = 上記2行の外積方向（平行投影なので奥行き順序だけを担う）
//   vUp は「カメラが鉛直から β=acos(tilt) 傾いたときの垂直成分」に相当し、
//   vUp = s*sqrt(1-tilt^2) ≈ 1.2516 と置く（地上の主軸に対する比が tilt と等しくなる）。
//   カメラ自体は three の標準的な位置（原点北向き、-Z視線）に置き、この射影行列を
//   OrthographicCamera.projectionMatrix に設定する。モデル側の調整は親Nodeの
//   位置(yaw回転・接地リフト)・均一スケールのみで、ジオメトリ・素材・テクスチャは不変。
//
//   バス姿勢: headingRad は既存 drawShuttleBus と同じ画面 atan2 系（y下向き、時計回り正）。
//   前方軸が画面上でちょうど headingRad を向く地上方向は M^-1*(cos h, sin h)（正規化）であり、
//   それが three の yaw（Y軸回転）を与える。車幅は画面上で groundWidthPx になるよう
//   均一スケールを heading ごとに決める（既存2Dバスが道路幅18.82pxに常時収まる規約に合わせる）。
//
// 描画バックエンド（three/WebGL）はコンストラクタ注入可能にしてあり、WebGLのない
// テスト環境ではフェイクで状態遷移・引数処理だけを検証できる（製品分岐は設けない）。

import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/** マップ投影パラメータ（sfc-final-2.5d.json meta.projection.params の写し。JSON自体は編集しない）。 */
export const SHUTTLE_GLB_MAP_PROJECTION = {
  thetaDeg: -12,
  tilt: 0.78,
  scale: 2,
  rotationDeg: 74.7565535803123,
} as const

/**
 * 実GLBの検査済みbbox（GLBネイティブ座標。既存テスト MODEL_BBOX と同一の近似値）。
 * 合成側が renderBus のスプライト原点（接地点）を再構成するための単一の出典。
 */
export const SHUTTLE_GLB_MODEL_BBOX: ShuttleGlbModelBBox = {
  minX: -3.44,
  maxX: 3.44,
  minY: -1.22,
  maxY: 1.22,
  minZ: 0.1,
  maxZ: 3.31,
}

/** 既定の接地点幅（設計px）。既存道路幅 CONNECTOR_WIDTH=18.82 と一致。 */
export const SHUTTLE_GLB_DEFAULT_GROUND_WIDTH_PX = 18.82

/** 画面垂直成分（design px / world単位）。s*sqrt(1-tilt^2)。 */
export const SHUTTLE_GLB_VERTICAL_SCREEN_SCALE =
  SHUTTLE_GLB_MAP_PROJECTION.scale * Math.sqrt(1 - SHUTTLE_GLB_MAP_PROJECTION.tilt ** 2)

/** オフスクリーンカメラの配置距離（world単位）。被写体は原点、カメラは +Z(world south) に置く。 */
export const SHUTTLE_GLB_CAMERA_DISTANCE_WORLD = 200

/** スプライト1辺の上限px（極端な screenScale でも有限に収める）。 */
export const SHUTTLE_GLB_MAX_SPRITE_PX = 2048

const SPRITE_PADDING_DESIGN_PX = 3
const MIN_SCREEN_SCALE = 0.05
const MAX_SCREEN_SCALE = 64

export type ShuttleGlbState = 'idle' | 'loading' | 'ready' | 'error'

export type ShuttleGlbStateSnapshot = {
  state: ShuttleGlbState
  /** エラー理由（成功時・初期時は null）。黙って代替画像を返さないため保持する。 */
  error: string | null
  /** 最後に読み込みを試みたURL（未試行は null）。 */
  url: string | null
}

/** GLBネイティブ座標のbbox（x=前方, y=側方, z=上方）。 */
export type ShuttleGlbModelBBox = {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

/** 描画時にバックエンドへ渡す解決済み配置（親Node変換と射影に必要な情報のみ）。 */
export type ShuttleGlbRenderRequest = {
  /** three Y軸 yaw（rad）。モデル前方(+X)が heading 通りに画面へ向く値。 */
  yawRad: number
  /** 均一スケール（world単位 / モデル単位）。 */
  uniformScale: number
  /** 接地リフト（world単位）。タイヤ下端が地面(z=0相当)に一致する。 */
  liftWorld: number
  /** 出力キャンバスの画素サイズ。 */
  widthPx: number
  heightPx: number
  /** 設計pxでのスプライト中心（画面座標、原点=接地点の3D原点投影）。 */
  centerScreenDesign: { x: number; y: number }
  halfWidthDesign: number
  halfHeightDesign: number
  /** 深度の半範囲（world単位）。bbox中心まわりの最大 |w·corner| に比例マージンを加えた値。 */
  halfDepthWorld: number
  /** bbox中心の深度（w·center、three world座標）。clipZ の中心。 */
  centerDepthWorld: number
}

export type ShuttleGlbPlacement = {
  headingRad: number
  yawRad: number
  uniformScale: number
  liftWorld: number
  /** 前方軸の画面上長さ（設計px）。 */
  forwardScreenLengthPx: number
  /** 側方軸の画面上長さ（設計px）。groundWidthPx と一致する。 */
  sideScreenLengthPx: number
}

/**
 * 描画バックエンド。製品既定は three/WebGL（createThreeShuttleGlbBackend）。
 * テストではフェイクを注入する。model は不透明ハンドルとして扱う。
 */
export type ShuttleGlbBackend = {
  load: (url: string) => Promise<{ model: unknown; bbox: ShuttleGlbModelBBox }>
  render: (model: unknown, request: ShuttleGlbRenderRequest) => HTMLCanvasElement | null
  disposeModel?: (model: unknown) => void
  dispose: () => void
}

export type ShuttleGlbRenderer = {
  load: (url: string) => Promise<ShuttleGlbStateSnapshot>
  renderBus: (
    headingRad: number,
    groundWidthPx: number,
    screenScale: number,
  ) => HTMLCanvasElement | null
  dispose: () => void
  getState: () => ShuttleGlbStateSnapshot
}

// ---------------------------------------------------------------------------
// 純粋な投影・配置計算（WebGL不要。テスト可能）
// ---------------------------------------------------------------------------

/** 地上写像 M = R(φ) * [[s cosθ, -s sinθ], [-s tilt sinθ, -s tilt cosθ]]。行=画面(x,y下向き)。 */
export function shuttleGlbMapMatrix(): [[number, number], [number, number]] {
  const { thetaDeg, tilt, scale, rotationDeg } = SHUTTLE_GLB_MAP_PROJECTION
  const t = (thetaDeg * Math.PI) / 180
  const r = (rotationDeg * Math.PI) / 180
  const cosT = Math.cos(t)
  const sinT = Math.sin(t)
  const cosR = Math.cos(r)
  const sinR = Math.sin(r)
  const b00 = scale * cosT
  const b01 = -scale * sinT
  const b10 = -scale * tilt * sinT
  const b11 = -scale * tilt * cosT
  return [
    [b00 * cosR - b10 * sinR, b01 * cosR - b11 * sinR],
    [b00 * sinR + b10 * cosR, b01 * sinR + b11 * cosR],
  ]
}

/** world（東・北）を設計px画面座標（y下向き）へ投影する。 */
export function shuttleGlbProjectGround(east: number, north: number): { x: number; y: number } {
  const m = shuttleGlbMapMatrix()
  return { x: m[0][0] * east + m[0][1] * north, y: m[1][0] * east + m[1][1] * north }
}

function invert2x2(m: [[number, number], [number, number]]): [[number, number], [number, number]] {
  const det = m[0][0] * m[1][1] - m[0][1] * m[1][0]
  if (!Number.isFinite(det) || det === 0) return [[1, 0], [0, 1]]
  return [
    [m[1][1] / det, -m[0][1] / det],
    [-m[1][0] / det, m[0][0] / det],
  ]
}

function sanitizeHeading(headingRad: number): number {
  return typeof headingRad === 'number' && Number.isFinite(headingRad) ? headingRad : 0
}

function sanitizeGroundWidthPx(groundWidthPx: number): number {
  return typeof groundWidthPx === 'number' && Number.isFinite(groundWidthPx) && groundWidthPx > 0
    ? groundWidthPx
    : SHUTTLE_GLB_DEFAULT_GROUND_WIDTH_PX
}

function sanitizeScreenScale(screenScale: number): number {
  if (typeof screenScale !== 'number' || !Number.isFinite(screenScale) || screenScale <= 0) return 1
  return Math.min(MAX_SCREEN_SCALE, Math.max(MIN_SCREEN_SCALE, screenScale))
}

/**
 * 画面 headingRad（y下向き atan2 系）に対して、モデル前方(+X)をその方向へ向ける
 * three Y軸 yaw（rad）。地上方向は EN = normalize(M^-1 · (cos h, sin h))、yaw = atan2(北, 東)。
 */
export function shuttleGlbYawForHeadingRad(headingRad: number): number {
  const h = sanitizeHeading(headingRad)
  const inv = invert2x2(shuttleGlbMapMatrix())
  const east = inv[0][0] * Math.cos(h) + inv[0][1] * Math.sin(h)
  const north = inv[1][0] * Math.cos(h) + inv[1][1] * Math.sin(h)
  return Math.atan2(north, east)
}

/** 地上単位方向（東・北）の画面上長さ（設計px / world単位）。 */
function groundScreenLength(east: number, north: number): number {
  const s = shuttleGlbProjectGround(east, north)
  return Math.hypot(s.x, s.y)
}

function bboxAxisSizes(bbox: ShuttleGlbModelBBox): { length: number; width: number; height: number } {
  const size = (a: number, b: number) => Math.max(0, b - a)
  return {
    length: size(bbox.minX, bbox.maxX),
    width: size(bbox.minY, bbox.maxY),
    height: size(bbox.minZ, bbox.maxZ),
  }
}

/**
 * heading / groundWidthPx / bbox から親Node配置を解く。
 * - 前方軸の地上方向 = shuttleGlbYawForHeadingRad と同じ EN 方向、側方軸 = 前方の地上直交方向。
 * - 均一スケール: 側方軸の画面上長さがちょうど groundWidthPx になる値（非正・非有限は既定幅）。
 * - 接地リフト: -bbox.minZ * scale（タイヤ下端 z=minZ を地面へ合わせる）。
 */
export function computeShuttleGlbPlacement(
  headingRad: number,
  groundWidthPx: number,
  bbox: ShuttleGlbModelBBox,
): ShuttleGlbPlacement {
  const heading = sanitizeHeading(headingRad)
  const width = sanitizeGroundWidthPx(groundWidthPx)
  const yaw = shuttleGlbYawForHeadingRad(heading)
  const fwd = { east: Math.cos(yaw), north: Math.sin(yaw) }
  const side = { east: -fwd.north, north: fwd.east }
  const sizes = bboxAxisSizes(bbox)
  const sideLenPerWorld = groundScreenLength(side.east, side.north)
  const fwdLenPerWorld = groundScreenLength(fwd.east, fwd.north)
  const uniformScale =
    sizes.width > 0 && sideLenPerWorld > 0 ? width / (sizes.width * sideLenPerWorld) : 0
  return {
    headingRad: heading,
    yawRad: yaw,
    uniformScale,
    liftWorld: -bbox.minZ * uniformScale,
    forwardScreenLengthPx: sizes.length * uniformScale * fwdLenPerWorld,
    sideScreenLengthPx: sizes.width * uniformScale * sideLenPerWorld,
  }
}

/**
 * 深度方向（three world座標の単位ベクトル）。射影行の2方向（画面x行＝M第1行、
 * 画面y行＝−M第2行＋垂直成分）の外積で、カメラへ向かう側を手前（clipZ小）にする。
 * computeShuttleGlbProjectionRows の rowZ と同一の方向を使う。
 */
export function shuttleGlbDepthDirection(): [number, number, number] {
  const m = shuttleGlbMapMatrix()
  const v1: [number, number, number] = [m[0][0], 0, -m[0][1]]
  const v2: [number, number, number] = [-m[1][0], SHUTTLE_GLB_VERTICAL_SCREEN_SCALE, m[1][1]]
  let w: [number, number, number] = [
    v1[1] * v2[2] - v1[2] * v2[1],
    v1[2] * v2[0] - v1[0] * v2[2],
    v1[0] * v2[1] - v1[1] * v2[0],
  ]
  const len = Math.hypot(w[0], w[1], w[2]) || 1
  w = [w[0] / len, w[1] / len, w[2] / len]
  if (w[2] > 0) w = [-w[0], -w[1], -w[2]]
  return w
}

/**
 * model座標の点を、配置後の three world座標（x=東, y=上, z=-北）へ写す。
 * 変換順: 均一スケール u → 接地リフト（y）→ z上向き→y上向き変換（rotation.x=-π/2:
 * (x,y,z)→(x,z,-y)）→ yaw（Y軸回転: (x,z)→(x cosA + z sinA, -x sinA + z cosA)）。
 * 実際の親Node変換と同一の式（製品バックエンド参照）。
 */
export function shuttleGlbModelPointToWorld(
  placement: ShuttleGlbPlacement,
  fx: number,
  sy: number,
  uz: number,
): [number, number, number] {
  const u = placement.uniformScale
  const px = fx * u
  const py = uz * u + placement.liftWorld
  const pz = -sy * u
  const c = Math.cos(placement.yawRad)
  const s = Math.sin(placement.yawRad)
  return [c * px + s * pz, py, -s * px + c * pz]
}

/** リフト・回転・スケール適用後のbbox8隅（three world座標）。 */
export function shuttleGlbLiftedBboxCornersWorld(
  placement: ShuttleGlbPlacement,
  bbox: ShuttleGlbModelBBox,
): Array<[number, number, number]> {
  const corners: Array<[number, number, number]> = []
  for (const fx of [bbox.minX, bbox.maxX]) {
    for (const sy of [bbox.minY, bbox.maxY]) {
      for (const uz of [bbox.minZ, bbox.maxZ]) {
        corners.push(shuttleGlbModelPointToWorld(placement, fx, sy, uz))
      }
    }
  }
  return corners
}

/**
 * bbox8隅を投影してスプライト設計サイズ・画素サイズ・深度半範囲を決める。
 * 画面座標は接地点原点（モデル原点の地上投影）の設計px系。戻り値は
 * ShuttleGlbRenderRequest のうち射影行列構築に要る部分を含む拡大版。
 */
export function computeShuttleGlbSprite(
  placement: ShuttleGlbPlacement,
  bbox: ShuttleGlbModelBBox,
  screenScale: number,
): ShuttleGlbRenderRequest & { designWidthPx: number; designHeightPx: number } {
  const scale = sanitizeScreenScale(screenScale)
  const u = placement.uniformScale
  const fwd = { east: Math.cos(placement.yawRad), north: Math.sin(placement.yawRad) }
  const side = { east: -fwd.north, north: fwd.east }
  const m = shuttleGlbMapMatrix()
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const fx of [bbox.minX, bbox.maxX]) {
    for (const sy of [bbox.minY, bbox.maxY]) {
      for (const uz of [bbox.minZ, bbox.maxZ]) {
        const east = (fx * fwd.east + sy * side.east) * u
        const north = (fx * fwd.north + sy * side.north) * u
        const up = (uz * u + placement.liftWorld) // = (uz - minZ) * u
        const sx = m[0][0] * east + m[0][1] * north
        const syDown = m[1][0] * east + m[1][1] * north - SHUTTLE_GLB_VERTICAL_SCREEN_SCALE * up
        minX = Math.min(minX, sx)
        maxX = Math.max(maxX, sx)
        minY = Math.min(minY, syDown)
        maxY = Math.max(maxY, syDown)
      }
    }
  }
  if (!Number.isFinite(minX)) {
    minX = maxX = minY = maxY = 0
  }
  const designWidthPx = Math.max(1, maxX - minX + SPRITE_PADDING_DESIGN_PX * 2)
  const designHeightPx = Math.max(1, maxY - minY + SPRITE_PADDING_DESIGN_PX * 2)
  // 画素サイズはアスペクトを保ったまま上限に収める（個別クランプで歪ませない）。
  const pixelScale = Math.min(
    scale,
    SHUTTLE_GLB_MAX_SPRITE_PX / designWidthPx,
    SHUTTLE_GLB_MAX_SPRITE_PX / designHeightPx,
  )
  // 深度半範囲: リフト済みbbox隅の w·corner を全て取り、bbox中心の深度まわりの最大偏差に
  // 比例マージン（5%＋スケール比例の微小項）を加える。原点基準の対角長では中心位置の非対称性で
  // 片側が |clipZ|=1 を超えうるため、中心基準で実測する。
  const w = shuttleGlbDepthDirection()
  const corners = shuttleGlbLiftedBboxCornersWorld(placement, bbox)
  const depths = corners.map(([x, y, z]) => w[0] * x + w[1] * y + w[2] * z)
  const centerDepthWorld = (Math.min(...depths) + Math.max(...depths)) / 2
  const maxDeviation = Math.max(...depths.map((d) => Math.abs(d - centerDepthWorld)), 0)
  const halfDepthWorld = maxDeviation * 1.05 + Math.abs(u) * 1e-3
  return {
    yawRad: placement.yawRad,
    uniformScale: u,
    liftWorld: placement.liftWorld,
    widthPx: Math.max(1, Math.round(designWidthPx * pixelScale)),
    heightPx: Math.max(1, Math.round(designHeightPx * pixelScale)),
    centerScreenDesign: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
    halfWidthDesign: designWidthPx / 2,
    halfHeightDesign: designHeightPx / 2,
    halfDepthWorld,
    centerDepthWorld,
    designWidthPx,
    designHeightPx,
  }
}

/**
 * three ビュー座標（カメラ位置 (0,0,D) を差し引いた座標）からクリップ座標への行。
 * 各行は [x係数, y係数, z係数, 定数]。three world座標は (x=東, y=上, z=-北)。
 *   rowX: (M行1・地上) / halfW … 垂直成分0
 *   rowY: (-M行2・地上 + vUp・上) / halfH … NDC上方向
 *   rowZ: rowX,rowY の3次元方向の外積（深度用）。カメラ側(+z three)を手前として負向きに揃える。
 */
export function computeShuttleGlbProjectionRows(request: {
  centerScreenDesign: { x: number; y: number }
  halfWidthDesign: number
  halfHeightDesign: number
  halfDepthWorld: number
  /** bbox中心の深度 w·center（three world座標）。省略時は world原点中心。 */
  centerDepthWorld?: number
}): { rowX: number[]; rowY: number[]; rowZ: number[] } {
  const m = shuttleGlbMapMatrix()
  const hw = request.halfWidthDesign
  const hh = request.halfHeightDesign
  const hd = request.halfDepthWorld
  const d = SHUTTLE_GLB_CAMERA_DISTANCE_WORLD
  const cx = request.centerScreenDesign.x
  const cy = request.centerScreenDesign.y
  // ビュー座標: z_view = z_world - D、北 = -z_world = -(z_view + D)
  const rowX = [m[0][0] / hw, 0, -m[0][1] / hw, (-m[0][1] * d - cx) / hw]
  const rowY = [-m[1][0] / hh, SHUTTLE_GLB_VERTICAL_SCREEN_SCALE / hh, m[1][1] / hh, (m[1][1] * d + cy) / hh]
  // 深度方向（w）と中心: clipZ = (w·p_view - w·p_view中心)/hd。
  // 中心は world bbox中心に対応する view 点で、w·p_view中心 = centerDepthWorld - w_z*D。
  const w = shuttleGlbDepthDirection()
  const centerDepth = request.centerDepthWorld ?? 0
  const rowZ = [w[0] / hd, w[1] / hd, w[2] / hd, (w[2] * d - centerDepth) / hd]
  return { rowX, rowY, rowZ }
}

// ---------------------------------------------------------------------------
// three / WebGL バックエンド（既定）
// ---------------------------------------------------------------------------

type ThreeBackendState = {
  canvas: HTMLCanvasElement
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.OrthographicCamera
  yawGroup: THREE.Group
  convertGroup: THREE.Group
  loader: GLTFLoader
}

/**
 * テクスチャのアルファ統計（min/max）。側面ロゴ等は「透明背景(alpha=0, RGB黒)＋不透明な文字色」
 * のテクスチャであり、GLB側に alphaMode/transparent の指定が無いため、そのままでは three が
 * 不透明として描き黒い帯になる。GLB自体は変更せず、レンダラ側でアルファを尊重する設定だけを付ける。
 */
export type ShuttleGlbTextureAlphaStats = { min: number; max: number }

/** 明らかに非不透明な画素を含むか（ほぼ不透明なだけのテクスチャは対象外＝不透明素材を触らない）。 */
export function shuttleGlbTextureHasAlphaVariation(stats: ShuttleGlbTextureAlphaStats | null | undefined): boolean {
  return !!stats && Number.isFinite(stats.min) && stats.min < 250
}

/**
 * テクスチャ画像のアルファ min/max を実測する（読めなければ null）。
 * 判定はマテリアル単位でキャッシュして使い回す想定。失敗時は安全側に倒してnull（＝設定しない）。
 */
export function sampleShuttleGlbTextureAlphaStats(
  texture: { image?: unknown } | null | undefined,
): ShuttleGlbTextureAlphaStats | null {
  const image = texture?.image as { width?: number; height?: number } | undefined
  if (!image || typeof image.width !== 'number' || typeof image.height !== 'number' || image.width <= 0 || image.height <= 0) {
    return null
  }
  try {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, image.width)
    canvas.height = Math.max(1, image.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(image as CanvasImageSource, 0, 0)
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let min = 255
    let max = 0
    // 1024x256 程度なので間引きつつ走査する（上限約4万点）。
    const step = Math.max(1, Math.floor((canvas.width * canvas.height) / 40000))
    for (let i = 3, n = 0; i < data.length; i += 4) {
      if (step > 1 && ++n % step !== 0) continue
      const a = data[i]
      if (a < min) min = a
      if (a > max) max = a
      if (min === 0 && max === 255) break
    }
    return { min, max }
  } catch {
    return null
  }
}

/**
 * アルファを持つ baseColorTexture のマテリアルだけに、透明背景を尊重する設定を付ける。
 * - transparent=true: 半透明な縁画素をブレンドして文字の見た目を保つ
 * - alphaTest=0.01: ほぼ完全透明な画素（背景黒）を捨て、背後の白い車体を見せる
 * - depthWrite=true: 凸な車体の表面に貼られた平面なので、ソートアーティファクトを避ける
 * 対象外のマテリアル（マップなし・完全不透明・判定不能）は一切触らない。調整したときだけ true。
 */
export function applyShuttleGlbAlphaMaterialSetup(
  material: THREE.Material,
  alphaStats?: ShuttleGlbTextureAlphaStats | null,
): boolean {
  const std = material as THREE.MeshStandardMaterial
  const map = std.map
  if (!map) return false
  const stats = alphaStats === undefined ? sampleShuttleGlbTextureAlphaStats(map) : alphaStats
  if (!shuttleGlbTextureHasAlphaVariation(stats)) return false
  std.transparent = true
  std.alphaTest = 0.01
  std.depthWrite = true
  std.needsUpdate = true
  return true
}

/**
 * シーン内マテリアルへ上記設定を一括適用する（同一テクスチャは1回だけ実測）。
 * 戻り値は「調整されたマテリアル数」。テストでは `sample` にフェイク実測を注入できる。
 */
export function applyShuttleGlbAlphaSetup(
  root: THREE.Object3D,
  sample: (texture: { image?: unknown }) => ShuttleGlbTextureAlphaStats | null =
    sampleShuttleGlbTextureAlphaStats,
): number {
  const statsByTexture = new Map<unknown, ShuttleGlbTextureAlphaStats | null>()
  const adjusted = new Set<THREE.Material>()
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      if (!mat || adjusted.has(mat)) continue
      const map = (mat as THREE.MeshStandardMaterial).map as { image?: unknown } | null | undefined
      if (!map) continue
      if (!statsByTexture.has(map)) statsByTexture.set(map, sample(map))
      if (applyShuttleGlbAlphaMaterialSetup(mat, statsByTexture.get(map))) adjusted.add(mat)
    }
  })
  return adjusted.size
}

/**
 * ミラー化している側面ロゴ面（GLBの +y 側、mesh/material名 "SoKanKan side logo right"）だけを
 * 実行時に読み直すための補正。GLBバイナリ解析による実測: この面は u が前方(+x)へ増加し
 * 画像下方向(v_img)が -z（GLB座標で下方）で、外向き法線(+y)と u×v_img が一致するため接続先の
 * 外側視点からは鏡像に見える。-y 側の面（"…left"）は既に正しく読めるため触らない。
 * 補正は「描画時テクスチャ変換のみ」: テクスチャを clone し wrapS=RepeatWrapping / repeat.x=-1 とする
 * 標準的な反転で、GLBファイル・素材内容・テクスチャ画素は一切変更しない（承認済み見た目の復元）。
 * 対象の同定は名前＋ジオメトリで行う脆弱な索引依存を避ける: メッシュ名またはマテリアル名が一致し、
 * かつ実ジオメトリの法線が +y（+y側面）を向く場合のみ。テクスチャとマテリアルは clone してから
 * 反転するので、共有されていた場合でも他方の面には影響しない。戻り値は補正したマテリアル数。
 */
export const SHUTTLE_GLB_MIRRORED_LOGO_NAME = 'SoKanKan side logo right'

function meshOutwardNormalY(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined
  if (!pos || pos.count < 3) return 0
  const p = (i: number): [number, number, number] => [pos.getX(i), pos.getY(i), pos.getZ(i)]
  // インデックス付きジオメトリでは最初の三角形の巻き方向が面の向きを表す
  const idx = geometry.index?.getX(0)
  const a = p(idx ?? 0)
  const b = p(geometry.index ? geometry.index.getX(1) : 1)
  const c = p(geometry.index ? geometry.index.getX(2) : 2)
  const u: [number, number, number] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const v: [number, number, number] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  return u[2] * v[0] - u[0] * v[2] // (u×v).y
}

/** テクスチャとマテリアルをcloneして水平反転（repeat.x=-1）したマテリアルを返す。元は不変。 */
function flipMaterialTextureX(mat: THREE.Material): THREE.Material {
  const std = mat as THREE.MeshStandardMaterial
  const flippedTexture = (std.map as THREE.Texture).clone()
  flippedTexture.wrapS = THREE.RepeatWrapping
  flippedTexture.repeat.x = -1
  flippedTexture.needsUpdate = true
  const cloned = std.clone()
  cloned.map = flippedTexture
  return cloned
}

export function applyShuttleGlbMirroredLogoCorrection(root: THREE.Object3D): number {
  let corrected = 0
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const fixOne = (mat: THREE.Material): THREE.Material => {
      const std = mat as THREE.MeshStandardMaterial
      const byName = mesh.name === SHUTTLE_GLB_MIRRORED_LOGO_NAME || std.name === SHUTTLE_GLB_MIRRORED_LOGO_NAME
      if (!byName || !std.map) return mat
      if (!(meshOutwardNormalY(mesh.geometry) > 0)) return mat // +y側面であることをジオメトリで確認
      corrected += 1
      return flipMaterialTextureX(mat)
    }
    mesh.material = Array.isArray(mesh.material) ? materials.map(fixOne) : fixOne(materials[0])
  })
  return corrected
}

/**
 * 前面行先表示（mesh/material名 "Front destination sign text"）の鏡像補正。
 * コントローラ確定事項: これは側面ロゴ補正と同種の「描画時テクスチャ変換による表示補正」であり、
 * 承認済み見た目（正面から読める行先表示）の復元を目的とする。GLBバイト列・テクスチャ画素・
 * ジオメトリは一切変更しない（実行時に texture を clone して repeat.x=-1 を付けるだけ）。
 * 実測（現行GLB）: 面は x=定数の正面（幅1.18×高さ0.25の横長）で u が +y へ増加し、正面視点で鏡像になる。
 * 対象は名前一致＋法線が +x（前方）を向くジオメトリで同定し、想定どおりちょうど1面だけを補正する想定
 * （複数一致した場合は各面を個別にclone反転し、戻り値で呼び出し側＝テストが1件であることを検証できる）。
 * テクスチャをcloneしてから反転するため、共有されていた場合でも他メッシュには影響しない。
 */
export const SHUTTLE_GLB_FRONT_SIGN_NAME = 'Front destination sign text'

function meshOutwardNormalX(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined
  if (!pos || pos.count < 3) return 0
  const p = (i: number): [number, number, number] => [pos.getX(i), pos.getY(i), pos.getZ(i)]
  const a = p(geometry.index ? geometry.index.getX(0) : 0)
  const b = p(geometry.index ? geometry.index.getX(1) : 1)
  const c = p(geometry.index ? geometry.index.getX(2) : 2)
  const u: [number, number, number] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const v: [number, number, number] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  return u[1] * v[2] - u[2] * v[1] // (u×v).x
}

export function applyShuttleGlbFrontSignCorrection(root: THREE.Object3D): number {
  let corrected = 0
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const fixOne = (mat: THREE.Material): THREE.Material => {
      const std = mat as THREE.MeshStandardMaterial
      const byName = mesh.name === SHUTTLE_GLB_FRONT_SIGN_NAME || std.name === SHUTTLE_GLB_FRONT_SIGN_NAME
      if (!byName || !std.map) return mat
      if (!(meshOutwardNormalX(mesh.geometry) > 0)) return mat // 前方(+x)を向く面であることを確認
      corrected += 1
      return flipMaterialTextureX(mat)
    }
    mesh.material = Array.isArray(mesh.material) ? materials.map(fixOne) : fixOne(materials[0])
  })
  return corrected
}

/** モデル破棄（ジオメトリ・マテリアル・テクスチャ）。クローン済みテクスチャもここで解放される。 */
export function disposeShuttleGlbObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.geometry?.dispose()
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of materials) {
      if (!mat) continue
      const std = mat as THREE.MeshStandardMaterial
      std.map?.dispose()
      mat.dispose()
    }
  })
}

/**
 * three/WebGL 製品バックエンド。レンダラは初回 load 時に遅延生成する。
 * モデルへの調整は yawGroup（yaw・均一スケール・接地リフト）と convertGroup
 * （GLBのZ上向き→three Y上向き変換: rotation.x=-π/2）の親Node変換のみ。
 */
export function createThreeShuttleGlbBackend(): ShuttleGlbBackend {
  let state: ThreeBackendState | null = null
  let modelNode: THREE.Object3D | null = null
  let backendDisposed = false
  let loadGeneration = 0

  function ensureState(): ThreeBackendState {
    if (state) return state
    const canvas = document.createElement('canvas')
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    })
    renderer.setPixelRatio(1)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.setClearColor(0x000000, 0)
    const scene = new THREE.Scene()
    // .visible側（南・上）を照らす。影は描かない（地図側の2D影は Task 2 が既存規約で描く）。
    const hemi = new THREE.HemisphereLight(0xffffff, 0x8a9484, 1.1)
    scene.add(hemi)
    const sun = new THREE.DirectionalLight(0xfff4e0, 2.0)
    sun.position.set(40, 80, 120)
    scene.add(sun)
    scene.add(sun.target)
    const fill = new THREE.DirectionalLight(0xdfeaff, 0.55)
    fill.position.set(-60, 30, -80)
    scene.add(fill)
    scene.add(fill.target)

    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000)
    camera.position.set(0, 0, SHUTTLE_GLB_CAMERA_DISTANCE_WORLD)
    camera.lookAt(0, 0, 0)

    const yawGroup = new THREE.Group()
    const convertGroup = new THREE.Group()
    convertGroup.rotation.x = -Math.PI / 2 // model (x前方,y側方,z上) → (x前方, z上, -y側方)
    yawGroup.add(convertGroup)
    scene.add(yawGroup)

    state = { canvas, renderer, scene, camera, yawGroup, convertGroup, loader: new GLTFLoader() }
    return state
  }

  return {
    async load(url: string) {
      if (backendDisposed) throw new Error('backend disposed')
      const gen = ++loadGeneration
      const s = ensureState()
      const gltf = await s.loader.loadAsync(url)
      const sceneRoot = gltf.scene
      if (backendDisposed || gen !== loadGeneration) {
        // 破棄後・後発loadに追い越された完了はシーンへ付けず即解放する（attach漏れ防止）。
        disposeShuttleGlbObject3D(sceneRoot)
        throw new Error(backendDisposed ? 'backend disposed' : 'load superseded')
      }
      // 配置済み頂点の実bbox（GLBネイティブ座標）から寸法・接地オフセットを取る。編集はしない。
      sceneRoot.updateMatrixWorld(true)
      const box = new THREE.Box3().setFromObject(sceneRoot)
      const bbox: ShuttleGlbModelBBox = {
        minX: box.min.x,
        maxX: box.max.x,
        minY: box.min.y,
        maxY: box.max.y,
        minZ: box.min.z,
        maxZ: box.max.z,
      }
      if (
        ![bbox.minX, bbox.maxX, bbox.minY, bbox.maxY, bbox.minZ, bbox.maxZ].every(Number.isFinite) ||
        bbox.maxX <= bbox.minX ||
        bbox.maxY <= bbox.minY ||
        bbox.maxZ <= bbox.minZ
      ) {
        disposeShuttleGlbObject3D(sceneRoot)
        throw new Error('GLBのbboxが不正です')
      }
      // +y側面ロゴだけはGLB側のUV配置により外側から鏡像に見えるため、テクスチャをcloneして
      // 実行時に反転する（GLBバイナリ・画素は不変。詳細は applyShuttleGlbMirroredLogoCorrection）。
      applyShuttleGlbMirroredLogoCorrection(sceneRoot)
      // 前面行先表示も正面視点で鏡像になるため、同じく描画時テクスチャ反転で補正する（GLB不変）。
      applyShuttleGlbFrontSignCorrection(sceneRoot)
      // 側面ロゴ等は透明背景テクスチャ（alpha=0・RGB黒）だが GLB に alphaMode が無いため、
      // そのままでは黒帯になる。テクスチャ内容・色は変えず、アルファを持つマテリアルだけ
      // transparent/alphaTest/depthWrite を設定して本来の見た目（白車体に紺ロゴ）に戻す。
      applyShuttleGlbAlphaSetup(sceneRoot)
      sceneRoot.traverse((obj) => {
        // 射影行列を直接設定するため標準のフラスタム判定に頼らない。
        obj.frustumCulled = false
      })
      if (modelNode) {
        s.convertGroup.remove(modelNode)
        disposeShuttleGlbObject3D(modelNode)
      }
      modelNode = sceneRoot
      s.convertGroup.add(sceneRoot)
      return { model: sceneRoot, bbox }
    },

    render(model: unknown, request: ShuttleGlbRenderRequest) {
      const s = state
      if (!s || modelNode === null || model !== modelNode) return null
      s.yawGroup.rotation.y = request.yawRad
      s.yawGroup.scale.setScalar(request.uniformScale)
      s.yawGroup.position.set(0, request.liftWorld, 0)

      const rows = computeShuttleGlbProjectionRows(request)
      const proj = new THREE.Matrix4().set(
        rows.rowX[0], rows.rowX[1], rows.rowX[2], rows.rowX[3],
        rows.rowY[0], rows.rowY[1], rows.rowY[2], rows.rowY[3],
        rows.rowZ[0], rows.rowZ[1], rows.rowZ[2], rows.rowZ[3],
        0, 0, 0, 1,
      )
      s.camera.projectionMatrix.copy(proj)
      s.camera.projectionMatrixInverse.copy(proj).invert()
      s.camera.matrixWorldAutoUpdate = false
      s.camera.updateMatrixWorld(true)

      s.renderer.setSize(request.widthPx, request.heightPx, false)
      s.renderer.render(s.scene, s.camera)

      // 戻り値は毎回新しいコピー。呼び出し側は次回 renderBus まで保持し続けられる。
      const out = document.createElement('canvas')
      out.width = request.widthPx
      out.height = request.heightPx
      const ctx = out.getContext('2d')
      if (!ctx) return null
      ctx.clearRect(0, 0, out.width, out.height)
      ctx.drawImage(s.canvas, 0, 0)
      return out
    },

    disposeModel(model: unknown) {
      // 破棄後（state=null）でも保持中のモデルは解放できるよう、state有無で早期returnしない。
      if (modelNode === null || model !== modelNode) return
      state?.convertGroup.remove(modelNode)
      disposeShuttleGlbObject3D(modelNode)
      modelNode = null
    },

    dispose() {
      if (backendDisposed) return
      backendDisposed = true
      loadGeneration += 1
      if (modelNode) {
        state?.convertGroup.remove(modelNode)
        disposeShuttleGlbObject3D(modelNode)
        modelNode = null
      }
      state?.renderer.dispose()
      state = null
    },
  }
}

// ---------------------------------------------------------------------------
// 状態機械（バックエンド非依存）
// ---------------------------------------------------------------------------

export type ShuttleGlbRendererOptions = {
  /** 描画バックエンド。省略時は three/WebGL 製品バックエンドを遅延生成する。 */
  backend?: ShuttleGlbBackend
}

export function createShuttleGlbRenderer(
  options: ShuttleGlbRendererOptions = {},
): ShuttleGlbRenderer {
  const injected = options.backend
  let backend: ShuttleGlbBackend | null = injected ?? null
  let snapshot: ShuttleGlbStateSnapshot = { state: 'idle', error: null, url: null }
  let model: unknown = null
  let bbox: ShuttleGlbModelBBox | null = null
  let disposed = false
  let generation = 0
  let inFlight: Promise<ShuttleGlbStateSnapshot> | null = null

  function ensureBackend(): ShuttleGlbBackend {
    if (!backend) backend = createThreeShuttleGlbBackend()
    return backend
  }

  function disposeModelQuietly(m: unknown, b: ShuttleGlbBackend | null = backend): void {
    if (m === null || m === undefined) return
    try {
      // load開始時に捕捉したバックエンドを明示的に使う（disposeで backend=null にした後でも
      // 飛行中loadの完了モデルを解放できるようにする）。
      b?.disposeModel?.(m)
    } catch {
      // 破棄失敗で状態遷移を妨げない
    }
  }

  function load(url: string): Promise<ShuttleGlbStateSnapshot> {
    if (disposed) {
      snapshot = { state: 'error', error: 'renderer disposed', url: snapshot.url }
      return Promise.resolve({ ...snapshot })
    }
    const target = typeof url === 'string' ? url.trim() : ''
    if (!target) {
      snapshot = { state: 'error', error: 'empty GLB url', url: snapshot.url }
      return Promise.resolve({ ...snapshot })
    }
    if (snapshot.state === 'ready' && snapshot.url === target && model !== null) {
      return Promise.resolve({ ...snapshot })
    }
    if (snapshot.state === 'loading' && snapshot.url === target && inFlight) {
      return inFlight
    }
    const gen = ++generation
    snapshot = { state: 'loading', error: null, url: target }
    const previousModel = model
    model = null
    bbox = null
    const backendForLoad = ensureBackend()
    let task!: Promise<ShuttleGlbStateSnapshot>
    task = (async (): Promise<ShuttleGlbStateSnapshot> => {
      try {
        const loaded = await backendForLoad.load(target)
        if (gen !== generation || disposed) {
          // 後発の load / dispose に負けた完了は破棄する（古いモデルで上書きしない）。
          disposeModelQuietly(loaded.model, backendForLoad)
          return { ...snapshot }
        }
        disposeModelQuietly(previousModel, backendForLoad)
        model = loaded.model
        bbox = loaded.bbox
        snapshot = { state: 'ready', error: null, url: target }
      } catch (err) {
        if (gen === generation && !disposed) {
          disposeModelQuietly(previousModel, backendForLoad)
          snapshot = {
            state: 'error',
            error: err instanceof Error ? err.message : String(err),
            url: target,
          }
        } else {
          disposeModelQuietly(previousModel, backendForLoad)
        }
      } finally {
        if (inFlight === task) inFlight = null
      }
      return { ...snapshot }
    })()
    inFlight = task
    return task
  }

  function renderBus(
    headingRad: number,
    groundWidthPx: number,
    screenScale: number,
  ): HTMLCanvasElement | null {
    if (disposed || snapshot.state !== 'ready' || model === null || !bbox) return null
    // readyでモデル保持中の描画失敗（例外・nullキャンバス・不正スケール）は error とし、
    // 保持モデルを解放する。null が正当なのは pre-ready / post-dispose のみ（上記ガード）。
    const failRender = (message: string): null => {
      const held = model
      snapshot = { state: 'error', error: message, url: snapshot.url }
      model = null
      bbox = null
      disposeModelQuietly(held)
      return null
    }
    try {
      const placement = computeShuttleGlbPlacement(headingRad, groundWidthPx, bbox)
      if (!(placement.uniformScale > 0) || !Number.isFinite(placement.uniformScale)) {
        return failRender('invalid uniform scale')
      }
      const sprite = computeShuttleGlbSprite(placement, bbox, screenScale)
      const request: ShuttleGlbRenderRequest = {
        yawRad: sprite.yawRad,
        uniformScale: sprite.uniformScale,
        liftWorld: sprite.liftWorld,
        widthPx: sprite.widthPx,
        heightPx: sprite.heightPx,
        centerScreenDesign: sprite.centerScreenDesign,
        halfWidthDesign: sprite.halfWidthDesign,
        halfHeightDesign: sprite.halfHeightDesign,
        halfDepthWorld: sprite.halfDepthWorld,
        centerDepthWorld: sprite.centerDepthWorld,
      }
      const canvas = ensureBackend().render(model, request)
      if (!canvas) return failRender('backend returned no canvas')
      return canvas
    } catch (err) {
      return failRender(err instanceof Error ? err.message : String(err))
    }
  }

  function dispose(): void {
    if (disposed) return
    disposed = true
    generation += 1
    const m = model
    model = null
    bbox = null
    inFlight = null
    snapshot = { state: 'idle', error: null, url: snapshot.url }
    const b = backend
    disposeModelQuietly(m, b)
    try {
      b?.dispose()
    } catch {
      // 破棄失敗を伝播させない
    }
    backend = null
  }

  return {
    load,
    renderBus,
    dispose,
    getState: () => ({ ...snapshot }),
  }
}
