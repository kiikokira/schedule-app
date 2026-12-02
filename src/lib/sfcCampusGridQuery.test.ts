import { describe, it, expect } from 'vitest'
import {
  cellAt, cellAtPoint, isRoadCell, isBlockedCell, buildingsFromGrid, blockerRects, roadCellCenters, spawnCellCenter, BUILDING_NAMES,
} from './sfcCampusGridQuery'
import { isWalkable, type WalkOptions } from './sfcCampusMovement'
import { CAMPUS_BUILDING_CHARS, CAMPUS_CELL, CAMPUS_COLS, CAMPUS_ROWS } from './sfcCampusGrid'

describe('campus grid query', () => {
  it('treats outside cells, blank cells and the map edge as blocked', () => {
    expect(cellAt(-1, 0)).toBe('#')
    expect(isBlockedCell(cellAt(-1, 0))).toBe(true)
    expect(isBlockedCell(' ')).toBe(true)
    expect(isBlockedCell('=')).toBe(false)
  })
  it('names every building character from the generated table', () => {
    for (const { ch, id, name } of CAMPUS_BUILDING_CHARS) expect(BUILDING_NAMES[ch]).toEqual({ id, name })
  })
  it('has one main piece per id with the right name, and no second piece as large as the main one', () => {
    const pieces = buildingsFromGrid()
    for (const { id, name } of CAMPUS_BUILDING_CHARS) {
      const own = pieces.filter((b) => b.id === id)
      expect(own.length).toBeGreaterThan(0)
      const [main, ...rest] = own
      expect(main.name).toBe(name)
      for (const b of rest) expect(b.cells).toBeLessThan(main.cells)
    }
  })
  it('lists the pieces of each id largest first', () => {
    const pieces = buildingsFromGrid()
    for (const { id } of CAMPUS_BUILDING_CHARS) {
      const sizes = pieces.filter((b) => b.id === id).map((b) => b.cells)
      expect(sizes).toEqual([...sizes].sort((a, b) => b - a))
    }
  })
  it('puts every building entrance on a walkable road or grass cell', () => {
    const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * CAMPUS_CELL, mapH: CAMPUS_ROWS * CAMPUS_CELL }
    for (const b of buildingsFromGrid()) {
      expect(isBlockedCell(cellAtPoint(b.entrance.x, b.entrance.y))).toBe(false)
      expect(isWalkable(b.entrance, o)).toBe(true)
    }
  })
  it('spawns on a walkable road cell', () => {
    const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * CAMPUS_CELL, mapH: CAMPUS_ROWS * CAMPUS_CELL }
    const spawn = spawnCellCenter()
    expect(isRoadCell(cellAtPoint(spawn.x, spawn.y))).toBe(true)
    expect(isWalkable(spawn, o)).toBe(true)
  })
  it('reaches every walkable road centre and every entrance from the spawn over walkable cells', () => {
    const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * CAMPUS_CELL, mapH: CAMPUS_ROWS * CAMPUS_CELL }
    const centers = roadCellCenters().filter((p) => isWalkable(p, o))
    expect(centers.length).toBeGreaterThan(100)
    // 8マス刻みのBFSで、スポーンから歩けるマスを辿る。
    const start = spawnCellCenter()
    const seen = new Set<string>([`${start.x},${start.y}`])
    const queue = [start]
    while (queue.length) {
      const p = queue.shift()!
      for (const [dx, dy] of [[8, 0], [-8, 0], [0, 8], [0, -8]]) {
        const q = { x: p.x + dx, y: p.y + dy }
        const key = `${q.x},${q.y}`
        if (!seen.has(key) && isWalkable(q, o) && !isBlockedCell(cellAtPoint(q.x, q.y))) {
          seen.add(key)
          queue.push(q)
        }
      }
    }
    for (const p of centers) expect(seen.has(`${p.x},${p.y}`)).toBe(true)
    for (const b of buildingsFromGrid()) {
      expect(isWalkable(b.entrance, o)).toBe(true)
      expect(seen.has(`${b.entrance.x},${b.entrance.y}`)).toBe(true)
    }
  })
  it('keeps the pond and buildings blocked', () => {
    const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * CAMPUS_CELL, mapH: CAMPUS_ROWS * CAMPUS_CELL }
    for (let r = 0; r < CAMPUS_ROWS; r += 1) for (let c = 0; c < CAMPUS_COLS; c += 1) {
      if (isBlockedCell(cellAt(c, r))) expect(isWalkable({ x: c * CAMPUS_CELL + 4, y: r * CAMPUS_CELL + 4 }, o)).toBe(false)
    }
  })
})

describe('building footprints', () => {
  it('gives every building contiguous row spans in ascending order', () => {
    for (const b of buildingsFromGrid()) {
      expect(b.rows.length).toBeGreaterThan(0)
      expect(b.rows[0].row).toBe(b.r0)
      expect(b.rows[b.rows.length - 1].row).toBe(b.r1)
      for (let i = 1; i < b.rows.length; i += 1) {
        expect(b.rows[i].row).toBe(b.rows[i - 1].row + 1)
      }
      for (const span of b.rows) {
        expect(span.col0).toBeGreaterThanOrEqual(b.c0)
        expect(span.col1).toBeLessThanOrEqual(b.c1)
        expect(span.col0).toBeLessThanOrEqual(span.col1)
        expect((span.col1 - span.col0 + 1) * CAMPUS_CELL).toBeGreaterThan(0)
      }
    }
  })

  it('matches the layout bbox exactly', () => {
    for (const b of buildingsFromGrid()) {
      const minCol = Math.min(...b.rows.map((r) => r.col0))
      const maxCol = Math.max(...b.rows.map((r) => r.col1))
      expect(minCol).toBe(b.c0)
      expect(maxCol).toBe(b.c1)
      expect(b.rows.length).toBe(b.r1 - b.r0 + 1)
    }
  })
})
