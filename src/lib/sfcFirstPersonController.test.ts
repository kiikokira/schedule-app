/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import terrainRaw from '../../public/sfc-aerial/terrain.json?raw'
import { validateFinal25DMapData } from './sfcFinal25DData'
import { FINAL25D_ENTRANCES } from './sfcFinal25DEntrances'
import {
  FINAL25D_ENTRANCE_INTERACTION_RADIUS,
  getInteractionInfo,
  resolveReachableEntranceAccessPoint,
  triggerPlayerInteraction,
} from './sfcFinal25DFacilities'
import {
  createFinal25DPlayerState,
  resolveFinal25DSpawn,
  type Final25DPlayerState,
  type Final25DWalkGrid,
} from './sfcFinal25DPlayer'
import {
  computeFinal25DReachableMask,
  createFinal25DEnhancedWalkGrid,
  isFinal25DPointReachable,
} from './sfcFinal25DEnhancedWalk'
import { parsePathRings, planeToScreen, pointInRings, screenToPlane } from './sfcFinal25DProjection'
import {
  FIRST_PERSON_EYE_HEIGHT,
  FIRST_PERSON_MAX_PITCH,
  FIRST_PERSON_MIN_PITCH,
  applyFirstPersonLook,
  firstPersonWorldPose,
  normalizeYaw,
  stepFirstPersonMovement,
  yawTowardPlanePoint,
} from './sfcFirstPersonController'
import {
  SFC_PLANE_HEIGHT,
  SFC_PLANE_WIDTH,
  planeToLocalMeters,
  sampleTerrainElevation,
  type TerrainGridData,
} from './sfcAerialGeo'

const data = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const terrain = JSON.parse(terrainRaw) as TerrainGridData
const grid: Final25DWalkGrid = createFinal25DEnhancedWalkGrid(data)
const spawnPoint = resolveFinal25DSpawn(data, grid)
const reachableMask = computeFinal25DReachableMask(grid, spawnPoint)
const params = data.meta.projection.params
const catalog = FINAL25D_ENTRANCES

function outdoor(x: number, y: number): Final25DPlayerState {
  return createFinal25DPlayerState(data, grid, {
    initial: {
      id: 'sfc-final25d-player',
      x,
      y,
      facing: 'down',
      moving: false,
      mode: 'outdoor',
      buildingId: null,
      spawned: true,
      spawnStatus: 'provisional',
      spawnLabel: 'test',
      spawnSourceId: 'phase6b-wn003',
      spawnEvidence: {
        kind: 'candidate_node',
        sourceId: 'phase6b-wn003',
        status: 'provisional',
        confidence: 'medium',
        label: 'test',
        source: 'test',
      },
      currentEntranceId: null,
      currentExitId: null,
      indoorMapState: 'not_verified',
      transitionState: 'idle',
    },
  })
}

describe('Phase 25 first-person camera and movement', () => {
  it('normalizes yaw and clamps pitch safely', () => {
    expect(normalizeYaw(Math.PI * 2 + 0.2)).toBeCloseTo(0.2, 6)
    expect(normalizeYaw(-Math.PI * 2 - 0.2)).toBeCloseTo(-0.2, 6)
    expect(applyFirstPersonLook({ yaw: 0, pitch: 0 }, Math.PI / 2, 10)).toEqual({
      yaw: Math.PI / 2,
      pitch: FIRST_PERSON_MAX_PITCH,
    })
    expect(applyFirstPersonLook({ yaw: 0, pitch: 0 }, 0, -10).pitch).toBe(FIRST_PERSON_MIN_PITCH)
    expect(applyFirstPersonLook({ yaw: NaN, pitch: NaN }, NaN, NaN)).toEqual({ yaw: 0, pitch: 0 })
  })

  it('places the camera at eye height on DEM terrain at the spawn', () => {
    const state = createFinal25DPlayerState(data, grid)
    const pose = firstPersonWorldPose(state, { yaw: 0.3, pitch: -0.1 }, data, terrain)
    const plane = screenToPlane(spawnPoint.x, spawnPoint.y, params)
    const local = planeToLocalMeters(plane.xSvg, plane.ySvg)
    expect(pose.east).toBeCloseTo(local.east, 4)
    expect(pose.north).toBeCloseTo(local.north, 4)
    expect(pose.groundElevation).toBeCloseTo(sampleTerrainElevation(terrain, plane.xSvg, plane.ySvg), 4)
    expect(pose.eyeY).toBeCloseTo(pose.groundElevation + FIRST_PERSON_EYE_HEIGHT, 4)
    expect(pose.yaw).toBeCloseTo(0.3, 6)
    expect(pose.pitch).toBeCloseTo(-0.1, 6)
  })

  it('moves forward/strafe with WASD semantics along walkable cells and stops at input zero', () => {
    const state = createFinal25DPlayerState(data, grid)
    const startPlane = screenToPlane(state.x, state.y, params)
    const startLocal = planeToLocalMeters(startPlane.xSvg, startPlane.ySvg)
    let cur = state
    for (let i = 0; i < 6; i += 1) {
      const res = stepFirstPersonMovement(cur, { yaw: 0, pitch: 0 }, { forward: 1, strafe: 0 }, 0.1, grid, data)
      expect(res.moved).toBe(true)
      cur = res.state
    }
    const endPlane = screenToPlane(cur.x, cur.y, params)
    const endLocal = planeToLocalMeters(endPlane.xSvg, endPlane.ySvg)
    expect(endLocal.north - startLocal.north).toBeGreaterThan(0.8)
    expect(Math.abs(endLocal.east - startLocal.east)).toBeLessThan(1.5)
    expect(grid.isWalkableAt(cur.x, cur.y)).toBe(true)
    expect(reachableMask[Math.floor(cur.y / grid.cell) * grid.cols + Math.floor(cur.x / grid.cell)]).toBe(1)
    const stopped = stepFirstPersonMovement(cur, { yaw: 0, pitch: 0 }, { forward: 0, strafe: 0 }, 0.1, grid, data)
    expect(stopped.moved).toBe(false)
    expect(stopped.state.moving).toBe(false)
    // 90-degree yaw turns forward movement east
    const turned = stepFirstPersonMovement(state, { yaw: Math.PI / 2, pitch: 0 }, { forward: 1, strafe: 0 }, 0.1, grid, data)
    if (turned.moved) {
      const tp = screenToPlane(turned.state.x, turned.state.y, params)
      const tl = planeToLocalMeters(tp.xSvg, tp.ySvg)
      expect(Math.abs(tl.east - startLocal.east)).toBeGreaterThan(Math.abs(tl.north - startLocal.north) * 0.5)
    }
  })

  it('never walks into water polygons or off the walkable grid', () => {
    const waterRings = data.ground.water.map((w) => parsePathRings(w.d))
    const firstRing = waterRings[0]?.[0] ?? []
    expect(firstRing.length).toBeGreaterThan(2)
    const cx = firstRing.reduce((s, p) => s + p.x, 0) / firstRing.length
    const cy = firstRing.reduce((s, p) => s + p.y, 0) / firstRing.length
    const waterCenter = { x: cx, y: cy }
    expect(pointInRings(waterCenter, waterRings[0]!)).toBe(true)
    expect(grid.isWalkableAt(waterCenter.x, waterCenter.y)).toBe(false)
    const start = grid.nearestWalkablePoint(waterCenter.x, waterCenter.y, 400)
    expect(start).not.toBeNull()
    let cur = outdoor(start!.x, start!.y)
    const targetPlane = screenToPlane(waterCenter.x, waterCenter.y, params)
    const startPlane = screenToPlane(cur.x, cur.y, params)
    const yaw = yawTowardPlanePoint(
      { x: startPlane.xSvg, y: startPlane.ySvg },
      { x: targetPlane.xSvg, y: targetPlane.ySvg },
    )
    for (let i = 0; i < 30; i += 1) {
      const res = stepFirstPersonMovement(cur, { yaw, pitch: 0 }, { forward: 1, strafe: 0 }, 0.1, grid, data)
      if (!res.moved) break
      cur = res.state
      expect(grid.isWalkableAt(cur.x, cur.y)).toBe(true)
      expect(waterRings.some((rings) => pointInRings({ x: cur.x, y: cur.y }, rings))).toBe(false)
    }
    expect(grid.isWalkableAt(cur.x, cur.y)).toBe(true)
  })

  it('never walks into a building footprint and rejects non-outdoor movement', () => {
    const building = data.buildings[0]!
    const ring = building.planeFootprint[0]!
    const centerPlane = {
      x: ring.reduce((s, p) => s + p[0], 0) / ring.length,
      y: ring.reduce((s, p) => s + p[1], 0) / ring.length,
    }
    const centerScreen = planeToScreen(centerPlane.x, centerPlane.y, params)
    expect(grid.isWalkableAt(centerScreen.x, centerScreen.y)).toBe(false)
    const start = grid.nearestWalkablePoint(centerScreen.x, centerScreen.y, 300)
    expect(start).not.toBeNull()
    let cur = outdoor(start!.x, start!.y)
    const startPlane = screenToPlane(cur.x, cur.y, params)
    const yaw = yawTowardPlanePoint(
      { x: startPlane.xSvg, y: startPlane.ySvg },
      centerPlane,
    )
    for (let i = 0; i < 25; i += 1) {
      const res = stepFirstPersonMovement(cur, { yaw, pitch: 0 }, { forward: 1, strafe: 0 }, 0.1, grid, data)
      if (!res.moved) break
      cur = res.state
      expect(grid.isWalkableAt(cur.x, cur.y)).toBe(true)
    }
    expect(grid.isWalkableAt(cur.x, cur.y)).toBe(true)
    const indoor = { ...cur, mode: 'indoor' as const, buildingId: building.bid }
    const res = stepFirstPersonMovement(indoor, { yaw: 0, pitch: 0 }, { forward: 1, strafe: 0 }, 0.1, grid, data)
    expect(res.moved).toBe(false)
    expect(res.state).toBe(indoor)
    // map bounds are rejected by the existing grid
    expect(grid.isWalkableAt(-5, 0)).toBe(false)
    expect(grid.isWalkableAt(SFC_PLANE_WIDTH + 10, SFC_PLANE_HEIGHT + 10)).toBe(false)
  })

  it('enters and exits via the existing 32px safe entrance system with reachableMask', () => {
    let entrance = null
    let access = null
    for (const e of catalog.entrances) {
      const ap = resolveReachableEntranceAccessPoint(e, grid, reachableMask, FINAL25D_ENTRANCE_INTERACTION_RADIUS, catalog)
      if (ap) {
        entrance = e
        access = ap
        break
      }
    }
    expect(entrance).not.toBeNull()
    expect(access).not.toBeNull()
    const outside = outdoor(access!.x, access!.y)
    expect(isFinal25DPointReachable(reachableMask, grid, access!)).toBe(true)
    const enter = triggerPlayerInteraction(outside, catalog, grid, { reachableMask })
    expect(enter.action).toBe('entered')
    expect(enter.state.mode).toBe('indoor')
    expect(enter.state.buildingId).toBe(entrance!.buildingId)
    expect(enter.interaction.kind).toBe('indoor')
    const exit = triggerPlayerInteraction(enter.state, catalog, grid, { reachableMask })
    expect(exit.action).toBe('exited')
    expect(exit.state.mode).toBe('outdoor')
    expect(exit.state.buildingId).toBeNull()
    expect(exit.state.x).toBeCloseTo(access!.x, 6)
    expect(exit.state.y).toBeCloseTo(access!.y, 6)
    expect(grid.isWalkableAt(exit.state.x, exit.state.y)).toBe(true)
    expect(isFinal25DPointReachable(reachableMask, grid, exit.state)).toBe(true)
    const info = getInteractionInfo(enter.state, catalog, grid, FINAL25D_ENTRANCE_INTERACTION_RADIUS, reachableMask)
    expect(info.kind).toBe('indoor')
  })
})
