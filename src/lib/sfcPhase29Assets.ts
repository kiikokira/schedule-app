// Phase 29: dedicated main-entrance staircase / cascade scene constants,
// elevation sampling for the one-person camera, and navigation start point.
// Coordinates are local metres (east/north), matching the existing Phase25-28
// world convention (Three.js X=east, Y=up, Z=-north).
import type { Final25DProjectionParams } from './sfcFinal25DProjection'
import { planeToScreen, type Final25DScreenPoint } from './sfcFinal25DProjection'
import { localMetersToPlane } from './sfcAerialGeo'

export const PHASE29_SCENE_VERSION = 'phase29-20261224'
/** Within this radius the dedicated Phase29 models/stairs replace Phase28 target meshes. */
export const PHASE29_DETAIL_RADIUS_METERS = 260
export const PHASE29_TARGET_BUILDING_IDS = ['B041', 'B042', 'B048', 'B057'] as const
export type Phase29TargetBuildingId = (typeof PHASE29_TARGET_BUILDING_IDS)[number]

export const PHASE29_GROUND = {
  centerEast: -344,
  centerNorth: -282,
  southEdge: -295,
  northEdge: -269,
  westLandingFarEast: -367,
  stairTopEast: -355.45,
  stairBottomEast: -329,
  eastLandingFarEast: -321,
  topElevationMeters: 31.9,
  bottomElevationMeters: 28.95,
  cascadeHalfWidthMeters: 1.5,
  stepCount: 21,
} as const

export const PHASE29_START_LOCAL = {
  east: -324.5,
  north: -282,
  yaw: -Math.PI / 2,
  pitch: 0.035,
} as const

export function phase29GlbUrl(): string {
  return `${import.meta.env.BASE_URL}sfc-3d/phase29/sfc-front-cascade-scene-phase29.glb?v=${PHASE29_SCENE_VERSION}`
}

export function isPhase29TargetBuilding(id: string | null | undefined): boolean {
  return !!id && (PHASE29_TARGET_BUILDING_IDS as readonly string[]).includes(id)
}

/** True inside the dedicated stair/landing footprint (optional safety margin in metres). */
export function isInPhase29Footprint(east: number, north: number, margin = 0): boolean {
  return (
    east >= PHASE29_GROUND.westLandingFarEast - margin &&
    east <= PHASE29_GROUND.eastLandingFarEast + margin &&
    north >= PHASE29_GROUND.southEdge - margin &&
    north <= PHASE29_GROUND.northEdge + margin
  )
}

/**
 * Camera ground elevation inside the dedicated Phase29 structure. The visual
 * stair steps are discrete; the walking camera uses the fitted ramp with a
 * small stand-on-surface lift so it never clips through treads.
 */
export function samplePhase29Elevation(east: number, north: number, baseElevation: number): number {
  const g = PHASE29_GROUND
  if (!isInPhase29Footprint(east, north, 0)) return baseElevation
  if (east <= g.stairTopEast) return g.topElevationMeters
  if (east >= g.stairBottomEast) return g.bottomElevationMeters
  const t = (g.stairBottomEast - east) / (g.stairBottomEast - g.stairTopEast)
  const ramp = g.bottomElevationMeters + (g.topElevationMeters - g.bottomElevationMeters) * Math.max(0, Math.min(1, t))
  return ramp + 0.025
}

/** Screen-space start point on the lower landing (safe walkable cell resolved by caller). */
export function phase29StartScreenPoint(params: Final25DProjectionParams): Final25DScreenPoint {
  const plane = localMetersToPlane(PHASE29_START_LOCAL.east, PHASE29_START_LOCAL.north)
  return planeToScreen(plane.x, plane.y, params)
}

/** Approximate horizontal distance in metres from the target scene center. */
export function phase29DistanceMeters(east: number, north: number): number {
  return Math.hypot(east - PHASE29_GROUND.centerEast, north - PHASE29_GROUND.centerNorth)
}
