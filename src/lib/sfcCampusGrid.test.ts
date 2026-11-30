import { describe, it, expect } from 'vitest'
import { CAMPUS_COLS, CAMPUS_ROWS, CAMPUS_GRID, CAMPUS_CELL, CAMPUS_SPAWN_CELL } from './sfcCampusGrid'
import { buildingsFromGrid, cellAt, cellAtPoint } from './sfcCampusGridQuery'
import { isWalkable } from './sfcCampusMovement'

describe('campus grid', () => {
  it('has the fixed dimensions', () => {
    expect(CAMPUS_CELL).toBe(8)
    expect(CAMPUS_GRID.length).toBe(CAMPUS_ROWS)
    expect(CAMPUS_COLS).toBe(230)
    expect(CAMPUS_ROWS).toBe(160)
    for (const row of CAMPUS_GRID) expect(row.length).toBe(CAMPUS_COLS)
  })
  it('uses only the known terrain characters', () => {
    const allowed = new Set(['.', '=', ':', '~', '#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')])
    for (const row of CAMPUS_GRID) for (const ch of row) expect(allowed.has(ch)).toBe(true)
  })
})

describe('rectified buildings', () => {
  it('contains no grass or road inside any building bbox', () => {
    for (const b of buildingsFromGrid()) {
      for (let r = b.r0; r <= b.r1; r += 1) {
        for (let c = b.c0; c <= b.c1; c += 1) {
          expect(['=', '.', '~', '#']).not.toContain(cellAt(c, r))
        }
      }
    }
  })
  it('draws each building as one filled rectangle per row', () => {
    for (const b of buildingsFromGrid()) {
      expect(b.rows.length).toBe(b.r1 - b.r0 + 1)
      for (const span of b.rows) expect(span.col0).toBe(b.c0)
      for (const span of b.rows) expect(span.col1).toBe(b.c1)
    }
  })
})

describe('ideal campus layout', () => {
  it('has an elliptical ring road around the university block', () => {
    const cx = 96
    const cy = 68
    const rx = 70
    const ry = 52
    let road = 0
    for (let i = 0; i < 36; i += 1) {
      const a = (i / 36) * Math.PI * 2
      const x = Math.round(cx + Math.cos(a) * rx)
      const y = Math.round(cy + Math.sin(a) * ry)
      if (cellAt(x, y) === '=') road += 1
    }
    expect(road).toBeGreaterThanOrEqual(8)
  })
  it('keeps nursing on a separate island', () => {
    const nursing = buildingsFromGrid().find((b) => b.id === 'nursing')!
    const others = buildingsFromGrid().filter((b) => b.id !== 'nursing')
    const gap = Math.min(...others.map((b) =>
      Math.hypot((b.c0 + b.c1) / 2 - (nursing.c0 + nursing.c1) / 2,
        (b.r0 + b.r1) / 2 - (nursing.r0 + nursing.r1) / 2)))
    expect(gap).toBeGreaterThan(25)
  })
  it('starts on a walkable road', () => {
    expect(cellAt(CAMPUS_SPAWN_CELL.col, CAMPUS_SPAWN_CELL.row)).toBe('=')
    const p = { x: CAMPUS_SPAWN_CELL.col * 8 + 4, y: CAMPUS_SPAWN_CELL.row * 8 + 4 }
    expect(isWalkable(p, {
      blockers: [], radius: 6, mapW: CAMPUS_COLS * 8, mapH: CAMPUS_ROWS * 8,
    })).toBe(true)
    expect(cellAtPoint(p.x, p.y)).toBe('=')
  })
})
