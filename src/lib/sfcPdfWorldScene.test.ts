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
