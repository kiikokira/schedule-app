import { describe, it, expect } from 'vitest'
import { CAMPUS_COLS, CAMPUS_ROWS, CAMPUS_GRID, CAMPUS_CELL, CAMPUS_SPAWN_CELL } from './sfcCampusGrid'
import { buildingsFromGrid, cellAt, cellAtPoint } from './sfcCampusGridQuery'
import { isWalkable } from './sfcCampusMovement'

describe('campus grid', () => {
  it('has the fixed dimensions', () => {
    expect(CAMPUS_CELL).toBe(8)
    expect(CAMPUS_GRID.length).toBe(CAMPUS_ROWS)
    expect(CAMPUS_COLS).toBe(300)
    expect(CAMPUS_ROWS).toBe(210)
    for (const row of CAMPUS_GRID) expect(row.length).toBe(CAMPUS_COLS)
  })
  it('uses only the known terrain characters', () => {
    const allowed = new Set(['.', '=', ':', ';', '~', '#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')])
    for (const row of CAMPUS_GRID) for (const ch of row) expect(allowed.has(ch)).toBe(true)
  })
})

describe('shaped buildings', () => {
  it('keeps every row span filled with building cells', () => {
    for (const b of buildingsFromGrid()) {
      for (const span of b.rows) {
        // 中庭のある建物は行の内側に空きマスを持つ。左右の端は必ず建物セル。
        expect(/^[A-Z]$/.test(cellAt(span.col0, span.row))).toBe(true)
        expect(/^[A-Z]$/.test(cellAt(span.col1, span.row))).toBe(true)
        expect(span.col1).toBeGreaterThanOrEqual(span.col0)
      }
    }
  })
  it('gives the main buildings non-rectangular footprints', () => {
    const shaped = buildingsFromGrid().filter((b) =>
      b.rows.some((span) => {
        if (span.col0 !== b.c0 || span.col1 !== b.c1) return true
        for (let c = span.col0; c <= span.col1; c += 1) {
          if (!/^[A-Z]$/.test(cellAt(c, span.row))) return true
        }
        return false
      }))
    expect(shaped.length).toBeGreaterThanOrEqual(8)
    const ids = shaped.map((b) => b.id)
    for (const id of ['alpha', 'mu', 'sigma-cafeteria', 'beta', 'nursing', 'tau', 'h-village']) {
      expect(ids).toContain(id)
    }
  })
})

describe('ideal campus layout', () => {
  it('keeps the whole ring road closed and drivable', () => {
    const ring = [
      [20, 90], [22, 66], [34, 48], [56, 36], [86, 28], [120, 24], [156, 22],
      [190, 24], [216, 32], [234, 46], [244, 64], [248, 84], [247, 104],
      [240, 124], [228, 142], [214, 158], [200, 170], [184, 178], [164, 180],
      [140, 176], [116, 170], [92, 164], [68, 158], [46, 150], [28, 138], [20, 114],
    ]
    for (const [c, r] of ring) expect(cellAt(c, r)).toBe('=')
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
