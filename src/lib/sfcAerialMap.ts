// Phase 25: aerial photo map data loading, north-up view camera math and labels.
import type { Final25DMapData } from './sfcFinal25DData'
import type { Final25DEntranceData } from './sfcFinal25DEntrances'
import { SFC_BUILDING_MASTER } from './sfcBuildingMaster'
import {
  planeToLocalMeters,
  type AerialLocalPoint,
  type TerrainGridData,
} from './sfcAerialGeo'

export const AERIAL_ASSET_VERSION = 'phase25-20261224'
export const AERIAL_MAX_ZOOM_FACTOR = 8
export const AERIAL_FIT_PADDING = 18

export type AerialBounds = {
  eastMin: number
  eastMax: number
  northMin: number
  northMax: number
}

export type AerialImageMeta = {
  file: string
  width: number
  height: number
  localBounds: AerialBounds
  sourcePlaneRect?: { xMin: number; yMin: number; xMax: number; yMax: number }
}

export type AerialManifest = {
  schema: string
  generatedAt: string
  georeference: {
    source: string
    matrixRows: number[][]
    rmseMeters: number
    calibrationPointCount: number
  }
  image: {
    orientation: string
    full: AerialImageMeta
    campusDetail: AerialImageMeta
  }
  aerialSource: {
    name: string
    tileUrlTemplate: string
    zoom: number
    tileRange: { xMin: number; xMax: number; yMin: number; yMax: number }
    tileCount: number
    acquisitionDate: string
    imageryDate: string
    license: string
    termsUrl: string
    attribution: string
    processing: string
  }
  terrainSource: Record<string, unknown>
  assets: Record<string, { bytes: number; sha256: string }>
  licenceFiles: string[]
}

export type AerialView = {
  centerEast: number
  centerNorth: number
  /** CSS pixels per metre. */
  scale: number
  fitScale: number
}

export type AerialViewport = { width: number; height: number }
export type AerialCanvasPoint = { x: number; y: number }

const manifestCache = new Map<string, Promise<AerialManifest>>()
const terrainCache = new Map<string, Promise<TerrainGridData>>()
const imageCache = new Map<string, Promise<HTMLImageElement>>()

export function loadAerialManifest(): Promise<AerialManifest> {
  const url = `${import.meta.env.BASE_URL}sfc-aerial/manifest.json?v=${AERIAL_ASSET_VERSION}`
  let p = manifestCache.get(url)
  if (!p) {
    p = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`aerial manifest fetch failed: ${res.status}`)
      return res.json() as Promise<AerialManifest>
    })
    manifestCache.set(url, p)
  }
  return p
}

export function loadAerialTerrain(): Promise<TerrainGridData> {
  const url = `${import.meta.env.BASE_URL}sfc-aerial/terrain.json?v=${AERIAL_ASSET_VERSION}`
  let p = terrainCache.get(url)
  if (!p) {
    p = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`terrain fetch failed: ${res.status}`)
      return res.json() as Promise<TerrainGridData>
    })
    terrainCache.set(url, p)
  }
  return p
}

export function loadAerialImage(meta: AerialImageMeta): Promise<HTMLImageElement> {
  const src = `${import.meta.env.BASE_URL}sfc-aerial/${meta.file}?v=${AERIAL_ASSET_VERSION}`
  let p = imageCache.get(src)
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      if (typeof Image === 'undefined') {
        reject(new Error('Image is unavailable in this environment'))
        return
      }
      const img = new Image()
      img.decoding = 'async'
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error(`aerial image failed: ${meta.file}`))
      img.src = src
    })
    imageCache.set(src, p)
  }
  return p
}

export function fitAerialView(
  bounds: AerialBounds,
  viewport: AerialViewport,
  padding = AERIAL_FIT_PADDING,
): AerialView {
  const widthM = Math.max(1, bounds.eastMax - bounds.eastMin)
  const heightM = Math.max(1, bounds.northMax - bounds.northMin)
  const vw = Math.max(1, viewport.width - padding * 2)
  const vh = Math.max(1, viewport.height - padding * 2)
  const fitScale = Math.min(vw / widthM, vh / heightM)
  return {
    centerEast: (bounds.eastMin + bounds.eastMax) / 2,
    centerNorth: (bounds.northMin + bounds.northMax) / 2,
    scale: fitScale,
    fitScale,
  }
}

/**
 * First-open / overview framing: keep the campus-detail focus bounds visible
 * while ensure the wider aerial mosaic covers the whole viewport (no blank bars).
 */
export function initialAerialView(
  fullBounds: AerialBounds,
  focusBounds: AerialBounds,
  viewport: AerialViewport,
  padding = AERIAL_FIT_PADDING,
): AerialView {
  const fit = fitAerialView(fullBounds, viewport, padding)
  const vw = Math.max(1, viewport.width)
  const vh = Math.max(1, viewport.height)
  const fullW = Math.max(1, fullBounds.eastMax - fullBounds.eastMin)
  const fullH = Math.max(1, fullBounds.northMax - fullBounds.northMin)
  const focusW = Math.max(1, focusBounds.eastMax - focusBounds.eastMin)
  const focusH = Math.max(1, focusBounds.northMax - focusBounds.northMin)
  const coverFull = Math.max(vw / fullW, vh / fullH)
  const containFocus = Math.min(vw / focusW, vh / focusH)
  const scale = Math.max(coverFull, containFocus)
  const centerEast = (focusBounds.eastMin + focusBounds.eastMax) / 2
  const centerNorth = (focusBounds.northMin + focusBounds.northMax) / 2
  return clampAerialView(
    { centerEast, centerNorth, scale, fitScale: fit.fitScale },
    fullBounds,
    viewport,
    0,
  )
}

function clampValue(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

export function clampAerialView(
  view: AerialView,
  bounds: AerialBounds,
  viewport: AerialViewport,
  padding = AERIAL_FIT_PADDING,
): AerialView {
  const fit = fitAerialView(bounds, viewport, padding)
  const rawScale = Number.isFinite(view.scale) && view.scale > 0 ? view.scale : fit.fitScale
  const scale = clampValue(rawScale, fit.fitScale, fit.fitScale * AERIAL_MAX_ZOOM_FACTOR)
  const vw = Math.max(1, viewport.width)
  const vh = Math.max(1, viewport.height)
  const halfW = vw / (2 * scale)
  const halfH = vh / (2 * scale)
  const widthM = bounds.eastMax - bounds.eastMin
  const heightM = bounds.northMax - bounds.northMin
  const ce = widthM <= halfW * 2
    ? (bounds.eastMin + bounds.eastMax) / 2
    : clampValue(Number.isFinite(view.centerEast) ? view.centerEast : fit.centerEast, bounds.eastMin + halfW, bounds.eastMax - halfW)
  const cn = heightM <= halfH * 2
    ? (bounds.northMin + bounds.northMax) / 2
    : clampValue(Number.isFinite(view.centerNorth) ? view.centerNorth : fit.centerNorth, bounds.northMin + halfH, bounds.northMax - halfH)
  return { centerEast: ce, centerNorth: cn, scale, fitScale: fit.fitScale }
}

export function aerialLocalToCanvas(
  view: AerialView,
  viewport: AerialViewport,
  local: AerialLocalPoint,
): AerialCanvasPoint {
  return {
    x: (local.east - view.centerEast) * view.scale + viewport.width / 2,
    y: -(local.north - view.centerNorth) * view.scale + viewport.height / 2,
  }
}

export function canvasToAerialLocal(
  view: AerialView,
  viewport: AerialViewport,
  point: AerialCanvasPoint,
): AerialLocalPoint {
  return {
    east: view.centerEast + (point.x - viewport.width / 2) / view.scale,
    north: view.centerNorth - (point.y - viewport.height / 2) / view.scale,
  }
}

export function panAerialView(
  view: AerialView,
  dxCss: number,
  dyCss: number,
  bounds: AerialBounds,
  viewport: AerialViewport,
  padding = AERIAL_FIT_PADDING,
): AerialView {
  return clampAerialView(
    {
      ...view,
      centerEast: view.centerEast - dxCss / view.scale,
      centerNorth: view.centerNorth + dyCss / view.scale,
    },
    bounds,
    viewport,
    padding,
  )
}

export function zoomAerialViewAt(
  view: AerialView,
  factor: number,
  anchorCss: AerialCanvasPoint,
  bounds: AerialBounds,
  viewport: AerialViewport,
  padding = AERIAL_FIT_PADDING,
): AerialView {
  if (!Number.isFinite(factor) || factor <= 0) return clampAerialView(view, bounds, viewport, padding)
  const fit = fitAerialView(bounds, viewport, padding)
  const scale = clampValue(view.scale * factor, fit.fitScale, fit.fitScale * AERIAL_MAX_ZOOM_FACTOR)
  const anchor = canvasToAerialLocal(view, viewport, anchorCss)
  const centerEast = anchor.east - (anchorCss.x - viewport.width / 2) / scale
  const centerNorth = anchor.north + (anchorCss.y - viewport.height / 2) / scale
  return clampAerialView({ centerEast, centerNorth, scale, fitScale: fit.fitScale }, bounds, viewport, padding)
}

export type AerialCruiseState = 'overview' | 'detail'

export function aerialLabelDensity(view: AerialView, bounds: AerialBounds, viewport: AerialViewport): AerialCruiseState {
  const fit = fitAerialView(bounds, viewport)
  return view.scale >= fit.fitScale * 1.55 ? 'detail' : 'overview'
}

export type AerialBuildingLabel = {
  buildingId: string
  name: string
  officialName: string | null
  confirmationStatus: string
  sourceFacilityStatus: string
  east: number
  north: number
  planeX: number
  planeY: number
  showingCandidateName: boolean
  text: string
  priority: number
}

export function buildAerialBuildingLabels(
  mapData: Final25DMapData,
  showCandidateNames: boolean,
): AerialBuildingLabel[] {
  const masterByBid = new Map(SFC_BUILDING_MASTER.buildings.map((b) => [b.buildingId, b]))
  const out: AerialBuildingLabel[] = []
  for (const building of mapData.buildings) {
    const master = masterByBid.get(building.bid)
    const pts = building.planeFootprint.flat()
    if (pts.length === 0) continue
    const planeX = pts.reduce((s, p) => s + p[0], 0) / pts.length
    const planeY = pts.reduce((s, p) => s + p[1], 0) / pts.length
    const local = planeToLocalMeters(planeX, planeY)
    const name = master?.displayName || master?.officialName || building.bid
    const status = master?.confirmationStatus ?? 'unconfirmed'
    const candidate = status !== 'confirmed'
    out.push({
      buildingId: building.bid,
      name,
      officialName: master?.officialName ?? null,
      confirmationStatus: status,
      sourceFacilityStatus: building.facilityStatus,
      east: local.east,
      north: local.north,
      planeX,
      planeY,
      showingCandidateName: showCandidateNames && candidate,
      text: showCandidateNames && candidate ? `${name}（候補）` : name,
      priority: status === 'confirmed' ? 0 : building.facilityStatus === 'verified' ? 1 : 2,
    })
  }
  return out
}

export type AerialEntranceMarker = {
  entranceId: string
  buildingId: string
  status: string
  usable: boolean
  east: number
  north: number
  planeX: number
  planeY: number
}

export function buildAerialEntranceMarkers(
  catalog: Final25DEntranceData,
): AerialEntranceMarker[] {
  return catalog.entrances.map((e) => {
    const local = planeToLocalMeters(e.plane[0], e.plane[1])
    return {
      entranceId: e.id,
      buildingId: e.buildingId,
      status: e.status,
      usable: e.usableForProvisionalEntry === true,
      east: local.east,
      north: local.north,
      planeX: e.plane[0],
      planeY: e.plane[1],
    }
  })
}
