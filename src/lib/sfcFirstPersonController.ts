// Phase 25: pure first-person movement/camera math integrated with the
// existing enhanced walk grid (collision, water/building blockers, map bounds).
import type { Final25DMapData } from './sfcFinal25DData'
import {
  directionFromVector,
  type Final25DPlayerState,
  type Final25DWalkGrid,
} from './sfcFinal25DPlayer'
import {
  planeToScreen,
  screenToPlane,
  type Final25DProjectionParams,
} from './sfcFinal25DProjection'
import {
  localDeltaToPlaneDelta,
  planeToLocalMeters,
  sampleTerrainElevation,
  type TerrainGridData,
} from './sfcAerialGeo'

export const FIRST_PERSON_EYE_HEIGHT = 1.65
export const FIRST_PERSON_WALK_SPEED = 2.4
export const FIRST_PERSON_MAX_PITCH = 1.15
export const FIRST_PERSON_MIN_PITCH = -1.15
export const FIRST_PERSON_SUBSTEP_METERS = 0.35

export type FirstPersonCamera = {
  yaw: number
  pitch: number
}

export type FirstPersonMoveInput = {
  /** +1 forward, -1 backward */
  forward: number
  /** +1 right strafe, -1 left strafe */
  strafe: number
}

export type FirstPersonWorldPose = {
  planeX: number
  planeY: number
  east: number
  north: number
  groundElevation: number
  eyeHeight: number
  eyeY: number
  yaw: number
  pitch: number
}

export function normalizeYaw(yaw: number): number {
  if (!Number.isFinite(yaw)) return 0
  let y = yaw
  while (y > Math.PI) y -= Math.PI * 2
  while (y < -Math.PI) y += Math.PI * 2
  return y
}

export function clampPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return 0
  return Math.max(FIRST_PERSON_MIN_PITCH, Math.min(FIRST_PERSON_MAX_PITCH, pitch))
}

export function applyFirstPersonLook(
  camera: FirstPersonCamera,
  deltaYaw: number,
  deltaPitch: number,
): FirstPersonCamera {
  return {
    yaw: normalizeYaw(camera.yaw + (Number.isFinite(deltaYaw) ? deltaYaw : 0)),
    pitch: clampPitch(camera.pitch + (Number.isFinite(deltaPitch) ? deltaPitch : 0)),
  }
}

export function screenToPlaneXY(
  screenX: number,
  screenY: number,
  params: Final25DProjectionParams,
): { x: number; y: number } {
  const p = screenToPlane(screenX, screenY, params)
  return { x: p.xSvg, y: p.ySvg }
}

export function firstPersonPlanePoint(
  state: Final25DPlayerState,
  mapData: Final25DMapData,
): { x: number; y: number } {
  const params = mapData.meta.projection.params
  return screenToPlaneXY(state.x, state.y, params)
}

export function firstPersonWorldPose(
  state: Final25DPlayerState,
  camera: FirstPersonCamera,
  mapData: Final25DMapData,
  terrain: TerrainGridData | null | undefined,
): FirstPersonWorldPose {
  const plane = firstPersonPlanePoint(state, mapData)
  const local = planeToLocalMeters(plane.x, plane.y)
  const groundElevation = sampleTerrainElevation(terrain, plane.x, plane.y)
  return {
    planeX: plane.x,
    planeY: plane.y,
    east: local.east,
    north: local.north,
    groundElevation,
    eyeHeight: FIRST_PERSON_EYE_HEIGHT,
    eyeY: groundElevation + FIRST_PERSON_EYE_HEIGHT,
    yaw: normalizeYaw(camera.yaw),
    pitch: clampPitch(camera.pitch),
  }
}

function isStandableScreen(grid: Final25DWalkGrid, x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && grid.isWalkableAt(x, y)
}

export function stepFirstPersonMovement(
  state: Final25DPlayerState,
  camera: FirstPersonCamera,
  input: FirstPersonMoveInput,
  dtSeconds: number,
  grid: Final25DWalkGrid,
  mapData: Final25DMapData,
  options?: { speed?: number },
): { state: Final25DPlayerState; moved: boolean } {
  if (state.mode !== 'outdoor') return { state, moved: false }
  const dt = Number.isFinite(dtSeconds) ? Math.max(0, Math.min(0.1, dtSeconds)) : 0
  if (dt <= 0) return { state: state.moving ? { ...state, moving: false } : state, moved: false }
  let fwd = Number.isFinite(input.forward) ? input.forward : 0
  let strafe = Number.isFinite(input.strafe) ? input.strafe : 0
  const mag = Math.hypot(fwd, strafe)
  if (!Number.isFinite(mag) || mag <= 0) {
    return { state: state.moving ? { ...state, moving: false } : state, moved: false }
  }
  if (mag > 1) {
    fwd /= mag
    strafe /= mag
  }
  const speed =
    typeof options?.speed === 'number' && Number.isFinite(options.speed) && options.speed > 0
      ? options.speed
      : FIRST_PERSON_WALK_SPEED
  const yaw = normalizeYaw(camera.yaw)
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  const dist = speed * dt
  // yaw=0 looks north. forward=(sin, cos), right=(cos, -sin) in east/north.
  const stepEastUnit = sin * fwd + cos * strafe
  const stepNorthUnit = cos * fwd - sin * strafe
  const travel = Math.hypot(stepEastUnit, stepNorthUnit) * dist
  if (travel <= 0) return { state, moved: false }
  const substeps = Math.max(1, Math.ceil(travel / FIRST_PERSON_SUBSTEP_METERS))
  const params: Final25DProjectionParams = mapData.meta.projection.params
  let screenX = state.x
  let screenY = state.y
  const startScreenX = screenX
  const startScreenY = screenY
  let moved = false

  const attempt = (dEast: number, dNorth: number): boolean => {
    if (dEast === 0 && dNorth === 0) return false
    const planeNow = screenToPlaneXY(screenX, screenY, params)
    const dPlane = localDeltaToPlaneDelta(dEast, dNorth)
    const nextScreen = planeToScreen(planeNow.x + dPlane.x, planeNow.y + dPlane.y, params)
    if (!isStandableScreen(grid, nextScreen.x, nextScreen.y)) return false
    screenX = nextScreen.x
    screenY = nextScreen.y
    return true
  }

  for (let i = 0; i < substeps; i += 1) {
    const dEast = (stepEastUnit * dist) / substeps
    const dNorth = (stepNorthUnit * dist) / substeps
    if (attempt(dEast, dNorth)) {
      moved = true
      continue
    }
    // Wall sliding: try east-only then north-only per substep.
    if (attempt(dEast, 0)) {
      moved = true
      continue
    }
    if (attempt(0, dNorth)) {
      moved = true
      continue
    }
    break
  }
  if (!moved) return { state: { ...state, moving: false }, moved: false }
  const facing = directionFromVector(screenX - startScreenX, screenY - startScreenY)
  return {
    state: {
      ...state,
      x: screenX,
      y: screenY,
      facing,
      moving: true,
      spawned: true,
    },
    moved: true,
  }
}

/** Yaw (0 = north, positive clockwise/east) from one plane position to another. */
export function yawTowardPlanePoint(
  from: { x: number; y: number },
  to: { x: number; y: number },
): number {
  const a = planeToLocalMeters(from.x, from.y)
  const b = planeToLocalMeters(to.x, to.y)
  const dEast = b.east - a.east
  const dNorth = b.north - a.north
  if (dEast === 0 && dNorth === 0) return 0
  return Math.atan2(dEast, dNorth)
}

/** Convert a local east/north vector to the equivalent screen-space vector. */
export function localVectorToScreenDelta(
  mapData: Final25DMapData,
  dEast: number,
  dNorth: number,
): { dx: number; dy: number } {
  const params = mapData.meta.projection.params
  const origin = planeToScreen(0, 0, params)
  const dPlane = localDeltaToPlaneDelta(dEast, dNorth)
  const p = planeToScreen(dPlane.x, dPlane.y, params)
  return { dx: p.x - origin.x, dy: p.y - origin.y }
}
