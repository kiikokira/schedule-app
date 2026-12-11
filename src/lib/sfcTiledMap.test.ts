import { describe, expect, it } from 'vitest'
import { parseTiledScene } from './sfcTiledMap'

// 合成フィクスチャのみ。GSI実データ・Keio PDF由来データは使わない。
function fixture() {
  return {
    type: 'map',
    orientation: 'orthogonal',
    width: 4,
    height: 3,
    tilewidth: 8,
    tileheight: 8,
    layers: [
      { id: 1, name: 'ground', type: 'tilelayer', width: 4, height: 3, data: new Array(12).fill(1) },
      {
        id: 2,
        name: 'collision',
        type: 'objectgroup',
        objects: [
          { id: 1, name: 'b1', x: 8, y: 8, width: 16, height: 8, rotation: 0 },
          { id: 2, name: 'b2', x: 0, y: 0, width: 0, height: 0, polygon: [{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 8 }] },
        ],
      },
      {
        id: 3,
        name: 'spawn_quest',
        type: 'objectgroup',
        objects: [
          { id: 10, name: 'spawn', x: 4, y: 4, point: true, properties: [{ name: 'kind', value: 'spawn' }] },
          { id: 11, name: 'board', x: 12, y: 12, point: true, properties: [{ name: 'kind', value: 'quest' }, { name: 'title', value: '看板' }] },
        ],
      },
      {
        id: 4,
        name: 'labels',
        type: 'objectgroup',
        objects: [{ id: 20, name: '池', x: 24, y: 8, point: true }],
      },
    ],
  }
}

describe('parseTiledScene', () => {
  it('4レイヤをblockers/hotspots/labels/spawnに分離する', () => {
    const scene = parseTiledScene(fixture())
    expect(scene.mapW).toBe(32)
    expect(scene.mapH).toBe(24)
    expect(scene.blockers).toHaveLength(2)
    expect(scene.blockers[0]).toEqual({ kind: 'rect', x: 8, y: 8, w: 16, h: 8 })
    expect(scene.spawn).toEqual({ x: 4, y: 4 })
    expect(scene.hotspots).toHaveLength(1)
    expect(scene.hotspots[0].title).toBe('看板')
    expect(scene.labels).toEqual([{ text: '池', x: 24, y: 8, kind: 'building' }])
  })

  it('不正なJSONは例外で止める', () => {
    expect(() => parseTiledScene({ type: 'map', orientation: 'isometric', width: 4, height: 3, tilewidth: 8, tileheight: 8, layers: [] })).toThrow()
    expect(() =>
      parseTiledScene({ type: 'map', orientation: 'orthogonal', width: 2, height: 2, tilewidth: 8, tileheight: 8, layers: [{ name: 'ground', type: 'tilelayer', data: [1] }] }),
    ).toThrow()
  })

  it('spawnは最初の1件を採用する', () => {
    const scene = parseTiledScene({
      ...fixture(),
      layers: fixture().layers.map((l) =>
        l.name === 'spawn_quest'
          ? {
              ...l,
              objects: [
                { id: 1, name: 's1', point: true, x: 1, y: 2, properties: [{ name: 'kind', value: 'spawn' }] },
                { id: 2, name: 's2', point: true, x: 3, y: 4, properties: [{ name: 'kind', value: 'spawn' }] },
              ],
            }
          : l,
      ),
    })
    expect(scene.spawn).toEqual({ x: 1, y: 2 })
  })

  it('base64形式のtilelayerはCSV再出力を促して止める', () => {
    expect(() =>
      parseTiledScene({
        ...fixture(),
        layers: [{ id: 1, name: 'ground', type: 'tilelayer', width: 4, height: 3, data: 'H4sIAAA==' }],
      }),
    ).toThrow(/CSV/)
  })
})
