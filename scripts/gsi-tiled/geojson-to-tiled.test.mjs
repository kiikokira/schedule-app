import { describe, expect, it } from 'vitest'
import { GID, diffAgainstLegacy, rasterize, toTiledJson } from './geojson-to-tiled.mjs'

// 合成フィクスチャのみ。GSI実データ・Keio PDF由来データは使わない。
const origin = { x: 0, y: 0 }
const small = { cell: 8, cols: 10, rows: 6, origin }

describe('rasterize', () => {
  it('建物ポリゴンを優先して塗る', () => {
    const grid = rasterize(
      [
        {
          type: 'Feature',
          properties: { kind: 'building', name: 't1' },
          geometry: { type: 'Polygon', coordinates: [[[8, 8], [32, 8], [32, 32], [8, 32], [8, 8]]] },
        },
      ],
      small,
    )
    expect(grid[1 * 10 + 1]).toBe(GID.building)
    expect(grid[0]).toBe(GID.ground)
  })

  it('道路ラインを幅つきで塗る', () => {
    const grid = rasterize(
      [
        {
          type: 'Feature',
          properties: { kind: 'road' },
          geometry: { type: 'LineString', coordinates: [[0, 20], [80, 20]] },
        },
      ],
      { ...small, roadHalfWidth: 4 },
    )
    expect(grid[2 * 10 + 5]).toBe(GID.road)
  })

  it('水域より建物を優先する', () => {
    const grid = rasterize(
      [
        {
          type: 'Feature',
          properties: { kind: 'water' },
          geometry: { type: 'Polygon', coordinates: [[[0, 0], [80, 0], [80, 48], [0, 48], [0, 0]]] },
        },
        {
          type: 'Feature',
          properties: { kind: 'building', name: 't2' },
          geometry: { type: 'Polygon', coordinates: [[[8, 8], [24, 8], [24, 24], [8, 24], [8, 8]]] },
        },
      ],
      small,
    )
    expect(grid[1 * 10 + 1]).toBe(GID.building)
    expect(grid[4 * 10 + 5]).toBe(GID.water)
  })
})

describe('toTiledJson', () => {
  it('4レイヤ構成でobjectgroupを分離する', () => {
    const grid = rasterize([], small)
    const json = toTiledJson(grid, {
      ...small,
      features: [
        { type: 'Feature', properties: { kind: 'quest', name: 'q1', title: '看板' }, geometry: { type: 'Point', coordinates: [20, 20] } },
        { type: 'Feature', properties: { kind: 'label', text: '池' }, geometry: { type: 'Point', coordinates: [40, 40] } },
      ],
    })
    expect(json.orientation).toBe('orthogonal')
    expect(json.layers.map((l) => l.name)).toEqual(['ground', 'collision', 'spawn_quest', 'labels'])
    expect(json.layers[0].data).toHaveLength(60)
    expect(json.layers[2].objects[0].properties.find((p) => p.name === 'kind').value).toBe('quest')
  })
})

describe('diffAgainstLegacy', () => {
  it('全groundの合成グリッドと比較できる', () => {
    const grid = new Int8Array(300 * 210).fill(1)
    const rows = Array.from({ length: 210 }, () => '.'.repeat(300))
    const d = diffAgainstLegacy(grid, rows)
    expect(d.total).toBe(63000)
    expect(d.mismatch).toBe(0)
  })
})
