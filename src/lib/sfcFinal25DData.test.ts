/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import {
  CONFIRMED_BUILDING_FACILITIES,
  CONFIRMED_FACILITY_NAMES,
  FINAL25D_DATA_VERSION,
  OFFICIAL_FACILITY_NAMES,
  PHASE2E_VERIFIED_BUILDING_FACILITIES,
  buildPhase10Labels,
  describeBuildingInfo,
  describeShuttleBusInfo,
  hasBuildingInformationPanel,
  loadFinal25DMapData,
  resolveVerifiedFacilityIdForBuilding,
  validateFinal25DMapData,
} from './sfcFinal25DData'
import { SFC_BUILDING_MASTER, getBuildingMasterEntry } from './sfcBuildingMaster'
import phase19Manifest from '../../scripts/phase19/phase19-official-photo-sources.json'
import { PHASE10_AREA_LABELS, PHASE10_POLICY } from './sfcLabelPolicy'
import { SHUTTLE_STOPS } from './sfcShuttleRoute'

const LEGACY_FIELD = ['reference', 'Image'].join('')
const LEGACY_TOKENS = [
  LEGACY_FIELD,
  ['ai_generated', '_reference'].join(''),
  ['AI生成', '参考画像'].join(''),
  ['実写真', 'ではありません'].join(''),
  ['phase15', '/'].join(''),
]

const ALLOWED_CONCISE_LABELS = ['概要', '名称候補', '種別', '用途', '所属', '設備'] as const
const FORBIDDEN_PANEL_LABELS = [
  '名称', '名称確認状態', '正式名称', 'エンティティ種別', '分類根拠', '読み方', '別名・旧表記',
  '建物用途', '所属施設・エリア', '建物写真', '個別概要', '施設群の概要', '施設群の設備',
  '公式施設ページ', '関連公式ページ', '写真の出典・著作者・ライセンス', '情報確認日', '確認状態',
  '情報の確度', '形状信頼度', '高さ表示', '出典情報', '階数',
]
const FORBIDDEN_PANEL_TOKENS = [
  '出典', '公式ページで写真を見る', '公式ページで施設群写真を見る', '写真の出典ページを見る',
  '公式写真ページ', '出典情報', '出典リンク', '写真の出典・著作者・ライセンス', '（確度:',
]

const SFC_PHOTO_ASSET_URLS = import.meta.glob('../assets/sfc-buildings/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>

function sfcPhotoAssetUrl(pathOrBasename: string): string {
  const basename = pathOrBasename.split('/').pop()!
  const entry = Object.entries(SFC_PHOTO_ASSET_URLS).find(([path]) => path.endsWith(`/${basename}`))
  if (!entry) throw new Error(`test asset not found: ${basename}`)
  return entry[1]
}

function sfcPhotoStem(pathOrUrl: string): string {
  return (pathOrUrl.split('/').pop() ?? pathOrUrl).replace(/\.webp(?:\?.*)?$/, '')
}

type MasterEntry = NonNullable<ReturnType<typeof getBuildingMasterEntry>>

function normalizeExpectedText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function expectedOverview(entry: MasterEntry): string {
  const raw = entry.individualOverview || entry.groupOverview || entry.overview
  const stripped = normalizeExpectedText(raw).replace(/^公式キャンパスマップNo\.\d+の/, '')
  return normalizeExpectedText(stripped)
}

function expectedGroupName(entry: MasterEntry): string | null {
  const group = normalizeExpectedText(entry.facilityGroupName)
  if (!group || group === entry.displayName || group.includes(entry.displayName)) return null
  return group
}

function expectedEquipment(entry: MasterEntry): string | null {
  const items = entry.individualEquipment.length > 0 ? entry.individualEquipment : entry.groupEquipment
  if (items.length === 0) return null
  const joined = normalizeExpectedText(items.join(' / '))
  return joined.length > 0 ? joined : null
}

const raw = JSON.parse(mapRaw) as unknown
const data = validateFinal25DMapData(raw)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('SFC final 2.5D data loading / integrity', () => {
  it('loads and validates the bundled final JSON (buildings, roofs, projection, labels, layers)', () => {
    expect(typeof FINAL25D_DATA_VERSION).toBe('string')
    expect(FINAL25D_DATA_VERSION).toBe('phase3c-final-20261229-shuttle-route')
    expect(data.meta.version).toBe('Phase 3-C')
    expect(data.meta.canvas).toEqual({ w: 1655, h: 1408 })
    const params = data.meta.projection.params
    expect(params.theta_deg).toBe(-12)
    expect(params.tilt).toBe(0.78)
    expect(params.scale).toBe(2)
    expect(params.rotation_deg).toBeCloseTo(74.7565535803123, 9)
    expect(params.origin).toEqual({ ox: -206.28, oy: -203.7 })
    expect(data.meta.projection.inverse).toContain('xw')
    expect(data.meta.projection.forward).toContain('screenX')

    expect(data.buildings).toHaveLength(80)
    expect(new Set(data.buildings.map((b) => b.bid)).size).toBe(80)
    expect(data.buildings.reduce((n, b) => n + b.roofs.length, 0)).toBe(81)
    expect(data.buildings.reduce((n, b) => n + b.walls.length, 0)).toBe(434)
    expect(data.buildings.reduce((n, b) => n + b.bands.length, 0)).toBe(434)
    expect(data.shadows.paths).toHaveLength(81)
    for (const b of data.buildings) {
      expect(b.roofs.length).toBeGreaterThan(0)
      expect(b.walls.length).toBeGreaterThan(0)
      expect(b.bands.length).toBeGreaterThan(0)
      expect(b.planeFootprint.length).toBeGreaterThan(0)
      expect(b.height.type).toBe('decorative')
    }

    expect(data.ground.green_areas).toHaveLength(3)
    expect(data.ground.roads).toHaveLength(292)
    expect(data.ground.paths).toHaveLength(0)
    expect(data.ground.water).toHaveLength(2)
    expect(data.ground.sports_facilities).toHaveLength(4)
    expect(data.equipmentLayers.accessibility.paths).toHaveLength(1087)
    expect(data.equipmentLayers.direction_markers.paths).toHaveLength(46)
    expect(data.equipmentLayers.facilities.items).toHaveLength(29)
  })

  it('preserves production JSON facility IDs/statuses unchanged', () => {
    const verified = data.buildings.filter((b) => b.facilityStatus === 'verified')
    const provisional = data.buildings.filter((b) => b.facilityStatus === 'provisional')
    const unassigned = data.buildings.filter((b) => b.facilityStatus === 'unassigned')
    expect(verified).toHaveLength(15)
    expect(provisional).toHaveLength(54)
    expect(unassigned).toHaveLength(11)
    expect(new Set(verified.map((b) => b.facilityId))).toEqual(
      new Set(['nursing', 'gamma', 'psi', 'tau', 'mu']),
    )
    for (const b of [...provisional, ...unassigned]) {
      expect(b.facilityId).toBeNull()
    }
  })

  it('keeps the production JSON label contract for the original 7 facilities only', () => {
    expect(Object.keys(OFFICIAL_FACILITY_NAMES)).toEqual([
      'omega', 'mu', 'tau', 'psi', 'phi', 'gamma', 'nursing',
    ])
    expect(Object.values(OFFICIAL_FACILITY_NAMES)).toEqual([
      'Ω館', 'Μ館', 'τ館', 'Ψ棟', 'Φ棟', 'Γ館', '看護医療学部棟',
    ])
    expect(data.labels.detail).toHaveLength(7)
    expect(data.labels.overview).toHaveLength(4)
    for (const l of data.labels.detail) expect(l.text).toBe(OFFICIAL_FACILITY_NAMES[l.facility])
    for (const l of [...data.labels.detail, ...data.labels.overview]) expect(l.text).not.toMatch(/^B\d{3}$/)
    expect(data.devBnumbers).toHaveLength(80)
  })
})

describe('Phase 11 building master integration', () => {
  it('maps the 80-building master to the production polygons with 51 confirmed / 22 provisional / 7 unconfirmed', () => {
    expect(SFC_BUILDING_MASTER.buildings).toHaveLength(80)
    expect(new Set(SFC_BUILDING_MASTER.buildings.map((b) => b.polygonId)).size).toBe(80)
    expect(new Set(SFC_BUILDING_MASTER.buildings.map((b) => b.polygonId))).toEqual(
      new Set(data.buildings.map((b) => b.bid)),
    )
    const confirmed = SFC_BUILDING_MASTER.buildings.filter((b) => b.confirmationStatus === 'confirmed')
    const provisional = SFC_BUILDING_MASTER.buildings.filter((b) => b.confirmationStatus === 'provisional')
    const unconfirmed = SFC_BUILDING_MASTER.buildings.filter((b) => b.confirmationStatus === 'unconfirmed')
    expect(confirmed).toHaveLength(51)
    expect(provisional).toHaveLength(22)
    expect(unconfirmed).toHaveLength(7)
    expect(SFC_BUILDING_MASTER.meta.counts).toMatchObject({
      buildingsTotal: 80,
      confirmed: 51,
      provisional: 22,
      unconfirmed: 7,
      labelsAssigned: 80,
      panelsEnabled: 80,
      photosAdded: 0,
      licensedPhotosAdopted: 0,
      newAdoptedPhotoRecords: 31,
      newOfficialLinkRecords: 0,
      buildingsWithIndividualLocalPhoto: 28,
      buildingsWithGroupLocalPhoto: 25,
      buildingsWithLocalPhoto: 53,
      localImageFiles: 56,
      adoptedUniqueImagesTotal: 56,
      adoptedPhotoRecords: 88,
      buildingsWithOfficialPhotoLink: 43,
      buildingsWithCommonsPhotoPage: 2,
      buildingsWithAnyPhotoPage: 54,
      buildingsWithIndividualPhotoOrLink: 35,
      buildingsWithGroupPhotoOnly: 19,
      buildingsWithAnyPhotoRecord: 54,
      buildingsWithoutPhoto: 19,
      buildingsWithoutPhotoIncludingNonBuilding: 26,
      officialPhotoLinkCount: 136,
      officialPhotoRecordCount: 136,
      photoModeCounts: {
        local_image: 28,
        group_local_image: 25,
        official_photo_link: 0,
        group_photo_link: 1,
        no_photo: 19,
        non_building: 7,
      },
    })

    for (const b of confirmed) {
      expect(b.officialName).toBeTruthy()
      expect(b.evidence.length).toBeGreaterThan(0)
      expect(b.sourceUrls.length).toBeGreaterThan(0)
      expect(b.confirmationDate).toBe('2026-12-21')
      expect(b.candidateNames).toEqual([])
      expect(b.displayName).not.toContain('名称確認中')
      expect(b.displayName).not.toMatch(/^B\d{3}$/)
      expect(b.label.text).toBe(b.displayName)
      expect(b.panelEnabled).toBe(true)
      expect(b.officialName).not.toMatch(/B\d{3}/)
      if (b.stableFacilityId) {
        expect(CONFIRMED_FACILITY_NAMES[b.stableFacilityId]).toBe(b.officialName)
      }
    }
    for (const b of [...provisional, ...unconfirmed]) {
      expect(b.officialName).toBeNull()
      expect(b.stableFacilityId).toBeNull()
      expect(b.panelEnabled).toBe(true)
      expect(b.label.text).toBe(b.displayName)
      expect(b.displayName).not.toMatch(/^B\d{3}$/)
      expect(b.displayName).not.toContain('名称確認中')
    }

    // 元JSONの verified 取り違えをマスターで明示的に記録する（既存監査の継承）
    expect(getBuildingMasterEntry('B017')!.stableFacilityId).toBe('phi')
    expect(getBuildingMasterEntry('B017')!.mismatches.join('\n')).toContain('facilityId=psi')
    expect(getBuildingMasterEntry('B036')!.stableFacilityId).toBe('omicron')
    expect(getBuildingMasterEntry('B036')!.mismatches.join('\n')).toContain('facilityId=mu')
    expect(getBuildingMasterEntry('B027')!.confirmationStatus).toBe('provisional')
    expect(getBuildingMasterEntry('B027')!.mismatches.join('\n')).toContain('facilityStatus=verified')
  })

  it('keeps the Phase 2-E primary mapping and resolves the original 15 plus new primary facility IDs', () => {
    expect(PHASE2E_VERIFIED_BUILDING_FACILITIES).toEqual({
      B048: 'omega', B041: 'mu', B013: 'tau', B007: 'psi',
      B017: 'phi', B039: 'gamma', B080: 'nursing',
    })
    for (const [bid, facilityId] of Object.entries(PHASE2E_VERIFIED_BUILDING_FACILITIES)) {
      expect(OFFICIAL_FACILITY_NAMES[facilityId]).toBeTruthy()
      expect(CONFIRMED_BUILDING_FACILITIES[bid]).toBe(facilityId)
      const building = data.buildings.find((b) => b.bid === bid)!
      expect(resolveVerifiedFacilityIdForBuilding(building)).toBe(facilityId)
      expect(hasBuildingInformationPanel(building)).toBe(true)
    }

    // 既存15棟の施設IDは維持し、Phase 11で確認した主要施設のIDを追加する。
    const original15: Record<string, string> = {
      B057: 'alpha', B048: 'omega', B041: 'mu', B030: 'kappa', B033: 'epsilon',
      B034: 'iota', B036: 'omicron', B040: 'lambda', B045: 'theta', B013: 'tau',
      B007: 'psi', B017: 'phi', B039: 'gamma', B080: 'nursing', B076: 'seminar',
    }
    for (const [bid, fid] of Object.entries(original15)) {
      expect(CONFIRMED_BUILDING_FACILITIES[bid]).toBe(fid)
    }
    expect(CONFIRMED_BUILDING_FACILITIES.B008).toBe('delta')
    expect(CONFIRMED_BUILDING_FACILITIES.B011).toBe('junior-high')
    expect(CONFIRMED_BUILDING_FACILITIES.B016).toBe('sigma-cafeteria')
    expect(CONFIRMED_BUILDING_FACILITIES.B044).toBe('lounge')
    expect(CONFIRMED_BUILDING_FACILITIES.B049).toBe('h-village')
    expect(CONFIRMED_BUILDING_FACILITIES.B065).toBe('nu')
    expect(CONFIRMED_BUILDING_FACILITIES.B066).toBe('zeta')
    expect(CONFIRMED_BUILDING_FACILITIES.B071).toBe('beta')
    expect(Object.keys(CONFIRMED_BUILDING_FACILITIES)).toHaveLength(23)

    for (const building of data.buildings) {
      const resolved = resolveVerifiedFacilityIdForBuilding(building)
      if (Object.prototype.hasOwnProperty.call(CONFIRMED_BUILDING_FACILITIES, building.bid)) {
        expect(resolved).toBe(CONFIRMED_BUILDING_FACILITIES[building.bid])
      } else {
        expect(resolved).toBeNull()
      }
      expect(hasBuildingInformationPanel(building)).toBe(true)
    }
  })

  it('describes all 80 buildings with full-text concise fields (概要・所属・設備 are never truncated, 名称候補, 用途/所属/設備, nonbuilding 概要+種別, no 階数)', () => {
    expect(data.buildings).toHaveLength(80)
    const titles = new Set<string>()
    let longOverviewCount = 0
    let longEquipmentCount = 0
    for (const building of data.buildings) {
      const entry = getBuildingMasterEntry(building.bid)!
      const info = describeBuildingInfo(building)
      expect(info.kind).toBe(entry.confirmationStatus)
      expect(info.title).toBe(entry.displayName)
      expect(info.title).not.toMatch(/B\d{3}/)
      expect(info.title).not.toContain('名称確認中')
      titles.add(info.title)
      expect(info.statusLabel).toBe(
        entry.confirmationStatus === 'confirmed'
          ? '確認済み'
          : entry.confirmationStatus === 'provisional'
            ? '未確定（位置・候補）'
            : '未確認（非建物）',
      )
      expect(info.entityCategory).toBe(entry.entityCategory)
      expect(info.entityCategoryLabel).toBe(entry.entityCategoryLabel)
      // データ層の出典・公式写真リンクは互換のため保持する（UIには表示しない）
      expect(info.sourceLinks.length).toBeGreaterThan(0)
      expect(info.sourceLinks.every((s) => /^https:\/\//.test(s.url) && s.name.length > 0)).toBe(true)
      expect(info.facilityId).toBe(
        entry.confirmationStatus === 'confirmed' ? entry.stableFacilityId : null,
      )
      expect(info.hasInformationPanel).toBe(true)

      const labels = info.fields.map((f) => f.label)
      for (const label of labels) {
        expect(ALLOWED_CONCISE_LABELS).toContain(label)
        expect(FORBIDDEN_PANEL_LABELS).not.toContain(label)
      }
      expect(new Set(labels).size).toBe(labels.length)
      expect(labels[0]).toBe('概要')
      expect(labels.length).toBeLessThanOrEqual(6)
      for (const field of info.fields) {
        expect(Object.keys(field).sort()).toEqual(['label', 'value'])
        expect(field).not.toHaveProperty('confidence')
        expect(field).not.toHaveProperty('linkUrl')
        expect(field).not.toHaveProperty('scope')
        expect(field.value.length).toBeGreaterThan(0)
        expect(field.value).not.toMatch(/B\d{3}/)
        expect(field.value).not.toContain('出典')
        for (const token of FORBIDDEN_PANEL_TOKENS) expect(field.value).not.toContain(token)
      }
      expect(info.lines).toEqual(info.fields.map((f) => `${f.label}: ${f.value}`))
      expect(labels).not.toContain('階数')
      expect(info.fields.some((f) => f.label === '階数')).toBe(false)
      const joinedLines = info.lines.join('\n')
      expect(joinedLines).not.toContain('階数:')
      expect(joinedLines).not.toMatch(/B\d{3}/)
      for (const token of FORBIDDEN_PANEL_TOKENS) expect(joinedLines).not.toContain(token)

      // 概要: individualOverview || groupOverview || overview を正規化・先頭の公式番号除去・全文表示（切り詰めなし）
      const overviewField = info.fields.find((f) => f.label === '概要')!
      expect(overviewField).toBeDefined()
      expect(overviewField.value).toBe(expectedOverview(entry))
      expect(overviewField.value.startsWith('公式キャンパスマップNo.')).toBe(false)
      expect(overviewField.value.endsWith('…')).toBe(false)
      if (overviewField.value.length > 72) longOverviewCount += 1

      const isNonBuilding =
        entry.confirmationStatus === 'unconfirmed' &&
        (entry.entityCategory === 'non_building_marker' || entry.facilityGroupId === 'non-building')
      expect(info.photoMode === 'non_building').toBe(isNonBuilding)

      const hasCandidates =
        entry.confirmationStatus === 'provisional' && entry.candidateNames.length > 0
      const candidateField = info.fields.find((f) => f.label === '名称候補')
      expect(candidateField !== undefined).toBe(hasCandidates)
      if (candidateField) {
        expect(candidateField.value).toBe(
          entry.candidateNames.map((c) => c.officialName).join(' / '),
        )
        expect(candidateField.value).not.toContain('有力順ではありません')
        expect(labels.indexOf('名称候補')).toBe(1)
      }

      if (isNonBuilding) {
        expect(labels).toEqual(['概要', '種別'])
        expect(info.fields.find((f) => f.label === '種別')!.value).toBe('非建物マーカー（写真対象外）')
        expect(info.fields.some((f) => ['用途', '階数', '所属', '設備'].includes(f.label))).toBe(false)
        continue
      }

      expect(labels).toContain('用途')
      const buildingType = normalizeExpectedText(entry.buildingType)
      if (buildingType) {
        expect(info.fields.find((f) => f.label === '用途')!.value).toBe(buildingType)
      } else {
        expect(labels).not.toContain('用途')
      }

      const expectedGroup = expectedGroupName(entry)
      const groupField = info.fields.find((f) => f.label === '所属')
      expect(groupField?.value ?? null).toBe(expectedGroup)
      if (groupField) {
        expect(groupField.value.endsWith('…')).toBe(false)
        expect(groupField.value).not.toBe(entry.displayName)
        expect(labels.indexOf('用途')).toBeLessThan(labels.indexOf('所属'))
      }

      const expectedEq = expectedEquipment(entry)
      const equipmentField = info.fields.find((f) => f.label === '設備')
      expect(equipmentField?.value ?? null).toBe(expectedEq)
      if (equipmentField) {
        expect(equipmentField.value.endsWith('…')).toBe(false)
        if (equipmentField.value.length > 48) longEquipmentCount += 1
        expect(labels.indexOf('用途')).toBeLessThan(labels.indexOf('設備'))
      }
      if (groupField && equipmentField) {
        expect(labels.indexOf('所属')).toBeLessThan(labels.indexOf('設備'))
      }
    }
    expect(titles.size).toBe(80)
    expect(longOverviewCount).toBeGreaterThan(0)
    expect(longEquipmentCount).toBeGreaterThan(0)
    const b071 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B071')!)
    const b071Overview = b071.fields.find((f) => f.label === '概要')!.value
    expect(b071Overview.length).toBeGreaterThan(72)
    expect(b071Overview).toBe(expectedOverview(getBuildingMasterEntry('B071')!))
    expect(b071Overview.endsWith('…')).toBe(false)
    expect(b071Overview.endsWith('。')).toBe(true)
  })

  it('resolves building photo URLs via the Vite asset map regardless of BASE_URL', () => {
    vi.stubEnv('BASE_URL', './')
    try {
      const b048 = data.buildings.find((b) => b.bid === 'B048')!
      const info048 = describeBuildingInfo(b048)
      expect(info048.photoUrl).toBe(sfcPhotoAssetUrl('omega-east.webp'))
      expect(info048.photoUrl).toContain('omega-east')
      expect(info048.photoUrl?.startsWith('/images/')).toBe(false)
      expect(info048.photoGallery.length).toBeGreaterThan(0)
      const masterPhotos = getBuildingMasterEntry('B048')!.individualPhotos.filter(
        (p) => p.adopted && p.url,
      )
      expect(info048.photoGallery.map((p) => p.url)).toEqual(
        masterPhotos.map((p) => sfcPhotoAssetUrl(p.url!)),
      )
      for (const [index, photo] of info048.photoGallery.entries()) {
        expect(photo.url).toContain(sfcPhotoStem(masterPhotos[index].url!))
        expect(photo.url.startsWith('/images/')).toBe(false)
      }
      // マスターJSON自体のURLは変更しない
      expect(getBuildingMasterEntry('B048')!.photo.url).toBe('/images/sfc-buildings/omega-east.webp')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('shows official/Commons photo metadata and official photo links correctly', () => {
    const b048 = data.buildings.find((b) => b.bid === 'B048')!
    const info048 = describeBuildingInfo(b048)
    expect(info048.photoMode).toBe('local_image')
    expect(info048.photoUrl).toBe(sfcPhotoAssetUrl('omega-east.webp'))
    expect(info048.photoCategory).toBe('individual_exterior')
    expect(info048.photoLicense).toBe('CC BY-SA 3.0')
    expect(info048.photoAttribution).toContain('KK 2535')
    expect(info048.photoSourceUrl).toContain('commons.wikimedia.org')
    expect(info048.photoAlt).toContain('Ω館')
    expect(info048.fields.some((f) => f.label === '写真の出典・著作者・ライセンス')).toBe(false)
    expect(info048.fields.some((f) => f.label === '建物写真')).toBe(false)
    expect(info048.fields[0].label).toBe('概要')
    expect(info048.fields[0].value).toContain('大講義室棟')
    expect(info048.fields[0].value).toBe(expectedOverview(getBuildingMasterEntry('B048')!))
    expect(info048.fields[0].value.endsWith('…')).toBe(false)
    expect(info048.fields[0].value).not.toContain('出典')
    expect(info048.fields.map((f) => f.label)).not.toContain('名称')
    expect(info048.photoGallery).toHaveLength(5)
    expect(info048.photoGallery.map((p) => p.url)).toEqual([
      sfcPhotoAssetUrl('omega-east.webp'),
      sfcPhotoAssetUrl('omega-west.webp'),
      sfcPhotoAssetUrl('omega-hall.webp'),
      sfcPhotoAssetUrl('omega-entrance-sign.webp'),
      sfcPhotoAssetUrl('omega-night.webp'),
    ])
    expect(info048.photoGallery[2]).toMatchObject({
      url: sfcPhotoAssetUrl('omega-hall.webp'),
      title: 'Ω館（大講義室棟）の大講義室',
      attribution: 'Douglas Perkins / dperkins.org / CC BY 4.0',
      license: 'CC BY 4.0',
      sourceUrl: 'https://dperkins.org/g/h/20221112.2.Hall.html',
      category: 'individual_interior',
    })
    expect(info048.photoGallery[3]).toMatchObject({
      url: sfcPhotoAssetUrl('omega-entrance-sign.webp'),
      license: 'CC BY 2.0',
      attribution: 'Jeremy Hall (wallslide) / Flickr / CC BY 2.0',
      categoryLabel: '外観',
    })
    expect(info048.photoGallery[4]).toMatchObject({
      url: sfcPhotoAssetUrl('omega-night.webp'),
      license: 'CC BY 2.0',
      attribution: 'Yusuke D. (yd) / Flickr / CC BY 2.0',
      categoryLabel: '外観',
    })
    expect(info048.officialPhotoLinks).toHaveLength(8)
    expect(info048.officialPhotoLinks[0]).toMatchObject({
      pageUrl: 'https://classroom.sfc.keio.ac.jp/class/w-to/w-11.html',
      scope: 'individual',
      categoryLabel: '内装',
    })

    const b036 = data.buildings.find((b) => b.bid === 'B036')!
    const info036 = describeBuildingInfo(b036)
    expect(info036.photoMode).toBe('group_local_image')
    expect(info036.photoUrl).toBe(sfcPhotoAssetUrl('omicron.webp'))
    expect(info036.photoAlt).toContain('施設群写真')
    expect(info036.photoStatus).toContain('施設群写真あり')
    expect(info036.photoGallery).toHaveLength(1)
    expect(info036.photoGallery[0].category).toBe('facility_group_photo')
    expect(info036.fields.some((f) => f.label === '建物写真')).toBe(false)
    expect(info036.fields.find((f) => f.label === '用途')!.value).toBe('研究棟・講義室棟')
    expect(info036.fields.some((f) => f.label === '階数')).toBe(false)
    expect(info036.lines.join('\n')).not.toContain('階数:')
    expect(info036.officialPhotoLinks).toHaveLength(6)

    const b041 = data.buildings.find((b) => b.bid === 'B041')!
    const info041 = describeBuildingInfo(b041)
    expect(info041.photoMode).toBe('local_image')
    expect(info041.photoUrl).toBe(sfcPhotoAssetUrl('mu-media-center.webp'))
    expect(info041.photoGallery).toHaveLength(1)
    expect(info041.photoGallery[0]).toMatchObject({
      url: sfcPhotoAssetUrl('mu-media-center.webp'),
      title: 'Μ館（メディアセンター）外観',
      attribution: 'Jeremy Hall (wallslide) / Flickr / CC BY 2.0',
      license: 'CC BY 2.0',
      sourceUrl: 'https://www.flickr.com/photos/wallslide/2873358129/',
    })
    expect(info041.officialPhotoPageUrl).toContain('lib.keio.ac.jp')
    expect(info041.photoStatus).toBe('写真あり（オープンライセンス採用）')
    expect(info041.fields.every((f) => !('linkUrl' in f) && !('confidence' in f))).toBe(true)
    expect(info041.fields.find((f) => f.label === '用途')!.value).toBe(
      'メディアセンター（図書館・情報センター）',
    )
    expect(info041.fields.some((f) => f.label === '階数')).toBe(false)
    expect(info041.lines.join('\n')).not.toContain('階数:')
    expect(info041.fields.some((f) => f.label === '公式施設ページ')).toBe(false)
    expect(info041.officialPhotoLinks).toHaveLength(13)
    expect(info041.officialPhotoLinks[0].pageUrl).toContain('lib.keio.ac.jp')

    const b047 = data.buildings.find((b) => b.bid === 'B047')!
    const info047 = describeBuildingInfo(b047)
    // 2026-12-25: Ηヴィレッジ施設群写真をローカル採用
    expect(info047.photoMode).toBe('group_local_image')
    expect(info047.photoUrl).toBe(sfcPhotoAssetUrl('official-h-village-group.webp'))
    expect(info047.photoGallery).toHaveLength(1)
    expect(info047.photoGallery[0]).toMatchObject({
      url: sfcPhotoAssetUrl('official-h-village-group.webp'),
      category: 'facility_group_photo',
      license: '権利者許可済み（ユーザー申告・2026-12-25）',
    })
    expect(Object.prototype.hasOwnProperty.call(info047, LEGACY_FIELD)).toBe(false)
    expect(info047.photoStatus).toBe('施設群写真あり（権利者許可採用・個別建物写真なし）')
    expect(info047.photoStatus).not.toContain('写真なし（公開資料を調査済み）')
    expect(info047.fields.some((f) => f.label === '写真の出典・著作者・ライセンス')).toBe(false)
    expect(info047.fields.every((f) => !('linkUrl' in f) && !('confidence' in f))).toBe(true)
    expect(info047.fields.some((f) => f.label === '階数')).toBe(false)
    expect(info047.lines.join('\n')).not.toContain('階数:')
    expect(info047.fields.find((f) => f.label === '設備')!.value).toContain('個室')
    expect(info047.officialPhotoLinks).toHaveLength(2)
    expect(info047.officialPhotoLinks[0]).toMatchObject({
      scope: 'group',
      categoryLabel: '施設群写真',
    })

    // 施設群ローカル写真（中等部・高等部）は個別写真として扱わない
    const b012Group = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B012')!)
    expect(b012Group.photoMode).toBe('group_local_image')
    expect(b012Group.photoUrl).toBe(sfcPhotoAssetUrl('junior-high-entrance.webp'))
    expect(b012Group.photoGallery).toHaveLength(2)
    expect(b012Group.photoGallery.every((p) => p.scope === 'group' && p.categoryLabel === '施設群写真')).toBe(true)
    expect(b012Group.officialPhotoLinks).toHaveLength(0)

    const b046 = data.buildings.find((b) => b.bid === 'B046')!
    const info046 = describeBuildingInfo(b046)
    expect(info046.photoMode).toBe('non_building')
    expect(info046.photoUrl).toBeNull()
    expect(info046.officialPhotoPageUrl).toBeNull()
    expect(info046.photoStatus).toBe('写真対象外（非建物マーカー）')
    expect(info046.entityCategory).toBe('non_building_marker')
    // Phase 14: B042は共有6件をgroupPhotosへ移し個別写真0件、B080は個別3件のみ
    const info042 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B042')!)
    // 2026-12-25: Μ館外観の施設群写真をローカル採用
    expect(info042.photoMode).toBe('group_local_image')
    expect(info042.photoStatus).toBe('施設群写真あり（権利者許可採用・個別建物写真なし）')
    expect(info042.photoStatus).not.toContain('写真なし（公開資料を調査済み）')
    expect(info042.photoUrl).toBe(sfcPhotoAssetUrl('official-mu-media-east.webp'))
    expect(Object.prototype.hasOwnProperty.call(info042, LEGACY_FIELD)).toBe(false)
    expect(info042.photoGallery).toHaveLength(1)
    expect(info042.officialPhotoLinks.length).toBeGreaterThanOrEqual(11)
    expect(info042.officialPhotoLinks.every((l) => l.scope === 'group' || l.pageUrl.includes('lib.keio.ac.jp'))).toBe(true)
    const b042Entry = getBuildingMasterEntry('B042')!
    expect(b042Entry!.individualPhotos).toHaveLength(0)
    expect(b042Entry!.groupPhotos.filter((p) => ['media-exterior-east', 'media-interior-east', 'media-avhall-east', 'media-video-east', 'media-audio-east', 'amenities-studio-east'].includes(p.id)).every((p) => p.category === 'shared_facility_photo' && p.targetConfidence === 'group')).toBe(true)

    const b044Entry = getBuildingMasterEntry('B044')!
    expect(b044Entry.individualPhotos.some((p) => p.id === 'student-lounge-exterior')).toBe(false)
    expect(b044Entry.individualPhotos.some((p) => p.id === 'student-lounge-steps')).toBe(false)
    expect(b044Entry.photo.url).toBe('/images/sfc-buildings/student-lounge-terrace.webp')
    expect(JSON.stringify(b044Entry)).not.toContain('student-lounge-exterior')
    expect(JSON.stringify(b044Entry)).not.toContain('student-lounge-steps')
    expect(JSON.stringify(b044Entry)).not.toContain('2874191668')
    const terrace = b044Entry.individualPhotos.find((p) => p.id === 'student-lounge-terrace')!
    expect(terrace).toMatchObject({
      category: 'individual_exterior',
      url: '/images/sfc-buildings/student-lounge-terrace.webp',
      originalUrl: 'https://live.staticflickr.com/3155/2874189778_76aacfeef8_b.jpg',
      pageUrl: 'https://www.flickr.com/photos/wallslide/2874189778/',
      sourceUrl: 'https://www.flickr.com/photos/wallslide/2874189778/',
      title: '学生ラウンジ 外観（サブウェイ区画・屋上鴨池テラス）',
      author: 'Jeremy Hall',
      license: 'CC BY 2.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
      attribution: 'Jeremy Hall (wallslide) / Flickr / CC BY 2.0',
      checkedAt: '2026-12-23',
      adopted: true,
      rehosted: true,
      linkOnly: false,
      targetBuildingId: 'B044',
      targetConfidence: 'confirmed',
      identificationConfidence: 'high',
    })
    expect(terrace.notes).toContain('サブウェイ')
    expect(terrace.notes).toContain('屋上')
    expect(terrace.notes).toContain('Ω館')
    expect(b044Entry.individualPhotos.map((p) => p.id)).toEqual(['amenities-student-lounge', 'student-lounge-terrace'])
    const info044 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B044')!)
    expect(info044.photoUrl).toBe(sfcPhotoAssetUrl('student-lounge-terrace.webp'))
    expect(info044.photoMode).toBe('local_image')
    expect(info044.photoLicense).toBe('CC BY 2.0')
    expect(info044.photoGallery).toHaveLength(1)
    expect(info044.photoGallery[0].title).toBe('学生ラウンジ 外観（サブウェイ区画・屋上鴨池テラス）')
    expect(info044.photoAlt).toContain('学生ラウンジ')
    expect(info044.photoStatus).toBe('写真あり（オープンライセンス採用）')

    const info057 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B057')!)
    expect(info057.photoMode).toBe('local_image')
    expect(info057.photoUrl).toBe(sfcPhotoAssetUrl('alpha-main-stairs.webp'))
    expect(info057.photoStatus).toBe('写真あり（オープンライセンス採用）')
    expect(info057.photoGallery).toHaveLength(1)
    expect(info057.photoGallery[0]).toMatchObject({
      url: sfcPhotoAssetUrl('alpha-main-stairs.webp'),
      title: 'α館（本館）正面大階段と校舎外観',
      attribution: 'Jeremy Hall (wallslide) / Flickr / CC BY 2.0',
      license: 'CC BY 2.0',
      sourceUrl: 'https://www.flickr.com/photos/wallslide/2873356153/',
    })
    expect(info057.officialPhotoLinks).toHaveLength(4)
    expect(info057.officialPhotoLinks.slice(0, 2).every((l) => l.scope === 'individual' && l.pageUrl.includes('note.com'))).toBe(true)
    const b057Entry = getBuildingMasterEntry('B057')!
    expect(b057Entry.individualPhotos.map((p) => p.id)).toEqual(['alpha-main-stairs', 'P14-B057-01', 'P14-B057-02'])
    expect(b057Entry.individualPhotos[0]).toMatchObject({ adopted: true, rehosted: true, linkOnly: false, author: 'Jeremy Hall', license: 'CC BY 2.0' })
    expect(b057Entry.individualPhotos.slice(1).every((p) => p.linkOnly && !p.adopted && p.category === 'individual_interior')).toBe(true)
    expect(b057Entry.officialPhotoPageUrl).toBe('https://note.com/kaidannoarufukei/n/n1a33f0e6f6c9')

    const info080 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B080')!)
    expect(info080.photoMode).toBe('local_image')
    expect(info080.photoUrl).toBe(sfcPhotoAssetUrl('official-B080-1.webp'))
    expect(info080.photoStatus).toBe('写真あり（権利者許可採用）')
    expect(info080.photoLicense).toBe('権利者許可済み（ユーザー申告・2026-12-23）')
    expect(info080.photoAttribution).toBe('慶應義塾大学公式サイト')
    expect(info080.photoGallery).toHaveLength(2)
    expect(info080.photoGallery.map((p) => p.url)).toEqual([
      sfcPhotoAssetUrl('official-B080-1.webp'),
      sfcPhotoAssetUrl('official-B080-2.webp'),
    ])
    expect(info080.photoGallery.every((p) => p.license === '権利者許可済み（ユーザー申告・2026-12-23）')).toBe(true)
    expect(info080.officialPhotoLinks).toHaveLength(1)
    expect(info080.officialPhotoLinks[0]).toMatchObject({
      scope: 'individual',
      pageUrl: 'https://www.keio.ac.jp/files/2c7b064014aa9d548014136e18378c0419c841cd90172c382370fac84c7e59dd',
      title: expect.stringContaining('看護医療学部（円形写真'),
    })
    expect(getBuildingMasterEntry('B080')!.groupPhotos).toHaveLength(0)
    expect(getBuildingMasterEntry('B080')!.individualPhotos.filter((p) => p.adopted)).toHaveLength(2)
    expect(getBuildingMasterEntry('B080')!.individualPhotos.filter((p) => p.linkOnly)).toHaveLength(1)
  })

  it('Phase 14: hides provisional photo records from panel official links and metadata while keeping them in master', () => {
    const entries = SFC_BUILDING_MASTER.buildings
    const provisionalRecords = entries.flatMap((entry) =>
      [...entry.individualPhotos, ...entry.groupPhotos]
        .filter((p) => p.targetConfidence === 'provisional')
        .map((p) => ({ entry, record: p })),
    )
    expect(provisionalRecords.map(({ entry, record }) => `${entry.buildingId}|${record.id}`)).toEqual([
      'B016|amenities-sfc-cafeteria',
      'B047|p13-B047-grp-03',
      'B049|p13-B049-grp-03',
      'B052|p13-B052-grp-03',
      'B061|p13-B061-grp-03',
      'B063|p13-B063-grp-03',
      'B066|p13-B066-ind-01',
    ])

    for (const building of data.buildings) {
      const entry = getBuildingMasterEntry(building.bid)!
      const info = describeBuildingInfo(building)
      const all = [...entry.individualPhotos, ...entry.groupPhotos]
      const provisional = all.filter((p) => p.targetConfidence === 'provisional')
      expect(info.fields.some((f) => f.label === '写真の出典・著作者・ライセンス')).toBe(false)
      for (const p of provisional) {
        expect(info.officialPhotoLinks.some((l) => l.pageUrl === p.pageUrl && l.title === p.title)).toBe(false)
        const confirmedSameTitleAndPage = all.some(
          (q) => q !== p && q.targetConfidence !== 'provisional' && q.title === p.title && q.pageUrl === p.pageUrl,
        )
        if (!confirmedSameTitleAndPage) {
          expect(info.lines.join('\n')).not.toContain(p.title)
          expect(info.photoGallery.some((g) => g.title === p.title)).toBe(false)
        }
      }
      const provisionalOnlyPageUrls = provisional
        .filter((p) => !all.some((q) => q.targetConfidence !== 'provisional' && q.pageUrl === p.pageUrl))
        .map((p) => p.pageUrl)
      if (info.photoSourceUrl !== null) expect(provisionalOnlyPageUrls).not.toContain(info.photoSourceUrl)

      const hasConfirmedIndividual = entry.individualPhotos.some((p) => p.targetConfidence !== 'provisional')
      const hasConfirmedGroup = entry.groupPhotos.some((p) => p.targetConfidence !== 'provisional')
      if (info.photoMode === 'official_photo_link') expect(hasConfirmedIndividual).toBe(true)
      if (info.photoMode === 'group_photo_link') expect(hasConfirmedGroup).toBe(true)
      if (
        info.photoMode !== 'non_building' &&
        info.photoMode !== 'local_image' &&
        info.photoMode !== 'group_local_image' &&
        !hasConfirmedIndividual &&
        !hasConfirmedGroup
      ) {
        expect(info.photoMode).toBe('no_photo')
        expect(info.photoUrl).toBeNull()
        expect(info.photoGallery).toHaveLength(0)
        expect(info.fields.some((f) => f.label === '写真の出典・著作者・ライセンス')).toBe(false)
        expect(info.lines.join('\n')).not.toContain('写真の出典')
        expect(info.officialPhotoLinks).toHaveLength(0)
        expect(info.officialPhotoPageUrl).toBeNull()
      }
    }

    const info016 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B016')!)
    expect(info016.photoMode).toBe('local_image')
    expect(info016.photoUrl).toBe(sfcPhotoAssetUrl('official-B016-1.webp'))
    expect(info016.photoStatus).toBe('写真あり（権利者許可採用）')
    expect(info016.photoLicense).toBe('権利者許可済み（ユーザー申告・2026-12-23）')
    expect(info016.photoAttribution).toBe('慶應義塾大学公式サイト')
    expect(info016.photoSourceUrl).toBe('https://www.keio.ac.jp/ja/sfc/amenities/')
    expect(info016.photoGallery).toHaveLength(1)
    expect(info016.photoGallery[0]).toMatchObject({
      url: sfcPhotoAssetUrl('official-B016-1.webp'),
      title: '鴨池ラウンジ（Σ館地下1階）',
      license: '権利者許可済み（ユーザー申告・2026-12-23）',
      attribution: '慶應義塾大学公式サイト',
      sourceUrl: 'https://www.keio.ac.jp/ja/sfc/amenities/',
      category: 'individual_interior',
      categoryLabel: '内装',
    })
    expect(info016.officialPhotoLinks).toHaveLength(2)
    expect(info016.officialPhotoLinks.every((l) => l.scope === 'group')).toBe(true)
    expect(info016.officialPhotoLinks.some((l) => l.title.includes('鴨池ラウンジ'))).toBe(false)
    expect(info016.officialPhotoLinks.some((l) => l.title.includes('学生食堂'))).toBe(false)
    expect(info016.photoGallery.some((g) => g.title.includes('学生食堂'))).toBe(false)
    expect(info016.fields.some((f) => f.label === '写真の出典・著作者・ライセンス')).toBe(false)
    expect(info016.lines.join('\n')).not.toContain('学生食堂（Σ館・施設設備ページ）')
    expect(info016.lines.join('\n')).not.toContain('写真の出典')
    const overview016 = info016.fields.find((f) => f.label === '概要')!.value
    expect(overview016.length).toBeGreaterThan(72)
    expect(overview016).toBe(expectedOverview(getBuildingMasterEntry('B016')!))
    expect(overview016).not.toBe('厚生棟。…')
    expect(overview016).toContain('学生食堂「生協食堂」')
    expect(overview016.endsWith('。')).toBe(true)
    expect(overview016.endsWith('…')).toBe(false)

    const info066 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B066')!)
    expect(info066.photoMode).toBe('local_image')
    expect(info066.photoUrl).toBe(sfcPhotoAssetUrl('official-B066-1.webp'))
    expect(info066.photoStatus).toBe('写真あり（権利者許可採用）')
    expect(info066.officialPhotoPageUrl).toBe('https://www.sakakura.co.jp/works/office/4124/')
    expect(info066.photoSourceUrl).toBe('https://www.sakakura.co.jp/works/office/4124/')
    expect(info066.photoLicense).toBe('権利者許可済み（ユーザー申告・2026-12-23）')
    expect(info066.photoLicense).not.toContain('All rights reserved')
    expect(info066.photoAttribution).toContain('坂倉建築研究所')
    expect(info066.photoAttribution).not.toContain('リンクのみ')
    expect(info066.photoGallery).toHaveLength(2)
    expect(info066.photoGallery.map((p) => p.url)).toEqual([
      sfcPhotoAssetUrl('official-B066-1.webp'),
      sfcPhotoAssetUrl('official-B066-2.webp'),
    ])
    expect(info066.officialPhotoLinks).toHaveLength(1)
    expect(info066.officialPhotoLinks[0]).toMatchObject({ scope: 'group' })
    expect(info066.officialPhotoLinks.some((l) => l.scope === 'individual')).toBe(false)
    expect(info066.officialPhotoLinks.some((l) => l.pageUrl.includes('fabcampus') || l.title.includes('DFF-M'))).toBe(false)
    expect(info066.photoGallery.some((g) => g.title.includes('DFF-M'))).toBe(false)
    expect(info066.fields.some((f) => f.label === '写真の出典・著作者・ライセンス')).toBe(false)
    expect(info066.lines.join('\n')).not.toContain('DFF-M')
    expect(info066.lines.join('\n')).not.toContain('写真の出典')

    for (const bid of ['B047', 'B049', 'B052', 'B061', 'B063']) {
      const info = describeBuildingInfo(data.buildings.find((b) => b.bid === bid)!)
      expect(info.officialPhotoLinks.some((l) => l.pageUrl === 'https://h-village.sfc.keio.ac.jp/')).toBe(false)
      expect(info.photoSourceUrl).not.toBe('https://h-village.sfc.keio.ac.jp/')
    }
  })

  it('describes provisional positional labels and unconfirmed non-building markers without fabrication', () => {
    // provisional: B012 渡り廊下（共用棟・本館間）
    const b012 = data.buildings.find((b) => b.bid === 'B012')!
    const b012Entry = getBuildingMasterEntry('B012')!
    expect(b012Entry.confirmationStatus).toBe('provisional')
    expect(b012Entry.officialName).toBeNull()
    expect(b012Entry.displayName).toBe('渡り廊下（共用棟・本館間）')
    const info012 = describeBuildingInfo(b012)
    expect(info012.kind).toBe('provisional')
    expect(info012.statusLabel).toBe('未確定（位置・候補）')
    expect(info012.title).toBe('渡り廊下（共用棟・本館間）')
    expect(info012.entityCategory).toBe('corridor')
    expect(info012.facilityId).toBeNull()
    expect(info012.photoUrl).toBe(sfcPhotoAssetUrl('junior-high-entrance.webp'))
    expect(info012.photoMode).toBe('group_local_image')
    expect(info012.photoGallery).toHaveLength(2)
    expect(info012.photoGallery.every((p) => p.scope === 'group')).toBe(true)
    expect(info012.photoAlt).toContain('施設群写真')
    expect(info012.photoStatus).toBe('施設群写真あり（オープンライセンス採用・個別建物写真なし）')
    expect(info012.photoStatus).toContain('施設群写真あり')
    expect(Object.prototype.hasOwnProperty.call(info012, LEGACY_FIELD)).toBe(false)
    expect(info012.fields.map((f) => f.label)).toEqual([
      '概要', '名称候補', '用途', '所属', '設備',
    ])
    expect(info012.fields.find((f) => f.label === '名称候補')!.value).toBe('Σ館 / 中等部・高等部')
    expect(info012.fields.find((f) => f.label === '名称候補')!.value).not.toContain('有力順ではありません')
    expect(info012.fields.find((f) => f.label === '概要')!.value).toContain('渡り廊下')
    expect(info012.fields.find((f) => f.label === '概要')!.value).toBe(expectedOverview(getBuildingMasterEntry('B012')!))
    expect(info012.fields.find((f) => f.label === '概要')!.value.endsWith('…')).toBe(false)
    expect(info012.fields.find((f) => f.label === '用途')!.value).toBe('渡り廊下')
    expect(info012.fields.some((f) => f.label === '階数')).toBe(false)
    expect(info012.lines.join('\n')).not.toContain('階数:')
    expect(info012.fields.find((f) => f.label === '所属')!.value).toBe('中等部・高等部')
    expect(info012.fields.find((f) => f.label === '設備')!.value).toBe('渡り廊下')
    for (const banned of ['正式名称', 'エンティティ種別', '名称確認状態', '施設群の概要', '写真の出典・著作者・ライセンス']) {
      expect(info012.fields.some((f) => f.label === banned)).toBe(false)
    }
    expect(info012.lines.join('\n')).not.toContain('名称確認中')
    expect(info012.lines.join('\n')).not.toContain('有力順ではありません')

    // unconfirmed: B046 α館西側 点状マーカー1（独立建物ではない）
    const b046 = data.buildings.find((b) => b.bid === 'B046')!
    const b046Entry = getBuildingMasterEntry('B046')!
    expect(b046Entry.confirmationStatus).toBe('unconfirmed')
    const u = describeBuildingInfo(b046)
    expect(u.kind).toBe('unconfirmed')
    expect(u.statusLabel).toBe('未確認（非建物）')
    expect(u.title).toBe('α館西側 点状マーカー1')
    expect(u.entityCategory).toBe('non_building_marker')
    expect(u.facilityId).toBeNull()
    expect(u.hasInformationPanel).toBe(true)
    expect(u.photoUrl).toBeNull()
    expect(u.officialPhotoPageUrl).toBeNull()
    expect(u.photoMode).toBe('non_building')
    expect(u.fields.some((f) => f.label === '名称候補')).toBe(false)
    expect(u.fields.some((f) => f.label === '施設群の概要')).toBe(false)
    expect(u.fields.map((f) => f.label)).toEqual(['概要', '種別'])
    expect(u.fields.find((f) => f.label === '概要')!.value).toContain('点状マーカー')
    expect(u.fields.find((f) => f.label === '概要')!.value).toBe(expectedOverview(getBuildingMasterEntry('B046')!))
    expect(u.fields.find((f) => f.label === '概要')!.value.endsWith('…')).toBe(false)
    expect(u.fields.find((f) => f.label === '概要')!.value.startsWith('公式キャンパスマップNo.')).toBe(false)
    expect(u.fields.find((f) => f.label === '種別')!.value).toBe('非建物マーカー（写真対象外）')
    for (const banned of [
      '名称確認状態', 'エンティティ種別', '確認状態', '階数', '設備', '建物写真',
      '公式施設ページ', '写真の出典・著作者・ライセンス', '出典情報', '名称', '用途', '所属',
    ]) {
      expect(u.fields.some((f) => f.label === banned)).toBe(false)
    }
    expect(u.lines.join('\n')).not.toMatch(/B\d{3}/)
    expect(u.lines.join('\n')).not.toContain('出典')
  })

  it('uses representative individual/group overviews and equipment correctly', () => {
    const b071 = data.buildings.find((b) => b.bid === 'B071')!
    const info071 = describeBuildingInfo(b071)
    expect(info071.title).toBe('β1滞在棟1・DFF-W')
    expect(info071.fields.find((f) => f.label === '概要')!.value).toContain('βヴィレッジ')
    expect(info071.fields.find((f) => f.label === '概要')!.value).toContain('DFF-W')
    expect(info071.fields.find((f) => f.label === '概要')!.value).toBe(expectedOverview(getBuildingMasterEntry('B071')!))
    expect(info071.fields.find((f) => f.label === '概要')!.value.length).toBeGreaterThan(72)
    expect(info071.fields.find((f) => f.label === '概要')!.value.endsWith('…')).toBe(false)
    expect(info071.fields.find((f) => f.label === '設備')!.value).toContain('宿泊室8室')
    expect(info071.fields.find((f) => f.label === '設備')!.value).toBe(expectedEquipment(getBuildingMasterEntry('B071')!))
    expect(info071.fields.find((f) => f.label === '設備')!.value.length).toBeGreaterThan(48)
    expect(info071.fields.find((f) => f.label === '設備')!.value.endsWith('…')).toBe(false)
    expect(getBuildingMasterEntry('B071')!.individualEquipment.join(' / ')).toContain('CNCミリングマシン')
    expect(info071.fields.find((f) => f.label === '構造')?.value).toBeUndefined()
    expect(info071.fields.some((f) => f.label === '階数')).toBe(false)
    expect(info071.lines.join('\n')).not.toContain('階数:')
    expect(info071.fields.find((f) => f.label === '所属')!.value).toBe('βヴィレッジ')
    for (const oldLabel of ['個別概要', '施設群の概要', '施設群の設備', '分類根拠', '読み方', '別名・旧表記']) {
      expect(info071.fields.some((f) => f.label === oldLabel)).toBe(false)
    }

    const b047 = data.buildings.find((b) => b.bid === 'B047')!
    const info047 = describeBuildingInfo(b047)
    expect(info047.title).toBe('ローズマリー・ハウス')
    expect(info047.fields.find((f) => f.label === '概要')!.value).toContain('男女混住')
    // B047 は個別設備があるため施設群設備（カードキー入退館を含む）は混ぜない（既存選択ルール維持）
    expect(info047.fields.find((f) => f.label === '設備')!.value).toContain('個室')
    expect(info047.fields.find((f) => f.label === '設備')!.value).toContain('ユニット共用部')
    expect(info047.fields.find((f) => f.label === '設備')!.value).toBe(expectedEquipment(getBuildingMasterEntry('B047')!))
    expect(info047.fields.find((f) => f.label === '設備')!.value.length).toBeGreaterThan(48)
    expect(info047.fields.find((f) => f.label === '設備')!.value.endsWith('…')).toBe(false)
    expect(info047.fields.find((f) => f.label === '設備')!.value).not.toContain('カードキー入退館')
    expect(info047.fields.find((f) => f.label === '所属')!.value).toBe('Ηヴィレッジ')
    expect(info047.fields.map((f) => f.label)).toEqual(['概要', '用途', '所属', '設備'])
    expect(info047.fields.some((f) => f.label === '階数')).toBe(false)
    expect(info047.lines.join('\n')).not.toContain('階数:')
    expect(info047.fields.some((f) => f.label === '施設群の設備')).toBe(false)
    expect(info047.fields.some((f) => f.label === '施設群の概要')).toBe(false)
  })

  it('Phase 12: 個別設備と施設群設備を分離し、個別設備があれば施設群設備だけを混ぜず、なければ施設群設備を簡潔に使う', () => {
    // B036 ο館: 個別確認済みの講義室・IoTファブ設備のみ（施設群の研究棟設備は混ぜない）
    const info036 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B036')!)
    const eq036 = info036.fields.find((f) => f.label === '設備')!
    expect(eq036.value).toContain('講義室')
    expect(eq036.value).toContain('IoTデバイス')
    expect(eq036.value).not.toContain('個人研究室')
    expect(eq036.value).toBe(expectedEquipment(getBuildingMasterEntry('B036')!))
    expect(eq036.value.endsWith('…')).toBe(false)
    expect(Object.keys(eq036).sort()).toEqual(['label', 'value'])
    expect(info036.fields.some((f) => f.label === '施設群の設備')).toBe(false)
    expect(getBuildingMasterEntry('B036')!.groupEquipment).toContain('研究室')

    // B042 Μ館東側: 個別設備なし、施設群（Μ館）設備を全文で表示
    const b042 = data.buildings.find((b) => b.bid === 'B042')!
    const info042 = describeBuildingInfo(b042)
    const eq042 = info042.fields.find((f) => f.label === '設備')!
    expect(eq042.value).toBe(expectedEquipment(getBuildingMasterEntry('B042')!))
    expect(eq042.value.length).toBeGreaterThan(48)
    expect(eq042.value.endsWith('…')).toBe(false)
    expect(eq042.value).toContain('湘南藤沢メディアセンター')
    expect(eq042.value).toContain('グループ学習室')
    expect(eq042.value).toContain('B1F AVホール')
    expect(eq042.value).not.toContain('個別設備情報なし')
    expect(Object.keys(eq042).sort()).toEqual(['label', 'value'])
    expect(getBuildingMasterEntry('B042')!.groupEquipment).toContain('B1F AVホール')
    expect(getBuildingMasterEntry('B042')!.individualEquipment).toHaveLength(0)
    expect(info042.fields.map((f) => f.label)).not.toContain('施設群の設備')
    expect(info042.fields.map((f) => f.label)).not.toContain('エンティティ種別')

    // B002 西校舎: 個別設備なし、施設群のみ
    const info002 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B002')!)
    const eq002 = info002.fields.find((f) => f.label === '設備')!
    expect(eq002.value).not.toContain('個別設備情報なし')
    expect(eq002.value).toContain('本館')
    expect(eq002.value).toBe(expectedEquipment(getBuildingMasterEntry('B002')!))
    expect(eq002.value.length).toBeGreaterThan(48)
    expect(eq002.value.endsWith('…')).toBe(false)
    expect(getBuildingMasterEntry('B002')!.groupEquipment).toContain('西校舎')
    expect(info002.fields.some((f) => f.label === '施設群の設備')).toBe(false)

    // provisional個別設備（B022渡り廊下）も簡潔に表示（確度バッジなし）
    const info022 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B022')!)
    const eq022 = info022.fields.find((f) => f.label === '設備')!
    expect(eq022.value).toBe('渡り廊下')
    expect(Object.keys(eq022).sort()).toEqual(['label', 'value'])

    // B079北守衛所: 個別確認済みAED
    const info079 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B079')!)
    const eq079 = info079.fields.find((f) => f.label === '設備')!
    expect(eq079.value).toBe('AED')
    expect(Object.keys(eq079).sort()).toEqual(['label', 'value'])
  })

  it('keeps original confirmed highlights (Ω館・Μ館・Φ棟 etc.) and resolves JSON mismatches via the master', () => {
    const b048 = data.buildings.find((b) => b.bid === 'B048')!
    expect(b048.facilityStatus).toBe('provisional')
    expect(describeBuildingInfo(b048).title).toBe('Ω館')
    expect(describeBuildingInfo(b048).facilityId).toBe('omega')

    const b041 = data.buildings.find((b) => b.bid === 'B041')!
    expect(describeBuildingInfo(b041).title).toBe('Μ館')
    expect(describeBuildingInfo(b041).facilityId).toBe('mu')

    const b017 = data.buildings.find((b) => b.bid === 'B017')!
    expect(b017.facilityId).toBe('psi')
    expect(describeBuildingInfo(b017).title).toBe('Φ棟')
    expect(describeBuildingInfo(b017).facilityId).toBe('phi')

    for (const [bid, title] of [
      ['B030', 'κ館'], ['B033', 'ε館'], ['B034', 'ι館'], ['B036', 'ο館'],
    ] as const) {
      expect(describeBuildingInfo(data.buildings.find((b) => b.bid === bid)!).title).toBe(title)
    }
  })

  it('Phase 16/19: 28棟の個別ローカル実写真・15棟の施設群ローカル写真・リンクのみ・写真なしを正確に扱い、旧AI参照を持たない', () => {
    const authorizedIds = [...new Set(phase19Manifest.photos.map((p) => p.buildingId))].sort()
    expect(authorizedIds).toEqual([
      'B016', 'B030', 'B034', 'B040', 'B043', 'B045', 'B049', 'B059', 'B064', 'B066',
      'B067', 'B068', 'B070', 'B071', 'B072', 'B074', 'B075', 'B076', 'B077', 'B080',
    ])
    const verifiedIds = ['B008', 'B013', 'B033', 'B039', 'B041', 'B044', 'B048', 'B057', ...authorizedIds]
    const nonBuildingIds = ['B046', 'B050', 'B053', 'B055', 'B056', 'B058', 'B060']
    const expectedLocalUrl: Record<string, string> = {
      B008: sfcPhotoAssetUrl('delta-west-steps.webp'),
      B013: sfcPhotoAssetUrl('tau-curved-facade.webp'),
      B033: sfcPhotoAssetUrl('epsilon-entrance.webp'),
      B039: sfcPhotoAssetUrl('gamma-gymnasium-front.webp'),
      B041: sfcPhotoAssetUrl('mu-media-center.webp'),
      B044: sfcPhotoAssetUrl('student-lounge-terrace.webp'),
      B048: sfcPhotoAssetUrl('omega-east.webp'),
      B057: sfcPhotoAssetUrl('alpha-main-stairs.webp'),
    }
    for (const bid of authorizedIds) {
      expectedLocalUrl[bid] = sfcPhotoAssetUrl(`official-${bid}-1.webp`)
    }
    let localCount = 0
    let groupLocalCount = 0
    let officialLinkCount = 0
    let groupLinkCount = 0
    let noPhotoCount = 0
    let nonBuildingCount = 0

    expect(data.buildings).toHaveLength(80)
    for (const building of data.buildings) {
      const entry = getBuildingMasterEntry(building.bid)!
      const info = describeBuildingInfo(building)
      expect(Object.prototype.hasOwnProperty.call(entry, LEGACY_FIELD)).toBe(false)
      expect(Object.prototype.hasOwnProperty.call(info, LEGACY_FIELD)).toBe(false)
      const serialized = JSON.stringify(info)
      for (const token of LEGACY_TOKENS) expect(serialized).not.toContain(token)
      const fieldsText = info.fields.map((f) => `${f.label}: ${f.value}`).join('\n')
      for (const token of LEGACY_TOKENS) expect(fieldsText).not.toContain(token)

      if (nonBuildingIds.includes(building.bid)) {
        nonBuildingCount += 1
        expect(info.photoMode).toBe('non_building')
        expect(info.photoUrl).toBeNull()
        expect(info.photoGallery).toHaveLength(0)
        expect(info.photoStatus).toBe('写真対象外（非建物マーカー）')
        continue
      }

      if (verifiedIds.includes(building.bid)) {
        localCount += 1
        expect(info.photoMode).toBe('local_image')
        expect(info.photoUrl).toBe(expectedLocalUrl[building.bid])
        expect(info.photoUrl).toBe(sfcPhotoAssetUrl(entry.photo.url!))
        expect(info.photoUrl).toContain(sfcPhotoStem(entry.photo.url!))
        expect(info.photoUrl?.startsWith('/images/')).toBe(false)
        expect(info.photoGallery.length).toBeGreaterThan(0)
        expect(info.photoGallery[0].url).toBe(sfcPhotoAssetUrl(entry.photo.url!))
        if (authorizedIds.includes(building.bid)) {
          expect(info.photoStatus).toBe('写真あり（権利者許可採用）')
          expect(info.photoLicense).toBe('権利者許可済み（ユーザー申告・2026-12-23）')
          expect(
            info.photoGallery.every(
              (p) => p.url.includes('official-') && !p.url.startsWith('/images/'),
            ),
          ).toBe(true)
          expect(info.photoGallery.every((p) => p.license === '権利者許可済み（ユーザー申告・2026-12-23）')).toBe(true)
        } else {
          expect(info.photoStatus).toBe('写真あり（オープンライセンス採用）')
        }
        expect(info.photoAlt).toContain(entry.displayName)
        continue
      }

      if (info.photoMode === 'group_local_image') {
        groupLocalCount += 1
        expect(info.photoUrl).toBe(sfcPhotoAssetUrl(entry.photo.url!))
        expect(info.photoUrl).toContain(sfcPhotoStem(entry.photo.url!))
        expect(info.photoUrl?.startsWith('/images/')).toBe(false)
        expect(info.photoGallery.length).toBeGreaterThan(0)
        expect(info.photoGallery.every((p) => p.scope === 'group')).toBe(true)
        expect(info.photoAlt).toContain('施設群写真')
        continue
      }

      if (info.photoMode === 'no_photo') {
        noPhotoCount += 1
        expect(info.photoUrl).toBeNull()
        expect(info.photoGallery).toHaveLength(0)
        expect(info.photoStatus).toBe('写真なし（公開資料を調査済み）')
        expect(info.fields.some((f) => f.label === '写真の出典・著作者・ライセンス')).toBe(false)
        expect(info.lines.join('\n')).not.toContain('写真の出典')
        expect(info.officialPhotoLinks).toHaveLength(0)
        continue
      }

      if (info.photoMode === 'official_photo_link') {
        officialLinkCount += 1
        expect(info.photoUrl).toBeNull()
        expect(info.photoGallery).toHaveLength(0)
        expect(info.officialPhotoLinks.length).toBeGreaterThan(0)
        continue
      }

      if (info.photoMode === 'group_photo_link') {
        groupLinkCount += 1
        expect(info.photoUrl).toBeNull()
        expect(info.photoGallery).toHaveLength(0)
        expect(info.officialPhotoLinks.length).toBeGreaterThan(0)
        continue
      }

      throw new Error(`unexpected photo mode ${info.photoMode} for ${building.bid}`)
    }

    expect(localCount).toBe(8 + authorizedIds.length)
    expect(groupLocalCount).toBe(25)
    expect(officialLinkCount).toBe(20 - authorizedIds.length)
    expect(groupLinkCount).toBe(1)
    expect(noPhotoCount).toBe(19)
    expect(nonBuildingCount).toBe(7)

    const info008 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B008')!)
    expect(info008.photoUrl).toBe(sfcPhotoAssetUrl('delta-west-steps.webp'))
    expect(info008.photoGallery[0].title).toBe('Δ館（西棟） 外観（ガラスカーテンウォールと大階段）')
    expect(JSON.stringify(info008)).not.toContain('学生ラウンジ')
    expect(info008.fields.map((f) => f.label)).toEqual(['概要', '用途', '所属', '設備'])
    expect(info008.fields.find((f) => f.label === '概要')!.value).toBe(expectedOverview(getBuildingMasterEntry('B008')!))
    expect(info008.fields.find((f) => f.label === '概要')!.value.length).toBeGreaterThan(72)
    expect(info008.fields.find((f) => f.label === '概要')!.value.endsWith('…')).toBe(false)
    expect(info008.fields.find((f) => f.label === '概要')!.value).not.toContain('公式キャンパスマップNo.')
    expect(info008.fields.find((f) => f.label === '用途')!.value).toBe('研究棟')
    expect(info008.fields.some((f) => f.label === '階数')).toBe(false)
    expect(info008.lines.join('\n')).not.toContain('階数:')
    expect(info008.fields.find((f) => f.label === '所属')!.value).toBe('研究棟 Δ（デルタ）館')
    expect(info008.fields.find((f) => f.label === '設備')!.value).toBe('研究室 / 共同研究室')
    expect(info008.fields.every((f) => Object.keys(f).sort().join(',') === 'label,value')).toBe(true)
    const info041 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B041')!)
    expect(info041.photoUrl).toBe(sfcPhotoAssetUrl('mu-media-center.webp'))
    const info044 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B044')!)
    expect(info044.photoUrl).toBe(sfcPhotoAssetUrl('student-lounge-terrace.webp'))
    expect(info044.photoGallery[0].title).toBe('学生ラウンジ 外観（サブウェイ区画・屋上鴨池テラス）')
    const info057 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B057')!)
    expect(info057.photoUrl).toBe(sfcPhotoAssetUrl('alpha-main-stairs.webp'))
    expect(info057.fields.some((f) => f.label === '階数')).toBe(false)
    expect(info057.lines.join('\n')).not.toContain('階数:')

    // 写真なし19棟の代表例: B004（写真なしのまま）。B073は2026-12-25にν棟施設群写真をローカル採用
    const info004 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B004')!)
    expect(info004.photoMode).toBe('no_photo')
    expect(info004.photoUrl).toBeNull()
    expect(info004.photoStatus).toBe('写真なし（公開資料を調査済み）')
    expect(info004.photoGallery).toHaveLength(0)
    const info073 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B073')!)
    expect(info073.photoMode).toBe('group_local_image')
    expect(info073.photoUrl).toBe(sfcPhotoAssetUrl('official-nu-group.webp'))
    expect(info073.photoStatus).toBe('施設群写真あり（権利者許可採用・個別建物写真なし）')
    expect(info073.photoGallery).toHaveLength(1)
    expect(info073.photoGallery.every((g) => g.scope === 'group')).toBe(true)
    expect(info073.officialPhotoLinks.length).toBeGreaterThan(0)
    expect(info073.officialPhotoLinks.every((l) => l.scope === 'group')).toBe(true)

    // 既存ローカル写真・施設群写真・公式リンクの維持
    const info048 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B048')!)
    expect(info048.photoMode).toBe('local_image')
    expect(info048.photoUrl).toBe(sfcPhotoAssetUrl('omega-east.webp'))
    expect(info048.photoGallery).toHaveLength(5)
    const info012 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B012')!)
    expect(info012.photoMode).toBe('group_local_image')
    expect(info012.photoUrl).toBe(sfcPhotoAssetUrl('junior-high-entrance.webp'))
    expect(info012.photoGallery).toHaveLength(2)
    expect(info012.photoGallery.every((p) => p.scope === 'group')).toBe(true)
    const info042 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B042')!)
    expect(info042.photoMode).toBe('group_local_image')
    expect(info042.photoUrl).toBe(sfcPhotoAssetUrl('official-mu-media-east.webp'))
    expect(info042.photoStatus).toBe('施設群写真あり（権利者許可採用・個別建物写真なし）')
    expect(info042.officialPhotoLinks.length).toBeGreaterThanOrEqual(11)
    expect(info042.officialPhotoLinks.some((l) => l.pageUrl.includes('h-village.sfc.keio.ac.jp'))).toBe(false)
    for (const bid of ['B066', 'B016']) {
      const info = describeBuildingInfo(data.buildings.find((b) => b.bid === bid)!)
      expect(info.photoMode).toBe('local_image')
      expect(info.photoUrl).toBe(sfcPhotoAssetUrl(`official-${bid}-1.webp`))
      expect(info.photoStatus).toBe('写真あり（権利者許可採用）')
      expect(info.officialPhotoLinks.every((l) => l.scope === 'group')).toBe(true)
      expect(info.officialPhotoLinks.some((l) => l.pageUrl.includes('h-village.sfc.keio.ac.jp'))).toBe(false)
    }
    const info046 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B046')!)
    expect(info046.photoMode).toBe('non_building')
    expect(info046.photoUrl).toBeNull()
    expect(info046.photoStatus).toBe('写真対象外（非建物マーカー）')
  })

  it('Phase 19: 権利者許可（ユーザー申告）で20棟がローカル写真・ギャラリー表示になり、リンク非表示・簡潔パネルを維持する', () => {
    const photosByBuilding = new Map<string, Array<(typeof phase19Manifest.photos)[number]>>()
    for (const photo of phase19Manifest.photos) {
      if (!photosByBuilding.has(photo.buildingId)) photosByBuilding.set(photo.buildingId, [])
      photosByBuilding.get(photo.buildingId)!.push(photo)
    }
    expect(phase19Manifest.photos).toHaveLength(31)
    expect([...photosByBuilding.keys()].sort()).toEqual([
      'B016', 'B030', 'B034', 'B040', 'B043', 'B045', 'B049', 'B059', 'B064', 'B066',
      'B067', 'B068', 'B070', 'B071', 'B072', 'B074', 'B075', 'B076', 'B077', 'B080',
    ])

    for (const [bid, photos] of photosByBuilding) {
      const building = data.buildings.find((b) => b.bid === bid)!
      const entry = getBuildingMasterEntry(bid)!
      const info = describeBuildingInfo(building)
      expect(info.photoMode).toBe('local_image')
      expect(info.photoUrl).toBe(sfcPhotoAssetUrl(photos[0].path))
      expect(info.photoUrl).toBe(sfcPhotoAssetUrl(entry.photo.url!))
      expect(info.photoStatus).toBe('写真あり（権利者許可採用）')
      expect(info.photoStatus).not.toContain('公式ページで写真を確認可能')
      expect(info.photoStatus).not.toContain('写真あり（外部）')
      expect(info.photoLicense).toBe('権利者許可済み（ユーザー申告・2026-12-23）')
      expect(info.photoAttribution).toBe(photos[0].attribution)
      expect(info.photoCategory).toBe(photos[0].category)
      expect(info.photoSourceUrl).toBe(photos[0].sourceUrl)
      expect(info.photoAlt).toContain(entry.displayName)
      expect(info.photoGallery).toHaveLength(photos.length)
      expect(info.photoGallery.map((p) => p.url)).toEqual(photos.map((p) => sfcPhotoAssetUrl(p.path)))
      expect(info.photoGallery.map((p) => p.title)).toEqual(photos.map((p) => p.title))
      for (const [index, galleryPhoto] of info.photoGallery.entries()) {
        expect(galleryPhoto).toMatchObject({
          url: sfcPhotoAssetUrl(photos[index].path),
          title: photos[index].title,
          attribution: photos[index].attribution,
          license: '権利者許可済み（ユーザー申告・2026-12-23）',
          sourceUrl: photos[index].sourceUrl,
          scope: 'individual',
        })
        expect(galleryPhoto.url).toContain(`official-${bid}-`)
        expect(galleryPhoto.url.startsWith('/images/')).toBe(false)
      }
      // 個別写真はローカル化されたため、公式写真リンクには残らない。
      const remainingIndividualLinks = entry.individualPhotos
        .filter((p) => p.linkOnly && p.targetConfidence !== 'provisional')
        .map((p) => p.title)
      for (const title of photos.map((p) => p.title)) {
        expect(remainingIndividualLinks).not.toContain(title)
        expect(info.officialPhotoLinks.some((l) => l.title === title)).toBe(false)
      }
      // パネルは簡潔フィールドのみ（写真の出典・階数・リンクなし）
      expect(info.fields.every((f) => ALLOWED_CONCISE_LABELS.includes(f.label as (typeof ALLOWED_CONCISE_LABELS)[number]))).toBe(true)
      expect(info.fields.some((f) => f.label === '階数')).toBe(false)
      expect(info.lines.join('\n')).not.toContain('階数:')
      expect(info.fields.some((f) => f.label === '写真の出典・著作者・ライセンス')).toBe(false)
      expect(info.lines.join('\n')).not.toContain('出典')
      expect(info.fields.every((f) => !('linkUrl' in f) && !('confidence' in f))).toBe(true)
      expect(info.fields[0].value).toBe(expectedOverview(entry))
      expect(info.fields[0].value.endsWith('…')).toBe(false)
      expect(ALLOWED_CONCISE_LABELS).toContain(info.fields[0].label)
      for (const token of FORBIDDEN_PANEL_TOKENS) expect(info.lines.join('\n')).not.toContain(token)
    }

    // 代表例: B016 は鴨池ラウンジのみ（暫定の学生食堂はギャラリー・リンクに出さない）
    const info016 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B016')!)
    expect(info016.photoGallery).toHaveLength(1)
    expect(info016.photoGallery[0].title).toBe('鴨池ラウンジ（Σ館地下1階）')
    expect(info016.officialPhotoLinks).toHaveLength(2)
    expect(info016.officialPhotoLinks.every((l) => l.scope === 'group')).toBe(true)
    expect(info016.officialPhotoLinks.some((l) => l.title.includes('学生食堂'))).toBe(false)
    expect(info016.photoGallery.some((p) => p.title.includes('学生食堂'))).toBe(false)
    expect(JSON.stringify(info016.photoGallery)).not.toContain('学生食堂')
    expect(JSON.stringify(info016.officialPhotoLinks)).not.toContain('学生食堂')

    // 代表例: B066 は2枚ギャラリー（暫定DFF-Mは出さない）
    const info066 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B066')!)
    expect(info066.photoGallery).toHaveLength(2)
    expect(info066.photoGallery.map((p) => p.title)).toEqual([
      'Ζ（ゼータ）館（慶應義塾大情報基盤センター）外観 写真1（坂倉建築研究所 作品ページ）',
      'Ζ（ゼータ）館（慶應義塾大情報基盤センター）外観 写真2（坂倉建築研究所 作品ページ）',
    ])
    expect(info066.officialPhotoLinks).toHaveLength(1)
    expect(info066.officialPhotoLinks[0].scope).toBe('group')
    expect(info066.officialPhotoLinks.some((l) => l.title.includes('DFF-M'))).toBe(false)

    // 代表例: B043 は3枚すべてローカル、公式リンクは0件
    const info043 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B043')!)
    expect(info043.photoMode).toBe('local_image')
    expect(info043.photoGallery).toHaveLength(3)
    expect(info043.officialPhotoLinks).toHaveLength(0)

    // 代表例: B076 はPDF抽出の1枚をローカル表示、公式リンクなし
    const info076 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B076')!)
    expect(info076.photoMode).toBe('local_image')
    expect(info076.photoUrl).toBe(sfcPhotoAssetUrl('official-B076-1.webp'))
    expect(info076.photoStatus).toBe('写真あり（権利者許可採用）')
    expect(info076.photoGallery).toHaveLength(1)
    expect(info076.photoGallery[0].title).toContain('セミナーゲストハウス')
    expect(info076.officialPhotoLinks).toHaveLength(0)

    // スキップ2件はリンクのみのまま（B080 は1件のみ公式リンクが残る / B071 は3件の施設群＋1件）
    const info080 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B080')!)
    expect(info080.photoGallery).toHaveLength(2)
    expect(info080.officialPhotoLinks).toHaveLength(1)
    expect(info080.officialPhotoLinks[0].title).toContain('看護医療学部（円形写真')
    const info071 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B071')!)
    expect(info071.photoGallery).toHaveLength(1)
    expect(info071.photoGallery[0].title).toBe('β1滞在棟1・DFF-W 公式ページ掲載写真')
    expect(info071.officialPhotoLinks).toHaveLength(4)
    expect(info071.officialPhotoLinks.some((l) => l.title.startsWith('DFF-W(Digital Fabrication Factory - Wood)'))).toBe(true)
    expect(info071.officialPhotoLinks.filter((l) => l.scope === 'individual')).toHaveLength(1)
    expect(info071.officialPhotoLinks.filter((l) => l.scope === 'group')).toHaveLength(3)

    // B059 は1枚のみ・公式リンク0、B049 は3枚・グループリンク3件（暫定除く）
    const info059 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B059')!)
    expect(info059.photoGallery).toHaveLength(1)
    expect(info059.photoGallery[0].title).toBe('湘誠弓道場 公式施設案内掲載写真')
    expect(info059.officialPhotoLinks).toHaveLength(0)
    const info049 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B049')!)
    expect(info049.photoGallery).toHaveLength(3)
    expect(info049.officialPhotoLinks).toHaveLength(3)
    expect(info049.officialPhotoLinks.every((l) => l.scope === 'group')).toBe(true)
    expect(info049.officialPhotoLinks.some((l) => l.title.includes('h-village'))).toBe(false)

    // 正規化帰属: 元表記「慶應義塾大学ほか出典元」は参考情報として保持し、表示帰属は「慶應義塾大学」。
    for (const bid of ['B030', 'B034', 'B040', 'B045', 'B076']) {
      const info = describeBuildingInfo(data.buildings.find((b) => b.bid === bid)!)
      expect(info.photoAttribution).toBe('慶應義塾大学')
      expect(info.photoGallery.every((p) => p.attribution === '慶應義塾大学')).toBe(true)
      expect(info.photoGallery.every((p) => !String(p.attribution).includes('出典'))).toBe(true)
    }
    const info080Full = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B080')!)
    expect(info080Full.photoAttribution).toBe('慶應義塾大学公式サイト')
    expect(info080Full.photoGallery.map((p) => p.attribution)).toEqual(['慶應義塾大学公式サイト', '慶應義塾大学'])
    expect(info080Full.photoGallery.every((p) => !String(p.attribution).includes('出典'))).toBe(true)

    // 全80棟: describeBuildingInfo の写真帰属・ライセンス・ギャラリー・簡潔フィールドに 出典 を含めない。
    expect(data.buildings).toHaveLength(80)
    for (const building of data.buildings) {
      const info = describeBuildingInfo(building)
      expect(String(info.photoAttribution ?? '')).not.toContain('出典')
      expect(String(info.photoLicense ?? '')).not.toContain('出典')
      expect(info.photoStatus).not.toContain('出典')
      expect(info.photoAlt).not.toContain('出典')
      expect(info.photoUrl === null || !info.photoUrl.includes('出典')).toBe(true)
      for (const galleryPhoto of info.photoGallery) {
        expect(String(galleryPhoto.attribution ?? '')).not.toContain('出典')
        expect(String(galleryPhoto.license ?? '')).not.toContain('出典')
        expect(galleryPhoto.title).not.toContain('出典')
        expect(galleryPhoto.alt).not.toContain('出典')
      }
      for (const field of info.fields) {
        expect(field.label).not.toContain('出典')
        expect(field.value).not.toContain('出典')
      }
      expect(info.lines.join('\n')).not.toContain('出典')
    }
    // リンクのみ・写真なしの建物には旧リンク用帰属・ライセンスを公開しない。
    for (const bid of ['B009', 'B004', 'B046']) {
      const info = describeBuildingInfo(data.buildings.find((b) => b.bid === bid)!)
      expect(info.photoAttribution).toBeNull()
      expect(info.photoLicense).toBeNull()
    }
  })
})

describe('Phase 11 labels（Phase 10視認性ポリシー継承）', () => {
  it('candidate OFF shows only 51 confirmed official labels, no provisional/unconfirmed/area labels', () => {
    const labels = buildPhase10Labels()
    expect(labels.detail).toHaveLength(51)
    // overview（全体表示）は写真あり建物だけ: confirmed のうち photo.url ありは46棟
    const photoConfirmed = PHASE10_POLICY.confirmedBuildingIds.filter(
      (id) => getBuildingMasterEntry(id)!.photo.url,
    )
    expect(photoConfirmed).toHaveLength(46)
    expect(labels.overview).toHaveLength(46)
    expect(labels.overview.map((l) => l.buildingId)).toEqual(photoConfirmed)
    for (const label of labels.overview) {
      expect(getBuildingMasterEntry(label.buildingId!)!.photo.url).toBeTruthy()
    }
    // detail は従来どおり写真なし confirmed も含む（例: B009。出典到達不可で未採用）
    expect(getBuildingMasterEntry('B009')!.photo.url).toBeNull()
    expect(labels.detail.some((l) => l.buildingId === 'B009')).toBe(true)
    expect(labels.overview.some((l) => l.buildingId === 'B009')).toBe(false)
    // B007は2026-12-25に写真を取得したため overview に入る
    expect(getBuildingMasterEntry('B007')!.photo.url).toBeTruthy()
    expect(labels.overview.some((l) => l.buildingId === 'B007')).toBe(true)
    expect(labels.detail.map((l) => l.buildingId)).toEqual(PHASE10_POLICY.confirmedBuildingIds)
    for (const label of labels.detail) {
      const entry = getBuildingMasterEntry(label.buildingId!)!
      expect(entry.confirmationStatus).toBe('confirmed')
      expect(label.labelKind).toBe('official')
      expect(label.text).toBe(entry.labelData.text)
      expect(label.text).not.toContain('名称確認中')
      expect(label.text).not.toMatch(/^B\d{3}$/)
      expect(label.x).toBe(entry.label.x)
      expect(label.y).toBe(entry.label.y)
      expect(label.fill).toBe('#ffffff')
      expect(label.areaId).toBeUndefined()
    }
    expect(labels.detail.some((l) => l.labelKind === 'area')).toBe(false)
    expect(labels.detail.some((l) => PHASE10_POLICY.unconfirmedBuildingIds.includes(l.buildingId!))).toBe(false)
  })

  it('candidate ON shows 75 unique labels (51 official + 22 positional + 2 areas) without duplicates/名称確認中', () => {
    const labels = buildPhase10Labels({ showCandidateLabels: true })
    expect(labels.detail).toHaveLength(75)
    // overview（候補ON）も写真あり建物だけ: confirmed 46 + provisional 7 = 53。
    // エリア見出し（buildingId なし）は overview から外れる。
    expect(labels.overview).toHaveLength(53)
    expect(labels.overview.some((l) => l.labelKind === 'area')).toBe(false)
    expect(labels.overview.some((l) => l.areaId !== undefined)).toBe(false)
    for (const label of labels.overview) {
      expect(label.buildingId).toBeDefined()
      expect(getBuildingMasterEntry(label.buildingId!)!.photo.url).toBeTruthy()
    }
    expect(labels.overview).toEqual(
      labels.detail.filter(
        (l) => l.buildingId !== undefined && getBuildingMasterEntry(l.buildingId)!.photo.url,
      ),
    )
    const texts = labels.detail.map((l) => l.text)
    expect(new Set(texts).size).toBe(75)
    expect(texts.some((t) => t.includes('名称確認中'))).toBe(false)
    expect(texts.some((t) => /^B\d{3}$/.test(t))).toBe(false)
    expect(texts).toContain('βヴィレッジ')
    expect(texts).toContain('中等部・高等部')
    expect(texts.filter((t) => t === 'βヴィレッジ')).toHaveLength(1)
    expect(texts.filter((t) => t === '中等部・高等部')).toHaveLength(1)

    const candidateLabels = labels.detail.filter((l) => l.labelKind === 'candidate')
    expect(candidateLabels).toHaveLength(22)
    for (const label of candidateLabels) {
      const entry = getBuildingMasterEntry(label.buildingId!)!
      expect(entry.confirmationStatus).toBe('provisional')
      expect(label.text).toBe(entry.labelData.text)
      expect(label.fill).toBe('#fde68a')
      expect(label.halo).toBe('#000000')
    }
    const areaLabels = labels.detail.filter((l) => l.labelKind === 'area')
    expect(areaLabels.map((l) => [l.areaId, l.text])).toEqual([
      ['beta-area-village', 'βヴィレッジ'],
      ['junior-high-school', '中等部・高等部'],
    ])
    for (const label of areaLabels) {
      expect(label.buildingId).toBeUndefined()
      expect(label.fill).toBe('#bae6fd')
      const definition = PHASE10_AREA_LABELS.find((d) => d.areaId === label.areaId)!
      expect(label.x).toBe(definition.anchor.x)
      expect(label.y).toBe(definition.anchor.y)
    }
    for (const buildingId of PHASE10_POLICY.unconfirmedBuildingIds) {
      expect(labels.detail.some((l) => l.buildingId === buildingId)).toBe(false)
    }
    // 順序: official → candidate → area（各群内は buildingId/areaId 安定順）
    expect(labels.detail.slice(0, 51).every((l) => l.labelKind === 'official')).toBe(true)
    expect(labels.detail.slice(51, 73).every((l) => l.labelKind === 'candidate')).toBe(true)
    expect(labels.detail.slice(73).map((l) => l.areaId)).toEqual([
      'beta-area-village',
      'junior-high-school',
    ])
  })

  it('selection keeps the selected building label first and uses 選択中 only when no general label exists', () => {
    const confirmedSelected = buildPhase10Labels({ showCandidateLabels: false, selectedBuildingId: 'B048' })
    expect(confirmedSelected.detail).toHaveLength(51)
    expect(confirmedSelected.detail[0].buildingId).toBe('B048')
    expect(confirmedSelected.detail[0].labelKind).toBe('official')
    expect(confirmedSelected.detail[0].text).toBe('Ω館')
    expect(confirmedSelected.detail.some((l) => l.text === '選択中')).toBe(false)

    const off = buildPhase10Labels({ showCandidateLabels: false, selectedBuildingId: 'B012' })
    expect(off.detail).toHaveLength(52)
    expect(off.detail[0]).toMatchObject({
      buildingId: 'B012',
      labelKind: 'selected',
      text: '選択中',
      fill: '#fef08a',
    })
    expect(off.detail.some((l) => l.text.includes('名称確認中'))).toBe(false)
    // overview でも選択中ラベルは先頭に残り、他は写真あり confirmed のみ（46+1=47）
    expect(off.overview).toHaveLength(47)
    expect(off.overview[0]).toMatchObject({
      buildingId: 'B012',
      labelKind: 'selected',
      text: '選択中',
    })
    expect(off.overview.slice(1)).toEqual(
      off.detail.filter(
        (l) => l.labelKind === 'official' && getBuildingMasterEntry(l.buildingId!)!.photo.url,
      ),
    )

    const on = buildPhase10Labels({ showCandidateLabels: true, selectedBuildingId: 'B012' })
    expect(on.detail).toHaveLength(75)
    expect(on.detail[0]).toMatchObject({
      buildingId: 'B012',
      labelKind: 'candidate',
      text: '渡り廊下（共用棟・本館間）',
      fill: '#fde68a',
    })
    expect(on.detail.some((l) => l.text === '選択中')).toBe(false)

    for (const selectedBuildingId of ['B046', 'B060']) {
      for (const showCandidateLabels of [false, true]) {
        const labels = buildPhase10Labels({ showCandidateLabels, selectedBuildingId })
        const forBuilding = labels.detail.filter((l) => l.buildingId === selectedBuildingId)
        expect(forBuilding).toHaveLength(1)
        expect(forBuilding[0].labelKind).toBe('selected')
        expect(forBuilding[0].text).toBe('選択中')
        expect(labels.detail[0].buildingId).toBe(selectedBuildingId)
        expect(labels.detail.some((l) => l.text.includes('名称確認中'))).toBe(false)
      }
    }

    const unknown = buildPhase10Labels({ selectedBuildingId: 'B999' })
    expect(unknown.detail).toHaveLength(51)
    expect(unknown.detail.some((l) => l.labelKind === 'selected')).toBe(false)
  })

  it('overview は写真なし選択建物の「選択中」だけを例外に残し、候補ONでも写真ありだけに絞る', () => {
    // B004: provisional・写真なし・候補OFFでは一般ラベルを持たないため「選択中」が生成される
    expect(getBuildingMasterEntry('B004')!.confirmationStatus).toBe('provisional')
    expect(getBuildingMasterEntry('B004')!.photo.url).toBeNull()
    const offSelected = buildPhase10Labels({ showCandidateLabels: false, selectedBuildingId: 'B004' })
    expect(offSelected.detail).toHaveLength(52)
    expect(offSelected.overview).toHaveLength(47)
    expect(offSelected.overview[0]).toMatchObject({
      buildingId: 'B004',
      labelKind: 'selected',
      text: '選択中',
    })
    for (const label of offSelected.overview.slice(1)) {
      expect(getBuildingMasterEntry(label.buildingId!)!.photo.url).toBeTruthy()
    }

    // 候補ONでも overview は写真あり建物だけ（confirmed 46 + provisional 7）、エリア見出しなし
    const on = buildPhase10Labels({ showCandidateLabels: true })
    expect(on.detail).toHaveLength(75)
    expect(on.overview).toHaveLength(53)
    expect(on.overview.some((l) => l.buildingId === 'B004')).toBe(false)
    expect(on.detail.some((l) => l.buildingId === 'B004')).toBe(true)
    expect(on.overview.some((l) => l.labelKind === 'area')).toBe(false)
    for (const label of on.overview) {
      expect(getBuildingMasterEntry(label.buildingId!)!.photo.url).toBeTruthy()
    }

    // unconfirmed・写真なしの選択建物も overview に「選択中」が残る
    for (const showCandidateLabels of [false, true]) {
      const labels = buildPhase10Labels({ showCandidateLabels, selectedBuildingId: 'B046' })
      expect(
        labels.overview.some(
          (l) => l.buildingId === 'B046' && l.labelKind === 'selected' && l.text === '選択中',
        ),
      ).toBe(true)
    }
  })

  it('labels are deterministic and candidate array order does not affect anything', () => {
    const before = JSON.stringify(SFC_BUILDING_MASTER.buildings.map((b) => b.candidateNames))
    const clone = JSON.parse(JSON.stringify(SFC_BUILDING_MASTER.buildings)) as typeof SFC_BUILDING_MASTER.buildings
    const mutated = [...clone].reverse().map((entry) => ({
      ...entry,
      candidateNames: [...entry.candidateNames].reverse(),
    }))
    expect(mutated).toHaveLength(80)
    const first = buildPhase10Labels({ showCandidateLabels: true })
    const second = buildPhase10Labels({ showCandidateLabels: true })
    expect(second).toEqual(first)
    expect(JSON.stringify(SFC_BUILDING_MASTER.buildings.map((b) => b.candidateNames))).toBe(before)
  })

  it('loadFinal25DMapData fetches and validates the map JSON (and throws on invalid shape)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => raw }) as Response),
    )
    const loaded = await loadFinal25DMapData()
    expect(loaded.buildings).toHaveLength(80)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, json: async () => ({ invalid: true }) }) as Response),
    )
    await expect(loadFinal25DMapData()).rejects.toThrow()
  })
  it('2026-12-25: 写真のない10棟が施設群ローカル写真を表示し、B009（出典到達不可）とB004（写真なし）は不変', () => {
    const expected: Record<string, string> = {
      B007: 'official-clubhouse-group.webp',
      B017: 'official-clubhouse-group.webp',
      B042: 'official-mu-media-east.webp',
      B047: 'official-h-village-group.webp',
      B052: 'official-h-village-group.webp',
      B061: 'official-h-village-group.webp',
      B063: 'official-h-village-group.webp',
      B065: 'official-nu-group.webp',
      B069: 'official-nu-group.webp',
      B073: 'official-nu-group.webp',
    }
    for (const [bid, file] of Object.entries(expected)) {
      const info = describeBuildingInfo(data.buildings.find((b) => b.bid === bid)!)
      const entry = getBuildingMasterEntry(bid)!
      expect(info.photoMode).toBe('group_local_image')
      expect(info.photoUrl).toBe(sfcPhotoAssetUrl(file))
      expect(info.photoUrl).toBe(sfcPhotoAssetUrl(entry.photo.url!))
      expect(info.photoGallery).toHaveLength(1)
      expect(info.photoGallery.every((g) => g.scope === 'group')).toBe(true)
      expect(info.photoLicense).toBe('権利者許可済み（ユーザー申告・2026-12-25）')
      expect(info.photoAlt).toContain('施設群写真')
    }
    // B009: 出典ホスト到達不可・アーカイブ画像なしのため施設群リンクのみを維持
    const info009 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B009')!)
    expect(info009.photoMode).toBe('group_photo_link')
    expect(info009.photoUrl).toBeNull()
    expect(info009.photoGallery).toHaveLength(0)
    // 対照: B004は写真なしのまま
    const info004 = describeBuildingInfo(data.buildings.find((b) => b.bid === 'B004')!)
    expect(info004.photoMode).toBe('no_photo')
    expect(info004.photoUrl).toBeNull()
  })

})

describe('Task 3 shuttle bus info (describeShuttleBusInfo)', () => {
  it('returns the confirmed shuttle bus info with real photo metadata, spec fields, and lines matching fields', () => {
    const info = describeShuttleBusInfo()
    const sourceUrl = 'https://www.k2.keio.ac.jp/interview/05_omae/index.html'
    expect(info.kind).toBe('confirmed')
    expect(info.title).toBe('鴨池急行 SoKanKan')
    expect(info.statusLabel).toBe('構内シャトルバス')
    expect(info.hasInformationPanel).toBe(true)
    expect(info.photoMode).toBe('local_image')
    expect(info.photoUrl).toBe(sfcPhotoAssetUrl('shuttle-bus-sokankan.webp'))
    expect(info.photoUrl).toContain('shuttle-bus-sokankan.webp')
    expect(info.photoAlt).toBe(
      '慶應義塾大学SFCの構内道路を走行する鴨池急行SoKanKan（自動運転バス）の実写真',
    )
    expect(info.photoStatus).toBe('写真あり（実写真）')
    expect(info.photoCategory).toBeNull()
    expect(info.photoAttribution).toBe(
      '慶應義塾大学 新川崎タウンキャンパス「スマートモビリティプロジェクト」インタビュー掲載写真',
    )
    expect(info.photoLicense).toBe('公式サイト掲載（権利留保・出典表示）')
    expect(info.photoSourceUrl).toBe(sourceUrl)
    expect(info.officialPhotoPageUrl).toBe(sourceUrl)
    expect(info.photoGallery).toEqual([])
    expect(info.officialPhotoLinks).toEqual([])
    expect(info.sourceLinks).toEqual([
      {
        name: '慶應義塾大学 新川崎タウンキャンパス スマートモビリティプロジェクト',
        url: sourceUrl,
      },
    ])
    expect(info.facilityId).toBeNull()
    expect(info.entityCategory).toBe('unknown')
    expect(info.entityCategoryLabel).toBe('分類未確定')

    const labels = SHUTTLE_STOPS.map((stop) => stop.label)
    expect(labels).toEqual(['看護医療学部', 'SFC-IV', '本館', 'デルタ館'])
    expect(info.fields.map((f) => f.label)).toEqual(['概要', '運行経路', '停留所'])
    expect(info.fields.map((f) => f.value)).toEqual([
      'キャンパス内の外周を循環する公式シャトルバスです。',
      '看護医療学部 → SFC-IV → 本館 → デルタ館 → 看護医療学部',
      '看護医療学部 / SFC-IV / 本館 / デルタ館',
    ])
    expect(info.fields[1].value).toBe(`${labels.join(' → ')} → ${labels[0]}`)
    expect(info.fields[2].value).toBe(labels.join(' / '))
    expect(info.lines).toEqual(info.fields.map((f) => `${f.label}: ${f.value}`))
  })
})
