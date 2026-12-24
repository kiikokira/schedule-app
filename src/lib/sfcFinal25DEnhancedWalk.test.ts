/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import { validateFinal25DMapData, type Final25DMapData } from './sfcFinal25DData'
import { createFinal25DWalkGrid, type Final25DWalkGrid, type Point } from './sfcFinal25DPlayer'
import {
  FINAL25D_WALK_NETWORK,
  type Final25DWalkNetworkData,
} from './sfcFinal25DWalkNetwork'
import {
  FINAL25D_ENTRANCES,
  isUsableEntrance,
  type Final25DEntranceData,
} from './sfcFinal25DEntrances'
import {
  FINAL25D_ENHANCED_CORRIDOR_RADIUS,
  computeFinal25DReachableMask,
  createFinal25DEnhancedWalkGrid,
  isFinal25DPointReachable,
} from './sfcFinal25DEnhancedWalk'
import { parsePathRings, planeToScreen, pointInRings } from './sfcFinal25DProjection'

const data: Final25DMapData = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const P = data.meta.projection.params
const MAP_W = data.meta.canvas.w
const MAP_H = data.meta.canvas.h

const phase17Grid = createFinal25DWalkGrid(data)
const enhancedGrid = createFinal25DEnhancedWalkGrid(data)

type Shape = { d: string; fill: string }

const roadShapes = data.ground.roads.map((s: Shape) => parsePathRings(s.d))
const waterShapes = data.ground.water.map((s: Shape) => parsePathRings(s.d))
const sportShapes = data.ground.sports_facilities.map((s: Shape) => parsePathRings(s.d))
const greenShapes = data.ground.green_areas.map((s: Shape) => parsePathRings(s.d))
const projectedFootprints = data.buildings.map((building) => ({
  bid: building.bid,
  rings: building.planeFootprint.map((ring) =>
    ring.map(([xSvg, ySvg]) => planeToScreen(xSvg, ySvg, P)),
  ),
}))

function inAnyShape(pt: Point, shapes: readonly Point[][][]): boolean {
  return shapes.some((rings) => pointInRings(pt, rings))
}

function pointInBlocker(pt: Point): boolean {
  return (
    inAnyShape(pt, waterShapes) ||
    inAnyShape(pt, sportShapes) ||
    projectedFootprints.some((f) => pointInRings(pt, f.rings))
  )
}

/** Cell centers inside a blocker polygon should never be standable. */
function blockerCellSamples(
  rings: readonly Point[][],
  g: Final25DWalkGrid,
  limit = 200,
): Point[] {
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
  const col0 = Math.max(0, Math.floor(minX / g.cell))
  const col1 = Math.min(g.cols - 1, Math.floor(maxX / g.cell))
  const row0 = Math.max(0, Math.floor(minY / g.cell))
  const row1 = Math.min(g.rows - 1, Math.floor(maxY / g.cell))
  const samples: Point[] = []
  for (let row = row0; row <= row1 && samples.length < limit; row += 1) {
    for (let col = col0; col <= col1 && samples.length < limit; col += 1) {
      const pt = { x: (col + 0.5) * g.cell, y: (row + 0.5) * g.cell }
      if (pointInRings(pt, rings)) samples.push(pt)
    }
  }
  return samples
}

/**
 * Find a cell center off the Phase17 walk envelope and clear of all blockers,
 * so a synthetic corridor/entrance disc can create standable cells around it.
 */
function findClearPoint(clearance = 28): Point {
  const clearsBlockers = (pt: Point): boolean => {
    for (let a = 0; a < 16; a += 1) {
      const angle = (a / 16) * Math.PI * 2
      for (const r of [clearance / 2, clearance]) {
        if (pointInBlocker({ x: pt.x + Math.cos(angle) * r, y: pt.y + Math.sin(angle) * r })) {
          return false
        }
      }
    }
    return !pointInBlocker(pt)
  }
  for (let row = 12; row < enhancedGrid.rows - 12; row += 1) {
    for (let col = 12; col < enhancedGrid.cols - 12; col += 1) {
      const pt = { x: (col + 0.5) * enhancedGrid.cell, y: (row + 0.5) * enhancedGrid.cell }
      if (phase17Grid.isWalkableAt(pt.x, pt.y)) continue
      if (clearsBlockers(pt)) return pt
    }
  }
  throw new Error('no clear off-road point found')
}

const clearPoint = findClearPoint()

function makeNetwork(
  edges: Array<{
    id?: string
    status: 'confirmed' | 'candidate' | 'unverified' | 'blocked'
    walkableForExploration?: boolean
    geometry: [number, number][]
  }>,
): Final25DWalkNetworkData {
  return {
    meta: { canvas: { w: MAP_W, h: MAP_H } },
    nodes: [],
    edges: edges.map((edge, index) => ({
      id: edge.id ?? `SYN-E${index}`,
      from: 'SYN-N0',
      to: 'SYN-N1',
      status: edge.status,
      walkableForExploration:
        edge.walkableForExploration ?? (edge.status === 'confirmed' || edge.status === 'candidate'),
      geometry: edge.geometry,
      planeGeometry: edge.geometry,
    })),
  } as unknown as Final25DWalkNetworkData
}

function makeEntrances(
  entrances: Array<{
    id?: string
    status: 'confirmed' | 'candidate' | 'unverified' | 'blocked'
    x: number
    y: number
    usable?: boolean
  }>,
): Final25DEntranceData {
  return {
    meta: { canvas: { w: MAP_W, h: MAP_H } },
    buildings: [],
    entrances: entrances.map((entrance, index) => ({
      id: entrance.id ?? `SYN-EC${index}`,
      buildingId: 'B000',
      status: entrance.status,
      usableForProvisionalEntry:
        entrance.usable ?? (entrance.status === 'confirmed' || entrance.status === 'candidate'),
      x: entrance.x,
      y: entrance.y,
    })),
  } as unknown as Final25DEntranceData
}

const emptyNetwork = makeNetwork([])
const emptyEntrances = makeEntrances([])

describe('Final25D enhanced walk grid', () => {
  it('exposes defaults, caches per data+options identity, and falls back safely on invalid options', () => {
    expect(FINAL25D_ENHANCED_CORRIDOR_RADIUS).toBe(14)
    expect(enhancedGrid.cell).toBe(4)
    expect(enhancedGrid.radius).toBe(6)
    expect(enhancedGrid.mapW).toBe(MAP_W)
    expect(enhancedGrid.mapH).toBe(MAP_H)
    expect(enhancedGrid.cols).toBe(Math.ceil(MAP_W / enhancedGrid.cell))
    expect(enhancedGrid.rows).toBe(Math.ceil(MAP_H / enhancedGrid.cell))
    expect(enhancedGrid.walkableCount).toBeGreaterThan(0)
    expect(enhancedGrid.walkableCount).toBeLessThan(enhancedGrid.cols * enhancedGrid.rows)

    expect(createFinal25DEnhancedWalkGrid(data)).toBe(enhancedGrid)
    expect(
      createFinal25DEnhancedWalkGrid(data, { cell: 4, radius: 6, corridorRadius: 14 }),
    ).toBe(enhancedGrid)
    expect(
      createFinal25DEnhancedWalkGrid(data, {
        network: FINAL25D_WALK_NETWORK,
        entrances: FINAL25D_ENTRANCES,
      }),
    ).toBe(enhancedGrid)
    for (const bad of [
      { cell: 0, radius: -1, corridorRadius: 0 },
      { cell: Number.NaN, radius: Number.POSITIVE_INFINITY, corridorRadius: -3 },
      { cell: -4, radius: Number.NaN, corridorRadius: Number.NaN },
    ]) {
      const fallback = createFinal25DEnhancedWalkGrid(data, bad)
      expect(fallback).toBe(enhancedGrid)
      expect(fallback.cell).toBe(4)
      expect(fallback.radius).toBe(6)
    }

    const narrower = createFinal25DEnhancedWalkGrid(data, { corridorRadius: 8 })
    expect(narrower).not.toBe(enhancedGrid)
    expect(createFinal25DEnhancedWalkGrid(data, { corridorRadius: 8 })).toBe(narrower)
    expect(narrower.walkableCount).toBeLessThan(enhancedGrid.walkableCount)

    const netA = makeNetwork([
      { status: 'candidate', geometry: [[clearPoint.x, clearPoint.y], [clearPoint.x + 20, clearPoint.y]] },
    ])
    const netB = makeNetwork([])
    const gridA1 = createFinal25DEnhancedWalkGrid(data, { network: netA, entrances: emptyEntrances })
    const gridA2 = createFinal25DEnhancedWalkGrid(data, { network: netA, entrances: emptyEntrances })
    const gridB = createFinal25DEnhancedWalkGrid(data, { network: netB, entrances: emptyEntrances })
    expect(gridA2).toBe(gridA1)
    expect(gridB).not.toBe(gridA1)
    expect(gridA1).not.toBe(enhancedGrid)
  })

  it('expands walkable coverage beyond Phase17, makes spawn standable, and never opens blockers or outside', () => {
    expect(enhancedGrid.walkableCount).toBeGreaterThan(phase17Grid.walkableCount)
    expect(enhancedGrid.walkableCount).toBeGreaterThan(phase17Grid.walkableCount * 1.2)

    const rawSpawn = planeToScreen(154, 306.5, P)
    expect(enhancedGrid.isWalkableAt(rawSpawn.x, rawSpawn.y)).toBe(true)

    // Every sampled cell center inside water, sports, or building footprints stays blocked.
    let checkedBlockers = 0
    for (const shapes of [waterShapes, sportShapes]) {
      for (const rings of shapes) {
        for (const pt of blockerCellSamples(rings, enhancedGrid, 40)) {
          checkedBlockers += 1
          expect(pointInBlocker(pt)).toBe(true)
          expect(enhancedGrid.isWalkableAt(pt.x, pt.y)).toBe(false)
        }
      }
    }
    for (const footprint of projectedFootprints) {
      for (const pt of blockerCellSamples(footprint.rings, enhancedGrid, 20)) {
        checkedBlockers += 1
        expect(enhancedGrid.isWalkableAt(pt.x, pt.y)).toBe(false)
      }
    }
    expect(checkedBlockers).toBeGreaterThan(0)

    const greenOffRoad = greenShapes
      .map((rings) => {
        for (let row = 1; row < enhancedGrid.rows - 1; row += 1) {
          for (let col = 1; col < enhancedGrid.cols - 1; col += 1) {
            const pt = { x: (col + 0.5) * enhancedGrid.cell, y: (row + 0.5) * enhancedGrid.cell }
            if (pointInRings(pt, rings) && !inAnyShape(pt, roadShapes) && !pointInBlocker(pt)) {
              if (!enhancedGrid.isWalkableAt(pt.x, pt.y)) return pt
            }
          }
        }
        return null
      })
      .find((pt): pt is Point => pt !== null)
    if (greenOffRoad) {
      expect(phase17Grid.isWalkableAt(greenOffRoad.x, greenOffRoad.y)).toBe(false)
      expect(enhancedGrid.isWalkableAt(greenOffRoad.x, greenOffRoad.y)).toBe(false)
    }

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
      expect(enhancedGrid.isWalkableAt(pt.x, pt.y)).toBe(false)
    }
  })

  it('gives every one of the 93 usable entrances a standable point within 32px', () => {
    const usable = FINAL25D_ENTRANCES.entrances.filter(isUsableEntrance)
    expect(usable).toHaveLength(93)
    let maxDistance = 0
    let worstId = ''
    for (const entrance of usable) {
      const nearest = enhancedGrid.nearestWalkablePoint(entrance.x, entrance.y, 32)
      expect(nearest, `entrance ${entrance.id}`).not.toBeNull()
      expect(enhancedGrid.isWalkableAt(nearest!.x, nearest!.y)).toBe(true)
      const dist = Math.hypot(nearest!.x - entrance.x, nearest!.y - entrance.y)
      expect(dist).toBeLessThanOrEqual(32)
      if (dist > maxDistance) {
        maxDistance = dist
        worstId = entrance.id
      }
    }
    // All usable entrances stay within the 32px interaction radius after orientation change.
    expect(maxDistance).toBeLessThanOrEqual(32)
    expect(worstId).not.toBe('')
  })

  it('adds corridors only for confirmed/candidate edges with walkableForExploration !== false', () => {
    const p = clearPoint
    const geometry: [number, number][] = [
      [p.x, p.y],
      [p.x + 20, p.y],
    ]
    const blockedPoint = { x: p.x + 10, y: p.y }

    expect(phase17Grid.isWalkableAt(blockedPoint.x, blockedPoint.y)).toBe(false)

    const candidateGrid = createFinal25DEnhancedWalkGrid(data, {
      network: makeNetwork([{ status: 'candidate', geometry }]),
      entrances: emptyEntrances,
    })
    expect(candidateGrid.isWalkableAt(blockedPoint.x, blockedPoint.y)).toBe(true)
    // Both ends and the midpoint are covered by sampled corridor disks.
    expect(candidateGrid.isWalkableAt(p.x, p.y)).toBe(true)
    expect(candidateGrid.isWalkableAt(p.x + 20, p.y)).toBe(true)

    const confirmedGrid = createFinal25DEnhancedWalkGrid(data, {
      network: makeNetwork([{ status: 'confirmed', geometry }]),
      entrances: emptyEntrances,
    })
    expect(confirmedGrid.isWalkableAt(blockedPoint.x, blockedPoint.y)).toBe(true)

    const unverifiedGrid = createFinal25DEnhancedWalkGrid(data, {
      network: makeNetwork([{ status: 'unverified', geometry, walkableForExploration: false }]),
      entrances: emptyEntrances,
    })
    expect(unverifiedGrid.isWalkableAt(blockedPoint.x, blockedPoint.y)).toBe(false)
    expect(unverifiedGrid.walkableCount).toBe(phase17Grid.walkableCount)

    const blockedGrid = createFinal25DEnhancedWalkGrid(data, {
      network: makeNetwork([{ status: 'blocked', geometry, walkableForExploration: false }]),
      entrances: emptyEntrances,
    })
    expect(blockedGrid.isWalkableAt(blockedPoint.x, blockedPoint.y)).toBe(false)

    // Even with a candidate-looking status, explicitly excluded corridors must not be added.
    const excludedGrid = createFinal25DEnhancedWalkGrid(data, {
      network: makeNetwork([{ status: 'candidate', geometry, walkableForExploration: false }]),
      entrances: emptyEntrances,
    })
    expect(excludedGrid.isWalkableAt(blockedPoint.x, blockedPoint.y)).toBe(false)
  })

  it('adds entrance access discs only for usable entrances', () => {
    const p = clearPoint
    expect(phase17Grid.isWalkableAt(p.x, p.y)).toBe(false)

    const candidateGrid = createFinal25DEnhancedWalkGrid(data, {
      network: emptyNetwork,
      entrances: makeEntrances([{ status: 'candidate', x: p.x, y: p.y }]),
    })
    expect(candidateGrid.isWalkableAt(p.x, p.y)).toBe(true)

    const confirmedGrid = createFinal25DEnhancedWalkGrid(data, {
      network: emptyNetwork,
      entrances: makeEntrances([{ status: 'confirmed', x: p.x, y: p.y }]),
    })
    expect(confirmedGrid.isWalkableAt(p.x, p.y)).toBe(true)

    const unverifiedGrid = createFinal25DEnhancedWalkGrid(data, {
      network: emptyNetwork,
      entrances: makeEntrances([{ status: 'unverified', x: p.x, y: p.y, usable: false }]),
    })
    expect(unverifiedGrid.isWalkableAt(p.x, p.y)).toBe(false)

    const blockedGrid = createFinal25DEnhancedWalkGrid(data, {
      network: emptyNetwork,
      entrances: makeEntrances([{ status: 'blocked', x: p.x, y: p.y, usable: false }]),
    })
    expect(blockedGrid.isWalkableAt(p.x, p.y)).toBe(false)
  })

  it('keeps blockers overriding synthetic corridors and discs', () => {
    let blockerPoint: Point | null = null
    for (const footprint of projectedFootprints) {
      const samples = blockerCellSamples(footprint.rings, enhancedGrid, 1)
      if (samples.length > 0) {
        blockerPoint = samples[0]!
        break
      }
    }
    expect(blockerPoint).not.toBeNull()
    const p = blockerPoint!
    const grid = createFinal25DEnhancedWalkGrid(data, {
      network: makeNetwork([
        {
          status: 'candidate',
          geometry: [
            [p.x - 30, p.y],
            [p.x + 30, p.y],
          ],
        },
      ]),
      entrances: makeEntrances([{ status: 'candidate', x: p.x, y: p.y }]),
    })
    expect(grid.isWalkableAt(p.x, p.y)).toBe(false)
  })
})

describe('Final25D reachable mask', () => {
  it('marks spawn-connected cells reachable and isolated components unreachable on the real grid', () => {
    const spawn = planeToScreen(154, 306.5, P)
    const mask = computeFinal25DReachableMask(enhancedGrid, spawn)
    expect(mask).toBeInstanceOf(Uint8Array)
    expect(mask.length).toBe(enhancedGrid.cols * enhancedGrid.rows)
    expect(isFinal25DPointReachable(mask, enhancedGrid, spawn)).toBe(true)

    // A directly adjacent standable cell from spawn must be reachable.
    const spawnCol = Math.floor(spawn.x / enhancedGrid.cell)
    const spawnRow = Math.floor(spawn.y / enhancedGrid.cell)
    let neighbor: Point | null = null
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ] as const) {
      const pt = {
        x: (spawnCol + dc + 0.5) * enhancedGrid.cell,
        y: (spawnRow + dr + 0.5) * enhancedGrid.cell,
      }
      if (enhancedGrid.isWalkableAt(pt.x, pt.y)) {
        neighbor = pt
        break
      }
    }
    expect(neighbor).not.toBeNull()
    expect(isFinal25DPointReachable(mask, enhancedGrid, neighbor!)).toBe(true)

    // Every cell marked reachable is standable, and any standable cell not in the mask
    // (an isolated component) must have mask value 0.
    let reachableCount = 0
    let isolatedCount = 0
    for (let row = 0; row < enhancedGrid.rows; row += 1) {
      for (let col = 0; col < enhancedGrid.cols; col += 1) {
        const pt = {
          x: (col + 0.5) * enhancedGrid.cell,
          y: (row + 0.5) * enhancedGrid.cell,
        }
        const standable = enhancedGrid.isWalkableAt(pt.x, pt.y)
        const marked = mask[row * enhancedGrid.cols + col] === 1
        if (marked) {
          reachableCount += 1
          expect(standable).toBe(true)
        } else if (standable) {
          isolatedCount += 1
        }
      }
    }
    expect(reachableCount).toBeGreaterThan(0)
    expect(reachableCount).toBeLessThan(enhancedGrid.walkableCount)
    expect(isolatedCount).toBeGreaterThan(0)
  })

  it('handles disconnected synthetic cells and empty masks for non-walkable starts', () => {
    const cell = 4
    const cols = 3
    const rows = 1
    const fakeGrid: Final25DWalkGrid = {
      cell,
      cols,
      rows,
      mapW: cols * cell,
      mapH: rows * cell,
      radius: 0,
      walkableCount: 2,
      isWalkableAt: (x, y) => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false
        if (x < 0 || y < 0 || x >= cols * cell || y >= rows * cell) return false
        const col = Math.floor(x / cell)
        const row = Math.floor(y / cell)
        return row === 0 && (col === 0 || col === 2)
      },
      nearestWalkablePoint: () => null,
    }
    const mask = computeFinal25DReachableMask(fakeGrid, { x: 2, y: 2 })
    expect(Array.from(mask)).toEqual([1, 0, 0])
    expect(isFinal25DPointReachable(mask, fakeGrid, { x: 2, y: 2 })).toBe(true)
    expect(isFinal25DPointReachable(mask, fakeGrid, { x: 10, y: 2 })).toBe(false)

    const empty = computeFinal25DReachableMask(fakeGrid, { x: 6, y: 2 })
    expect(empty.length).toBe(cols * rows)
    expect(Array.from(empty)).toEqual([0, 0, 0])
    expect(isFinal25DPointReachable(empty, fakeGrid, { x: 2, y: 2 })).toBe(false)
    expect(isFinal25DPointReachable(empty, fakeGrid, { x: 6, y: 2 })).toBe(false)
  })

  it('rejects non-finite/out-of-bounds points and mismatched masks in isFinal25DPointReachable', () => {
    const mask = computeFinal25DReachableMask(enhancedGrid, { x: 399.2, y: 1318.8 })
    for (const pt of [
      { x: Number.NaN, y: 100 },
      { x: 100, y: Number.POSITIVE_INFINITY },
      { x: -1, y: 100 },
      { x: MAP_W, y: 100 },
      { x: 100, y: MAP_H },
      { x: MAP_W + 5, y: 100 },
    ]) {
      expect(isFinal25DPointReachable(mask, enhancedGrid, pt)).toBe(false)
    }
    expect(isFinal25DPointReachable(new Uint8Array(3), enhancedGrid, { x: 399.2, y: 1318.8 })).toBe(false)
  })
})
