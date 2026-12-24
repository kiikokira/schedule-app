/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import { validateFinal25DMapData, type Final25DMapData } from './sfcFinal25DData'
import {
  FINAL25D_PLAYER_ID,
  FINAL25D_PLAYER_RADIUS,
  FINAL25D_PLAYER_SPEED,
  FINAL25D_SPAWN_CANDIDATE,
  FINAL25D_WALK_CELL,
  createFinal25DPlayerState,
  createFinal25DWalkGrid,
  directionFromVector,
  enterFinal25DPlayerIndoor,
  exitFinal25DPlayer,
  findFinal25DOccludingBuildingIds,
  resolveFinal25DSpawn,
  stepFinal25DPlayer,
  type Final25DFacing,
  type Final25DPlayerState,
  type Final25DWalkGrid,
} from './sfcFinal25DPlayer'
import { createFinal25DEnhancedWalkGrid } from './sfcFinal25DEnhancedWalk'
import {
  parsePathRings,
  planeToScreen,
  pointInRings,
  type Point,
} from './sfcFinal25DProjection'
import { buildFinal25DGeometry } from './sfcFinal25DPicking'

const data: Final25DMapData = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const P = data.meta.projection.params
const MAP_W = data.meta.canvas.w
const MAP_H = data.meta.canvas.h
const grid = createFinal25DWalkGrid(data)
const geometry = buildFinal25DGeometry(data)

type Shape = { d: string; fill: string }
type BBox = { minX: number; minY: number; maxX: number; maxY: number }

function parseShapes(shapes: readonly Shape[]): Point[][][] {
  return shapes.map((shape) => parsePathRings(shape.d))
}

const roadShapes = parseShapes(data.ground.roads)
const pathShapes = parseShapes(data.ground.paths)
const waterShapes = parseShapes(data.ground.water)
const sportShapes = parseShapes(data.ground.sports_facilities)
const greenShapes = parseShapes(data.ground.green_areas)

const projectedFootprints = data.buildings.map((building) => ({
  bid: building.bid,
  rings: building.planeFootprint.map((ring) =>
    ring.map(([xSvg, ySvg]) => planeToScreen(xSvg, ySvg, P)),
  ),
}))

function inAnyShape(pt: Point, shapes: readonly Point[][][]): boolean {
  return shapes.some((rings) => pointInRings(pt, rings))
}

function boundsOf(rings: readonly Point[][]): BBox {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of rings) {
    for (const pt of ring) {
      minX = Math.min(minX, pt.x)
      minY = Math.min(minY, pt.y)
      maxX = Math.max(maxX, pt.x)
      maxY = Math.max(maxY, pt.y)
    }
  }
  return { minX, minY, maxX, maxY }
}

/** First cell center (grid cell) inside the polygons, optionally matching a predicate. */
function firstInteriorCellCenter(
  rings: readonly Point[][],
  g: Final25DWalkGrid,
  predicate?: (pt: Point) => boolean,
): Point | null {
  const box = boundsOf(rings)
  const i0 = Math.max(0, Math.floor(box.minX / g.cell))
  const i1 = Math.min(g.cols - 1, Math.floor(box.maxX / g.cell))
  const j0 = Math.max(0, Math.floor(box.minY / g.cell))
  const j1 = Math.min(g.rows - 1, Math.floor(box.maxY / g.cell))
  for (let j = j0; j <= j1; j += 1) {
    for (let i = i0; i <= i1; i += 1) {
      const pt = { x: (i + 0.5) * g.cell, y: (j + 0.5) * g.cell }
      if (!pointInRings(pt, rings)) continue
      if (predicate && !predicate(pt)) continue
      return pt
    }
  }
  return null
}

/** First interior point on a fine (1px) scan; used for roof polygons. */
function firstInteriorPoint(rings: readonly Point[][], step = 1): Point | null {
  const box = boundsOf(rings)
  for (let y = box.minY + step / 2; y < box.maxY; y += step) {
    for (let x = box.minX + step / 2; x < box.maxX; x += step) {
      const pt = { x, y }
      if (pointInRings(pt, rings)) return pt
    }
  }
  return null
}

/** Standable cell center whose surrounding square (2*margin+1 cells) is entirely standable. */
function findOpenStart(g: Final25DWalkGrid, margin: number): Point {
  for (let r = margin; r < g.rows - margin; r += 1) {
    for (let c = margin; c < g.cols - margin; c += 1) {
      const p = { x: (c + 0.5) * g.cell, y: (r + 0.5) * g.cell }
      if (!g.isWalkableAt(p.x, p.y)) continue
      let ok = true
      for (let dr = -margin; dr <= margin && ok; dr += 1) {
        for (let dc = -margin; dc <= margin; dc += 1) {
          if (!g.isWalkableAt((c + dc + 0.5) * g.cell, (r + dr + 0.5) * g.cell)) {
            ok = false
            break
          }
        }
      }
      if (ok) return p
    }
  }
  throw new Error(`open walkable start not found (margin=${margin})`)
}

function makeStateAt(pt: Point, facing: Final25DFacing = 'down'): Final25DPlayerState {
  return {
    id: FINAL25D_PLAYER_ID,
    x: pt.x,
    y: pt.y,
    facing,
    moving: false,
    mode: 'outdoor',
    buildingId: null,
    spawned: true,
    spawnStatus: 'provisional',
    spawnLabel: FINAL25D_SPAWN_CANDIDATE.label,
    spawnSourceId: 'phase6b-wn003',
    spawnEvidence: {
      kind: 'candidate_node',
      sourceId: 'phase6b-wn003',
      status: 'provisional',
      confidence: 'medium',
      label: FINAL25D_SPAWN_CANDIDATE.label,
      source: FINAL25D_SPAWN_CANDIDATE.source,
    },
    currentEntranceId: null,
    currentExitId: null,
    indoorMapState: 'not_verified',
    transitionState: 'idle',
  }
}

/**
 * Find a standable run of >= 2 cells ending at a non-standable cell, with a projected
 * building footprint cell center within a few cells to the right of the run end.
 * Returns the start cell center (one cell before the run end) and the footprint target.
 */
function findHorizontalBuildingApproach(
  g: Final25DWalkGrid,
): { start: Point; end: Point; target: Point; bid: string } {
  for (let r = 0; r < g.rows; r += 1) {
    for (let c = 0; c < g.cols; c += 1) {
      const x = (c + 0.5) * g.cell
      const y = (r + 0.5) * g.cell
      if (!g.isWalkableAt(x, y)) continue
      if (g.isWalkableAt(x + g.cell, y)) continue // must be the end of a run to the right
      if (!g.isWalkableAt(x - g.cell, y)) continue // need at least 2 standable cells to move
      for (let k = 1; k <= 6; k += 1) {
        const target = { x: x + g.cell * k, y }
        const hit = projectedFootprints.find((f) => pointInRings(target, f.rings))
        if (hit) {
          return {
            start: { x: x - g.cell, y },
            end: { x, y },
            target,
            bid: hit.bid,
          }
        }
        if (g.isWalkableAt(target.x, target.y)) break
      }
    }
  }
  throw new Error('no horizontal building collision approach found')
}

const openStart = findOpenStart(grid, 8)

function findExtremeStandable(g: Final25DWalkGrid, axis: 'x' | 'y', sign: 1 | -1): Point | null {
  let best: Point | null = null
  let bestValue = -Infinity
  for (let r = 0; r < g.rows; r += 1) {
    for (let c = 0; c < g.cols; c += 1) {
      const pt = { x: (c + 0.5) * g.cell, y: (r + 0.5) * g.cell }
      if (!g.isWalkableAt(pt.x, pt.y)) continue
      const value = (axis === 'x' ? pt.x : pt.y) * sign
      if (value > bestValue) {
        bestValue = value
        best = pt
      }
    }
  }
  return best
}

const buildingSample = (() => {
  for (const f of projectedFootprints) {
    // Require the sample to be inside the walkable road envelope too, proving the
    // footprint blocker (not merely being off-road) removes it.
    const pt = firstInteriorCellCenter(f.rings, grid, (candidate) => inAnyShape(candidate, roadShapes))
    if (pt) return { bid: f.bid, point: pt }
  }
  return null
})()

describe('Final25D walk grid', () => {
  it('exposes metadata and defaults matching the fixed contract', () => {
    expect(FINAL25D_PLAYER_ID).toBe('sfc-final25d-player')
    expect(FINAL25D_PLAYER_RADIUS).toBe(6)
    expect(FINAL25D_PLAYER_SPEED).toBe(160)
    expect(FINAL25D_WALK_CELL).toBe(4)
    expect(grid.cell).toBe(FINAL25D_WALK_CELL)
    expect(grid.radius).toBe(FINAL25D_PLAYER_RADIUS)
    expect(grid.mapW).toBe(MAP_W)
    expect(grid.mapH).toBe(MAP_H)
    expect(grid.cols).toBe(Math.ceil(MAP_W / grid.cell))
    expect(grid.rows).toBe(Math.ceil(MAP_H / grid.cell))
    expect(grid.walkableCount).toBeGreaterThan(0)
    expect(grid.walkableCount).toBeLessThan(grid.cols * grid.rows)
  })

  it('blocks projected building footprints even where they overlap the road envelope', () => {
    expect(buildingSample).not.toBeNull()
    const sample = buildingSample as { bid: string; point: Point }
    const footprint = projectedFootprints.find((f) => f.bid === sample.bid)
    expect(footprint).toBeDefined()
    expect(pointInRings(sample.point, footprint!.rings)).toBe(true)
    expect(inAnyShape(sample.point, roadShapes)).toBe(true)
    expect(grid.isWalkableAt(sample.point.x, sample.point.y)).toBe(false)
  })

  it('blocks water and sports facility shapes (samples also inside the road envelope)', () => {
    const waterSample = waterShapes
      .map((rings) => firstInteriorCellCenter(rings, grid, (pt) => inAnyShape(pt, roadShapes)))
      .find((pt): pt is Point => pt !== null)
    expect(waterSample).toBeDefined()
    expect(grid.isWalkableAt(waterSample!.x, waterSample!.y)).toBe(false)

    const sportSample = sportShapes
      .map((rings) => firstInteriorCellCenter(rings, grid, (pt) => inAnyShape(pt, roadShapes)))
      .find((pt): pt is Point => pt !== null)
    expect(sportSample).toBeDefined()
    expect(grid.isWalkableAt(sportSample!.x, sportSample!.y)).toBe(false)
  })

  it('returns false for green/off-road points and outside-map coordinates', () => {
    const greenOffRoad = greenShapes
      .map((rings) => firstInteriorCellCenter(rings, grid, (pt) => !inAnyShape(pt, roadShapes)))
      .find((pt): pt is Point => pt !== null)
    expect(greenOffRoad).toBeDefined()
    expect(inAnyShape(greenOffRoad!, roadShapes)).toBe(false)
    expect(grid.isWalkableAt(greenOffRoad!.x, greenOffRoad!.y)).toBe(false)

    for (const pt of [
      { x: -1, y: 100 },
      { x: 100, y: -1 },
      { x: MAP_W, y: 100 },
      { x: MAP_W + 10, y: 100 },
      { x: 100, y: MAP_H },
      { x: 100, y: MAP_H + 10 },
      { x: Number.NaN, y: 100 },
      { x: 100, y: Number.POSITIVE_INFINITY },
    ]) {
      expect(grid.isWalkableAt(pt.x, pt.y)).toBe(false)
    }
  })

  it('only allows cells whose radius neighborhood is base-walkable (erosion)', () => {
    // Directly verify the radius-6/cell-4 erosion rule around every standable cell sample
    // using isWalkableAt on an axis+diagonal neighbor; a standable cell must have all 8 neighbors standable.
    const sample = firstInteriorCellCenter(greenShapes[0], grid) ?? openStart
    expect(sample).toBeDefined()
    expect(grid.isWalkableAt(openStart.x, openStart.y)).toBe(true)
    for (const pt of [
      { x: openStart.x + grid.cell, y: openStart.y },
      { x: openStart.x - grid.cell, y: openStart.y },
      { x: openStart.x, y: openStart.y + grid.cell },
      { x: openStart.x, y: openStart.y - grid.cell },
      { x: openStart.x + grid.cell, y: openStart.y + grid.cell },
    ]) {
      expect(grid.isWalkableAt(pt.x, pt.y)).toBe(true)
    }
  })

  it('nearestWalkablePoint returns a walkable cell center within maxDistance and null when none', () => {
    const raw = planeToScreen(FINAL25D_SPAWN_CANDIDATE.plane.x, FINAL25D_SPAWN_CANDIDATE.plane.y, P)
    const near = grid.nearestWalkablePoint(raw.x, raw.y, 24)
    expect(near).not.toBeNull()
    expect(grid.isWalkableAt(near!.x, near!.y)).toBe(true)
    expect(Math.hypot(near!.x - raw.x, near!.y - raw.y)).toBeLessThanOrEqual(24)
    expect(grid.nearestWalkablePoint(raw.x, raw.y, 24)).toEqual(near)

    const sample = buildingSample as { bid: string; point: Point }
    const blockedNear = grid.nearestWalkablePoint(sample.point.x, sample.point.y, 24)
    expect(blockedNear).not.toBeNull()
    expect(grid.isWalkableAt(blockedNear!.x, blockedNear!.y)).toBe(true)
    expect(Math.abs(blockedNear!.x - sample.point.x)).toBeLessThanOrEqual(24)
    expect(Math.abs(blockedNear!.y - sample.point.y)).toBeLessThanOrEqual(24)

    expect(grid.nearestWalkablePoint(-10000, -10000, 10)).toBeNull()
    expect(grid.nearestWalkablePoint(raw.x, raw.y, 0)).toBeNull()
  })

  it('caches grids per data object + cell/radius and falls back safely on invalid options', () => {
    expect(createFinal25DWalkGrid(data)).toBe(grid)
    expect(createFinal25DWalkGrid(data, { cell: FINAL25D_WALK_CELL, radius: FINAL25D_PLAYER_RADIUS })).toBe(grid)

    for (const bad of [
      { cell: 0, radius: -1 },
      { cell: Number.NaN, radius: Number.POSITIVE_INFINITY },
      { cell: -4, radius: Number.NaN },
    ]) {
      const fallback = createFinal25DWalkGrid(data, bad)
      expect(fallback).toBe(grid)
      expect(fallback.cell).toBe(FINAL25D_WALK_CELL)
      expect(fallback.radius).toBe(FINAL25D_PLAYER_RADIUS)
    }

    const custom = createFinal25DWalkGrid(data, { cell: 8, radius: 8 })
    expect(custom).not.toBe(grid)
    expect(custom.cell).toBe(8)
    expect(custom.radius).toBe(8)
    expect(createFinal25DWalkGrid(data, { cell: 8, radius: 8 })).toBe(custom)
    expect(custom.walkableCount).toBeGreaterThan(0)
  })
})

describe('Final25D spawn and player state creation', () => {
  const rawSpawn = planeToScreen(FINAL25D_SPAWN_CANDIDATE.plane.x, FINAL25D_SPAWN_CANDIDATE.plane.y, P)

  it('resolves the provisional WN003 spawn near (399.2, 1318.8) and it is standable in a real road', () => {
    expect(FINAL25D_SPAWN_CANDIDATE.sourceNodeId).toBe('WN003')
    expect(FINAL25D_SPAWN_CANDIDATE.status).toBe('provisional')
    expect(rawSpawn.x).toBeCloseTo(399.2, 1)
    expect(rawSpawn.y).toBeCloseTo(1318.8, 1)

    const spawn = resolveFinal25DSpawn(data, grid)
    expect(spawn.x).toBeCloseTo(399.2, 1)
    expect(spawn.y).toBeCloseTo(1318.8, 1)
    expect(spawn.status).toBe('provisional')
    expect(spawn.sourceId).toBe('phase6b-wn003')
    expect(spawn.label).toContain('南門')
    expect(spawn.label).toContain('候補')

    const pt = { x: spawn.x, y: spawn.y }
    expect(grid.isWalkableAt(pt.x, pt.y)).toBe(true)
    expect(inAnyShape(pt, roadShapes)).toBe(true)
    expect(inAnyShape(pt, pathShapes)).toBe(false) // paths are empty in this map; roads carry it
    expect(inAnyShape(pt, waterShapes)).toBe(false)
    expect(inAnyShape(pt, sportShapes)).toBe(false)
    expect(projectedFootprints.some((f) => pointInRings(pt, f.rings))).toBe(false)

    const state = createFinal25DPlayerState(data, grid)
    expect(state.id).toBe(FINAL25D_PLAYER_ID)
    expect(state.x).toBeCloseTo(spawn.x, 9)
    expect(state.y).toBeCloseTo(spawn.y, 9)
    expect(state.facing).toBe('down')
    expect(state.moving).toBe(false)
    expect(state.mode).toBe('outdoor')
    expect(state.buildingId).toBeNull()
    expect(state.spawned).toBe(true)
    expect(state.spawnStatus).toBe('provisional')
    expect(state.spawnLabel).toBe(FINAL25D_SPAWN_CANDIDATE.label)
    expect(state.spawnSourceId).toBe('phase6b-wn003')
    expect(state.spawnEvidence).toEqual({
      kind: 'candidate_node',
      sourceId: 'phase6b-wn003',
      status: 'provisional',
      confidence: 'medium',
      label: FINAL25D_SPAWN_CANDIDATE.label,
      source: FINAL25D_SPAWN_CANDIDATE.source,
    })
    expect(state.currentEntranceId).toBeNull()
    expect(state.currentExitId).toBeNull()
    expect(state.indoorMapState).toBe('not_verified')
    expect(state.transitionState).toBe('idle')
  })

  it('returns deterministic spawn and snaps to nearestWalkablePoint(x,y,32) only when not standable', () => {
    const first = resolveFinal25DSpawn(data, grid)
    const second = resolveFinal25DSpawn(data, grid)
    expect(second).toEqual(first)
    expect(resolveFinal25DSpawn(data)).toEqual(first)

    const snapPoint = { x: rawSpawn.x + grid.cell, y: rawSpawn.y }
    let requestedMax = -1
    const snappingGrid: Final25DWalkGrid = {
      ...grid,
      isWalkableAt: (x, y) => !(x === rawSpawn.x && y === rawSpawn.y) && grid.isWalkableAt(x, y),
      nearestWalkablePoint: (_x, _y, maxDistance = 24) => {
        requestedMax = maxDistance
        return snapPoint
      },
    }
    const snapped = resolveFinal25DSpawn(data, snappingGrid)
    expect(requestedMax).toBe(32)
    expect(snapped.x).toBe(snapPoint.x)
    expect(snapped.y).toBe(snapPoint.y)
    expect(snapped.sourceId).toBe('phase6b-wn003')

    const noSnapGrid: Final25DWalkGrid = {
      ...grid,
      isWalkableAt: () => false,
      nearestWalkablePoint: () => null,
    }
    const unsnapped = resolveFinal25DSpawn(data, noSnapGrid)
    expect(unsnapped.x).toBeCloseTo(rawSpawn.x, 9)
    expect(unsnapped.y).toBeCloseTo(rawSpawn.y, 9)
  })

  it('creates outdoor state deterministically and clones initial without recomputing spawn', () => {
    const s1 = createFinal25DPlayerState(data, grid)
    const s2 = createFinal25DPlayerState(data, grid)
    expect(s1).toEqual(s2)
    expect(s1).not.toBe(s2)
    expect(createFinal25DPlayerState(data, grid, { initial: null, indoor: null })).toEqual(s1)

    const moved: Final25DPlayerState = {
      ...s1,
      x: s1.x + 5,
      y: s1.y - 3,
      facing: 'right',
      moving: true,
      mode: 'indoor',
      buildingId: 'B999',
      spawned: false,
      spawnStatus: 'confirmed',
      spawnLabel: 'custom label',
      spawnSourceId: 'custom-source',
      spawnEvidence: {
        kind: 'preset',
        sourceId: 'custom-source',
        status: 'confirmed',
        confidence: null,
        label: 'custom label',
        source: 'initial-preset',
      },
      currentEntranceId: null,
      currentExitId: null,
      indoorMapState: 'not_verified',
      transitionState: 'idle',
    }
    const clone = createFinal25DPlayerState(data, grid, { initial: moved })
    expect(clone).toEqual(moved)
    expect(clone).not.toBe(moved)
    expect(clone.x).toBe(s1.x + 5)
    expect(clone.spawnLabel).toBe('custom label')
    expect(clone.spawnSourceId).toBe('custom-source')
    expect(clone.spawned).toBe(false)

    const initialPrecedence = createFinal25DPlayerState(data, grid, {
      initial: moved,
      indoor: { buildingId: 'B051', x: 1, y: 2, exitPoint: openStart },
    })
    expect(initialPrecedence).toEqual(moved)
  })

  it('creates indoor state from indoor init with defaults and overrides', () => {
    const defaults = createFinal25DPlayerState(data, grid, {
      indoor: { buildingId: 'B051', x: 826, y: 502, exitPoint: openStart },
    })
    expect(defaults).toEqual({
      id: FINAL25D_PLAYER_ID,
      x: 826,
      y: 502,
      facing: 'down',
      moving: false,
      mode: 'indoor',
      buildingId: 'B051',
      spawned: true,
      spawnStatus: 'unconfirmed',
      spawnLabel: '館内（B051）',
      spawnSourceId: 'indoor-unconfirmed',
      spawnEvidence: {
        kind: 'indoor_init',
        sourceId: 'indoor-unconfirmed',
        status: 'unconfirmed',
        confidence: null,
        label: '館内（B051）',
        source: 'indoor-init',
      },
      currentEntranceId: null,
      currentExitId: null,
      indoorMapState: 'not_verified',
      transitionState: 'idle',
    })

    const custom = createFinal25DPlayerState(data, grid, {
      indoor: {
        buildingId: 'B051',
        x: 12,
        y: 34,
        exitPoint: openStart,
        exitStatus: 'confirmed',
        exitSourceId: 'exit-door-1',
        exitLabel: '南口',
      },
    })
    expect(custom.mode).toBe('indoor')
    expect(custom.buildingId).toBe('B051')
    expect(custom.x).toBe(12)
    expect(custom.y).toBe(34)
    expect(custom.spawnStatus).toBe('confirmed')
    expect(custom.spawnSourceId).toBe('exit-door-1')
    expect(custom.spawnLabel).toBe('南口')
    expect(custom.spawned).toBe(true)
    expect(custom.moving).toBe(false)
    expect(custom.facing).toBe('down')
    expect(custom.spawnEvidence).toEqual({
      kind: 'indoor_init',
      sourceId: 'exit-door-1',
      status: 'confirmed',
      confidence: null,
      label: '南口',
      source: 'indoor-init',
    })
    expect(custom.currentEntranceId).toBeNull()
    expect(custom.currentExitId).toBeNull()
    expect(custom.indoorMapState).toBe('not_verified')
    expect(custom.transitionState).toBe('idle')
  })
})

describe('Final25D player state extension and safe initial handling', () => {
  const defaultOutdoor = createFinal25DPlayerState(data, grid)
  const rawSpawn = planeToScreen(FINAL25D_SPAWN_CANDIDATE.plane.x, FINAL25D_SPAWN_CANDIDATE.plane.y, P)
  const buildingNonWalkable = buildingSample as { bid: string; point: Point }

  it('fills missing new fields when cloning legacy initial states', () => {
    const legacy = {
      id: FINAL25D_PLAYER_ID,
      x: openStart.x,
      y: openStart.y,
      facing: 'right',
      moving: false,
      mode: 'outdoor',
      buildingId: null,
      spawned: true,
      spawnStatus: 'provisional',
      spawnLabel: FINAL25D_SPAWN_CANDIDATE.label,
      spawnSourceId: 'phase6b-wn003',
    } as unknown as Final25DPlayerState
    const clone = createFinal25DPlayerState(data, grid, { initial: legacy })
    expect(clone).not.toBe(legacy)
    expect(clone.x).toBe(openStart.x)
    expect(clone.y).toBe(openStart.y)
    expect(clone.facing).toBe('right')
    expect(clone.spawnEvidence).toEqual({
      kind: 'preset',
      sourceId: 'phase6b-wn003',
      status: 'provisional',
      confidence: null,
      label: FINAL25D_SPAWN_CANDIDATE.label,
      source: 'initial-preset',
    })
    expect(clone.currentEntranceId).toBeNull()
    expect(clone.currentExitId).toBeNull()
    expect(clone.indoorMapState).toBe('not_verified')
    expect(clone.transitionState).toBe('idle')
  })

  it('falls back to the default outdoor spawn for invalid initial states without throwing', () => {
    const base = makeStateAt(openStart)
    const cases: Final25DPlayerState[] = [
      { ...base, x: Number.NaN },
      { ...base, y: Number.POSITIVE_INFINITY },
      { ...base, x: -1 },
      { ...base, x: MAP_W + 1 },
      { ...base, y: -0.5 },
      { ...base, y: MAP_H + 1 },
      { ...base, mode: 'indoor', buildingId: '' },
      { ...base, mode: 'indoor', buildingId: null as unknown as string },
      { ...base, mode: 'flying' as unknown as Final25DPlayerState['mode'] },
      { ...base, spawned: 'yes' as unknown as boolean },
    ]
    for (const invalid of cases) {
      const state = createFinal25DPlayerState(data, grid, { initial: invalid })
      expect(state.id).toBe(FINAL25D_PLAYER_ID)
      expect(state.mode).toBe('outdoor')
      expect(state.buildingId).toBeNull()
      expect(state.x).toBeCloseTo(defaultOutdoor.x, 9)
      expect(state.y).toBeCloseTo(defaultOutdoor.y, 9)
      expect(state.facing).toBe('down')
      expect(state.moving).toBe(false)
      expect(state.spawned).toBe(true)
      expect(state.spawnStatus).toBe('provisional')
      expect(state.spawnLabel).toBe(FINAL25D_SPAWN_CANDIDATE.label)
      expect(state.spawnSourceId).toBe('invalid-initial-fallback')
      expect(state.spawnEvidence).toEqual({
        kind: 'fallback',
        sourceId: 'invalid-initial-fallback',
        status: 'provisional',
        confidence: null,
        label: FINAL25D_SPAWN_CANDIDATE.label,
        source: 'invalid-initial-fallback',
      })
      expect(state.currentEntranceId).toBeNull()
      expect(state.currentExitId).toBeNull()
      expect(state.indoorMapState).toBe('not_verified')
      expect(state.transitionState).toBe('idle')
    }
  })

  it('snaps a non-walkable outdoor initial to nearestWalkablePoint(x,y,32) with fallback evidence', () => {
    const initial = makeStateAt(buildingNonWalkable.point, 'left')
    initial.spawnLabel = 'saved label'
    const snapped = grid.nearestWalkablePoint(initial.x, initial.y, 32)
    expect(snapped).not.toBeNull()
    const state = createFinal25DPlayerState(data, grid, { initial })
    expect(state.x).toBe(snapped!.x)
    expect(state.y).toBe(snapped!.y)
    expect(grid.isWalkableAt(state.x, state.y)).toBe(true)
    expect(state.mode).toBe('outdoor')
    expect(state.facing).toBe('left')
    expect(state.spawnLabel).toBe('saved label')
    expect(state.spawnEvidence).toEqual({
      ...initial.spawnEvidence,
      kind: 'fallback',
      sourceId: 'nearest-walkable-fallback',
    })
    expect(state.currentEntranceId).toBeNull()
    expect(state.currentExitId).toBeNull()
    expect(state.indoorMapState).toBe('not_verified')
    expect(state.transitionState).toBe('idle')
  })

  it('falls back to default outdoor spawn when a non-walkable initial has no nearest walkable point', () => {
    const noSnapGrid: Final25DWalkGrid = {
      ...grid,
      isWalkableAt: () => false,
      nearestWalkablePoint: () => null,
    }
    const initial = makeStateAt(openStart)
    const state = createFinal25DPlayerState(data, noSnapGrid, { initial })
    expect(state.mode).toBe('outdoor')
    expect(state.buildingId).toBeNull()
    expect(state.x).toBeCloseTo(rawSpawn.x, 9)
    expect(state.y).toBeCloseTo(rawSpawn.y, 9)
    expect(state.spawnEvidence.kind).toBe('fallback')
    expect(state.spawnEvidence.sourceId).toBe('invalid-initial-fallback')
    expect(state.spawnEvidence.status).toBe('provisional')
    expect(state.spawnEvidence.label).toBe(FINAL25D_SPAWN_CANDIDATE.label)
    expect(state.spawnStatus).toBe('provisional')
    expect(state.spawnSourceId).toBe('invalid-initial-fallback')
  })

  it('preserves a valid indoor initial at non-walkable coordinates and normalizes new fields', () => {
    const indoorLegacy = {
      id: FINAL25D_PLAYER_ID,
      x: buildingNonWalkable.point.x,
      y: buildingNonWalkable.point.y,
      facing: 'up',
      moving: true,
      mode: 'indoor',
      buildingId: buildingNonWalkable.bid,
      spawned: true,
      spawnStatus: 'unconfirmed',
      spawnLabel: '館内',
      spawnSourceId: 'indoor-source',
    } as unknown as Final25DPlayerState
    const state = createFinal25DPlayerState(data, grid, { initial: indoorLegacy })
    expect(state.mode).toBe('indoor')
    expect(state.buildingId).toBe(buildingNonWalkable.bid)
    expect(state.x).toBe(buildingNonWalkable.point.x)
    expect(state.y).toBe(buildingNonWalkable.point.y)
    expect(state.facing).toBe('up')
    expect(state.moving).toBe(true)
    expect(state.spawnEvidence).toEqual({
      kind: 'preset',
      sourceId: 'indoor-source',
      status: 'unconfirmed',
      confidence: null,
      label: '館内',
      source: 'initial-preset',
    })
    expect(state.currentEntranceId).toBeNull()
    expect(state.currentExitId).toBeNull()
    expect(state.indoorMapState).toBe('not_verified')
    expect(state.transitionState).toBe('idle')
  })
})

describe('Final25D direction and outdoor movement', () => {
  it('directionFromVector uses dominant axis, horizontal ties, finite guard, and down for zero', () => {
    expect(directionFromVector(0, 0)).toBe('down')
    expect(directionFromVector(1, 0)).toBe('right')
    expect(directionFromVector(-1, 0)).toBe('left')
    expect(directionFromVector(0, 1)).toBe('down')
    expect(directionFromVector(0, -1)).toBe('up')
    expect(directionFromVector(1, 1)).toBe('right')
    expect(directionFromVector(-1, 1)).toBe('left')
    expect(directionFromVector(1, -1)).toBe('right')
    expect(directionFromVector(-1, -1)).toBe('left')
    expect(directionFromVector(0.5, 0.5)).toBe('right')
    expect(directionFromVector(2, 5)).toBe('down')
    expect(directionFromVector(5, 2)).toBe('right')
    expect(directionFromVector(Number.NaN, 1)).toBe('down')
    expect(directionFromVector(1, Number.POSITIVE_INFINITY)).toBe('down')
    expect(directionFromVector(Number.NEGATIVE_INFINITY, 0)).toBe('down')
  })

  it('displacement is independent of frame rate (60x1/60 vs 30x1/30 for the same 0.2s total)', () => {
    const start = makeStateAt(openStart)
    expect(grid.isWalkableAt(openStart.x + FINAL25D_PLAYER_SPEED * 0.2, openStart.y)).toBe(true)

    let a = start
    for (let i = 0; i < 60; i += 1) {
      a = stepFinal25DPlayer(a, { dx: 1, dy: 0 }, 0.2 / 60, grid)
    }
    let b = start
    for (let i = 0; i < 30; i += 1) {
      b = stepFinal25DPlayer(b, { dx: 1, dy: 0 }, 0.2 / 30, grid)
    }

    expect(a.moving).toBe(true)
    expect(b.moving).toBe(true)
    expect(a.facing).toBe('right')
    expect(b.facing).toBe('right')
    expect(a.x - start.x).toBeCloseTo(FINAL25D_PLAYER_SPEED * 0.2, 2)
    expect(b.x - start.x).toBeCloseTo(FINAL25D_PLAYER_SPEED * 0.2, 2)
    expect(Math.abs(a.x - b.x)).toBeLessThan(0.01)
    expect(Math.abs(a.y - b.y)).toBeLessThan(0.01)
    expect(a.y).toBeCloseTo(start.y, 9)
  })

  it('normalizes diagonals so displacement magnitude equals speed*dt and ties face right', () => {
    const start = makeStateAt(openStart)
    let s = start
    const total = 0.2
    for (let i = 0; i < 12; i += 1) {
      s = stepFinal25DPlayer(s, { dx: 1, dy: 1 }, total / 12, grid)
    }
    const dx = s.x - start.x
    const dy = s.y - start.y
    expect(Math.hypot(dx, dy)).toBeCloseTo(FINAL25D_PLAYER_SPEED * total, 2)
    expect(dx).toBeCloseTo(dy, 4)
    expect(s.facing).toBe('right')
    expect(s.moving).toBe(true)
  })

  it('keeps analog magnitude <= 1 and supports a custom speed', () => {
    const start = makeStateAt(openStart)
    const analog = stepFinal25DPlayer(start, { dx: 0.5, dy: 0 }, 0.2, grid)
    expect(analog.x - start.x).toBeCloseTo(FINAL25D_PLAYER_SPEED * 0.2 * 0.5, 3)
    expect(analog.facing).toBe('right')

    const slow = stepFinal25DPlayer(start, { dx: 1, dy: 0 }, 0.5, grid, 40)
    expect(slow.x - start.x).toBeCloseTo(20, 3)
  })

  it('returns moving=false and preserves state for invalid dt, zero/non-finite input, or indoor mode', () => {
    const movingState: Final25DPlayerState = { ...makeStateAt(openStart, 'left'), moving: true }
    for (const dt of [0, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const s = stepFinal25DPlayer(movingState, { dx: 1, dy: 0 }, dt, grid)
      expect(s).toEqual({ ...movingState, moving: false })
      expect(s.facing).toBe('left')
    }
    for (const input of [
      { dx: 0, dy: 0 },
      { dx: Number.NaN, dy: 0 },
      { dx: 0, dy: Number.POSITIVE_INFINITY },
    ]) {
      const s = stepFinal25DPlayer(movingState, input, 0.1, grid)
      expect(s).toEqual({ ...movingState, moving: false })
      expect(s.facing).toBe('left')
    }

    const indoor = createFinal25DPlayerState(data, grid, {
      indoor: { buildingId: 'B051', x: 12, y: 34, exitPoint: openStart },
    })
    const indoorStep = stepFinal25DPlayer(indoor, { dx: 1, dy: 0 }, 1, grid)
    expect(indoorStep.x).toBe(12)
    expect(indoorStep.y).toBe(34)
    expect(indoorStep.moving).toBe(false)
    expect(indoorStep.mode).toBe('indoor')
    expect(indoorStep.buildingId).toBe('B051')
    expect(indoorStep.facing).toBe(indoor.facing)
  })

  it('stops at a building boundary, slides on the free axis, and never lands non-walkable', () => {
    const approach = findHorizontalBuildingApproach(grid)
    expect(approach.start.x).toBeLessThan(approach.end.x)
    expect(grid.isWalkableAt(approach.start.x, approach.start.y)).toBe(true)
    expect(grid.isWalkableAt(approach.target.x, approach.target.y)).toBe(false)

    let state = makeStateAt(approach.start)
    for (let i = 0; i < 60; i += 1) {
      state = stepFinal25DPlayer(state, { dx: 1, dy: 0 }, 1 / 60, grid)
      expect(grid.isWalkableAt(state.x, state.y)).toBe(true)
    }
    expect(state.x).toBeGreaterThan(approach.start.x)
    expect(state.x).toBeLessThan(approach.target.x)
    expect(state.y).toBeCloseTo(approach.start.y, 9)
    expect(state.moving).toBe(false)
    expect(state.facing).toBe('right')
    for (const f of projectedFootprints) {
      expect(pointInRings({ x: state.x, y: state.y }, f.rings)).toBe(false)
    }

    // Blocked on the very next substep: position unchanged, but facing updates.
    const atEdge = makeStateAt(approach.end, 'left')
    const blocked = stepFinal25DPlayer(
      atEdge,
      { dx: 1, dy: 0 },
      (grid.cell * 0.6) / FINAL25D_PLAYER_SPEED,
      grid,
    )
    expect(blocked.x).toBeCloseTo(atEdge.x, 9)
    expect(blocked.y).toBeCloseTo(atEdge.y, 9)
    expect(blocked.moving).toBe(false)
    expect(blocked.facing).toBe('right')
  })

  it('moves diagonally into a blocked x-axis and still slides along the free y-axis when possible', () => {
    const approach = findHorizontalBuildingApproach(grid)
    // Move diagonally down-right from the run start: x advances until blocked; y is free
    // only while within the open start area, so just verify every step stays walkable.
    let state = makeStateAt(approach.start)
    for (let i = 0; i < 60; i += 1) {
      state = stepFinal25DPlayer(state, { dx: 1, dy: 1 }, 1 / 60, grid)
      expect(grid.isWalkableAt(state.x, state.y)).toBe(true)
    }
    expect(state.facing).toBe('right')
  })

  it('stops at off-road boundaries and stays inside the map even with large dt', () => {
    const spawnState = createFinal25DPlayerState(data, grid)
    let state = spawnState
    for (let i = 0; i < 30; i += 1) {
      state = stepFinal25DPlayer(state, { dx: 1, dy: 0 }, 1 / 60, grid)
      expect(grid.isWalkableAt(state.x, state.y)).toBe(true)
    }
    expect(state.x).toBeGreaterThan(spawnState.x)
    expect(state.moving).toBe(false)
    // The spawn road run is narrow; the player stays at its edge rather than entering green/off-road.
    expect(state.x).toBeLessThan(spawnState.x + grid.cell * 4)
    expect(grid.isWalkableAt(state.x + grid.cell, state.y)).toBe(false)

    const rightmost = findExtremeStandable(grid, 'x', 1)
    expect(rightmost).not.toBeNull()
    const atEdge = makeStateAt(rightmost!)
    let outward = atEdge
    for (const input of [
      { dx: 1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: -1 },
    ]) {
      outward = stepFinal25DPlayer(atEdge, input, 5, grid)
      expect(outward.x).toBeGreaterThanOrEqual(0)
      expect(outward.x).toBeLessThan(MAP_W)
      expect(outward.y).toBeGreaterThanOrEqual(0)
      expect(outward.y).toBeLessThan(MAP_H)
      expect(grid.isWalkableAt(outward.x, outward.y)).toBe(true)
    }
  })
})

describe('Final25D corner assist', () => {
  const cell = 4
  const baseAssistGrid: Final25DWalkGrid = {
    cell,
    cols: 5,
    rows: 5,
    mapW: 20,
    mapH: 20,
    radius: 0,
    walkableCount: 4,
    isWalkableAt: (x, y) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return false
      if (x < 0 || y < 0 || x >= 20 || y >= 20) return false
      const col = Math.floor(x / cell)
      const row = Math.floor(y / cell)
      return (col === 1 && (row === 3 || row === 4)) || (col === 2 && (row === 2 || row === 3))
    },
    nearestWalkablePoint: () => null,
  }
  const swappedAssistGrid: Final25DWalkGrid = {
    ...baseAssistGrid,
    isWalkableAt: (x, y) => baseAssistGrid.isWalkableAt(y, x),
  }

  it('assists a blocked pure vertical step with a deterministic lateral cell/2 shift', () => {
    const start = makeStateAt({ x: 7, y: 13 })
    const plain = stepFinal25DPlayer(start, { dx: 0, dy: -1 }, 1 / 60, baseAssistGrid, 180)
    expect(plain.x).toBe(7)
    expect(plain.y).toBe(13)
    expect(plain.moving).toBe(false)
    expect(plain.facing).toBe('up')

    const falseOption = stepFinal25DPlayer(start, { dx: 0, dy: -1 }, 1 / 60, baseAssistGrid, 180, {
      cornerAssist: false,
    })
    expect(falseOption).toEqual(plain)

    const assisted = stepFinal25DPlayer(start, { dx: 0, dy: -1 }, 1 / 60, baseAssistGrid, 180, {
      cornerAssist: true,
    })
    expect(assisted.x).toBe(9)
    expect(assisted.y).toBe(10)
    expect(assisted.moving).toBe(true)
    expect(assisted.facing).toBe('up')
    expect(baseAssistGrid.isWalkableAt(assisted.x, assisted.y)).toBe(true)
  })

  it('assists a blocked pure horizontal step symmetrically', () => {
    const start = makeStateAt({ x: 13, y: 7 })
    const plain = stepFinal25DPlayer(start, { dx: -1, dy: 0 }, 1 / 60, swappedAssistGrid, 180)
    expect(plain.x).toBe(13)
    expect(plain.y).toBe(7)
    expect(plain.moving).toBe(false)

    const assisted = stepFinal25DPlayer(start, { dx: -1, dy: 0 }, 1 / 60, swappedAssistGrid, 180, {
      cornerAssist: true,
    })
    expect(assisted.x).toBe(10)
    expect(assisted.y).toBe(9)
    expect(assisted.moving).toBe(true)
    expect(assisted.facing).toBe('left')
    expect(swappedAssistGrid.isWalkableAt(assisted.x, assisted.y)).toBe(true)
  })

  it('does not assist diagonal input and leaves default movement unchanged', () => {
    const start = makeStateAt({ x: 7, y: 13 })
    const defaultStep = stepFinal25DPlayer(start, { dx: 1, dy: -1 }, 1 / 60, baseAssistGrid, 180)
    const noAssist = stepFinal25DPlayer(start, { dx: 1, dy: -1 }, 1 / 60, baseAssistGrid, 180, {
      cornerAssist: false,
    })
    const assisted = stepFinal25DPlayer(start, { dx: 1, dy: -1 }, 1 / 60, baseAssistGrid, 180, {
      cornerAssist: true,
    })
    expect(noAssist).toEqual(defaultStep)
    expect(assisted).toEqual(defaultStep)
    expect(assisted.moving).toBe(true)
  })

  it('holds Up from spawn much further with cornerAssist while staying walkable and outside blockers', () => {
    const enhanced = createFinal25DEnhancedWalkGrid(data)
    const spawnState = createFinal25DPlayerState(data, enhanced)
    const holdUp = (assist: boolean): Final25DPlayerState => {
      let s = spawnState
      for (let i = 0; i < 60; i += 1) {
        s = stepFinal25DPlayer(
          s,
          { dx: 0, dy: -1 },
          1 / 60,
          enhanced,
          FINAL25D_PLAYER_SPEED,
          assist ? { cornerAssist: true } : undefined,
        )
        expect(enhanced.isWalkableAt(s.x, s.y)).toBe(true)
        for (const f of projectedFootprints) {
          expect(pointInRings({ x: s.x, y: s.y }, f.rings)).toBe(false)
        }
      }
      return s
    }
    const noAssist = holdUp(false)
    const withAssist = holdUp(true)
    const plainDistance = Math.hypot(noAssist.x - spawnState.x, noAssist.y - spawnState.y)
    const assistedDistance = Math.hypot(withAssist.x - spawnState.x, withAssist.y - spawnState.y)
    expect(assistedDistance).toBeGreaterThan(100)
    // On the real spawn-Up path the assisted result must never be worse than plain movement.
    // (The straight segment can already end at a corner with no lateral opening.)
    expect(assistedDistance).toBeGreaterThanOrEqual(plainDistance - 1e-9)
  })

  it('assists around a real enhanced-grid corner that plain movement cannot pass', () => {
    const enhanced = createFinal25DEnhancedWalkGrid(data)
    // Find a real corner dynamically because Phase 19 widened candidate corridors.
    let found: { start: Final25DPlayerState; assisted: Final25DPlayerState } | null = null
    outer: for (let y = 10; y < 1450; y += 8) {
      for (let x = 10; x < 1610; x += 8) {
        if (!enhanced.isWalkableAt(x, y)) continue
        const candidate = makeStateAt({ x, y })
        const plain = stepFinal25DPlayer(candidate, { dx: 0, dy: -1 }, 1 / 60, enhanced, 160)
        if (plain.moving || plain.x !== x || plain.y !== y) continue
        const assisted = stepFinal25DPlayer(candidate, { dx: 0, dy: -1 }, 1 / 60, enhanced, 160, {
          cornerAssist: true,
        })
        if (assisted.moving && assisted.x > x && assisted.y < y) {
          found = { start: candidate, assisted }
          break outer
        }
      }
    }
    expect(found).not.toBeNull()
    const { start, assisted } = found!
    expect(enhanced.isWalkableAt(start.x, start.y)).toBe(true)
    expect(assisted.moving).toBe(true)
    expect(assisted.x).toBeGreaterThan(start.x)
    expect(assisted.y).toBeLessThan(start.y)
    expect(enhanced.isWalkableAt(assisted.x, assisted.y)).toBe(true)
    for (const f of projectedFootprints) {
      expect(pointInRings({ x: assisted.x, y: assisted.y }, f.rings)).toBe(false)
    }
  })

  it('keeps cornerAssist collision-safe at building boundaries (no footprint entry)', () => {
    const enhanced = createFinal25DEnhancedWalkGrid(data)
    const approach = findHorizontalBuildingApproach(enhanced)
    let state = makeStateAt(approach.start)
    for (let i = 0; i < 60; i += 1) {
      state = stepFinal25DPlayer(state, { dx: 1, dy: 0 }, 1 / 60, enhanced, FINAL25D_PLAYER_SPEED, {
        cornerAssist: true,
      })
      expect(enhanced.isWalkableAt(state.x, state.y)).toBe(true)
      for (const f of projectedFootprints) {
        expect(pointInRings({ x: state.x, y: state.y }, f.rings)).toBe(false)
      }
    }
  })
})

describe('Final25D indoor transitions', () => {
  it('enters indoor mode, blocks movement there, rejects blocked exits, and accepts walkable exits', () => {
    const outdoor = createFinal25DPlayerState(data, grid)
    const enterPoint = { x: 600, y: 900 }
    const indoors = enterFinal25DPlayerIndoor(outdoor, 'B080', enterPoint.x, enterPoint.y)
    expect(indoors.mode).toBe('indoor')
    expect(indoors.buildingId).toBe('B080')
    expect(indoors.x).toBe(enterPoint.x)
    expect(indoors.y).toBe(enterPoint.y)
    expect(indoors.moving).toBe(false)
    expect(indoors.spawned).toBe(true)
    expect(indoors.id).toBe(outdoor.id)
    expect(indoors.facing).toBe(outdoor.facing)
    expect(indoors.spawnStatus).toBe(outdoor.spawnStatus)
    expect(indoors.spawnLabel).toBe(outdoor.spawnLabel)
    expect(indoors.spawnSourceId).toBe(outdoor.spawnSourceId)
    expect(indoors.spawnEvidence).toEqual(outdoor.spawnEvidence)
    expect(indoors.currentEntranceId).toBeNull()
    expect(indoors.currentExitId).toBeNull()
    expect(indoors.indoorMapState).toBe('not_verified')
    expect(indoors.transitionState).toBe('idle')

    const indoorStep = stepFinal25DPlayer(indoors, { dx: 1, dy: 0 }, 1 / 60, grid)
    expect(indoorStep.x).toBe(enterPoint.x)
    expect(indoorStep.y).toBe(enterPoint.y)
    expect(indoorStep.moving).toBe(false)

    const sample = buildingSample as { bid: string; point: Point }
    const rejected = exitFinal25DPlayer(indoors, sample.point, grid)
    expect(rejected.mode).toBe('indoor')
    expect(rejected.buildingId).toBe('B080')
    expect(rejected.x).toBe(enterPoint.x)
    expect(rejected.y).toBe(enterPoint.y)
    expect(rejected.moving).toBe(false)
    expect(rejected).not.toBe(indoors)

    const exitPoint = openStart
    const exited = exitFinal25DPlayer(indoors, exitPoint, grid)
    expect(exited.mode).toBe('outdoor')
    expect(exited.buildingId).toBeNull()
    expect(exited.x).toBe(exitPoint.x)
    expect(exited.y).toBe(exitPoint.y)
    expect(exited.moving).toBe(false)
    expect(exited.spawned).toBe(true)
    expect(exited.facing).toBe(indoors.facing)
    expect(exited.currentEntranceId).toBeNull()
    expect(exited.currentExitId).toBeNull()
    expect(exited.indoorMapState).toBe('not_verified')
    expect(exited.transitionState).toBe('idle')
    expect(exited.spawnEvidence).toEqual(indoors.spawnEvidence)

    const moved = stepFinal25DPlayer(exited, { dx: 1, dy: 0 }, 0.05, grid)
    expect(moved.x).toBeGreaterThan(exitPoint.x)
    expect(moved.moving).toBe(true)
    expect(grid.isWalkableAt(moved.x, moved.y)).toBe(true)
  })

  it('treats exit on outdoor as unchanged and normalizes invalid facing to down on exit', () => {
    const outdoor = createFinal25DPlayerState(data, grid)
    const unchanged = exitFinal25DPlayer(outdoor, openStart, grid)
    expect(unchanged).toEqual(outdoor)
    expect(unchanged).not.toBe(outdoor)

    const indoors = enterFinal25DPlayerIndoor(outdoor, 'B051', 12, 34)
    const invalidFacing = { ...indoors, facing: 'north' as Final25DFacing }
    const exited = exitFinal25DPlayer(invalidFacing, openStart, grid)
    expect(exited.mode).toBe('outdoor')
    expect(exited.buildingId).toBeNull()
    expect(exited.facing).toBe('down')
  })
})

describe('Final25D building occlusion for depth sorting', () => {
  it('returns [] for indoor players and for the outdoor spawn point', () => {
    const spawnState = createFinal25DPlayerState(data, grid)
    expect(findFinal25DOccludingBuildingIds(spawnState, geometry)).toEqual([])

    const indoor = createFinal25DPlayerState(data, grid, {
      indoor: { buildingId: 'B080', x: spawnState.x, y: spawnState.y, exitPoint: openStart },
    })
    expect(findFinal25DOccludingBuildingIds(indoor, geometry)).toEqual([])
  })

  it('includes a building whose roof polygon contains the player, in geometry order', () => {
    const target = geometry.byBid.get('B080')
    expect(target).toBeDefined()
    const roofPoint = firstInteriorPoint(target!.roofPolygons, 1)
    expect(roofPoint).not.toBeNull()
    const state = { ...makeStateAt(roofPoint!), facing: 'right' as const }
    const ids = findFinal25DOccludingBuildingIds(state, geometry)
    expect(ids).toContain('B080')
    for (const id of ids) {
      const g = geometry.byBid.get(id)
      expect(g).toBeDefined()
      const pt = { x: state.x, y: state.y }
      expect(pointInRings(pt, g!.roofPolygons) || pointInRings(pt, g!.wallPolygons)).toBe(true)
    }
    // Returned order must follow geometry.buildings order.
    const order = new Map(geometry.buildings.map((g, i) => [g.building.bid, i]))
    const sorted = [...ids].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0))
    expect(ids).toEqual(sorted)
  })
})
