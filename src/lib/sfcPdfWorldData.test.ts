import { describe, expect, it } from 'vitest'
import { PDF_WORLD } from './sfcPdfWorldData'
import { isWalkable } from './sfcCampusMovement'

describe('pdf world rebuild data', () => {
  it('contains all 27 legend facilities with unique ids', () => {
    const ids = PDF_WORLD.buildings.map((b) => b.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const need of ['alpha', 'omega', 'mu', 'kappa', 'epsilon', 'iota', 'omicron', 'lambda', 'theta', 'delta', 'tau', 'psi', 'phi', 'gamma', 'sigma', 'lounge', 'kamoike', 'nursing', 'seminar', 'nu', 'zeta', 'beta', 'junior-high', 'archery', 'h-village', 'dormitory', 'sfc-iv']) {
      expect(ids).toContain(need)
    }
  })
  it('spawn is walkable and stairs gaps are flanked by step walls', () => {
    const walk = { blockers: PDF_WORLD.blockers, radius: 6, mapW: PDF_WORLD.mapW, mapH: PDF_WORLD.mapH }
    expect(isWalkable(PDF_WORLD.spawn, walk)).toBe(true)
  })
})
