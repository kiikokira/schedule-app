import { describe, it, expect } from 'vitest'
import { cellAt, cellAtPoint, isRoadCell, isBlockedCell, buildingsFromGrid, blockerRects, roadCellCenters } from './sfcCampusGridQuery'
import { isWalkable, type WalkOptions } from './sfcCampusMovement'
import { CAMPUS_CELL, CAMPUS_COLS, CAMPUS_ROWS, CAMPUS_SPAWN_CELL } from './sfcCampusGrid'

const NAMED = [
  'alpha', 'omega', 'mu', 'kappa', 'epsilon', 'iota', 'omicron', 'lambda', 'theta', 'delta',
  'tau', 'psi', 'phi', 'gamma', 'sigma-cafeteria', 'lounge', 'nursing', 'innovation', 'seminar',
  'nu', 'zeta', 'beta', 'junior-high', 'dormitory', 'h-village',
]

describe('campus grid query', () => {
  it('treats outside cells as blocked cliffs', () => {
    expect(cellAt(-1, 0)).toBe('#')
    expect(isBlockedCell(cellAt(-1, 0))).toBe(true)
  })
  it('finds every named building exactly once', () => {
    const names = buildingsFromGrid().filter((b) => b.name !== null).map((b) => b.id)
    expect([...names].sort()).toEqual([...NAMED].sort())
  })
  it('puts every building entrance on a walkable road or grass cell', () => {
    const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * 8, mapH: CAMPUS_ROWS * 8 }
    for (const b of buildingsFromGrid()) {
      expect(isBlockedCell(cellAtPoint(b.entrance.x, b.entrance.y))).toBe(false)
      expect(isWalkable(b.entrance, o)).toBe(true)
    }
  })
  it('spawns on a walkable road cell', () => {
    const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * 8, mapH: CAMPUS_ROWS * 8 }
    const spawn = { x: CAMPUS_SPAWN_CELL.col * 8 + 4, y: CAMPUS_SPAWN_CELL.row * 8 + 4 }
    expect(isRoadCell(cellAt(CAMPUS_SPAWN_CELL.col, CAMPUS_SPAWN_CELL.row))).toBe(true)
    expect(isWalkable(spawn, o)).toBe(true)
  })
  it('reaches every walkable road centre and every entrance from the spawn over walkable cells', () => {
    const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * 8, mapH: CAMPUS_ROWS * 8 }
    const centers = roadCellCenters().filter((p) => isWalkable(p, o))
    expect(centers.length).toBeGreaterThan(100)
    // 8マス刻みのBFSで、スポーンから歩けるマス（道・土・草地）を辿る
    const start = { x: CAMPUS_SPAWN_CELL.col * 8 + 4, y: CAMPUS_SPAWN_CELL.row * 8 + 4 }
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
    const o: WalkOptions = { blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * 8, mapH: CAMPUS_ROWS * 8 }
    for (let r = 0; r < CAMPUS_ROWS; r += 1) for (let c = 0; c < CAMPUS_COLS; c += 1) {
      if (isBlockedCell(cellAt(c, r))) expect(isWalkable({ x: c * 8 + 4, y: r * 8 + 4 }, o)).toBe(false)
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
