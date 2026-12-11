import { describe, expect, it } from 'vitest'
import { bboxFromPosLists, collectSrsNames, countTag } from './inspect-gml.mjs'

// 合成GML断片のみ。実GSIデータは使わない。
describe('collectSrsNames', () => {
  it('ダブルクォートとシングルクォートの両方を数える', () => {
    const text = '<a srsName="fguuid:jgd2024.bl"/><b srsName=\'fguuid:jgd2011.bl\'/><c srsName="fguuid:jgd2024.bl"/>'
    expect(collectSrsNames(text)).toEqual([
      { name: 'fguuid:jgd2024.bl', count: 2 },
      { name: 'fguuid:jgd2011.bl', count: 1 },
    ])
  })

  it('srsNameがなければ空配列', () => {
    expect(collectSrsNames('<foo/>')).toEqual([])
  })
})

describe('countTag', () => {
  it('開始タグと自己終了タグを数え、前方一致の別名は数えない', () => {
    const text = '<gml:Curve a="1"/><gml:Curve><gml:CurveFoo/>'
    expect(countTag(text, 'gml:Curve')).toBe(2)
  })
})

describe('bboxFromPosLists', () => {
  it('範囲を概算し、空・奇数・0件を区別する', () => {
    expect(bboxFromPosLists('<root/>')).toBeNull()
    const r = bboxFromPosLists('<gml:posList>35.0 139.0 36.0 140.0</gml:posList><gml:posList></gml:posList><gml:posList>1.0 2.0 3.0</gml:posList>')
    expect(r).toMatchObject({ minA: 1, minB: 2, maxA: 36, maxB: 140, lists: 3, oddTails: 1, emptyLists: 1 })
  })
})
