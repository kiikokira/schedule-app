import { describe, expect, it } from 'vitest'
import { PDF_WORLD } from './sfcPdfWorldData'
import { isWalkable } from './sfcCampusMovement'

describe('pdf world data', () => {
  it('contains the combined 2PDF facilities with unique ids', () => {
    const ids = PDF_WORLD.buildings.map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const need of ['alpha', 'omega', 'mu', 'gamma', 'beta', 'h-village', 'nursing', 'dormitory', 'kamoike', 'tennis', 'north-gate', 'archery']) {
      expect(ids).toContain(need)
    }
  })
  it('spawn is walkable against the footprint blockers', () => {
    expect(isWalkable(PDF_WORLD.spawn, { blockers: PDF_WORLD.blockers, radius: 6, mapW: PDF_WORLD.mapW, mapH: PDF_WORLD.mapH })).toBe(true)
  })
})
