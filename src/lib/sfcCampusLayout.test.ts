import { describe, it, expect } from 'vitest'
import { CAMPUS_LAYOUT, buildingById } from './sfcCampusLayout'
import { cellAt, cellAtPoint, isBuildingChar } from './sfcCampusGridQuery'
import { CAMPUS_BUILDING_CHARS } from './sfcCampusGrid'

describe('CAMPUS_LAYOUT', () => {
  it('draws every building piece and names every building id from the table', () => {
    const ids = new Set(CAMPUS_LAYOUT.buildings.map((b) => b.id))
    expect(ids.size).toBe(CAMPUS_BUILDING_CHARS.length)
    expect(CAMPUS_LAYOUT.buildings.length).toBeGreaterThan(ids.size)
    for (const { id, name } of CAMPUS_BUILDING_CHARS) {
      expect(buildingById(id)?.name).toBe(name)
    }
  })
  it('returns the first (largest) piece of each id from buildingById', () => {
    for (const { id } of CAMPUS_BUILDING_CHARS) {
      expect(buildingById(id)).toBe(CAMPUS_LAYOUT.buildings.find((b) => b.id === id))
    }
  })
  it('gives the archery hall and security room a roof', () => {
    expect(buildingById('archery')?.roof).toBe('gray')
    expect(buildingById('security')?.roof).toBe('gray')
  })
  it('gives the hospital a roof', () => {
    expect(buildingById('hospital')?.roof).toBe('blue');
  })
  it('keeps every building on the grid, inside the map and apart from the others', () => {
    for (const b of CAMPUS_LAYOUT.buildings) {
      expect(b.x % 8).toBe(0)
      expect(b.y % 8).toBe(0)
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.y).toBeGreaterThanOrEqual(0)
      expect(b.x + b.w).toBeLessThanOrEqual(CAMPUS_LAYOUT.width)
      expect(b.y + b.h).toBeLessThanOrEqual(CAMPUS_LAYOUT.height)
    }
    // 建物は非矩形のことがあるので、外接矩形ではなく実際のマスで隣接を見る。
    // C-S・B-H は正本で橙図形同士が接しているため許す（sfcCampusGrid.test.ts と同じ）。
    const allowed = new Set(['CS', 'BH'])
    for (const b of CAMPUS_LAYOUT.buildings) {
      for (const span of b.rows) {
        for (let c = span.col0; c <= span.col1; c += 1) {
          const self = cellAt(c, span.row)
          if (!isBuildingChar(self)) continue
          for (let dr = -1; dr <= 1; dr += 1) {
            for (let dc = -1; dc <= 1; dc += 1) {
              const ch = cellAt(c + dc, span.row + dr)
              if (!isBuildingChar(ch) || ch === self) continue
              expect(allowed.has([self, ch].sort().join(''))).toBe(true)
            }
          }
        }
      }
    }
  })
  it('puts every entrance on a walkable cell that is not a building or outside', () => {
    for (const b of CAMPUS_LAYOUT.buildings) {
      const ch = cellAtPoint(b.entrance.x, b.entrance.y)
      expect(isBuildingChar(ch)).toBe(false)
      expect(ch).not.toBe(' ')
      expect(b.entrance.x).toBeGreaterThan(0)
      expect(b.entrance.x).toBeLessThan(CAMPUS_LAYOUT.width)
      expect(b.entrance.y).toBeGreaterThan(0)
      expect(b.entrance.y).toBeLessThan(CAMPUS_LAYOUT.height)
    }
  })
  it('uses the full-campus cell map', () => {
    expect(CAMPUS_LAYOUT.width).toBe(300 * 8)
    expect(CAMPUS_LAYOUT.height).toBe(210 * 8)
  })
})
