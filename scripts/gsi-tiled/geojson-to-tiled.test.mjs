import { describe, expect, it } from 'vitest'
import { GID, diffAgainstLegacy, rasterize, toTiledJson } from './geojson-to-tiled.mjs'

// 合成フィクスチャのみ。GSI実データ・Keio PDF由来データは使わない。
// 座標は [easting, northing](m)。row 0 = 北端（TiledのY-down・既存グリッドと同一）。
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
    expect(grid[2 * 10 + 1]).toBe(GID.building)
    expect(grid[0]).toBe(GID.ground)
  })

  it('北端のポリゴンはrow 0に載る（Y-down）', () => {
    const grid = rasterize(
      [
        {
          type: 'Feature',
          properties: { kind: 'building', name: 'north' },
          geometry: { type: 'Polygon', coordinates: [[[0, 40], [16, 40], [16, 48], [0, 48], [0, 40]]] },
        },
      ],
      small,
    )
    expect(grid[0 * 10 + 0]).toBe(GID.building)
    expect(grid[5 * 10 + 0]).toBe(GID.ground)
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
    expect(grid[3 * 10 + 5]).toBe(GID.road)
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
    expect(grid[3 * 10 + 1]).toBe(GID.building)
    expect(grid[4 * 10 + 5]).toBe(GID.water)
  })

  it('空の入力でも異常終了しない', () => {
    const grid = rasterize([], small)
    expect(grid).toHaveLength(60)
    expect([...grid].every((v) => v === GID.ground)).toBe(true)
  })

  it('未知のkind・欠損ジオメトリはstatsに記録して落とさない', () => {
    const stats = { skipped: [] }
    const grid = rasterize(
      [
        { type: 'Feature', properties: { kind: 'railway' }, geometry: { type: 'LineString', coordinates: [[0, 0], [8, 8]] } },
        { type: 'Feature', properties: { kind: 'building' }, geometry: null },
        { type: 'Feature', properties: { kind: 'road' }, geometry: { type: 'Point', coordinates: [4, 4] } },
      ],
      { ...small, stats },
    )
    expect([...grid].every((v) => v === GID.ground)).toBe(true)
    expect(stats.skipped).toHaveLength(3)
    expect(stats.skipped[1].reason).toBe('no-geometry')
  })

  it('穴あきポリゴンの内側は塗らない', () => {
    const grid = rasterize(
      [
        {
          type: 'Feature',
          properties: { kind: 'water' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [[0, 0], [40, 0], [40, 40], [0, 40], [0, 0]],
              [[8, 8], [32, 8], [32, 32], [8, 32], [8, 8]],
            ],
          },
        },
      ],
      small,
    )
    // 内側(20,20)→ row = 5-2=3? y=20 → up=floor(20/8)=2 → row=6-1-2=3、col=2
    expect(grid[3 * 10 + 2]).toBe(GID.ground)
    // 外輪の北側(20,36)→ up=4 → row=1
    expect(grid[1 * 10 + 2]).toBe(GID.water)
  })

  it('グリッド外にはみ出すポリゴンは切り詰めて異常終了しない', () => {
    const grid = rasterize(
      [
        {
          type: 'Feature',
          properties: { kind: 'building', name: 'edge' },
          geometry: { type: 'Polygon', coordinates: [[[-40, -40], [16, -40], [16, 16], [-40, 16], [-40, -40]]] },
        },
      ],
      small,
    )
    // (4,4)→ col=0, y=4 → up=0 → row=5
    expect(grid[5 * 10 + 0]).toBe(GID.building)
    expect(grid[0 * 10 + 9]).toBe(GID.ground)
  })

  it('水域ライン（河川）を幅つきで塗る', () => {
    const grid = rasterize(
      [
        {
          type: 'Feature',
          properties: { kind: 'water' },
          geometry: { type: 'LineString', coordinates: [[0, 20], [80, 20]] },
        },
      ],
      { ...small, waterHalfWidth: 4 },
    )
    expect(grid[3 * 10 + 5]).toBe(GID.water)
  })

  it('重複する建物は建物のまま（上書きで壊れない）', () => {
    const b = {
      type: 'Feature',
      properties: { kind: 'building', name: 'dup' },
      geometry: { type: 'Polygon', coordinates: [[[8, 8], [24, 8], [24, 24], [8, 24], [8, 8]]] },
    }
    const grid = rasterize([b, { ...b }], small)
    expect(grid[3 * 10 + 1]).toBe(GID.building)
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

  it('オブジェクトYは北が上になるよう反転する', () => {
    const grid = rasterize([], small)
    const json = toTiledJson(grid, {
      ...small,
      features: [
        { type: 'Feature', properties: { kind: 'quest', name: 'q', title: 't' }, geometry: { type: 'Point', coordinates: [20, 20] } },
        {
          type: 'Feature',
          properties: { kind: 'building', name: 'b' },
          geometry: { type: 'Polygon', coordinates: [[[8, 8], [24, 8], [24, 24], [8, 24], [8, 8]]] },
        },
      ],
    })
    // rows*cell=48。y=20 → 28。建物bbox y∈[8,24] → top=48-24=24, h=16
    expect(json.layers[2].objects[0].y).toBe(28)
    expect(json.layers[1].objects[0]).toMatchObject({ x: 8, y: 24, width: 16, height: 16 })
  })

  it('枠外ラベルは除外して記録する', () => {
    const stats = { skipped: [] }
    const grid = rasterize([], small)
    const json = toTiledJson(grid, {
      ...small,
      stats,
      features: [
        { type: 'Feature', properties: { kind: 'label', text: '内' }, geometry: { type: 'Point', coordinates: [20, 20] } },
        { type: 'Feature', properties: { kind: 'label', text: '外' }, geometry: { type: 'Point', coordinates: [500, 500] } },
      ],
    })
    expect(json.layers[3].objects).toHaveLength(1)
    expect(stats.skipped).toHaveLength(1)
    expect(stats.skipped[0].reason).toBe('out-of-frame-label')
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
