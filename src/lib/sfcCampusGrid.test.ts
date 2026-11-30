import { describe, it, expect } from 'vitest'
import { CAMPUS_COLS, CAMPUS_ROWS, CAMPUS_GRID, CAMPUS_CELL } from './sfcCampusGrid'
import { buildingsFromGrid, cellAt } from './sfcCampusGridQuery'

describe('campus grid', () => {
  it('has the fixed dimensions', () => {
    expect(CAMPUS_CELL).toBe(8)
    expect(CAMPUS_GRID.length).toBe(CAMPUS_ROWS)
    expect(CAMPUS_COLS).toBe(185)
    expect(CAMPUS_ROWS).toBe(148)
    for (const row of CAMPUS_GRID) expect(row.length).toBe(CAMPUS_COLS)
  })
  it('uses only the known terrain characters', () => {
    const allowed = new Set(['.', '=', ':', '~', '#', 'n', 'S', 'K', 'E', 'I', 'O', 'L', 'M', 'U', 'T', 'W', 'Y', 'A'])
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
