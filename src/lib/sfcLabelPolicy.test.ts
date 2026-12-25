import { describe, expect, it } from 'vitest'
import {
  PHASE10_AREA_LABELS,
  PHASE10_POLICY,
  getPhase10LabelPolicySnapshot,
} from './sfcLabelPolicy'
import { SFC_BUILDING_MASTER } from './sfcBuildingMaster'
import { buildPhase10Labels } from './sfcFinal25DData'

const buildings = SFC_BUILDING_MASTER.buildings

const sorted = (ids: string[]): string[] => [...ids].sort()

describe('Phase 11 label policy（Phase 10の視認性ポリシーを継承）', () => {
  it('masterの 51/22/7 件から confirmed/provisional/unconfirmed 集合を導出する', () => {
    const expectedConfirmed = sorted(
      buildings.filter((b) => b.confirmationStatus === 'confirmed').map((b) => b.buildingId),
    )
    const expectedProvisional = sorted(
      buildings.filter((b) => b.confirmationStatus === 'provisional').map((b) => b.buildingId),
    )
    const expectedUnconfirmed = sorted(
      buildings.filter((b) => b.confirmationStatus === 'unconfirmed').map((b) => b.buildingId),
    )
    const expectedSingle = sorted(
      buildings
        .filter((b) => b.confirmationStatus === 'provisional' && b.candidateNames.length === 1)
        .map((b) => b.buildingId),
    )
    const expectedMulti = sorted(
      buildings
        .filter((b) => b.confirmationStatus === 'provisional' && b.candidateNames.length !== 1)
        .map((b) => b.buildingId),
    )

    expect(expectedConfirmed).toHaveLength(51)
    expect(expectedProvisional).toHaveLength(22)
    expect(expectedUnconfirmed).toHaveLength(7)
    expect(PHASE10_POLICY.confirmedBuildingIds).toEqual(expectedConfirmed)
    expect(PHASE10_POLICY.provisionalBuildingIds).toEqual(expectedProvisional)
    expect(PHASE10_POLICY.singleCandidateBuildingIds).toEqual(expectedSingle)
    expect(PHASE10_POLICY.multiCandidateBuildingIds).toEqual(expectedMulti)
    expect(PHASE10_POLICY.unconfirmedBuildingIds).toEqual(expectedUnconfirmed)

    const all = [
      ...PHASE10_POLICY.confirmedBuildingIds,
      ...PHASE10_POLICY.provisionalBuildingIds,
      ...PHASE10_POLICY.unconfirmedBuildingIds,
    ]
    expect(all).toHaveLength(80)
    expect(new Set(all).size).toBe(80)

    expect(PHASE10_POLICY.defaultShowCandidateLabels).toBe(false)
    expect(PHASE10_POLICY.individualSingleCandidateBuildingIds).toEqual([])
    expect(PHASE10_POLICY.priority).toEqual({
      selected: 0,
      official: 1,
      candidate: 2,
      'candidate-group': 2,
      area: 3,
      unknown: 9,
    })
    expect(PHASE10_POLICY.colors).toMatchObject({
      official: '#ffffff',
      candidate: '#fde68a',
      area: '#bae6fd',
      selected: '#fef08a',
      halo: '#000000',
    })
    expect(PHASE10_POLICY.fontSize).toEqual({ min: 12, max: 18 })
    expect(PHASE10_POLICY.candidateSuffix).toBe('（候補）')
    expect(PHASE10_POLICY.countsBefore).toMatchObject({
      targetLabels: 80,
      involvingNamePending: 0,
      confirmed: 51,
      unconfirmed: 7,
    })
    expect(PHASE10_POLICY.countsAfter).toEqual({
      candidateOff: 51,
      candidateOn: 75,
      official: 51,
      candidateBuildings: 22,
      candidateGroups: 0,
      areas: 2,
      selectedOnlyMax: 1,
      namePendingOnMap: 0,
    })
  })

  it('単一候補ビルも候補ONでは固有の位置ラベル（building:id）で表現する', () => {
    const coverage = PHASE10_POLICY.candidateCoverageBySingleCandidateBuilding
    expect(Object.keys(coverage).sort()).toEqual(PHASE10_POLICY.singleCandidateBuildingIds)
    for (const buildingId of PHASE10_POLICY.singleCandidateBuildingIds) {
      expect(coverage[buildingId]).toEqual([`building:${buildingId}`])
    }
    const onLabels = buildPhase10Labels({ showCandidateLabels: true }).detail
    for (const buildingId of PHASE10_POLICY.provisionalBuildingIds) {
      const entry = buildings.find((b) => b.buildingId === buildingId)!
      const label = onLabels.find((l) => l.buildingId === buildingId)
      expect(label).toBeDefined()
      expect(label!.labelKind).toBe('candidate')
      expect(label!.text).toBe(entry.displayName)
      expect(label!.fill).toBe('#fde68a')
    }
  })

  it('エリア見出しは βヴィレッジ・中等部・高等部の2件で、施設群メンバーと整合する', () => {
    expect(PHASE10_AREA_LABELS).toHaveLength(2)
    expect(PHASE10_AREA_LABELS.map((d) => d.areaId)).toEqual([
      'beta-area-village',
      'junior-high-school',
    ])
    for (const definition of PHASE10_AREA_LABELS) {
      expect(definition.labelKind).toBe('area')
      expect(definition.displayWhen).toBe('candidate_labels_on')
      expect(definition.suppressedBuildingLabelIds).toEqual([])
      expect(definition.memberCandidateBuildingIds).toEqual(
        sorted(
          buildings
            .filter(
              (b) =>
                b.confirmationStatus === 'provisional' && b.facilityGroupId === definition.stableFacilityId,
            )
            .map((b) => b.buildingId),
        ),
      )
      expect(Number.isFinite(definition.anchor.x)).toBe(true)
      expect(Number.isFinite(definition.anchor.y)).toBe(true)
      expect(definition.evidence.length).toBeGreaterThan(0)
      expect(definition.sourceUrls?.length).toBeGreaterThan(0)
      expect(definition.labelText).not.toContain('名称確認中')
      expect(definition.labelText).not.toMatch(/B\d{3}/)
    }
    expect(PHASE10_AREA_LABELS.find((d) => d.areaId === 'beta-area-village')!.labelText).toBe('βヴィレッジ')
    expect(PHASE10_AREA_LABELS.find((d) => d.areaId === 'junior-high-school')!.labelText).toBe('中等部・高等部')
  })

  it('候補OFFはconfirmed 51棟の公式ラベルのみ、候補ONは75ラベルで重複・禁止文言なし', () => {
    const off = buildPhase10Labels({ showCandidateLabels: false })
    expect(off.detail).toHaveLength(51)
    // overview（全体表示）は写真あり建物だけ（confirmed のうち photo.url あり）
    const photoBuildingIds = new Set(
      buildings.filter((b) => b.photo.url).map((b) => b.buildingId),
    )
    expect(off.overview).toEqual(
      off.detail.filter((l) => l.buildingId !== undefined && photoBuildingIds.has(l.buildingId)),
    )
    for (const label of off.overview) {
      expect(photoBuildingIds.has(label.buildingId!)).toBe(true)
    }
    expect(off.detail.map((l) => l.buildingId)).toEqual(PHASE10_POLICY.confirmedBuildingIds)
    for (const label of off.detail) {
      const entry = buildings.find((b) => b.buildingId === label.buildingId)!
      expect(label.labelKind).toBe('official')
      expect(label.text).toBe(entry.labelData.text)
      expect(label.text).toBe(entry.displayName)
      expect(label.x).toBe(entry.label.x)
      expect(label.y).toBe(entry.label.y)
      expect(label.fill).toBe('#ffffff')
      expect(label.areaId).toBeUndefined()
    }

    const on = buildPhase10Labels({ showCandidateLabels: true })
    expect(on.detail).toHaveLength(75)
    // 候補ONでも overview は写真あり建物だけ。エリア見出しは overview に含めない
    expect(on.overview).toEqual(
      on.detail.filter((l) => l.buildingId !== undefined && photoBuildingIds.has(l.buildingId)),
    )
    expect(on.overview.some((l) => l.labelKind === 'area')).toBe(false)
    for (const label of on.overview) {
      expect(photoBuildingIds.has(label.buildingId!)).toBe(true)
    }
    const texts = on.detail.map((l) => l.text)
    expect(new Set(texts).size).toBe(75)
    expect(texts.some((t) => t.includes('名称確認中'))).toBe(false)
    expect(texts.some((t) => /^B\d{3}$/.test(t))).toBe(false)
    expect(new Set(on.detail.map((l) => l.buildingId).filter(Boolean))).toEqual(
      new Set([...PHASE10_POLICY.confirmedBuildingIds, ...PHASE10_POLICY.provisionalBuildingIds]),
    )

    const areaLabels = on.detail.filter((l) => l.labelKind === 'area')
    expect(areaLabels.map((l) => [l.areaId, l.text])).toEqual([
      ['beta-area-village', 'βヴィレッジ'],
      ['junior-high-school', '中等部・高等部'],
    ])
    // unconfirmed（非建物マーカー）は候補ONでも地図ラベルを持たない
    for (const buildingId of PHASE10_POLICY.unconfirmedBuildingIds) {
      expect(on.detail.some((l) => l.buildingId === buildingId)).toBe(false)
    }
  })

  it('選択建物のラベルを先頭にし、一般ラベルが無い場合だけ「選択中」を1件追加する', () => {
    const confirmedSelected = buildPhase10Labels({ showCandidateLabels: false, selectedBuildingId: 'B048' })
    expect(confirmedSelected.detail).toHaveLength(51)
    expect(confirmedSelected.detail[0]).toMatchObject({
      buildingId: 'B048',
      labelKind: 'official',
      text: 'Ω館',
    })
    expect(confirmedSelected.detail.some((l) => l.text === '選択中')).toBe(false)

    const provisionalSelectedOff = buildPhase10Labels({
      showCandidateLabels: false,
      selectedBuildingId: 'B012',
    })
    expect(provisionalSelectedOff.detail).toHaveLength(52)
    expect(provisionalSelectedOff.detail[0]).toMatchObject({
      buildingId: 'B012',
      labelKind: 'selected',
      text: '選択中',
      fill: '#fef08a',
    })

    const provisionalSelectedOn = buildPhase10Labels({
      showCandidateLabels: true,
      selectedBuildingId: 'B012',
    })
    expect(provisionalSelectedOn.detail).toHaveLength(75)
    expect(provisionalSelectedOn.detail[0]).toMatchObject({
      buildingId: 'B012',
      labelKind: 'candidate',
      text: '渡り廊下（共用棟・本館間）',
      fill: '#fde68a',
    })
    expect(provisionalSelectedOn.detail.some((l) => l.text === '選択中')).toBe(false)

    for (const showCandidateLabels of [false, true]) {
      const unconfirmedSelected = buildPhase10Labels({ showCandidateLabels, selectedBuildingId: 'B046' })
      expect(unconfirmedSelected.detail[0]).toMatchObject({
        buildingId: 'B046',
        labelKind: 'selected',
        text: '選択中',
      })
      expect(unconfirmedSelected.detail.filter((l) => l.buildingId === 'B046')).toHaveLength(1)
      // 写真なし選択建物の「選択中」は overview でも例外として残る
      expect(unconfirmedSelected.overview[0]).toMatchObject({
        buildingId: 'B046',
        labelKind: 'selected',
        text: '選択中',
      })
    }

    const unknownSelected = buildPhase10Labels({ selectedBuildingId: 'B999' })
    expect(unknownSelected.detail).toHaveLength(51)
    expect(unknownSelected.detail.some((l) => l.labelKind === 'selected')).toBe(false)
  })

  it('候補配列順に依存せず、マスターを変更しない', () => {
    const before = JSON.stringify(SFC_BUILDING_MASTER.buildings.map((b) => b.candidateNames))
    const reversed = [...buildings].reverse().map((entry) => ({
      ...entry,
      candidateNames: [...entry.candidateNames].reverse(),
    }))
    expect(reversed).toHaveLength(80)
    const first = buildPhase10Labels({ showCandidateLabels: true })
    const second = buildPhase10Labels({ showCandidateLabels: true })
    expect(second).toEqual(first)
    expect(JSON.stringify(SFC_BUILDING_MASTER.buildings.map((b) => b.candidateNames))).toBe(before)
  })

  it('監査用スナップショットを複製して返し、内部定数を変更から守る', () => {
    const snapshot = getPhase10LabelPolicySnapshot()
    expect(snapshot.policy.defaultShowCandidateLabels).toBe(false)
    expect(snapshot.policy.countsBefore).toEqual(PHASE10_POLICY.countsBefore)
    expect(snapshot.policy.countsAfter).toEqual(PHASE10_POLICY.countsAfter)
    expect(snapshot.provisionalBuildingIds).toEqual(PHASE10_POLICY.provisionalBuildingIds)
    expect(snapshot.areaLabels).toEqual(PHASE10_AREA_LABELS)
    expect(snapshot.displayRules.forbiddenLabelText).toBe('名称確認中')
    expect(snapshot.displayRules.candidateArrayOrderIsPriority).toBe(false)
    expect(snapshot.displayRules.duplicateLabelTextAllowed).toBe(false)

    snapshot.confirmedBuildingIds.push('B999')
    snapshot.areaLabels[0].anchor.x = -1
    snapshot.provisionalBuildingIds.push('B998')
    const fresh = getPhase10LabelPolicySnapshot()
    expect(fresh.confirmedBuildingIds).toEqual(PHASE10_POLICY.confirmedBuildingIds)
    expect(fresh.areaLabels[0].anchor).toEqual(PHASE10_AREA_LABELS[0].anchor)
    expect(fresh.provisionalBuildingIds).toEqual(PHASE10_POLICY.provisionalBuildingIds)
  })
})
