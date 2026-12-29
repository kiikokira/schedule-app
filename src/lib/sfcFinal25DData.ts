// Phase 3-C 最終2.5Dマップ（B案）のビルド済みJSONデータ型・検証・読込。
// 実行時にSVGを解析・再構築しない。完成済みJSONをそのまま検証して使う。
// 形状・投影パラメータ・高さ・施設ID/状態は変更しない。

import type { Final25DProjectionParams } from './sfcFinal25DProjection'
import {
  BUILDING_ENTITY_CATEGORY_LABELS,
  CONFIRMED_BUILDING_FACILITIES,
  SFC_BUILDING_MASTER,
  getBuildingMasterEntry,
  type BuildingEntityCategory,
  type BuildingPhotoRecord,
  type ConfirmationStatus,
} from './sfcBuildingMaster'
import {
  PHASE10_AREA_LABELS,
  PHASE10_POLICY,
  type Phase10LabelKind,
} from './sfcLabelPolicy'
import { SHUTTLE_STOPS } from './sfcShuttleRoute'

export {
  CONFIRMED_BUILDING_FACILITIES,
  CONFIRMED_FACILITY_NAMES,
} from './sfcBuildingMaster'

/** Viteアセットとして解決した建物写真URL（basename→URL）。ページのURLパスに依存せず確実に解決する。 */
const SFC_BUILDING_PHOTO_ASSETS: Readonly<Record<string, string>> = (() => {
  const raw = import.meta.glob('../assets/sfc-buildings/*.webp', {
    eager: true,
    query: '?url',
    import: 'default',
  }) as Record<string, string>
  const map: Record<string, string> = {}
  for (const [path, url] of Object.entries(raw)) {
    const basename = path.split('/').pop()
    if (basename) map[basename] = url
  }
  return map
})()

export type Final25DGroundShape = { d: string; fill: string }
export type Final25DBackground = { rect: [number, number, number, number]; fill: string }

export type Final25DLabel = {
  facility: string
  text: string
  x: number
  y: number
  anchor: string
  fontSize: number
  fontWeight: number
  fill: string
  halo: string
  haloWidth: number
  /** Phase 9/10: ラベル対象建物を特定する内部ID（表示名ではない）。エリア・候補施設ラベルは持たない。 */
  buildingId?: string
  /** Phase 10: ラベル種別（表示スタイル・優先順位に使う）。 */
  labelKind?: Phase10LabelKind
  /** Phase 10: 施設群・エリア・候補施設ラベルの定義ID。 */
  areaId?: string
}

export type Final25DBuildingStatus = 'verified' | 'provisional' | 'unassigned'

export type Final25DBuilding = {
  bid: string
  facilityId: string | null
  facilityStatus: Final25DBuildingStatus
  geometryConfidence: string
  height: { pt: number; type: string }
  colors: { roof: string; wall: string; band: string; stroke: string; strokeWidth: number }
  shadow: { dx: number; dy: number; opacity: number; color: string }
  walls: string[]
  bands: string[]
  roofs: string[]
  planeFootprint: [number, number][][]
}

export type Final25DFacilityItem = {
  poiId: string | null
  facility: string | null
  status: string | null
  fill: string
  paths: string[]
}

export type Final25DMapData = {
  meta: {
    name: string
    version: string
    source: string
    canvas: { w: number; h: number }
    projection: {
      design: string
      type: string
      params: Final25DProjectionParams
      forward: string
      inverse: string
      [key: string]: unknown
    }
    layers?: Record<string, unknown>
    coordinateSpaces?: Record<string, unknown>
    tapFormula?: string
    [key: string]: unknown
  }
  ground: {
    background: Final25DBackground
    green_areas: Final25DGroundShape[]
    roads: Final25DGroundShape[]
    paths: Final25DGroundShape[]
    water: Final25DGroundShape[]
    sports_facilities: Final25DGroundShape[]
  }
  equipmentLayers: {
    accessibility: { paths: Final25DGroundShape[] }
    direction_markers: { paths: Final25DGroundShape[] }
    facilities: { items: Final25DFacilityItem[] }
  }
  shadows: {
    defaultVisible: boolean
    color: string
    opacity: number
    paths: { bid: string; d: string }[]
  }
  buildings: Final25DBuilding[]
  labels: { detail: Final25DLabel[]; overview: Final25DLabel[] }
  devBnumbers: { bid: string; x: number; y: number }[]
}

/**
 * Phase 7 の production map JSON が保持する検証済み7施設の正式名称。
 * JSON ラベル検証はこの7施設を正とする（production JSON は Phase 8 でも変更しない）。
 * 画面表示の確認済み名称は Phase 8 マスターの CONFIRMED_FACILITY_NAMES（15施設）を使う。
 */
export const OFFICIAL_FACILITY_NAMES: Readonly<Record<string, string>> = {
  omega: 'Ω館',
  mu: 'Μ館',
  tau: 'τ館',
  psi: 'Ψ棟',
  phi: 'Φ棟',
  gamma: 'Γ館',
  nursing: '看護医療学部棟',
}

export type OfficialFacilityId = 'omega' | 'mu' | 'tau' | 'psi' | 'phi' | 'gamma' | 'nursing'

/**
 * Phase 2-E で確認済みの建物→施設の一次対応（markerInside）。
 * 最終JSONの facilityStatus/facilityId には既知の不整合（B048/B041 が provisional、
 * B017 が psi）があるため、施設ID解決ではこの対応を最優先する。
 */
export const PHASE2E_VERIFIED_BUILDING_FACILITIES: Readonly<Record<string, OfficialFacilityId>> = {
  B048: 'omega',
  B041: 'mu',
  B013: 'tau',
  B007: 'psi',
  B017: 'phi',
  B039: 'gamma',
  B080: 'nursing',
}

export const FINAL25D_DATA_VERSION = 'phase3c-final-20261224-official-orientation'

type Rec = Record<string, unknown>

function isRec(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function fail(message: string): never {
  throw new Error(`2.5D地図データが不正です: ${message}`)
}

function rec(v: unknown, path: string): Rec {
  if (!isRec(v)) fail(`${path} がオブジェクトではありません`)
  return v
}

function arr(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) fail(`${path} が配列ではありません`)
  return v
}

function str(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(`${path} が文字列ではありません`)
  return v
}

function nonEmptyStr(v: unknown, path: string): string {
  const s = str(v, path)
  if (s.trim().length === 0) fail(`${path} が空です`)
  return s
}

function num(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(`${path} が有限数ではありません`)
  return v
}

function nullableStr(v: unknown, path: string): string | null {
  if (v === null || v === undefined) return null
  return str(v, path)
}

function validateShapes(v: unknown, path: string): void {
  const list = arr(v, path)
  list.forEach((item, i) => {
    const r = rec(item, `${path}[${i}]`)
    nonEmptyStr(r.d, `${path}[${i}].d`)
    str(r.fill, `${path}[${i}].fill`)
  })
}

function validateLabel(v: unknown, path: string): { facility: string; text: string } {
  const r = rec(v, path)
  const facility = str(r.facility, `${path}.facility`)
  const text = str(r.text, `${path}.text`)
  if (!Object.prototype.hasOwnProperty.call(OFFICIAL_FACILITY_NAMES, facility)) {
    fail(`${path}.facility (${facility}) は検証済み7施設ではありません`)
  }
  if (OFFICIAL_FACILITY_NAMES[facility] !== text) {
    fail(`${path}.text (${text}) が正式名称と一致しません`)
  }
  if (/^B\d{3}$/.test(text)) fail(`${path}.text に開発者向け番号が含まれています`)
  num(r.x, `${path}.x`)
  num(r.y, `${path}.y`)
  str(r.anchor, `${path}.anchor`)
  num(r.fontSize, `${path}.fontSize`)
  num(r.fontWeight, `${path}.fontWeight`)
  str(r.fill, `${path}.fill`)
  str(r.halo, `${path}.halo`)
  num(r.haloWidth, `${path}.haloWidth`)
  return { facility, text }
}

/**
 * JSONを検証し、型付きデータとして返す（内容は一切書き換えない）。
 * 建物80棟・屋根81輪郭・影・投影パラメータ・逆変換式・設備レイヤー・ラベル・検証済み施設名を確認する。
 */
export function validateFinal25DMapData(raw: unknown): Final25DMapData {
  const root = rec(raw, 'root')
  const meta = rec(root.meta, 'meta')
  str(meta.name, 'meta.name')
  str(meta.version, 'meta.version')
  str(meta.source, 'meta.source')

  const canvasRaw = rec(meta.canvas, 'meta.canvas')
  const canvasW = num(canvasRaw.w, 'meta.canvas.w')
  const canvasH = num(canvasRaw.h, 'meta.canvas.h')
  if (canvasW <= 0 || canvasH <= 0) fail('meta.canvas が正のサイズではありません')

  const projection = rec(meta.projection, 'meta.projection')
  str(projection.design, 'meta.projection.design')
  str(projection.type, 'meta.projection.type')
  nonEmptyStr(projection.forward, 'meta.projection.forward')
  nonEmptyStr(projection.inverse, 'meta.projection.inverse')
  const params = rec(projection.params, 'meta.projection.params')
  const theta = num(params.theta_deg, 'meta.projection.params.theta_deg')
  const tilt = num(params.tilt, 'meta.projection.params.tilt')
  const scale = num(params.scale, 'meta.projection.params.scale')
  if (theta !== -12) fail(`rotation theta が -12° ではありません (${theta})`)
  if (tilt !== 0.78) fail(`tilt が 0.78 ではありません (${tilt})`)
  if (scale !== 2) fail(`scale が 2.0 ではありません (${scale})`)
  const screenRotation = num(params.rotation_deg, 'meta.projection.params.rotation_deg')
  if (Math.abs(screenRotation - 74.7565535803123) > 1e-6) {
    fail(`画面回転が公式構内図の標準向きではありません (${screenRotation})`)
  }
  const origin = rec(params.origin, 'meta.projection.params.origin')
  num(origin.ox, 'meta.projection.params.origin.ox')
  num(origin.oy, 'meta.projection.params.origin.oy')
  const pCanvas = rec(params.canvas, 'meta.projection.params.canvas')
  if (num(pCanvas.w, 'meta.projection.params.canvas.w') !== canvasW || num(pCanvas.h, 'meta.projection.params.canvas.h') !== canvasH) {
    fail('meta.canvas と projection.params.canvas が一致しません')
  }

  const ground = rec(root.ground, 'ground')
  const bg = rec(ground.background, 'ground.background')
  const bgRect = arr(bg.rect, 'ground.background.rect')
  if (bgRect.length !== 4) fail('ground.background.rect は4要素である必要があります')
  bgRect.forEach((v, i) => num(v, `ground.background.rect[${i}]`))
  str(bg.fill, 'ground.background.fill')
  validateShapes(ground.green_areas, 'ground.green_areas')
  validateShapes(ground.roads, 'ground.roads')
  validateShapes(ground.paths, 'ground.paths')
  validateShapes(ground.water, 'ground.water')
  validateShapes(ground.sports_facilities, 'ground.sports_facilities')

  const eq = rec(root.equipmentLayers, 'equipmentLayers')
  const accessibility = rec(eq.accessibility, 'equipmentLayers.accessibility')
  validateShapes(accessibility.paths, 'equipmentLayers.accessibility.paths')
  if (arr(accessibility.paths, 'equipmentLayers.accessibility.paths').length === 0) {
    fail('accessibility レイヤーが空です')
  }
  const direction = rec(eq.direction_markers, 'equipmentLayers.direction_markers')
  validateShapes(direction.paths, 'equipmentLayers.direction_markers.paths')
  if (arr(direction.paths, 'equipmentLayers.direction_markers.paths').length === 0) {
    fail('direction_markers レイヤーが空です')
  }
  const facilities = rec(eq.facilities, 'equipmentLayers.facilities')
  const facilityItems = arr(facilities.items, 'equipmentLayers.facilities.items')
  if (facilityItems.length === 0) fail('facilities レイヤーが空です')
  facilityItems.forEach((item, i) => {
    const r = rec(item, `equipmentLayers.facilities.items[${i}]`)
    nullableStr(r.poiId, `equipmentLayers.facilities.items[${i}].poiId`)
    nullableStr(r.facility, `equipmentLayers.facilities.items[${i}].facility`)
    nullableStr(r.status, `equipmentLayers.facilities.items[${i}].status`)
    str(r.fill, `equipmentLayers.facilities.items[${i}].fill`)
    const paths = arr(r.paths, `equipmentLayers.facilities.items[${i}].paths`)
    if (paths.length === 0) fail(`equipmentLayers.facilities.items[${i}].paths が空です`)
    paths.forEach((p, j) => nonEmptyStr(p, `equipmentLayers.facilities.items[${i}].paths[${j}]`))
  })

  // 建物80棟
  const buildingsRaw = arr(root.buildings, 'buildings')
  if (buildingsRaw.length !== 80) fail(`buildings は80棟である必要があります (${buildingsRaw.length})`)
  const bids = new Set<string>()
  let roofRingCount = 0
  let footprintRingCount = 0
  const verifiedIds = new Set<string>()
  buildingsRaw.forEach((item, i) => {
    const path = `buildings[${i}]`
    const b = rec(item, path)
    const bid = nonEmptyStr(b.bid, `${path}.bid`)
    if (bids.has(bid)) fail(`${path}.bid (${bid}) が重複しています`)
    bids.add(bid)
    const facilityId = b.facilityId === null ? null : str(b.facilityId, `${path}.facilityId`)
    const status = str(b.facilityStatus, `${path}.facilityStatus`)
    if (status !== 'verified' && status !== 'provisional' && status !== 'unassigned') {
      fail(`${path}.facilityStatus が想定外です (${status})`)
    }
    if (status === 'verified') {
      if (!facilityId) fail(`${path}: verified なのに facilityId がありません`)
      if (!Object.prototype.hasOwnProperty.call(OFFICIAL_FACILITY_NAMES, facilityId)) {
        fail(`${path}: verified 施設ID (${facilityId}) が検証済み7施設にありません`)
      }
      verifiedIds.add(facilityId)
    }
    str(b.geometryConfidence, `${path}.geometryConfidence`)
    const height = rec(b.height, `${path}.height`)
    num(height.pt, `${path}.height.pt`)
    const heightType = str(height.type, `${path}.height.type`)
    if (heightType !== 'decorative') fail(`${path}.height.type が decorative ではありません (${heightType})`)

    const colors = rec(b.colors, `${path}.colors`)
    str(colors.roof, `${path}.colors.roof`)
    str(colors.wall, `${path}.colors.wall`)
    str(colors.band, `${path}.colors.band`)
    str(colors.stroke, `${path}.colors.stroke`)
    num(colors.strokeWidth, `${path}.colors.strokeWidth`)

    const shadow = rec(b.shadow, `${path}.shadow`)
    num(shadow.dx, `${path}.shadow.dx`)
    num(shadow.dy, `${path}.shadow.dy`)
    num(shadow.opacity, `${path}.shadow.opacity`)
    str(shadow.color, `${path}.shadow.color`)

    const walls = arr(b.walls, `${path}.walls`)
    if (walls.length === 0) fail(`${path}.walls が空です`)
    walls.forEach((d, j) => nonEmptyStr(d, `${path}.walls[${j}]`))
    const bands = arr(b.bands, `${path}.bands`)
    if (bands.length === 0) fail(`${path}.bands が空です`)
    bands.forEach((d, j) => nonEmptyStr(d, `${path}.bands[${j}]`))
    const roofs = arr(b.roofs, `${path}.roofs`)
    if (roofs.length === 0) fail(`${path}.roofs が空です`)
    roofs.forEach((d, j) => nonEmptyStr(d, `${path}.roofs[${j}]`))
    roofRingCount += roofs.length

    const fp = arr(b.planeFootprint, `${path}.planeFootprint`)
    if (fp.length === 0) fail(`${path}.planeFootprint が空です`)
    footprintRingCount += fp.length
    fp.forEach((ringRaw, r) => {
      const ring = arr(ringRaw, `${path}.planeFootprint[${r}]`)
      if (ring.length < 3) fail(`${path}.planeFootprint[${r}] の頂点が3未満です`)
      ring.forEach((ptRaw, k) => {
        const pt = arr(ptRaw, `${path}.planeFootprint[${r}][${k}]`)
        if (pt.length !== 2) fail(`${path}.planeFootprint[${r}][${k}] が[x,y]ではありません`)
        num(pt[0], `${path}.planeFootprint[${r}][${k}][0]`)
        num(pt[1], `${path}.planeFootprint[${r}][${k}][1]`)
      })
    })
  })
  if (roofRingCount !== 81) fail(`屋根輪郭が81ではありません (${roofRingCount})`)
  if (footprintRingCount !== 81) fail(`平面フットプリント輪郭が81ではありません (${footprintRingCount})`)

  // 影
  const shadows = rec(root.shadows, 'shadows')
  if (typeof shadows.defaultVisible !== 'boolean') fail('shadows.defaultVisible が真偽値ではありません')
  str(shadows.color, 'shadows.color')
  num(shadows.opacity, 'shadows.opacity')
  const shadowPaths = arr(shadows.paths, 'shadows.paths')
  if (shadowPaths.length === 0) fail('shadows.paths が空です')
  shadowPaths.forEach((item, i) => {
    const r = rec(item, `shadows.paths[${i}]`)
    const bid = nonEmptyStr(r.bid, `shadows.paths[${i}].bid`)
    if (!bids.has(bid)) fail(`shadows.paths[${i}].bid (${bid}) が建物に存在しません`)
    nonEmptyStr(r.d, `shadows.paths[${i}].d`)
  })

  // ラベル（検証済み7施設のみ・開発者番号なし）
  const labels = rec(root.labels, 'labels')
  const detailRaw = arr(labels.detail, 'labels.detail')
  if (detailRaw.length !== 7) fail(`labels.detail は7件である必要があります (${detailRaw.length})`)
  const detailSeen = new Set<string>()
  detailRaw.forEach((item, i) => {
    const l = validateLabel(item, `labels.detail[${i}]`)
    if (detailSeen.has(l.facility)) fail(`labels.detail の施設 (${l.facility}) が重複しています`)
    detailSeen.add(l.facility)
  })
  for (const id of Object.keys(OFFICIAL_FACILITY_NAMES)) {
    if (!detailSeen.has(id)) fail(`labels.detail に検証済み施設 (${id}) がありません`)
  }
  const overviewRaw = arr(labels.overview, 'labels.overview')
  if (overviewRaw.length !== 4) fail(`labels.overview は4件である必要があります (${overviewRaw.length})`)
  overviewRaw.forEach((item, i) => {
    const l = validateLabel(item, `labels.overview[${i}]`)
    if (!detailSeen.has(l.facility)) fail(`labels.overview の施設 (${l.facility}) が detail にありません`)
  })

  // 開発者向け番号（通常表示には出さない）
  const dev = arr(root.devBnumbers, 'devBnumbers')
  if (dev.length !== 80) fail(`devBnumbers は80件である必要があります (${dev.length})`)
  dev.forEach((item, i) => {
    const r = rec(item, `devBnumbers[${i}]`)
    const bid = nonEmptyStr(r.bid, `devBnumbers[${i}].bid`)
    if (!bids.has(bid)) fail(`devBnumbers[${i}].bid (${bid}) が建物に存在しません`)
    num(r.x, `devBnumbers[${i}].x`)
    num(r.y, `devBnumbers[${i}].y`)
  })

  // verifiedIds は検証用（未使用警告を避けるため参照）
  void verifiedIds

  return raw as unknown as Final25DMapData
}

/** ビルド済みJSONをローカルの public/maps から取得し検証する（SVGは実行時に読まない）。 */
export async function loadFinal25DMapData(): Promise<Final25DMapData> {
  const res = await fetch(`${import.meta.env.BASE_URL}maps/sfc-final-2.5d.json?v=${FINAL25D_DATA_VERSION}`)
  if (!res.ok) throw new Error(`2.5D地図データの取得に失敗しました (${res.status})`)
  const raw: unknown = await res.json()
  return validateFinal25DMapData(raw)
}

export type Final25DBuildingField = {
  label: string
  value: string
  scope?: 'individual' | 'group' | 'building' | 'source'
  confidence?: string
  linkUrl?: string
}

export type Final25DBuildingPhotoMode =
  | 'local_image'
  | 'group_local_image'
  | 'official_photo_link'
  | 'group_photo_link'
  | 'no_photo'
  | 'non_building'

export type Final25DSourceLink = {
  name: string
  url: string
}

const PHOTO_CATEGORY_LABELS: Readonly<Record<string, string>> = {
  individual_exterior: '外観',
  individual_interior: '内装',
  facility_group_photo: '施設群写真',
  shared_facility_photo: '共用施設写真',
  campus_overview_photo: 'キャンパス全景',
}

export type Final25DPhotoCategory = BuildingPhotoRecord['category']

export type Final25DPhotoItem = {
  url: string
  alt: string
  title: string
  attribution: string | null
  license: string | null
  sourceUrl: string | null
  category: string
  categoryLabel: string
  scope: 'individual' | 'group'
}

export type Final25DPhotoLink = {
  pageUrl: string
  title: string
  scope: 'individual' | 'group'
  category: string
  categoryLabel: string
  license: string | null
  imageUrl: string | null
}

export type Final25DBuildingInfo = {
  kind: ConfirmationStatus
  statusLabel: string
  title: string
  lines: string[]
  facilityId: string | null
  hasInformationPanel: boolean
  photoMode: Final25DBuildingPhotoMode
  photoUrl: string | null
  photoAlt: string
  photoStatus: string
  photoCategory: string | null
  photoAttribution: string | null
  photoLicense: string | null
  photoSourceUrl: string | null
  officialPhotoPageUrl: string | null
  photoGallery: Final25DPhotoItem[]
  officialPhotoLinks: Final25DPhotoLink[]
  sourceLinks: Final25DSourceLink[]
  fields: Final25DBuildingField[]
  entityCategory: BuildingEntityCategory
  entityCategoryLabel: string
}

type BuildingFacilityLookup = Pick<Final25DBuilding, 'bid' | 'facilityId' | 'facilityStatus'>

/**
 * 建物の確認済み施設IDを解決する（Phase 9 ビルディングマスターのみを正とする）。
 * 1. 公式番号マーカー内包・公式施設一覧・682a名称照合で confirmed の建物だけを返す。
 * 2. 元JSONの facilityStatus/facilityId は既知の不整合を含むためフォールバックに使わない
 *    （矛盾は building-master.json の mismatches に記録し、production JSON は変更しない）。
 * 3. 未確認・確認中の建物は null（正式施設IDは未確定）。
 */
export function resolveVerifiedFacilityIdForBuilding(b: BuildingFacilityLookup): string | null {
  if (Object.prototype.hasOwnProperty.call(CONFIRMED_BUILDING_FACILITIES, b.bid)) {
    return CONFIRMED_BUILDING_FACILITIES[b.bid]
  }
  return null
}

/** Phase 9: マスターに登録された全80棟が固有の情報パネルを持つ。 */
export function hasBuildingInformationPanel(b: BuildingFacilityLookup): boolean {
  const entry = getBuildingMasterEntry(b.bid)
  return entry !== null && entry.panelEnabled
}

function statusLabelFor(status: ConfirmationStatus): string {
  if (status === 'confirmed') return '確認済み'
  if (status === 'provisional') return '未確定（位置・候補）'
  return '未確認（非建物）'
}

function categoryLabelOf(category: BuildingEntityCategory | undefined): string {
  if (!category) return BUILDING_ENTITY_CATEGORY_LABELS.unknown
  return BUILDING_ENTITY_CATEGORY_LABELS[category] ?? BUILDING_ENTITY_CATEGORY_LABELS.unknown
}

function sourceLinksOf(entry: NonNullable<ReturnType<typeof getBuildingMasterEntry>>): Final25DSourceLink[] {
  const links: Final25DSourceLink[] = []
  const seen = new Set<string>()
  for (const record of entry.sourceRecords) {
    const url = record.url
    if (!url || !/^https:\/\//.test(url) || seen.has(url)) continue
    seen.add(url)
    links.push({ name: record.name, url })
  }
  return links
}

function isConfirmedPhotoRecord(record: BuildingPhotoRecord): boolean {
  return record.targetConfidence !== 'provisional'
}

/**
 * マスターJSONの写真URLは `/images/...` 絶対パスであり、そのままでは
 * サブパス配信（GitHub Pages の `<repo>/`、vite base `./`）で404になる。
 * 建物写真（`/images/sfc-buildings/<name>`）は Vite アセット解決した
 * モジュール相対URLを basename で引き、ページのURLパスに依存しない。
 * マップに無い場合のみ従来どおり配信ベース（import.meta.env.BASE_URL）相対化
 * （`./` → `./images/...`、テスト環境の `/` → `/images/...`）へフォールバックする。
 * 外部URL（https:・//始まり）は変更しない。
 */
function resolveBaseRelativePhotoUrl(url: string | null | undefined): string | null {
  if (!url) return null
  if (!url.startsWith('/') || url.startsWith('//')) return url
  if (url.startsWith('/images/sfc-buildings/')) {
    const basename = url.split('/').pop()
    const mapped = basename ? SFC_BUILDING_PHOTO_ASSETS[basename] : undefined
    if (mapped) return mapped
  }
  const base = import.meta.env.BASE_URL || '/'
  const normalizedBase = base.endsWith('/') ? base : `${base}/`
  return `${normalizedBase}${url.slice(1)}`
}

function photoModeOf(
  entry: NonNullable<ReturnType<typeof getBuildingMasterEntry>>,
  isNonBuilding: boolean,
): Final25DBuildingPhotoMode {
  if (isNonBuilding) return 'non_building'
  if (entry.photo.url && entry.individualPhotos.some((p) => p.adopted && p.url === entry.photo.url)) {
    return 'local_image'
  }
  if (entry.photo.url && entry.groupPhotos.some((p) => p.adopted && p.url === entry.photo.url)) {
    return 'group_local_image'
  }
  if (entry.individualPhotos.some(isConfirmedPhotoRecord)) return 'official_photo_link'
  if (entry.groupPhotos.some(isConfirmedPhotoRecord)) return 'group_photo_link'
  return 'no_photo'
}

function normalizeConciseText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function conciseOverview(entry: NonNullable<ReturnType<typeof getBuildingMasterEntry>>): string | null {
  const raw = entry.individualOverview || entry.groupOverview || entry.overview
  const normalized = normalizeConciseText(raw).replace(/^公式キャンパスマップNo\.\d+の/, '')
  const text = normalizeConciseText(normalized)
  return text.length > 0 ? text : null
}

function conciseGroupName(entry: NonNullable<ReturnType<typeof getBuildingMasterEntry>>): string | null {
  const group = normalizeConciseText(entry.facilityGroupName)
  if (!group) return null
  if (group === entry.displayName || group.includes(entry.displayName)) return null
  return group
}

function conciseEquipment(entry: NonNullable<ReturnType<typeof getBuildingMasterEntry>>): string | null {
  const items = entry.individualEquipment.length > 0 ? entry.individualEquipment : entry.groupEquipment
  if (items.length === 0) return null
  const text = normalizeConciseText(items.join(' / '))
  return text.length > 0 ? text : null
}

/**
 * 施設詳細パネル用の表示内容（マスターに存在する実在データのみ）。
 * Phase 11 では全80棟が固有の表示名・情報パネルを持ち、
 * 個別情報と施設群情報をスコープ付きで区別する。
 * 未確認・非建物の情報は捏造せず、調査済みであることと理由を明示する。
 * 高さは装飾値であることを明示し、B番号など開発者情報は含めない。
 */
export function describeBuildingInfo(b: Final25DBuilding): Final25DBuildingInfo {
  const entry = getBuildingMasterEntry(b.bid)
  if (!entry) {
    return {
      kind: 'unconfirmed',
      statusLabel: '未確認（非建物）',
      title: '情報パネル対象外',
      lines: ['確認状態: 未確認', '形状信頼度: 未評価'],
      facilityId: null,
      hasInformationPanel: false,
      photoMode: 'non_building',
      photoUrl: null,
      photoAlt: '建物写真なし',
      photoStatus: '情報なし',
      photoCategory: null,
      photoAttribution: null,
      photoLicense: null,
      photoSourceUrl: null,
      officialPhotoPageUrl: null,
      photoGallery: [],
      officialPhotoLinks: [],
      sourceLinks: [],
      fields: [],
      entityCategory: 'unknown',
      entityCategoryLabel: categoryLabelOf('unknown'),
    }
  }

  const status = entry.confirmationStatus
  const isNonBuilding =
    status === 'unconfirmed' &&
    (entry.entityCategory === 'non_building_marker' || entry.facilityGroupId === 'non-building')
  const photoMode = photoModeOf(entry, isNonBuilding)
  const photoStatus = isNonBuilding ? '写真対象外（非建物マーカー）' : entry.photo.status
  const entityCategoryLabel = entry.entityCategoryLabel || categoryLabelOf(entry.entityCategory)
  const galleryPhotos =
    entry.individualPhotos.filter((p) => p.adopted && p.url).length > 0
      ? entry.individualPhotos.filter((p) => p.adopted && p.url)
      : entry.groupPhotos.filter((p) => p.adopted && p.url)
  const isGroupPhoto = !entry.individualPhotos.some((p) => p.adopted && p.url)
  const photoGallery: Final25DPhotoItem[] = galleryPhotos.map((p) => ({
    url: resolveBaseRelativePhotoUrl(p.url as string) as string,
    alt: isGroupPhoto
      ? `${entry.displayName} 施設群写真（${p.title}）`
      : `${entry.displayName} ${p.title}`,
    title: p.title,
    attribution: p.attribution ?? null,
    license: p.license ?? null,
    sourceUrl: p.sourceUrl ?? p.pageUrl ?? null,
    category: p.category,
    categoryLabel: PHOTO_CATEGORY_LABELS[p.category] ?? p.category,
    scope: isGroupPhoto ? 'group' : 'individual',
  }))
  const officialPhotoLinks: Final25DPhotoLink[] = (() => {
    const seen = new Set<string>()
    const links: Final25DPhotoLink[] = []
    for (const [scope, records] of [
      ['individual', entry.individualPhotos],
      ['group', entry.groupPhotos],
    ] as const) {
      for (const p of records) {
        if (p.targetConfidence === 'provisional') continue
        if (!p.linkOnly || !p.pageUrl || !/^https?:\/\//.test(p.pageUrl)) continue
        const key = `${scope}\u0000${p.pageUrl}\u0000${p.title}`
        if (seen.has(key)) continue
        seen.add(key)
        links.push({
          pageUrl: p.pageUrl,
          title: p.title,
          scope,
          category: p.category,
          categoryLabel: PHOTO_CATEGORY_LABELS[p.category] ?? p.category,
          license: p.license ?? null,
          imageUrl: p.originalUrl ?? null,
        })
      }
    }
    return links
  })()
  const fields: Final25DBuildingField[] = []
  const overview = conciseOverview(entry)
  if (overview) fields.push({ label: '概要', value: overview })
  if (status === 'provisional' && entry.candidateNames.length > 0) {
    fields.push({
      label: '名称候補',
      value: entry.candidateNames.map((c) => c.officialName).join(' / '),
    })
  }
  if (isNonBuilding) {
    fields.push({ label: '種別', value: '非建物マーカー（写真対象外）' })
  } else {
    const buildingType = normalizeConciseText(entry.buildingType)
    if (buildingType) fields.push({ label: '用途', value: buildingType })
    const groupName = conciseGroupName(entry)
    if (groupName) fields.push({ label: '所属', value: groupName })
    const equipment = conciseEquipment(entry)
    if (equipment) fields.push({ label: '設備', value: equipment })
  }

  return {
    kind: status,
    statusLabel: statusLabelFor(status),
    title: entry.displayName,
    lines: fields.map((f) => `${f.label}: ${f.value}`),
    facilityId: status === 'confirmed' ? entry.stableFacilityId : null,
    hasInformationPanel: true,
    photoMode,
    photoUrl: isNonBuilding ? null : resolveBaseRelativePhotoUrl(entry.photo.url),
    photoAlt:
      photoMode === 'group_local_image' || photoMode === 'group_photo_link'
        ? `${entry.displayName} 施設群写真（個別建物写真ではありません）`
        : `${entry.displayName} 建物写真`,
    photoStatus,
    photoCategory: entry.photo.category ?? null,
    // 帰属・ライセンスはローカル表示写真のときだけ公開する。
    // 公式ページ等のリンクのみ写真は旧リンク用メタ（禁止語を含み得る）をパネルへ渡さない。
    photoAttribution:
      photoMode === 'local_image' || photoMode === 'group_local_image'
        ? entry.photo.attribution ?? null
        : null,
    photoLicense:
      photoMode === 'local_image' || photoMode === 'group_local_image'
        ? entry.photo.license ?? null
        : null,
    photoSourceUrl: entry.photo.sourceUrl,
    officialPhotoPageUrl: entry.officialPhotoPageUrl,
    photoGallery,
    officialPhotoLinks,
    sourceLinks: sourceLinksOf(entry),
    fields,
    entityCategory: entry.entityCategory ?? 'unknown',
    entityCategoryLabel,
  }
}


/**
 * 構内シャトルバス（鴨池急行 SoKanKan）の施設情報パネル用データ。
 * 確認済みの案内のみを表示し、未確認の運賃・時刻等は追加しない。
 * 写真は慶應義塾大学 新川崎タウンキャンパス「スマートモビリティプロジェクト」
 * インタビュー記事掲載の実写真（SFC 302・自動運転バス表示）を出典・権利表記付きで表示する。
 * 権利者許可は主張せず、公式サイト掲載（権利留保・出典表示）として扱う。
 */
export function describeShuttleBusInfo(): Final25DBuildingInfo {
  const stopLabels = SHUTTLE_STOPS.map((stop) => stop.label)
  const shuttlePhotoSourceUrl = 'https://www.k2.keio.ac.jp/interview/05_omae/index.html'
  const fields: Final25DBuildingField[] = [
    { label: '概要', value: 'キャンパス内の外周を循環する公式シャトルバスです。' },
    { label: '運行経路', value: [...stopLabels, stopLabels[0]].join(' → ') },
    { label: '停留所', value: stopLabels.join(' / ') },
  ]
  return {
    kind: 'confirmed',
    statusLabel: '構内シャトルバス',
    title: '鴨池急行 SoKanKan',
    lines: fields.map((f) => `${f.label}: ${f.value}`),
    facilityId: null,
    hasInformationPanel: true,
    photoMode: 'local_image',
    photoUrl: resolveBaseRelativePhotoUrl('/images/sfc-buildings/shuttle-bus-sokankan.webp'),
    photoAlt: '慶應義塾大学SFCの構内道路を走行する鴨池急行SoKanKan（自動運転バス）の実写真',
    photoStatus: '写真あり（実写真）',
    photoCategory: null,
    photoAttribution:
      '慶應義塾大学 新川崎タウンキャンパス「スマートモビリティプロジェクト」インタビュー掲載写真',
    photoLicense: '公式サイト掲載（権利留保・出典表示）',
    photoSourceUrl: shuttlePhotoSourceUrl,
    officialPhotoPageUrl: shuttlePhotoSourceUrl,
    photoGallery: [],
    officialPhotoLinks: [],
    sourceLinks: [
      {
        name: '慶應義塾大学 新川崎タウンキャンパス スマートモビリティプロジェクト',
        url: shuttlePhotoSourceUrl,
      },
    ],
    fields,
    entityCategory: 'unknown',
    entityCategoryLabel: categoryLabelOf('unknown'),
  }
}

const PHASE10_BASE_LABEL = {
  anchor: PHASE10_POLICY.styles.official.anchor,
  fontSize: PHASE10_POLICY.styles.official.fontSize,
  halo: PHASE10_POLICY.colors.halo,
  haloWidth: PHASE10_POLICY.styles.official.haloWidth,
} as const

function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

export type BuildPhase10LabelOptions = {
  showCandidateLabels?: boolean
  selectedBuildingId?: string | null
}

/**
 * Phase 11: 地図ラベル集合を生成する。
 * - detail: 候補OFF（既定）は confirmed の公式ラベル（固有表示名）のみ。
 *   候補ONは confirmed公式ラベル＋provisionalの位置・用途ラベル（黄色）＋エリア見出し2件。
 * - overview（全体表示）: detail から写真のある建物（マスター `photo.url` が truthy。
 *   `describeBuildingInfo` が photoUrl を出す建物と同一基準）のラベルだけに絞る。
 *   選択中ラベル（labelKind 'selected' の「選択中」）だけは例外として残し、
 *   buildingId を持たないエリア見出しは自動で外れる。
 * - 選択建物が有効な一般ラベルを持たない場合のみ「選択中」ラベルを1件追加。
 * - 優先順位: 選択中建物ラベル → official → candidate → area。
 *   候補配列順には依存せず、buildingId / areaId の安定順で並べる。
 * - 地図ラベルに「名称確認中」は生成せず、重複文言も許さない。
 */
export function buildPhase10Labels(
  options: BuildPhase10LabelOptions = {},
): { detail: Final25DLabel[]; overview: Final25DLabel[] } {
  const showCandidateLabels = options.showCandidateLabels ?? PHASE10_POLICY.defaultShowCandidateLabels
  const requestedSelectedId = options.selectedBuildingId ?? null
  const selectedEntry =
    requestedSelectedId !== null ? getBuildingMasterEntry(requestedSelectedId) : null
  const activeSelectedId = selectedEntry ? selectedEntry.buildingId : null

  const build = (): Final25DLabel[] => {
    const labels: Final25DLabel[] = []

    // confirmed: 常時表示（白文字＋黒縁取り、固有表示名）
    const confirmedEntries = SFC_BUILDING_MASTER.buildings
      .filter((entry) => entry.confirmationStatus === 'confirmed')
      .sort((a, b) => compareIds(a.buildingId, b.buildingId))
    for (const entry of confirmedEntries) {
      labels.push({
        facility: entry.stableFacilityId ?? entry.facilityGroupId,
        text: entry.labelData.text,
        x: entry.label.x,
        y: entry.label.y,
        ...PHASE10_BASE_LABEL,
        fontWeight: PHASE10_POLICY.styles.official.fontWeight,
        fill: PHASE10_POLICY.colors.official,
        buildingId: entry.buildingId,
        labelKind: 'official',
      })
    }

    if (showCandidateLabels) {
      // provisional: 位置・用途ラベル（黄色）。正式名称と混同しないよう色とトグルで区別。
      const provisionalEntries = SFC_BUILDING_MASTER.buildings
        .filter((entry) => entry.confirmationStatus === 'provisional')
        .sort((a, b) => compareIds(a.buildingId, b.buildingId))
      for (const entry of provisionalEntries) {
        labels.push({
          facility: entry.stableFacilityId ?? entry.facilityGroupId,
          text: entry.labelData.text,
          x: entry.label.x,
          y: entry.label.y,
          ...PHASE10_BASE_LABEL,
          fontWeight: PHASE10_POLICY.styles.candidate.fontWeight,
          fill: PHASE10_POLICY.colors.candidate,
          buildingId: entry.buildingId,
          labelKind: 'candidate',
        })
      }

      // エリア見出し: buildingId を持たない（直接の建物選択ラベルにしない）
      for (const definition of PHASE10_AREA_LABELS) {
        labels.push({
          facility: definition.stableFacilityId,
          text: definition.labelText,
          x: definition.anchor.x,
          y: definition.anchor.y,
          ...PHASE10_BASE_LABEL,
          fontWeight: PHASE10_POLICY.styles[definition.labelKind].fontWeight,
          fill: PHASE10_POLICY.colors[definition.labelKind],
          labelKind: definition.labelKind,
          areaId: definition.areaId,
        })
      }
    }

    // 選択建物: 有効な一般ラベルが無い場合だけ「選択中」を追加
    if (selectedEntry && activeSelectedId !== null) {
      const hasGeneralLabel = labels.some((label) => label.buildingId === activeSelectedId)
      if (!hasGeneralLabel) {
        labels.push({
          facility: selectedEntry.stableFacilityId ?? selectedEntry.facilityGroupId,
          text: '選択中',
          x: selectedEntry.label.x,
          y: selectedEntry.label.y,
          ...PHASE10_BASE_LABEL,
          fontWeight: PHASE10_POLICY.styles.selected.fontWeight,
          fill: PHASE10_POLICY.colors.selected,
          buildingId: activeSelectedId,
          labelKind: 'selected',
        })
      }
    }

    const kindOf = (label: Final25DLabel): Phase10LabelKind => label.labelKind ?? 'unknown'
    const isSelectedTarget = (label: Final25DLabel): boolean =>
      activeSelectedId !== null && label.buildingId === activeSelectedId

    labels.sort((a, b) => {
      const selectedDiff = Number(isSelectedTarget(b)) - Number(isSelectedTarget(a))
      if (selectedDiff !== 0) return selectedDiff
      const priorityDiff =
        PHASE10_POLICY.priority[kindOf(a)] - PHASE10_POLICY.priority[kindOf(b)]
      if (priorityDiff !== 0) return priorityDiff
      if (a.buildingId && b.buildingId) return compareIds(a.buildingId, b.buildingId)
      if (a.buildingId) return -1
      if (b.buildingId) return 1
      return compareIds(a.areaId ?? '', b.areaId ?? '')
    })

    const seenTexts = new Set<string>()
    for (const label of labels) {
      if (label.text.includes('名称確認中')) {
        throw new Error(`Phase 11: 地図ラベルに禁止文言「名称確認中」が含まれます (${label.text})`)
      }
      if (/^B\d{3}$/.test(label.text)) {
        throw new Error(`Phase 11: 地図ラベルに建物IDが含まれます (${label.text})`)
      }
      if (seenTexts.has(label.text)) {
        throw new Error(`Phase 11: 地図ラベルの文言が重複しています (${label.text})`)
      }
      seenTexts.add(label.text)
    }
    return labels
  }

  const detail = build()
  // overview は全体集合を生成（ガード・ソート適用後）してから写真あり建物だけに絞る。
  const photoBuildingIds = new Set(
    SFC_BUILDING_MASTER.buildings
      .filter((entry) => entry.photo?.url)
      .map((entry) => entry.buildingId),
  )
  const overview = detail.filter(
    (label) =>
      label.labelKind === 'selected' ||
      (label.buildingId !== undefined && photoBuildingIds.has(label.buildingId)),
  )
  return { detail, overview }
}
