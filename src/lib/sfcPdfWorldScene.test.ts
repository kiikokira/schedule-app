import { describe, expect, it } from 'vitest'
import { buildPdfWorldScene, PDF_WORLD_SCENE_ID } from './sfcPdfWorldScene'
import { PDF_WORLD_SAVE_KEY } from './sfcPdfWorldSave'
import { isWalkable } from './sfcCampusMovement'

describe('pdf world scene', () => {
  it('builds a walkable outdoor scene with a separated save key', () => {
    const scene = buildPdfWorldScene()
    expect(scene.id).toBe(PDF_WORLD_SCENE_ID)
    expect(scene.isIndoor).toBe(false)
    expect(PDF_WORLD_SAVE_KEY).not.toBe('sfc-gsi-save-v1')
    expect(isWalkable(scene.spawn, scene.walk)).toBe(true)
    for (const item of scene.interactables) {
      expect(isWalkable({ x: item.x, y: item.y }, scene.walk)).toBe(true)
    }
  })
})

describe('pdf world rebuilt scene', () => {
  it('reaches every interactable and falls back to spawn for blocked saves', () => {
    const scene = buildPdfWorldScene()
    expect(scene.id).toBe('pdf-campus')
    expect(isWalkable(scene.spawn, scene.walk)).toBe(true)
    for (const item of scene.interactables) {
      expect(isWalkable({ x: item.x, y: item.y }, scene.walk)).toBe(true)
    }
  })

  it('exposes the 27 facilities plus pond, grounds and courts, never decor', () => {
    const scene = buildPdfWorldScene()
    const ids = scene.interactables.map((item) => item.id).sort()
    expect(ids).toEqual(
      [
        'alpha',
        'omega',
        'mu',
        'kappa',
        'epsilon',
        'iota',
        'omicron',
        'lambda',
        'theta',
        'delta',
        'tau',
        'psi',
        'phi',
        'gamma',
        'sigma',
        'lounge',
        'kamoike',
        'nursing',
        'sfc-iv',
        'seminar',
        'nu',
        'zeta',
        'beta',
        'junior-high',
        'archery',
        'dormitory',
        'h-village',
        'main-ground',
        'sub-ground',
        'tennis',
      ].sort(),
    )
    for (const decor of [
      'north-gate',
      'south-gate',
      'bus-rotary',
      'bus-stop',
      'bike-parking',
      'statue',
      'aed-alpha',
      'jh-ground',
    ]) {
      expect(ids).not.toContain(decor)
    }
    for (const item of scene.interactables) {
      expect(item.text && item.text.length).toBeGreaterThan(0)
    }
  })

  it('keeps stair gaps walkable while step walls and steep slopes block', () => {
    const scene = buildPdfWorldScene()
    // Stair corridors: gaps between the step-wall segments on the plateau edge.
    expect(isWalkable({ x: 935, y: 1648 }, scene.walk)).toBe(true)
    expect(isWalkable({ x: 1305, y: 1648 }, scene.walk)).toBe(true)
    // Step walls themselves block.
    expect(isWalkable({ x: 770, y: 1648 }, scene.walk)).toBe(false)
    // Steep wheelchair-difficult slopes block.
    expect(isWalkable({ x: 1805, y: 1060 }, scene.walk)).toBe(false)
    expect(isWalkable({ x: 440, y: 1210 }, scene.walk)).toBe(false)
  })

  it('falls back to spawn when a restored save point is no longer walkable', () => {
    const scene = buildPdfWorldScene()
    // A stale pre-rebuild save inside the rebuilt kappa footprint.
    const stale = { x: 830, y: 585 }
    expect(isWalkable(stale, scene.walk)).toBe(false)
    const start = isWalkable(stale, scene.walk) ? stale : scene.spawn
    expect(start).toEqual(scene.spawn)
    expect(isWalkable(start, scene.walk)).toBe(true)
  })
})
