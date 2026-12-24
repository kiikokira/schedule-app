import { describe, expect, it } from 'vitest'
import { SFC_BUILDING_MASTER, getBuildingMasterEntry } from './sfcBuildingMaster'
import { searchBuildings } from './sfcBuildingSearch'

const STATUS_ORDER = { confirmed: 0, provisional: 1, unconfirmed: 2 } as const

function expectStableOrder(hits: ReturnType<typeof searchBuildings>): void {
  for (let i = 1; i < hits.length; i += 1) {
    const prev = hits[i - 1]
    const cur = hits[i]
    const prevStatus = STATUS_ORDER[prev.confirmationStatus]
    const curStatus = STATUS_ORDER[cur.confirmationStatus]
    if (prevStatus !== curStatus) {
      expect(prevStatus).toBeLessThan(curStatus)
    } else {
      expect(prev.buildingId < cur.buildingId).toBe(true)
    }
  }
}

describe('searchBuildings (Phase 12 全80エンティティ)', () => {
  it('空・空白のみのクエリは全80棟を status→buildingId の安定順で返す', () => {
    for (const query of ['', '   ', '\u3000']) {
      const hits = searchBuildings(query)
      expect(hits).toHaveLength(80)
      expect(new Set(hits.map((h) => h.buildingId)).size).toBe(80)
      expectStableOrder(hits)
      for (const hit of hits) {
        expect(hit.matchedFields).toEqual([])
        expect(hit.matchedCandidateNames).toEqual([])
        expect(hit.matchedAliases).toEqual([])
        expect(hit.entityCategoryLabel.length).toBeGreaterThan(0)
      }
    }
    expect(searchBuildings('').find((h) => h.buildingId === 'B048')!.entityCategory).toBe('standalone_building')
    expect(searchBuildings('').find((h) => h.buildingId === 'B012')!.entityCategoryLabel).toBe('渡り廊下・通路状構造')
    expect(searchBuildings('').find((h) => h.buildingId === 'B046')!.entityCategoryLabel).toBe('非建物マーカー')
    const all = searchBuildings('')
    const expected = [...SFC_BUILDING_MASTER.buildings].sort((a, b) => {
      const d = STATUS_ORDER[a.confirmationStatus] - STATUS_ORDER[b.confirmationStatus]
      if (d !== 0) return d
      return a.buildingId < b.buildingId ? -1 : a.buildingId > b.buildingId ? 1 : 0
    })
    expect(all.map((h) => h.buildingId)).toEqual(expected.map((e) => e.buildingId))
  })

  it('正式名称・表示名で確認済み建物を検索でき、NFKC・前後空白を正規化する', () => {
    const hits = searchBuildings('  Ω館  ')
    expect(hits[0]).toMatchObject({
      buildingId: 'B048',
      displayName: 'Ω館',
      officialName: 'Ω館',
      confirmationStatus: 'confirmed',
      candidateNames: [],
      matchedCandidateNames: [],
    })
    expect(hits[0].matchedFields).toContain('officialName')
    expect(hits[0].matchedFields).toContain('displayName')
    expectStableOrder(hits)

    const alphaHits = searchBuildings('α館（本館）')
    expect(alphaHits[0].buildingId).toBe('B057')
    expect(alphaHits[0].matchedFields).toContain('officialName')
    expectStableOrder(alphaHits)

    const many = searchBuildings('館')
    expect(many.length).toBeGreaterThan(0)
    expectStableOrder(many)
    expect(many[0].confirmationStatus).toBe('confirmed')
    expect(many.map((h) => h.buildingId)).toEqual(expect.arrayContaining(['B057', 'B048', 'B016', 'B030']))
  })

  it('読み方・別名・所属施設名・候補名称で検索できる', () => {
    const readingHits = searchBuildings('だいさんたいいくかん')
    expect(readingHits.map((h) => h.buildingId)).toContain('B001')
    expect(readingHits.find((h) => h.buildingId === 'B001')!.matchedFields).toContain('reading')

    const aliasHits = searchBuildings('Alpha Building')
    expect(aliasHits.map((h) => h.buildingId)).toContain('B057')
    expect(aliasHits.find((h) => h.buildingId === 'B057')!.matchedFields).toContain('alias')

    const groupHits = searchBuildings('Ηヴィレッジ')
    expect(groupHits.map((h) => h.buildingId)).toEqual(
      expect.arrayContaining(['B047', 'B049', 'B052', 'B061', 'B063']),
    )
    for (const bid of ['B047', 'B049', 'B052', 'B061', 'B063']) {
      expect(groupHits.find((h) => h.buildingId === bid)!.matchedFields).toContain('facilityGroupName')
    }

    const candidateHits = searchBuildings('中等部・高等部')
    expect(candidateHits.length).toBeGreaterThanOrEqual(10)
    expectStableOrder(candidateHits)
    const b001 = candidateHits.find((h) => h.buildingId === 'B001')!
    expect(b001.officialName).toBe('第3体育館')
    expect(b001.displayName).toBe('第3体育館')
    expect(b001.confirmationStatus).toBe('confirmed')
    expect(b001.matchedFields).toContain('facilityGroupName')
    expect(b001.candidateNames).toEqual([])

    const provisionalHit = candidateHits.find((h) => h.buildingId === 'B012')!
    expect(provisionalHit.confirmationStatus).toBe('provisional')
    expect(provisionalHit.officialName).toBeNull()
    expect(provisionalHit.matchedFields).toContain('facilityGroupName')
    expect(provisionalHit.matchedCandidateNames).toContain('中等部・高等部')
  })

  it('非建物マーカーは固有の表示名で検索でき、名称確認中の反復文言は検索対象から消えている', () => {
    const markers = searchBuildings('点状マーカー')
    expect(markers).toHaveLength(7)
    expect(markers.every((h) => h.confirmationStatus === 'unconfirmed')).toBe(true)
    expect(markers.map((h) => h.buildingId)).toEqual(
      expect.arrayContaining(['B046', 'B050', 'B053', 'B055', 'B056', 'B058', 'B060']),
    )
    for (const hit of markers) {
      expect(hit.displayName).toContain('点状マーカー')
      expect(hit.confirmationStatus).toBe('unconfirmed')
      expect(hit.matchedFields).toContain('displayName')
    }
    expect(searchBuildings('名称確認中')).toEqual([])
  })

  it('内部ID B### は検索対象にしない', () => {
    expect(searchBuildings('B001')).toEqual([])
    expect(searchBuildings('b001')).toEqual([])
    expect(searchBuildings('B080')).toEqual([])
    expect(searchBuildings('B048')).toEqual([])
  })

  it('候補配列の順序に依存せず status→buildingId の安定順を返す', () => {
    const custom = [
      getBuildingMasterEntry('B046')!,
      getBuildingMasterEntry('B012')!,
      getBuildingMasterEntry('B001')!,
      getBuildingMasterEntry('B057')!,
    ]
    const hits = searchBuildings('', custom)
    expect(hits.map((h) => h.buildingId)).toEqual(['B001', 'B057', 'B012', 'B046'])

    const reversed = [...custom]
      .reverse()
      .map((entry) => ({
        ...entry,
        candidateNames: [...entry.candidateNames].reverse(),
      }))
    expect(searchBuildings('', reversed).map((h) => h.buildingId)).toEqual([
      'B001',
      'B057',
      'B012',
      'B046',
    ])
  })

  it('NFKC と小文字化を一貫して適用する（Δ館・δ館、大文字小文字）', () => {
    const b008 = getBuildingMasterEntry('B008')!
    expect(b008.officialName).toBe('研究棟 Δ（デルタ）館')
    expect(b008.aliases).toContain('Δ館')
    const hits = searchBuildings('δ館')
    expect(hits.map((h) => h.buildingId)).toContain('B008')
    const hitsUpper = searchBuildings('Δ館')
    expect(hitsUpper.map((h) => h.buildingId)).toEqual(hits.map((h) => h.buildingId))
  })
})
