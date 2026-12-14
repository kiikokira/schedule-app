import { describe, expect, it } from 'vitest'
import {
  CAMPUS_FOCUS_BOUNDS,
  CAMPUS_LABEL_NAMES,
  FACILITY_ANCHORS,
  splitLabels,
  toFacilityInteractables,
} from './sfcCampusFacilities'

/** 実JSON labels 32件のうち代表的な周辺名 + キャンパス6件を混ぜた入力。 */
function mixedLabels() {
  return [
    { text: '榎戸', x: 5, y: 40 },
    { text: '慶應義塾大学湘南藤沢キャンパス', x: 1149, y: 840 },
    { text: '坂口', x: 270, y: 128 },
    { text: '打戻', x: 491, y: 222 },
    { text: '打戻', x: 210, y: 515 },
    { text: '宮台', x: 202, y: 615 },
    { text: '大谷', x: 587, y: 579 },
    { text: '私立慶應義塾湘南藤沢中等部', x: 1016, y: 1102 },
    { text: '私立慶應義塾湘南藤沢高等部', x: 1016, y: 1113 },
    { text: '慶應大', x: 1149, y: 840 },
    { text: '湘南慶育病院', x: 1506, y: 542 },
    { text: '藤沢慶応前郵便局', x: 1612, y: 692 },
    { text: '遠藤', x: 2190, y: 482 },
    { text: '遠藤', x: 2262, y: 1306 },
  ]
}

describe('splitLabels', () => {
  it('キャンパス6件と周辺を分離する', () => {
    const { campus, surroundings } = splitLabels(mixedLabels())
    expect(campus.map((l) => l.text).sort()).toEqual([...CAMPUS_LABEL_NAMES].sort())
    expect(campus).toHaveLength(6)
    const around = surroundings.map((l) => l.text)
    for (const name of ['榎戸', '坂口', '宮台', '大谷']) expect(around).toContain(name)
    expect(surroundings.map((l) => l.text)).not.toContain('慶應義塾大学湘南藤沢キャンパス')
  })

  it('打戻x2は周辺に両方残しidを一意化する（遠藤x2も同様）', () => {
    const { campus, surroundings } = splitLabels(mixedLabels())
    expect(campus.map((l) => l.text)).not.toContain('打戻')
    const uchimodori = surroundings.filter((l) => l.text === '打戻')
    expect(uchimodori).toHaveLength(2)
    expect(uchimodori[0].x).not.toBe(uchimodori[1].x)
    const endo = surroundings.filter((l) => l.text === '遠藤')
    expect(endo).toHaveLength(2)
    const ids = [...campus, ...surroundings].map((l) => l.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('空入力は両方空', () => {
    expect(splitLabels([])).toEqual({ campus: [], surroundings: [] })
  })
})

describe('FACILITY_ANCHORS', () => {
  it('16件（high 5 + medium 1 + unknown 10）でid一意', () => {
    expect(FACILITY_ANCHORS).toHaveLength(16)
    const ids = FACILITY_ANCHORS.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('highは実測由来の整数座標（JSONラベル点の丸めと一致）', () => {
    const byId = new Map(FACILITY_ANCHORS.map((a) => [a.id, a]))
    expect([byId.get('sfc-campus')!.x, byId.get('sfc-campus')!.y]).toEqual([1149, 840])
    expect([byId.get('sfc-junior-high')!.x, byId.get('sfc-junior-high')!.y]).toEqual([1016, 1102])
    expect([byId.get('sfc-senior-high')!.x, byId.get('sfc-senior-high')!.y]).toEqual([1016, 1113])
    expect([byId.get('sfc-keio-abbr')!.x, byId.get('sfc-keio-abbr')!.y]).toEqual([1149, 840])
    expect([byId.get('sfc-hospital')!.x, byId.get('sfc-hospital')!.y]).toEqual([1506, 542])
    for (const a of FACILITY_ANCHORS.filter((x) => x.confidence === 'high')) {
      expect(Number.isInteger(a.x)).toBe(true)
      expect(Number.isInteger(a.y)).toBe(true)
      expect(a.gsiLabel).toBeTruthy()
    }
  })

  it('座標を創作しない: unknownは全件 x/y === -1', () => {
    const unknowns = FACILITY_ANCHORS.filter((a) => a.confidence === 'unknown')
    expect(unknowns).toHaveLength(10)
    for (const a of unknowns) {
      expect(a.x).toBe(-1)
      expect(a.y).toBe(-1)
    }
  })

  it('郵便局は medium（周辺・フォーカス域外）', () => {
    const post = FACILITY_ANCHORS.find((a) => a.id === 'sfc-post-office')!
    expect(post.confidence).toBe('medium')
    expect(post.gsiLabel).toBe('藤沢慶応前郵便局')
  })
})

describe('toFacilityInteractables', () => {
  it('highのみを出す（medium/unknown除外）・r=30・kind panel', () => {
    const out = toFacilityInteractables(FACILITY_ANCHORS)
    expect(out).toHaveLength(5)
    for (const i of out) {
      expect(i.r).toBe(30)
      expect(i.kind).toBe('panel')
    }
    const titles = out.map((i) => i.title)
    expect(titles).not.toContain('藤沢慶応前郵便局')
    for (const a of FACILITY_ANCHORS.filter((x) => x.confidence !== 'high')) {
      expect(titles).not.toContain(a.name)
    }
    expect(out.every((i) => i.x >= 0 && i.y >= 0)).toBe(true)
  })
})

describe('CAMPUS_FOCUS_BOUNDS', () => {
  it('既存フォーカス域と同値', () => {
    expect(CAMPUS_FOCUS_BOUNDS).toEqual({ minX: 800, maxX: 1600, minY: 432, maxY: 1232 })
  })
})
