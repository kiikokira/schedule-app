import { describe, it, expect } from 'vitest'
import {
  blockedAt, collides, isWalkable, moveWithCollision, nearestWalkable, findPath, clampCamera, hudInset,
  type Blocker, type WalkGrid, type WalkOptions,
} from './sfcCampusMovement'

const base: WalkOptions = { blockers: [], radius: 6, mapW: 200, mapH: 200 }

describe('collides', () => {
  it('detects a circle against a rect', () => {
    const wall: Blocker = { kind: 'rect', x: 0, y: 0, w: 20, h: 20 }
    expect(collides(10, 10, [wall], 6)).toBe(true)
    expect(collides(30, 10, [wall], 6)).toBe(false)
  })
  it('detects a circle against a circle', () => {
    const pond: Blocker = { kind: 'circle', x: 50, y: 50, r: 10 }
    expect(collides(55, 50, [pond], 6)).toBe(true)
    expect(collides(70, 50, [pond], 6)).toBe(false)
  })
})

describe('moveWithCollision', () => {
  it('blocks x and slides along y', () => {
    const wall: Blocker = { kind: 'rect', x: 20, y: 0, w: 20, h: 100 }
    const o: WalkOptions = { ...base, blockers: [wall] }
    expect(moveWithCollision({ x: 10, y: 30 }, 20, 5, o)).toEqual({ x: 10, y: 35 })
  })
  it('clamps to the map bounds', () => {
    expect(moveWithCollision({ x: 10, y: 10 }, -50, -50, base)).toEqual({ x: 6, y: 6 })
  })
})

describe('isWalkable', () => {
  it('rejects the outer radius', () => {
    expect(isWalkable({ x: 3, y: 50 }, base)).toBe(false)
    expect(isWalkable({ x: 50, y: 50 }, base)).toBe(true)
  })
})

describe('findPath', () => {
  const wall: Blocker = { kind: 'rect', x: 80, y: 0, w: 20, h: 160 }
  const o: WalkOptions = { ...base, blockers: [wall] }
  it('routes around a wall and stays walkable', () => {
    const path = findPath({ x: 20, y: 100 }, { x: 160, y: 100 }, o, 10)
    expect(path.length).toBeGreaterThan(2)
    expect(path.every((p) => isWalkable(p, o))).toBe(true)
    const end = path[path.length - 1]
    expect(Math.hypot(end.x - 160, end.y - 100)).toBeLessThanOrEqual(10)
  })
  it('returns [] when the goal is fully walled off', () => {
    const fullWall: Blocker = { kind: 'rect', x: 80, y: 0, w: 20, h: 200 }
    expect(findPath({ x: 20, y: 100 }, { x: 160, y: 100 }, { ...base, blockers: [fullWall] }, 10)).toEqual([])
  })
  it('moves a blocked goal to walkable ground', () => {
    const block: Blocker = { kind: 'rect', x: 80, y: 80, w: 40, h: 40 }
    const o2: WalkOptions = { ...base, blockers: [block] }
    const path = findPath({ x: 20, y: 100 }, { x: 100, y: 100 }, o2, 10)
    expect(path.length).toBeGreaterThan(0)
    expect(path.every((p) => isWalkable(p, o2))).toBe(true)
  })
  it('does not append a deep-blocked goal to the path', () => {
    const big: Blocker = { kind: 'rect', x: 100, y: 100, w: 600, h: 600 }
    const o3: WalkOptions = { blockers: [big], radius: 6, mapW: 800, mapH: 800 }
    const path = findPath({ x: 50, y: 50 }, { x: 400, y: 400 }, o3, 16)
    expect(path.length).toBeGreaterThan(0)
    expect(path.every((p) => isWalkable(p, o3))).toBe(true)
  })
  it('returns no path when start and goal share a blocked cell', () => {
    const big: Blocker = { kind: 'rect', x: 100, y: 100, w: 600, h: 600 }
    const o3: WalkOptions = { blockers: [big], radius: 6, mapW: 800, mapH: 800 }
    const path = findPath({ x: 400, y: 400 }, { x: 400, y: 400 }, o3, 16)
    expect(path.length).toBe(0)
    expect(path.every((p) => isWalkable(p, o3))).toBe(true)
  })
})

describe('nearestWalkable', () => {
  it('moves a blocked point to free ground', () => {
    const wall: Blocker = { kind: 'rect', x: 40, y: 40, w: 40, h: 40 }
    const o: WalkOptions = { ...base, blockers: [wall] }
    const p = nearestWalkable({ x: 60, y: 60 }, o, 10)
    expect(isWalkable(p, o)).toBe(true)
    expect(Math.hypot(p.x - 60, p.y - 60)).toBeLessThanOrEqual(40)
  })
})

function gridOf(cols: number, rows: number, blocked: Array<[number, number]>, cell = 8): WalkGrid {
  const walkable = new Uint8Array(cols * rows).fill(1)
  for (const [c, r] of blocked) walkable[r * cols + c] = 0
  return { cell, cols, rows, walkable }
}

function gridOptions(grid: WalkGrid, radius = 4): WalkOptions {
  return { blockers: [], radius, mapW: grid.cols * grid.cell, mapH: grid.rows * grid.cell, grid }
}

describe('grid walkability', () => {
  it('blocks a circle that overlaps a blocked tile', () => {
    const o = gridOptions(gridOf(10, 10, [[5, 5]]))
    expect(blockedAt(5 * 8 + 4, 5 * 8 + 4, o)).toBe(true)
    expect(blockedAt(5 * 8 + 4, 5 * 8 + 4 + 13, o)).toBe(false)
    expect(isWalkable({ x: 5 * 8 + 4, y: 5 * 8 + 4 }, o)).toBe(false)
    expect(isWalkable({ x: 5 * 8 + 4, y: 5 * 8 + 4 + 13 }, o)).toBe(true)
  })
  it('still applies rect blockers when a grid is present', () => {
    const o: WalkOptions = {
      ...gridOptions(gridOf(10, 10, [])),
      blockers: [{ kind: 'rect', x: 0, y: 0, w: 40, h: 8 }],
    }
    expect(isWalkable({ x: 20, y: 4 }, o)).toBe(false)
  })
  it('stops movement at a grid wall', () => {
    const grid = gridOf(10, 10, [[5, 4], [5, 5], [5, 6]])
    const o = gridOptions(grid, 2)
    const moved = moveWithCollision({ x: 4 * 8 + 4, y: 5 * 8 + 4 }, 8, 0, o)
    expect(moved.x).toBe(4 * 8 + 4)
  })
  it('routes a path around blocked tiles', () => {
    const grid = gridOf(10, 10, [[5, 4], [5, 5], [5, 6]])
    const o = gridOptions(grid, 2)
    const path = findPath({ x: 2 * 8 + 4, y: 5 * 8 + 4 }, { x: 8 * 8 + 4, y: 5 * 8 + 4 }, o, 8)
    expect(path.length).toBeGreaterThan(0)
    expect(path.every((p) => isWalkable(p, o))).toBe(true)
    expect(path.some((p) => p.y < 4 * 8 || p.y > 7 * 8)).toBe(true)
  })
})

describe('clampCamera', () => {
  it('clamps to the map edges', () => {
    expect(clampCamera({ x: 0, y: 0 }, { w: 200, h: 100 }, { w: 400, h: 300 }, 2)).toEqual({ x: 50, y: 25 })
    expect(clampCamera({ x: 500, y: 500 }, { w: 200, h: 100 }, { w: 400, h: 300 }, 2)).toEqual({ x: 350, y: 275 })
  })
  it('centers the map when it is smaller than the view', () => {
    expect(clampCamera({ x: 0, y: 0 }, { w: 1000, h: 1000 }, { w: 400, h: 300 }, 2)).toEqual({ x: 200, y: 150 })
  })
  it('centers a small map inside the area below the HUD inset', () => {
    expect(clampCamera({ x: 0, y: 0 }, { w: 1000, h: 1000 }, { w: 400, h: 300 }, 2, 100)).toEqual({
      x: 200,
      y: 100,
    })
  })
  it('keeps the player below the HUD on a narrow phone-sized view', () => {
    const p = clampCamera({ x: 0, y: 0 }, { w: 320, h: 480 }, { w: 1480, h: 1184 }, 1.1, 100)
    expect(p.x).toBeCloseTo(320 / (2 * 1.1))
    expect(Number.isFinite(p.y)).toBe(true)
  })
})

describe('hudInset', () => {
  it('converts measured HUD pixels into map units with breathing room', () => {
    expect(hudInset(126, 1.3)).toBeCloseTo((126 + 12) / 1.3)
    expect(hudInset(84, 1.1)).toBeCloseTo((84 + 12) / 1.1)
    expect(hudInset(126, 0)).toBe(138)
  })
})
