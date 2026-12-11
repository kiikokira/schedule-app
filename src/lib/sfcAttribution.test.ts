import { describe, expect, it } from 'vitest'
import { approvalLine, attributionLines, gsiCreditLine, gsiVectorTileCreditLine, keioCreditLine } from './sfcAttribution'

describe('sfcAttribution', () => {
  it('GSI未使用なら空行のみ', () => {
    expect(attributionLines({})).toEqual([])
  })

  it('GSI使用時は加工文言を返す', () => {
    expect(gsiCreditLine({ usesGsi: true })).toBe('基盤地図情報（国土地理院）を加工して作成')
  })

  it('承認番号がある場合のみ承認行を返す', () => {
    expect(approvalLine({ usesGsi: true, approvalNo: 'R7情使 第123号' })).toContain('R7情使')
    expect(approvalLine({ usesGsi: true })).toBe('')
    expect(approvalLine({ usesGsi: false, approvalNo: 'R7情使 第123号' })).toBe('')
  })

  it('Keioは許諾確認中の暫定文言', () => {
    expect(keioCreditLine({ usesKeio: true })).toContain('許諾条件確認中')
    expect(attributionLines({ usesGsi: true, approvalNo: 'X', usesKeio: true })).toHaveLength(3)
  })

  it('ベクトルタイル提供実験は承認番号なしで出典のみ', () => {
    expect(gsiVectorTileCreditLine({ usesGsiVectorTiles: true })).toContain('ベクトルタイル提供実験')
    expect(gsiVectorTileCreditLine({})).toBe('')
    expect(approvalLine({ usesGsiVectorTiles: true })).toBe('')
    expect(attributionLines({ usesGsiVectorTiles: true })).toEqual(['国土地理院ベクトルタイル提供実験を加工して作成'])
  })
})
