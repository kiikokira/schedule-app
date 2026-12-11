import { describe, expect, it } from 'vitest'
import { buildGsiScene } from './sfcGsiScene'

function fixture() {
  return {
    type: 'map',
    orientation: 'orthogonal',
    width: 4,
    height: 3,
    tilewidth: 8,
    tileheight: 8,
    layers: [
      { id: 1, name: 'ground', type: 'tilelayer', width: 4, height: 3, data: [1, 2, 3, 4, 1, 1, 2, 4, 3, 3, 1, 1] },
      {
        id: 2, name: 'collision', type: 'objectgroup',
        objects: [{ id: 1, name: 'b1', x: 8, y: 8, width: 8, height: 8, rotation: 0 }],
      },
      {
        id: 3, name: 'spawn_quest', type: 'objectgroup',
        objects: [
          { id: 10, name: 'spawn', x: 4, y: 4, point: true, properties: [{ name: 'kind', value: 'spawn' }] },
          { id: 11, name: 'board', x: 12, y: 12, point: true, properties: [{ name: 'kind', value: 'quest' }, { name: 'title', value: '看板' }] },
        ],
      },
      {
        id: 4, name: 'labels', type: 'objectgroup',
        objects: [{ id: 20, name: '池', x: 24, y: 8, point: true }],
      },
    ],
  }
}

describe('buildGsiScene', () => {
  it('Sceneとして組み立てる（既存Canvasがそのまま使える形）', () => {
    const scene = buildGsiScene(fixture())
    expect(scene.mapW).toBe(32)
    expect(scene.mapH).toBe(24)
    expect(scene.zoom).toBe(1.1)
    expect(scene.isIndoor).toBe(false)
    expect(scene.spawn).toEqual({ x: 4, y: 4 })
    expect(scene.walk.blockers).toHaveLength(1)
    expect(scene.walk.radius).toBe(6)
    expect(scene.interactables.map((i) => i.title)).toContain('看板')
    expect(scene.interactables.map((i) => i.title)).toContain('池')
    expect(scene.labels).toHaveLength(1)
    expect(scene.areaAt(24, 8)).toBe('池')
    expect(typeof scene.drawBase).toBe('function')
    expect(typeof scene.drawLabels).toBe('function')
  })

  it('spawn欠損時は中央にフォールバックする', () => {
    const json = fixture()
    json.layers = json.layers.filter((l: { name: string }) => l.name !== 'spawn_quest')
    const scene = buildGsiScene(json)
    expect(scene.spawn).toEqual({ x: 16, y: 12 })
  })
})
