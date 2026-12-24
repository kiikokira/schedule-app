// Phase 28: third-generation campus building GLB, terrain mesh segments and
// vegetation/streetscape budgets. Static metadata is kept in artifacts so the
// runtime bundle stays small and every generated count can be audited.
import type { Phase26TerrainHi } from './sfcPhase26Assets'

export const PHASE28_ASSET_VERSION = 'phase28-20261224'

export const PHASE28_TERRAIN_SEGMENTS = {
  desktop: [152, 212] as const,
  mobile: [88, 124] as const,
}

export const PHASE28_VEGETATION = {
  canopyLobesPerTree: 3,
  shrubsDesktop: 104,
  shrubsMobile: 56,
  distantTreesDesktop: 96,
  distantTreesMobile: 48,
  streetLampsDesktop: 36,
  streetLampsMobile: 14,
} as const

export type Phase28BuildingMeta = {
  buildingId: string
  name: string
  confirmationStatus: string
  classEstimate: string
  estimatedAreaM2: number
  heightMetersEstimated: number
  heightBasis: string
  floorsParsed: number | null
  estimatedFloors: number
  baseElevationMeters: number
  facadeVariant: string
  facadeStyle: string
  facadeTextureFile: string
  roofVariant: string
  roofTextureFile: string
  roofStyle: string
  roofDetailBoxes: number
  skylightStrips: number
  entranceCanopies: number
  entranceDoorIds: string[]
  wallBands: string[]
  stringCourses: number
  cornerPiers: number
  verticalFins: number
  roofPenthouses: number
  portalFrames: number
  canopySupports: number
  heightVerified: false
  modelStatus: string
}

export type Phase28BuildingsGlbMeta = {
  schema: 'phase28-sfc-buildings-glb-v1'
  generatedAt: string
  tool: { name: string; version: string; runMode: string }
  output: { file: string; bytes: number; sha256: string | null }
  coordinateSystem: { gltf: string; blenderInput: string }
  buildingCount: number
  doorObjectCount: number
  vertices: number
  triangles: number
  materials: number
  images: number
  facadeVariantCount: number
  roofVariantCount: number
  heightPolicy: string
  articulationPolicy: string
  phase28Totals: {
    stringCourses: number
    cornerPiers: number
    verticalFins: number
    roofPenthouses: number
    portalFrames: number
    canopySupports: number
  }
  doors: Array<{ entranceId: string; buildingId: string; nearestBoundaryDistancePlanePx: number }>
  buildings: Phase28BuildingMeta[]
}

export function phase28GlbUrl(): string {
  return `${import.meta.env.BASE_URL}sfc-3d/sfc-campus-buildings-phase28.glb?v=${PHASE28_ASSET_VERSION}`
}

export function phase28TerrainSegments(coarse: boolean): readonly [number, number] {
  return coarse ? PHASE28_TERRAIN_SEGMENTS.mobile : PHASE28_TERRAIN_SEGMENTS.desktop
}

/** Counts the non-zero per-building articulation described by the GLB metadata. */
export function summarizePhase28Buildings(meta: Phase28BuildingsGlbMeta): {
  buildings: number
  doors: number
  withStringCourses: number
  withCornerPiers: number
  withVerticalFins: number
  withRoofPenthouses: number
  withPortals: number
  withCanopySupports: number
  totalArticulationBoxes: number
} {
  const count = (key: keyof Phase28BuildingMeta): number =>
    meta.buildings.filter((b) => Number(b[key]) > 0).length
  const total = (key: keyof Phase28BuildingMeta): number =>
    meta.buildings.reduce((sum, b) => sum + Number(b[key] || 0), 0)
  return {
    buildings: meta.buildings.length,
    doors: meta.doors.length,
    withStringCourses: count('stringCourses'),
    withCornerPiers: count('cornerPiers'),
    withVerticalFins: count('verticalFins'),
    withRoofPenthouses: count('roofPenthouses'),
    withPortals: count('portalFrames'),
    withCanopySupports: count('canopySupports'),
    totalArticulationBoxes:
      total('stringCourses') +
      total('cornerPiers') +
      total('verticalFins') +
      total('roofPenthouses') +
      total('portalFrames') +
      total('canopySupports'),
  }
}

/** Audit-grade coverage of the Phase 26 DEM grid: segment counts must not exceed the source grid. */
export function phase28CoversTerrainGrid(terrain: Phase26TerrainHi, coarse: boolean): boolean {
  const [sx, sy] = phase28TerrainSegments(coarse)
  return terrain.grid.cols >= sx + 1 && terrain.grid.rows >= sy + 1
}
