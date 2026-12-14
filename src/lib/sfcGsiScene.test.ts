import { describe, expect, it } from 'vitest'
import { buildGsiScene } from './sfcGsiScene'
import { CAMPUS_LABEL_NAMES, FACILITY_ANCHORS } from './sfcCampusFacilities'

/** キャンパス名＋周辺名＋hotspotを混ぜた入力。座標は検証用ダミー（分割はtext一致で判定）。 */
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
        objects: [
          { id: 20, name: '慶應義塾大学湘南藤沢キャンパス', x: 24, y: 8, point: true },
          { id: 21, name: '慶應大', x: 25, y: 9, point: true },
          { id: 22, name: '湘南慶育病院', x: 26, y: 10, point: true },
          { id: 23, name: '榎戸', x: 5, y: 5, point: true },
          { id: 24, name: '坂口', x: 6, y: 6, point: true },
          { id: 25, name: '打戻', x: 7, y: 7, point: true },
          { id: 26, name: '打戻', x: 9, y: 9, point: true },
          { id: 27, name: '宮台', x: 10, y: 10, point: true },
          { id: 28, name: '大谷', x: 11, y: 11, point: true },
        ],
      },
    ],
  }
}

const SURROUNDINGS = ['榎戸', '坂口', '打戻', '宮台', '大谷']
const UNKNOWN_NAMES = FACILITY_ANCHORS.filter((a) => a.confidence === 'unknown').map((a) => a.name)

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
    expect(typeof scene.drawBase).toBe('function')
    expect(typeof scene.drawLabels).toBe('function')
  })

  it('spawn欠損時は中央にフォールバックする', () => {
    const json = fixture()
    json.layers = json.layers.filter((l: { name: string }) => l.name !== 'spawn_quest')
    const scene = buildGsiScene(json)
    expect(scene.spawn).toEqual({ x: 16, y: 12 })
  })

  it('labelsはキャンパスのみ・周辺を出さない（座標はそのまま・kind building）', () => {
    const scene = buildGsiScene(fixture())
    const texts = scene.labels.map((l) => l.text)
    expect(texts).toContain('慶應義塾大学湘南藤沢キャンパス')
    expect(texts).toContain('慶應大')
    expect(texts).toContain('湘南慶育病院')
    for (const name of SURROUNDINGS) expect(texts).not.toContain(name)
    for (const l of scene.labels) {
      expect(CAMPUS_LABEL_NAMES).toContain(l.text)
      expect(l.kind).toBe('building')
    }
    // 座標はparsed由来のまま
    expect(scene.labels.find((l) => l.text === '慶應義塾大学湘南藤沢キャンパス')).toMatchObject({ x: 24, y: 8 })
  })

  it('interactablesに周辺名・hotspotを含まない（施設アンカーのみ）', () => {
    const scene = buildGsiScene(fixture())
    const titles = scene.interactables.map((i) => i.title)
    for (const name of SURROUNDINGS) expect(titles).not.toContain(name)
    expect(titles).not.toContain('看板')
    for (const i of scene.interactables) {
      expect(i.r).toBe(30)
      expect(i.kind).toBe('panel')
    }
  })

  it('unknown/mediumアンカーを出さない（郵便局・未確認施設なし・x/y=-1なし）', () => {
    const scene = buildGsiScene(fixture())
    const titles = scene.interactables.map((i) => i.title)
    expect(titles).not.toContain('藤沢慶応前郵便局')
    for (const name of UNKNOWN_NAMES) expect(titles).not.toContain(name)
    expect(scene.interactables.every((i) => i.x >= 0 && i.y >= 0)).toBe(true)
  })

  it('重複点(1149,840)はsfc-campus単一マーカーにまとめる', () => {
    const scene = buildGsiScene(fixture())
    const atCampusPoint = scene.interactables.filter((i) => i.x === 1149 && i.y === 840)
    expect(atCampusPoint).toHaveLength(1)
    expect(atCampusPoint[0].id).toBe('sfc-campus')
    expect(atCampusPoint[0].title).toBe('慶應義塾大学湘南藤沢キャンパス')
    expect(scene.interactables.map((i) => i.id)).not.toContain('sfc-keio-abbr')
  })

  it('areaAtはキャンパスラベル基準・遠方はSFC周辺にフォールバック', () => {
    const scene = buildGsiScene(fixture())
    expect(scene.areaAt(24, 8)).toBe('慶應義塾大学湘南藤沢キャンパス')
    expect(scene.areaAt(5000, 5000)).toBe('SFC周辺')
  })
})
