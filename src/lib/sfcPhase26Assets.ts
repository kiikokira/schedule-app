// Phase 26: high-resolution terrain grid, ground-surface vector data and
// texture manifest loaders/sampling for the first-person scene.
import type { AerialBounds } from './sfcAerialMap'
import {
  localMetersToPlane,
  sampleTerrainElevation,
  type TerrainGridData,
} from './sfcAerialGeo'

export const PHASE26_ASSET_VERSION = 'phase26-20261224'

export type Phase26TerrainHi = {
  schema: string
  localBounds: AerialBounds
  grid: {
    cols: number
    rows: number
    order: string
    spacingEastMeters: number
    spacingNorthMeters: number
  }
  elevationMeters: { min: number; max: number; mean: number }
  slope: { maxMeters: number; p95Meters: number; meanMeters: number }
  smoothing: string
  source: Record<string, unknown>
  elevations: number[][]
}

export type Phase26GroundSurface = {
  id: string
  fill: string | null
  material: string
  points: [number, number][]
  triangles: number[][]
  areaM2: number
  triangulatedAreaM2: number
}

export type Phase26GroundData = {
  schema: string
  generatedAt: string
  coordinateSystem: string
  source: string
  counts: Record<string, number>
  triangulationFailures: unknown[]
  layers: Record<string, Phase26GroundSurface[]>
}

export type Phase26TextureDef = {
  id: string
  file: string
  width: number
  height: number
  repeatMetersX: number
  repeatMetersY: number
  style?: string
  baseColor?: string
}

export type Phase26TexturesManifest = {
  schema: string
  generatedAt: string
  sourcePolicy: string
  license: string
  surfaces: Record<string, Phase26TextureDef>
  facades: Phase26TextureDef[]
  roofs: Phase26TextureDef[]
  trim: Phase26TextureDef
  terrain: Record<string, unknown>
  groundSurfaces: Record<string, unknown>
  files: Record<string, { bytes: number; sha256: string }>
}

export type Phase26BuildingMaterialMeta = {
  buildingId: string
  name: string
  class: string
  heightMetersEstimated: number
  heightBasis: string
  facadeVariant: string
  roofIndex: number
  roofStyle: string
  skylight: boolean
  roofDetailBoxes: number
}

const terrainCache = new Map<string, Promise<Phase26TerrainHi>>()
const groundCache = new Map<string, Promise<Phase26GroundData>>()
const textureManifestCache = new Map<string, Promise<Phase26TexturesManifest>>()

export function loadPhase26Terrain(): Promise<Phase26TerrainHi> {
  const url = `${import.meta.env.BASE_URL}sfc-aerial/terrain-phase26.json?v=${PHASE26_ASSET_VERSION}`
  let p = terrainCache.get(url)
  if (!p) {
    p = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`phase26 terrain fetch failed: ${res.status}`)
      return res.json() as Promise<Phase26TerrainHi>
    })
    terrainCache.set(url, p)
  }
  return p
}

export function loadPhase26GroundSurfaces(): Promise<Phase26GroundData> {
  const url = `${import.meta.env.BASE_URL}sfc-aerial/ground-surfaces-phase26.json?v=${PHASE26_ASSET_VERSION}`
  let p = groundCache.get(url)
  if (!p) {
    p = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`phase26 ground surfaces fetch failed: ${res.status}`)
      return res.json() as Promise<Phase26GroundData>
    })
    groundCache.set(url, p)
  }
  return p
}

export function loadPhase26TexturesManifest(): Promise<Phase26TexturesManifest> {
  const url = `${import.meta.env.BASE_URL}sfc-3d/phase26/textures/phase26-textures-manifest.json?v=${PHASE26_ASSET_VERSION}`
  let p = textureManifestCache.get(url)
  if (!p) {
    p = fetch(url).then((res) => {
      if (!res.ok) throw new Error(`phase26 texture manifest fetch failed: ${res.status}`)
      return res.json() as Promise<Phase26TexturesManifest>
    })
    textureManifestCache.set(url, p)
  }
  return p
}

export function phase26TextureUrl(file: string): string {
  return `${import.meta.env.BASE_URL}sfc-3d/phase26/textures/${file}?v=${PHASE26_ASSET_VERSION}`
}

export function phase26GlbUrl(): string {
  return `${import.meta.env.BASE_URL}sfc-3d/sfc-campus-buildings-phase26.glb?v=${PHASE26_ASSET_VERSION}`
}

/** Bilinear sample of the Phase 26 local-metre terrain grid. */
export function samplePhase26Terrain(
  terrain: Phase26TerrainHi | null | undefined,
  east: number,
  north: number,
): number | null {
  if (!terrain || !terrain.localBounds || !terrain.grid || !Array.isArray(terrain.elevations)) return null
  const { cols, rows } = terrain.grid
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 2 || rows < 2) return null
  const b = terrain.localBounds
  const width = b.eastMax - b.eastMin
  const height = b.northMax - b.northMin
  if (!(width > 0) || !(height > 0)) return null
  const u = Math.max(0, Math.min(1, (east - b.eastMin) / width))
  const v = Math.max(0, Math.min(1, (b.northMax - north) / height))
  const gx = u * (cols - 1)
  const gy = v * (rows - 1)
  const x0 = Math.floor(gx)
  const y0 = Math.floor(gy)
  const x1 = Math.min(cols - 1, x0 + 1)
  const y1 = Math.min(rows - 1, y0 + 1)
  const fx = gx - x0
  const fy = gy - y0
  const row0 = terrain.elevations[y0]
  const row1 = terrain.elevations[y1]
  if (!row0 || !row1) return null
  const v00 = row0[x0]
  const v10 = row0[x1]
  const v01 = row1[x0]
  const v11 = row1[x1]
  if (![v00, v10, v01, v11].every((x) => typeof x === 'number' && Number.isFinite(x))) return null
  return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy
}

/** Phase 26 terrain with Phase 25 plane-grid fallback. */
export function samplePhase26OrFallbackElevation(
  terrainHi: Phase26TerrainHi | null | undefined,
  fallbackTerrain: TerrainGridData | null | undefined,
  east: number,
  north: number,
): number {
  const hi = samplePhase26Terrain(terrainHi, east, north)
  if (hi !== null) return hi
  const plane = localMetersToPlane(east, north)
  return sampleTerrainElevation(fallbackTerrain, plane.x, plane.y)
}

export const PHASE26_SURFACE_TEXTURE_KEYS = [
  'ground',
  'asphalt',
  'concrete',
  'pavers',
  'grass',
  'forest',
  'soil',
  'clay',
  'track',
  'turf',
  'water',
] as const

export function surfaceTextureKey(material: string): string {
  return material === 'sports' ? 'clay' : material
}

/** Offsets avoid z-fighting between base terrain and vector surface overlays. */
export const PHASE26_SURFACE_OFFSET: Record<string, number> = {
  grass: 0.05,
  forest: 0.045,
  soil: 0.055,
  clay: 0.08,
  turf: 0.08,
  track: 0.08,
  concrete: 0.095,
  pavers: 0.105,
  asphalt: 0.11,
  water: 0.04,
}
