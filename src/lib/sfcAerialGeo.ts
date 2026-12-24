// Phase 25: shared SFC campus coordinate transforms.
// plane (2.5D map logical plane coords, x≈north / y≈east) -> Web Mercator ->
// local tangent-plane metres (east/north) -> 3D world (X=east, Y=up, Z=-north).
// The affine fit is calibrated against OSM reference building centroids; it is
// not a survey-grade transformation. See artifacts/sfc-map-phase25/phase25-coordinate-transform-audit.json.

export type AerialPlanePoint = { x: number; y: number }
export type AerialLocalPoint = { east: number; north: number }

export const SFC_PLANE_WIDTH = 1626
export const SFC_PLANE_HEIGHT = 1462

/** Reference plane point used as local metre origin (east=0, north=0). */
export const SFC_LOCAL_ORIGIN_PLANE = { x: SFC_PLANE_WIDTH / 2, y: SFC_PLANE_HEIGHT / 2 }

/**
 * Least-squares affine plane -> normalized Web Mercator.
 * matrixRows[0] = coefficients of planeX (xMerc, yMerc)
 * matrixRows[1] = coefficients of planeY (xMerc, yMerc)
 * matrixRows[2] = constant (xMerc, yMerc)
 */
export const SFC_GEOREF_MATRIX_ROWS: readonly (readonly [number, number])[] = [
  [4.052031425921461e-10, -3.468219200300887e-8],
  [3.6385797113572954e-8, 4.5504802833815083e-10],
  [0.887284314692749, 0.3947957811725613],
]
export const SFC_GEOREF_RMSE_METERS = 7.369
export const SFC_GEOREF_CALIBRATION_POINTS = 16

const MERC_RADIUS = 40075016.686
const LAT0 = 35.3897
const MERC_M_PER_UNIT = MERC_RADIUS * Math.cos((LAT0 * Math.PI) / 180)
const M = SFC_GEOREF_MATRIX_ROWS
const REF_X_MERC = M[0]![0] * SFC_LOCAL_ORIGIN_PLANE.x + M[1]![0] * SFC_LOCAL_ORIGIN_PLANE.y + M[2]![0]
const REF_Y_MERC = M[0]![1] * SFC_LOCAL_ORIGIN_PLANE.x + M[1]![1] * SFC_LOCAL_ORIGIN_PLANE.y + M[2]![1]

// local [east,north] = B * planeDelta
const B00 = M[0]![0] * MERC_M_PER_UNIT
const B01 = M[1]![0] * MERC_M_PER_UNIT
const B10 = -M[0]![1] * MERC_M_PER_UNIT
const B11 = -M[1]![1] * MERC_M_PER_UNIT
const B_DET = B00 * B11 - B01 * B10

export function planeToMercator(planeX: number, planeY: number): { x: number; y: number } {
  return {
    x: M[0]![0] * planeX + M[1]![0] * planeY + M[2]![0],
    y: M[0]![1] * planeX + M[1]![1] * planeY + M[2]![1],
  }
}

export function mercatorToLatLon(x: number, y: number): { lat: number; lon: number } {
  const lon = x * 360 - 180
  const n = Math.PI * (1 - 2 * y)
  const lat = (Math.atan(Math.sinh(n)) * 180) / Math.PI
  return { lat, lon }
}

export function planeToLatLon(planeX: number, planeY: number): { lat: number; lon: number } {
  const m = planeToMercator(planeX, planeY)
  return mercatorToLatLon(m.x, m.y)
}

export function planeToLocalMeters(planeX: number, planeY: number): AerialLocalPoint {
  const X = M[0]![0] * planeX + M[1]![0] * planeY + M[2]![0]
  const Y = M[0]![1] * planeX + M[1]![1] * planeY + M[2]![1]
  return {
    east: (X - REF_X_MERC) * MERC_M_PER_UNIT,
    north: -(Y - REF_Y_MERC) * MERC_M_PER_UNIT,
  }
}

/** Plane coordinate delta for a local east/north metre delta. */
export function localDeltaToPlaneDelta(dEast: number, dNorth: number): AerialPlanePoint {
  return {
    x: (B11 * dEast - B01 * dNorth) / B_DET,
    y: (-B10 * dEast + B00 * dNorth) / B_DET,
  }
}

export function localMetersToPlane(east: number, north: number): AerialPlanePoint {
  const d = localDeltaToPlaneDelta(east, north)
  return { x: SFC_LOCAL_ORIGIN_PLANE.x + d.x, y: SFC_LOCAL_ORIGIN_PLANE.y + d.y }
}

/** Approximate ground distance in metres between two plane points. */
export function planeDistanceMeters(a: AerialPlanePoint, b: AerialPlanePoint): number {
  const la = planeToLocalMeters(a.x, a.y)
  const lb = planeToLocalMeters(b.x, b.y)
  return Math.hypot(la.east - lb.east, la.north - lb.north)
}

export type TerrainGridData = {
  planeBounds?: { xMin: number; xMax: number; yMin: number; yMax: number }
  grid: { cols: number; rows: number; order?: string }
  elevationMeters?: { min: number; max: number; mean: number }
  elevations: number[][]
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

/** Bilinear terrain elevation (metres, GSI DEM5A derived) at a plane point. */
export function sampleTerrainElevation(
  terrain: TerrainGridData | null | undefined,
  planeX: number,
  planeY: number,
): number {
  if (!terrain || !Array.isArray(terrain.elevations)) return 0
  const cols = terrain.grid?.cols
  const rows = terrain.grid?.rows
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols! < 1 || rows! < 1) return 0
  const bounds = terrain.planeBounds ?? { xMin: 0, xMax: SFC_PLANE_WIDTH, yMin: 0, yMax: SFC_PLANE_HEIGHT }
  const width = bounds.xMax - bounds.xMin || 1
  const height = bounds.yMax - bounds.yMin || 1
  const rowsData = terrain.elevations
  if (rowsData.length < rows!) return 0
  const gx = Math.max(0, Math.min(cols! - 1, ((planeX - bounds.xMin) / width) * (cols! - 1)))
  const gy = Math.max(0, Math.min(rows! - 1, ((planeY - bounds.yMin) / height) * (rows! - 1)))
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const x1 = Math.min(cols! - 1, x0 + 1)
  const y1 = Math.min(rows! - 1, y0 + 1)
  const fx = gx - x0
  const fy = gy - y0
  const v00 = finiteOr(rowsData[y0]?.[x0], 0)
  const v10 = finiteOr(rowsData[y0]?.[x1], v00)
  const v01 = finiteOr(rowsData[y1]?.[x0], v00)
  const v11 = finiteOr(rowsData[y1]?.[x1], v01)
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy
}
