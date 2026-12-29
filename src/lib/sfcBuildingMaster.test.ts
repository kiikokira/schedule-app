/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import rawMaster from './sfcBuildingMaster.json'
import attributionRaw from '../../public/images/sfc-buildings/ATTRIBUTION.md?raw'
import phase19Manifest from '../../scripts/phase19/phase19-official-photo-sources.json'
import {
  BUILDING_ENTITY_CATEGORY_LABELS,
  CONFIRMED_BUILDING_FACILITIES,
  CONFIRMED_FACILITY_ENTRIES,
  CONFIRMED_FACILITY_NAMES,
  SFC_BUILDING_MASTER,
  getAllBuildingLabelEntries,
  getBuildingMasterEntry,
  getBuildingMasterStatus,
  type BuildingEntityCategory,
  type ConfirmationStatus,
} from './sfcBuildingMaster'

const VALID_STATUSES: ConfirmationStatus[] = ['confirmed', 'provisional', 'unconfirmed']
const VALID_CATEGORIES = Object.keys(BUILDING_ENTITY_CATEGORY_LABELS) as BuildingEntityCategory[]
const NON_BUILDING_IDS = ['B046', 'B050', 'B053', 'B055', 'B056', 'B058', 'B060']
const JUNIOR_HIGH_IDS = ['B001', 'B002', 'B003', 'B005', 'B011', 'B012', 'B014', 'B015', 'B018', 'B020', 'B021', 'B022', 'B023', 'B026']
const VERIFIED_LOCAL_IDS = ['B008', 'B013', 'B033', 'B039', 'B041', 'B044', 'B048', 'B057']
const GROUP_LOCAL_IDS = ['B001', 'B002', 'B003', 'B005', 'B007', 'B011', 'B012', 'B014', 'B015', 'B017', 'B018', 'B020', 'B021', 'B022', 'B023', 'B026', 'B036', 'B042', 'B047', 'B052', 'B061', 'B063', 'B065', 'B069', 'B073']
const NO_PHOTO_IDS = ['B004', 'B006', 'B010', 'B019', 'B024', 'B025', 'B027', 'B028', 'B029', 'B031', 'B032', 'B035', 'B037', 'B038', 'B051', 'B054', 'B062', 'B078', 'B079']
const LEGACY_FIELD = ['reference', 'Image'].join('')
const LEGACY_TOKENS = [
  LEGACY_FIELD,
  ['ai_generated', '_reference'].join(''),
  ['AI生成', '参考画像'].join(''),
  ['実写真', 'ではありません'].join(''),
  ['phase15', '/'].join(''),
  ['panel', 'reference-image'].join('-'),
]
const LOCAL_WEBP_GLOB = import.meta.glob('../../public/images/sfc-buildings/*.webp')
const ASSET_RECURSIVE_GLOB = import.meta.glob('../../public/images/sfc-buildings/**/*')
const SCRIPT_GLOB = import.meta.glob('../../scripts/*/*')
const EXPECTED_LOCAL_FILES = [
  'alpha-main-stairs.webp',
  'campus-aerial.webp',
  'campus-panorama.webp',
  'delta-west-steps.webp',
  'epsilon-entrance.webp',
  'gamma-gymnasium-front.webp',
  'gamma-gymnasium-side.webp',
  'junior-high-entrance.webp',
  'junior-high-rainbow.webp',
  'mu-media-center.webp',
  'omega-east.webp',
  'omega-entrance-sign.webp',
  'omega-hall.webp',
  'omega-night.webp',
  'omega-west.webp',
  'omicron.webp',
  'student-lounge-terrace.webp',
  'tau-atrium-lounge.webp',
  'tau-curved-facade.webp',
  'tau-glass-corner.webp',
  'tau-window-room.webp',
]

// Phase 19: ユーザー申告の権利者許可（2026-12-23）で公式・第三者リンク写真をローカルWebP化。
const PHASE19_DATE = '2026-12-23'
const PHASE19_LICENSE = '権利者許可済み（ユーザー申告・2026-12-23）'
const PHASE19_PERMISSION_STATUS = 'permission_granted_user_asserted'
const PHASE19_PERMISSION_VERIFICATION = 'user_asserted_not_independently_verified'
const PHASE19_PERMISSION_DECLARATION = 'ユーザーが2026-12-23に権利者から利用許可を取得したと申告'
const PHASE19_PERMISSION_NOTE =
  '2026-12-23 ユーザーが権利者から利用許可を取得したと申告（権利者許可・ユーザー申告）。ローカルWebP採用。'
// 2026-12-25: 写真のない10棟へ公式写真（施設群写真）を追加。B009は出典ホスト到達不可のため未採用。
const PHASE20_DATE = '2026-12-25'
const PHASE20_LICENSE = '権利者許可済み（ユーザー申告・2026-12-25）'
const PHASE20_PERMISSION_NOTE =
  '2026-12-25 ユーザーが権利者から利用許可を取得したと申告（権利者許可・ユーザー申告）。ローカルWebP採用。'
const PHASE20_GROUP_IDS = ['B007', 'B017', 'B042', 'B047', 'B052', 'B061', 'B063', 'B065', 'B069', 'B073']
const PHASE20_GROUP_FILES = [
  'official-clubhouse-group.webp',
  'official-h-village-group.webp',
  'official-mu-media-east.webp',
  'official-nu-group.webp',
]
const PHASE19_MANIFEST_SHA256 = 'da9519cfc3c678e297166a6d8520bdfe7b78223e1275abd6ec783cc7ce9cd466'
const PHASE19_MANIFEST_PHOTOS = phase19Manifest.photos
const PHASE19_AUTHORIZED_IDS = [...new Set(PHASE19_MANIFEST_PHOTOS.map((p) => p.buildingId))].sort()
const PHASE19_AUTHORIZED_FILES = PHASE19_MANIFEST_PHOTOS.map((p) => p.file).sort()
const PHASE19_ALL_LOCAL_FILES = [...EXPECTED_LOCAL_FILES, ...PHASE19_AUTHORIZED_FILES].sort()
const PHASE20_ALL_LOCAL_FILES = [...PHASE19_ALL_LOCAL_FILES, ...PHASE20_GROUP_FILES].sort()
// 2026-12-28: 建物写真ではないシャトルバス実写真を同じディレクトリへ追加（建物マスターの集計対象外）。
const SHUTTLE_BUS_PHOTO_FILES = ['shuttle-bus-sokankan.webp']
const PHASE20_ALL_LOCAL_FILES_WITH_BUS = [...PHASE20_ALL_LOCAL_FILES, ...SHUTTLE_BUS_PHOTO_FILES].sort()
const PHASE19_SKIPPED_KEYS = phase19Manifest.skipped.map((s) => `${s.buildingId}|${s.recordId}`).sort()
const EXPECTED_AUTHORIZED_IDS = [
  'B016', 'B030', 'B034', 'B040', 'B043', 'B045', 'B049', 'B059', 'B064', 'B066',
  'B067', 'B068', 'B070', 'B071', 'B072', 'B074', 'B075', 'B076', 'B077', 'B080',
]
const VERIFIED_LOCAL_IDS_ALL = [...VERIFIED_LOCAL_IDS, ...PHASE19_AUTHORIZED_IDS].sort()

// Phase 8 で確認済みだった15棟（公式名称・施設ID・ラベル座標をそのまま維持する）。
const PHASE8_CONFIRMED: readonly [string, string, string, number, number][] = [
  ['B007', 'Ψ棟', 'psi', 914.8, 197.5],
  ['B013', 'τ館', 'tau', 785.9, 234],
  ['B017', 'Φ棟', 'phi', 908.7, 290.2],
  ['B030', 'κ館', 'kappa', 579.3, 369.3],
  ['B033', 'ε館', 'epsilon', 633.4, 383.2],
  ['B034', 'ι館', 'iota', 683, 395.7],
  ['B036', 'ο館', 'omicron', 739.6, 410.4],
  ['B039', 'Γ館', 'gamma', 972.3, 456.1],
  ['B040', 'λ館', 'lambda', 786.1, 447.3],
  ['B041', 'Μ館', 'mu', 640, 485.3],
  ['B045', 'Θ館', 'theta', 777.7, 511.5],
  ['B048', 'Ω館', 'omega', 594.1, 576.6],
  ['B057', 'α館（本館）', 'alpha', 699.8, 611.5],
  ['B076', 'セミナーゲストハウス', 'seminar', 595.3, 873.1],
  ['B080', '看護医療学部棟', 'nursing', 1486.4, 1073.6],
]

const NEWLY_CONFIRMED = [
  'B001', 'B002', 'B005', 'B008', 'B009', 'B011', 'B014', 'B015', 'B016', 'B018',
  'B029', 'B038', 'B042', 'B043', 'B044', 'B047', 'B049', 'B052', 'B059', 'B061',
  'B063', 'B064', 'B065', 'B066', 'B067', 'B068', 'B069', 'B070', 'B071', 'B072',
  'B073', 'B074', 'B075', 'B077', 'B078', 'B079',
]

const buildings = SFC_BUILDING_MASTER.buildings

describe('SFC_BUILDING_MASTER Phase 19（全80エンティティ）', () => {
  it('80棟・一意ID・固有表示名・ポリゴン/屋根対応・件数メタを持つ', () => {
    const authorizedCount = PHASE19_AUTHORIZED_IDS.length
    const newPhotoCount = PHASE19_MANIFEST_PHOTOS.length
    expect(PHASE19_AUTHORIZED_IDS).toEqual(EXPECTED_AUTHORIZED_IDS)
    expect(authorizedCount).toBe(20)
    expect(newPhotoCount).toBe(31)
    const expectedModes = {
      local_image: 8 + authorizedCount,
      group_local_image: 15 + PHASE20_GROUP_IDS.length,
      official_photo_link: 20 - authorizedCount,
      group_photo_link: 11 - PHASE20_GROUP_IDS.length,
      no_photo: 19,
      non_building: 7,
    }
    expect(expectedModes).toEqual({
      local_image: 28,
      group_local_image: 25,
      official_photo_link: 0,
      group_photo_link: 1,
      no_photo: 19,
      non_building: 7,
    })
    expect(SFC_BUILDING_MASTER.meta.phase).toBe('Phase 19')
    expect(SFC_BUILDING_MASTER.meta.version).toBe('9.0')
    expect(SFC_BUILDING_MASTER.meta.generatedAt).toBe('2026-12-23')
    expect(SFC_BUILDING_MASTER.meta.auditDate).toBe('2026-12-23')
    expect(SFC_BUILDING_MASTER.meta.productionMapModified).toBe(false)
    expect(SFC_BUILDING_MASTER.meta.counts).toMatchObject({
      buildingsTotal: 80,
      confirmed: 51,
      provisional: 22,
      unconfirmed: 7,
      labelsAssigned: 80,
      panelsEnabled: 80,
      photosAdded: 0,
      licensedPhotosAdopted: 0,
      newAdoptedPhotoRecords: newPhotoCount,
      newOfficialLinkRecords: 0,
      adoptedUniqueImagesTotal: 21 + newPhotoCount + PHASE20_GROUP_FILES.length,
      adoptedPhotoRecords: 47 + newPhotoCount + PHASE20_GROUP_IDS.length,
      localImageFiles: 21 + newPhotoCount + PHASE20_GROUP_FILES.length,
      buildingsWithIndividualLocalPhoto: 8 + authorizedCount,
      buildingsWithGroupLocalPhoto: 15 + PHASE20_GROUP_IDS.length,
      buildingsWithLocalPhoto: 23 + authorizedCount + PHASE20_GROUP_IDS.length,
      buildingsWithOfficialPhotoLink: 43,
      buildingsWithCommonsPhotoPage: 2,
      buildingsWithAnyPhotoPage: 54,
      buildingsWithIndividualPhotoOrLink: 35,
      buildingsWithGroupPhotoOnly: 19,
      buildingsWithoutPhoto: 19,
      buildingsWithoutPhotoIncludingNonBuilding: 26,
      buildingsWithAnyPhotoRecord: 54,
      officialPhotoLinkCount: 177 - newPhotoCount - PHASE20_GROUP_IDS.length,
      officialPhotoRecordCount: 177 - newPhotoCount - PHASE20_GROUP_IDS.length,
      confirmedNewInPhase11: 36,
      uniqueDisplayNames: 80,
      nonBuildingMarkers: 7,
      nonBuildingPhotoExcluded: 7,
      photoModeCounts: expectedModes,
    })
    const staleCountKeys = [
      ['buildingsWithAssigned', 'Image'].join(''),
      ['buildingsWithoutAssigned', 'Image'].join(''),
      'imageAssignmentRate',
      'minimumImageCount',
      'verifiedBuildingPhotoBuildings',
      ['aiReference', 'ImageBuildings'].join(''),
      ['reference', 'Image', 'Files'].join(''),
      'imageAssignmentTotalImages',
    ]
    for (const key of staleCountKeys) {
      expect(Object.prototype.hasOwnProperty.call(SFC_BUILDING_MASTER.meta.counts, key)).toBe(false)
    }
    expect(Object.prototype.hasOwnProperty.call(SFC_BUILDING_MASTER.meta, 'phase15Summary')).toBe(false)
    expect(SFC_BUILDING_MASTER.meta.phase16Summary).toMatchObject({
      auditDate: '2026-12-23',
      sourceMasterPhase15Sha256: '82349833e4231dbf1f6c8a0617b856abe83a40a05faae1c2e3cc00088e3d9594',
      task1SourcesSha256: '9055ada1d5268c352a9e2d3fd55d31b622711e86b172abb4e857e2e3309709d9',
      task1ResearchSha256: '999fd49860e976a881e6145afed01b66070e08d39ac461118ece7d3bab5f374c',
      sourceMapSha256: 'de95903acbe8eadce97765b793f6b0530d2a24765a563ceadad5413b7ce4fb26',
      gsiMapSha256: 'cda8a1c3a44b5f76d0580d89c084b86a7526f30e89a20f8d23224fe9d8a5f2cb',
      productionMapModified: false,
      aiReferenceFilesDeleted: 68,
      aiReferenceScriptsDeleted: 7,
      aiReferenceRecordsRemoved: 68,
      residualAiImageFiles: 0,
      residualAiReferencesInApp: 0,
      studentLoungePhotoMove: {
        fromBuildingId: 'B044',
        toBuildingId: 'B008',
        fromPath: '/images/sfc-buildings/student-lounge-steps.webp',
        toPath: '/images/sfc-buildings/delta-west-steps.webp',
        fileMoved: true,
        duplicated: false,
        licensePreserved: 'CC BY 2.0',
        evidence: expect.any(String),
      },
      newlyAdoptedBuildingIds: ['B041', 'B044', 'B057'],
      verifiedLocalIndividualBuildingIds: ['B008', 'B013', 'B033', 'B039', 'B041', 'B044', 'B048', 'B057'],
      verifiedLocalIndividualImageFiles: 16,
      groupLocalBuildingCount: 15,
      buildingsWithAnyLocalPhoto: 23,
      localImageFilesTotal: 21,
      buildingsWithoutLocalIndividualPhoto: 65,
      linkOnlyOrGroupBuildings: 46,
      noPhotoBuildings: 19,
      nonBuildingMarkers: 7,
      wrongAssignmentsRemaining: 0,
      correctionsApplied: 1,
      policy: expect.stringContaining('AI生成画像・手続き型画像は不使用'),
    })
    expect(SFC_BUILDING_MASTER.meta.phase19Summary).toMatchObject({
      auditDate: '2026-12-23',
      sourceMasterPhase16Sha256: '89ba86a3270ed4efc1db6e888b83ccc9735f5c3d34f98688eddb477a06864c90',
      task1SourcesPath: 'scripts/phase19/phase19-official-photo-sources.json',
      task1SourcesSha256: PHASE19_MANIFEST_SHA256,
      sourceMapSha256: 'de95903acbe8eadce97765b793f6b0530d2a24765a563ceadad5413b7ce4fb26',
      gsiMapSha256: 'cda8a1c3a44b5f76d0580d89c084b86a7526f30e89a20f8d23224fe9d8a5f2cb',
      productionMapModified: false,
      permissionDeclaration: PHASE19_PERMISSION_DECLARATION,
      permissionStatus: PHASE19_PERMISSION_STATUS,
      permissionVerification: PHASE19_PERMISSION_VERIFICATION,
      license: PHASE19_LICENSE,
      policy: expect.stringContaining('ユーザー申告の権利者許可'),
      authorizedBuildingsAdopted: EXPECTED_AUTHORIZED_IDS,
      authorizedImageFiles: PHASE19_MANIFEST_PHOTOS.length,
      authorizedAdoptedEntryRecords: PHASE19_MANIFEST_PHOTOS.length,
      skippedRecords: [
        expect.objectContaining({ buildingId: 'B071', recordId: 'p13-B071-ind-01', reason: 'PDF-only/no direct image URL' }),
        expect.objectContaining({ buildingId: 'B080', recordId: 'p13-B080-ind-02', reason: 'PDF-only/no direct image URL' }),
      ],
      b076Extraction: expect.objectContaining({
        extracted: true,
        sourcePdfSha256: '6385cdeb2efdeee2b90a2c6ae1141bf84f5d867fc5068cd247723e36cea58011',
        embeddedImageSha256: 'a07b914516b88c2ef8fbce9d3ff98c646e5d128b6bd172b7e41ae419a37f45e2',
      }),
      localImageFilesTotal: 21 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_FILES.length,
      localIndividualImageFiles: 16 + PHASE19_MANIFEST_PHOTOS.length,
      buildingsWithLocalIndividualPhoto: 8 + PHASE19_AUTHORIZED_IDS.length,
      buildingsWithGroupLocalPhoto: 15 + PHASE20_GROUP_IDS.length,
      buildingsWithAnyLocalPhoto: 23 + PHASE19_AUTHORIZED_IDS.length + PHASE20_GROUP_IDS.length,
      buildingsWithoutLocalIndividualPhoto: 80 - 7 - 8 - PHASE19_AUTHORIZED_IDS.length,
      nonBuildingMarkers: 7,
      buildingsWithoutPhoto: 19,
      adoptedPhotoRecords: 47 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_IDS.length,
      adoptedUniqueImagesTotal: 21 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_FILES.length,
      officialPhotoLinkCount: 177 - PHASE19_MANIFEST_PHOTOS.length - PHASE20_GROUP_IDS.length,
      existingLocalImagesRetained: 21,
      photoModeCounts: {
        local_image: 8 + PHASE19_AUTHORIZED_IDS.length,
        group_local_image: 15 + PHASE20_GROUP_IDS.length,
        official_photo_link: 20 - PHASE19_AUTHORIZED_IDS.length,
        group_photo_link: 11 - PHASE20_GROUP_IDS.length,
        no_photo: 19,
        non_building: 7,
      },
    })
    expect(SFC_BUILDING_MASTER.meta.photoSummary!.photoModeCounts).toEqual({
      local_image: 8 + PHASE19_AUTHORIZED_IDS.length,
      group_local_image: 15 + PHASE20_GROUP_IDS.length,
      official_photo_link: 20 - PHASE19_AUTHORIZED_IDS.length,
      group_photo_link: 11 - PHASE20_GROUP_IDS.length,
      no_photo: 19,
      non_building: 7,
    })
    expect(SFC_BUILDING_MASTER.meta.photoSummary).toMatchObject({
      photosAdded: 0,
      licensedPhotosAdopted: 0,
      newAdoptedPhotoRecords: PHASE19_MANIFEST_PHOTOS.length,
      newOfficialLinkRecords: 0,
      adoptedUniqueImagesTotal: 21 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_FILES.length,
      adoptedPhotoRecords: 47 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_IDS.length,
      localImageFiles: 21 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_FILES.length,
      buildingsWithIndividualLocalPhoto: 8 + PHASE19_AUTHORIZED_IDS.length,
      buildingsWithGroupLocalPhoto: 15 + PHASE20_GROUP_IDS.length,
      buildingsWithLocalPhoto: 23 + PHASE19_AUTHORIZED_IDS.length + PHASE20_GROUP_IDS.length,
      buildingsWithOfficialPhotoLink: 43,
      buildingsWithCommonsPhotoPage: 2,
      buildingsWithAnyPhotoPage: 54,
      buildingsWithIndividualPhotoOrLink: 35,
      buildingsWithGroupPhotoOnly: 19,
      buildingsWithAnyPhotoRecord: 54,
      buildingsWithoutPhoto: 19,
      nonBuildingPhotoExcluded: 7,
      buildingsWithoutPhotoIncludingNonBuilding: 26,
      officialPhotoLinkCount: 177 - PHASE19_MANIFEST_PHOTOS.length - PHASE20_GROUP_IDS.length,
      officialPhotoRecordCount: 177 - PHASE19_MANIFEST_PHOTOS.length - PHASE20_GROUP_IDS.length,
    })
    expect(SFC_BUILDING_MASTER.meta.phase14Summary).toMatchObject({
      addedRecordCount: 11,
      removedRecordCount: 57,
      reclassifiedRecordCount: 6,
      wrongAssignmentCount: 6,
      unresolvedBuildingCount: 39,
      localImageFilesBefore: 19,
      localImageFilesAfter: 18,
      allActualBuildingsHaveConfirmedIndividualPhoto: false,
    })
    const phase14Summary = SFC_BUILDING_MASTER.meta.phase14Summary as {
      classroomConcentration: { before: { total: number }; after: { total: number } }
    }
    expect(phase14Summary.classroomConcentration.before.total).toBe(70)
    expect(phase14Summary.classroomConcentration.after.total).toBe(15)

    expect(buildings).toHaveLength(80)
    expect(new Set(buildings.map((b) => b.buildingId)).size).toBe(80)
    expect(new Set(buildings.map((b) => b.polygonId)).size).toBe(80)
    expect(new Set(buildings.map((b) => b.displayName)).size).toBe(80)

    for (const entry of buildings) {
      expect(entry.buildingId).toMatch(/^B\d{3}$/)
      expect(entry.polygonId).toBe(entry.buildingId)
      expect(entry.polygonIds).toEqual([entry.polygonId])
      expect(entry.roofContourIds.length).toBeGreaterThanOrEqual(1)
      entry.roofContourIds.forEach((id, index) => {
        expect(id).toBe(`${entry.buildingId}:roof:${index}`)
      })
    }

    const roofContourTotal = buildings.reduce((sum, entry) => sum + entry.roofContourIds.length, 0)
    expect(roofContourTotal).toBe(81)
    const multiRoof = buildings.filter((entry) => entry.roofContourIds.length !== 1)
    expect(multiRoof.map((entry) => entry.buildingId)).toEqual(['B080'])
    expect(multiRoof[0].roofContourIds).toEqual(['B080:roof:0', 'B080:roof:1'])

    const byStatus = (status: ConfirmationStatus) =>
      buildings.filter((entry) => entry.confirmationStatus === status)
    expect(byStatus('confirmed')).toHaveLength(51)
    expect(byStatus('provisional')).toHaveLength(22)
    expect(byStatus('unconfirmed')).toHaveLength(7)
  })

  it('全件に確認状態・固有表示ラベル・情報パネルがあり、B### や反復する名称確認中を表示名にしない', () => {
    for (const entry of buildings) {
      expect(VALID_STATUSES).toContain(entry.confirmationStatus)
      expect(getBuildingMasterStatus(entry.buildingId)).toBe(entry.confirmationStatus)
      expect(Object.prototype.hasOwnProperty.call(entry, 'status')).toBe(false)
      expect(entry.displayName.length).toBeGreaterThan(0)
      expect(entry.displayName).not.toMatch(/^B\d{3}$/)
      expect(entry.displayName).not.toContain('名称確認中')
      expect(entry.label.text).toBe(entry.displayName)
      expect(entry.labelData.text).toBe(entry.displayName)
      expect(entry.labelData.unique).toBe(true)
      expect(Number.isFinite(entry.label.x)).toBe(true)
      expect(Number.isFinite(entry.label.y)).toBe(true)
      expect(entry.panelEnabled).toBe(true)
      expect(entry.panelData.title).toBe(entry.displayName)
      expect(entry.reading.length).toBeGreaterThan(0)
      expect(entry.buildingType.length).toBeGreaterThan(0)
      expect(entry.facilityGroupId.length).toBeGreaterThan(0)
      expect(entry.facilityGroupName.length).toBeGreaterThan(0)
    }
    const raw = rawMaster as unknown as { buildings: Record<string, unknown>[] }
    for (const entry of raw.buildings) {
      expect(Object.prototype.hasOwnProperty.call(entry, 'status')).toBe(false)
      expect(typeof entry.confirmationStatus).toBe('string')
    }
    expect(getBuildingMasterStatus('B999')).toBeNull()
    expect(getBuildingMasterEntry('B999')).toBeNull()
  })

  it('confirmed / provisional / unconfirmed の名称ルールと旧候補保持を全件で満たす', () => {
    for (const entry of buildings) {
      if (entry.confirmationStatus === 'confirmed') {
        expect(entry.officialName).not.toBeNull()
        expect(entry.candidateNames).toEqual([])
        expect(entry.fieldConfidence.name).toBe('confirmed')
      } else {
        expect(entry.officialName).toBeNull()
        expect(entry.fieldConfidence.name).toBe(
          entry.confirmationStatus === 'provisional' ? 'provisional' : 'unavailable',
        )
        if (entry.confirmationStatus === 'provisional') {
          expect(entry.labelData.kind).toBe('positional')
          expect(entry.labelData.isFormalName).toBe(false)
        } else {
          expect(entry.labelData.kind).toBe('non-building')
          expect(entry.surveyStatus).toContain('独立建物ではない')
        }
      }
      for (const candidate of entry.candidateNames) {
        expect(typeof candidate.officialName).toBe('string')
        expect(candidate.officialName.length).toBeGreaterThan(0)
        expect(typeof candidate.stableFacilityId).toBe('string')
      }
      expect(Array.isArray(entry.historicalCandidateNames)).toBe(true)
    }

    expect(getBuildingMasterEntry('B001')!.officialName).toBe('第3体育館')
    expect(getBuildingMasterEntry('B001')!.historicalCandidateNames).toEqual(['Σ館', '中等部・高等部'])
    expect(getBuildingMasterEntry('B016')!.displayName).toBe('Σ館（厚生棟）')
    expect(getBuildingMasterEntry('B043')!.displayName).toBe('グラウンド倉庫')
    expect(getBuildingMasterEntry('B043')!.historicalCandidateNames).toEqual(['国際学生寮'])
    expect(getBuildingMasterEntry('B046')!.displayName).toBe('α館西側 点状マーカー1')
    expect(getBuildingMasterEntry('B049')!.displayName).toBe('ソルト・ハウス')
  })

  it('調査メタデータ（出典・確度・スコープ・写真）を全件に持つ', () => {
    for (const entry of buildings) {
      expect(Array.isArray(entry.sourceRecords)).toBe(true)
      expect(entry.sourceRecords.length).toBeGreaterThanOrEqual(1)
      expect(Array.isArray(entry.sources)).toBe(true)
      expect(entry.sources.length).toBeGreaterThanOrEqual(1)
      const seen = new Set<string>()
      for (const source of entry.sources) {
        expect(typeof source.name).toBe('string')
        expect(source.name.length).toBeGreaterThan(0)
        expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25']).toContain(source.checkedAt)
        expect(typeof source.url === 'string' || typeof source.file === 'string').toBe(true)
        const key = `${source.name}\u0000${source.url ?? ''}\u0000${source.file ?? ''}\u0000${source.page ?? ''}`
        expect(seen.has(key)).toBe(false)
        seen.add(key)
      }
      expect(entry.checkedAt).toBe('2026-12-21')
      expect(entry.heightDisplay).toBe('装飾値（実測ではありません）')
      expect(typeof entry.geometryConfidence).toBe('string')
      expect(entry.geometryConfidence.length).toBeGreaterThan(0)
      expect(entry.checkedAt).toBe('2026-12-21')
      expect(entry.fieldConfidence).toMatchObject({
        name: expect.any(String),
        overview: expect.any(String),
        floors: expect.any(String),
        equipment: expect.any(String),
        photo: expect.any(String),
        officialUrl: expect.any(String),
        sources: 'confirmed',
      })
      expect(entry.overview.length).toBeGreaterThan(0)
      expect(entry.floors.length).toBeGreaterThan(0)
      expect(entry.equipment.length).toBeGreaterThan(0)
      expect(['individual', 'group', 'none']).toContain(entry.overviewScope)
      expect(['individual', 'group', 'none']).toContain(entry.equipmentScope)
      expect(Array.isArray(entry.individualPhotos)).toBe(true)
      expect(Array.isArray(entry.groupPhotos)).toBe(true)
      expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25']).toContain(entry.photo.checkedAt)
    }

    // 個別建物情報と施設群情報の分離（β1・β2は個別諸元、Η各棟は施設群設備を参照）
    const b071 = getBuildingMasterEntry('B071')!
    expect(b071.individualOverview).toContain('延床面積315㎡')
    expect(b071.individualOverview).toContain('DFF-W')
    expect(b071.individualEquipment.join(' ')).toContain('CNCミリングマシン')
    expect(b071.groupOverview).toContain('βヴィレッジ')
    const b047 = getBuildingMasterEntry('B047')!
    expect(b047.individualOverview).toContain('男女混住')
    expect(b047.individualEquipment.length).toBeGreaterThan(0)
    expect(b047.groupEquipment.join(' ')).toContain('カードキー入退館')
    const b046 = getBuildingMasterEntry('B046')!
    expect(b046.confirmationStatus).toBe('unconfirmed')
    expect(b046.floors).toContain('建物ではない')
    // 施設群IDそのものが概要欄に混入していないこと（B016のΣ館概要など）
    const b016 = getBuildingMasterEntry('B016')!
    expect(b016.facilityGroupId).toBe('sigma')
    expect(b016.groupOverview).toContain('公式キャンパスマップNo.15の厚生棟')
    expect(b016.groupOverview).not.toBe(b016.facilityGroupId)
    for (const entry of buildings) {
      if (entry.groupOverview) {
        expect(entry.groupOverview).not.toBe(entry.facilityGroupId)
      }
      if (entry.confirmationStatus === 'unconfirmed') {
        const ordinal = entry.displayName.match(/点状マーカー(\d+)$/)?.[1]
        expect(ordinal).toBeDefined()
        expect(entry.individualOverview).toContain(`点状マーカー列の${ordinal}番目`)
      }
    }
  })

  it('写真ライセンス・出典を記録し、オープンライセンス写真と権利者許可（ユーザー申告）写真を区別する', () => {
    const b048 = getBuildingMasterEntry('B048')!
    expect(b048.individualPhotos).toHaveLength(10)
    const omegaEast = b048.individualPhotos.find((p) => p.id === 'omega-east')!
    const omegaWest = b048.individualPhotos.find((p) => p.id === 'omega-west')!
    const omegaHall = b048.individualPhotos.find((p) => p.id === 'dperkins-omega-hall')!
    for (const p of [omegaEast, omegaWest]) {
      expect(p).toMatchObject({
        adopted: true, rehosted: true, linkOnly: false,
        license: 'CC BY-SA 3.0', author: 'KK 2535',
        category: 'individual_exterior',
      })
      expect(p.url?.startsWith('/images/sfc-buildings/')).toBe(true)
      expect(p.sourceUrl).toContain('commons.wikimedia.org')
    }
    expect(omegaHall).toMatchObject({
      adopted: true, rehosted: true, linkOnly: false,
      license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
      author: 'Douglas Perkins', attribution: 'Douglas Perkins / dperkins.org / CC BY 4.0',
      url: '/images/sfc-buildings/omega-hall.webp',
      category: 'individual_interior',
      checkedAt: '2026-12-22',
    })
    expect(omegaHall.sourceUrl).toBe('https://dperkins.org/g/h/20221112.2.Hall.html')
    expect(b048.photo.url).toBe('/images/sfc-buildings/omega-east.webp')
    for (const [id, license, author, url] of [
      ['omega-entrance-sign', 'CC BY 2.0', 'Jeremy Hall', '/images/sfc-buildings/omega-entrance-sign.webp'],
      ['omega-night', 'CC BY 2.0', 'Yusuke D.', '/images/sfc-buildings/omega-night.webp'],
    ] as const) {
      expect(b048.individualPhotos.find((p) => p.id === id)).toMatchObject({
        adopted: true, rehosted: true, linkOnly: false, license, author, url,
        category: 'individual_exterior', checkedAt: '2026-12-22',
      })
    }
    expect(b048.individualPhotos.filter((p) => p.linkOnly).length).toBe(5)

    // B036: 対象建物の特定が不十分なomicronは個別建物写真ではなく施設群写真として扱う。
    // Phase 13で公式教室写真（リンクのみ）を追加したが、ローカル採用は施設群写真のみ。
    const b036 = getBuildingMasterEntry('B036')!
    expect(b036.individualPhotos).toHaveLength(2)
    expect(b036.individualPhotos.every((p) => !p.adopted && p.linkOnly && p.url === null)).toBe(true)
    expect(b036.groupPhotos).toHaveLength(5)
    expect(b036.groupPhotos[0]).toMatchObject({
      id: 'omicron',
      category: 'facility_group_photo',
      adopted: true,
      url: '/images/sfc-buildings/omicron.webp',
      license: 'CC BY-SA 3.0',
      targetConfidence: 'group',
    })
    expect(b036.groupPhotos.slice(1).every((p) => !p.adopted && p.linkOnly)).toBe(true)
    expect(b036.photo.status).toBe('施設群写真あり（オープンライセンス採用・個別写真は公式ページリンク）')
    expect(b036.photo.category).toBe('facility_group_photo')
    expect(b036.photo.url).toBe('/images/sfc-buildings/omicron.webp')

    const b041 = getBuildingMasterEntry('B041')!
    expect(b041.individualPhotos).toHaveLength(11)
    expect(b041.individualPhotos[0]).toMatchObject({
      id: 'mu-media-center',
      category: 'individual_exterior',
      url: '/images/sfc-buildings/mu-media-center.webp',
      adopted: true,
      rehosted: true,
      linkOnly: false,
      author: 'Jeremy Hall',
      license: 'CC BY 2.0',
    })
    expect(b041.individualPhotos.slice(1).every((p) => !p.adopted && !p.rehosted && p.linkOnly && p.url === null)).toBe(true)
    expect(b041.officialPhotoPageUrl).toContain('lib.keio.ac.jp')

    const b047 = getBuildingMasterEntry('B047')!
    expect(b047.individualPhotos).toHaveLength(0)
    expect(b047.groupPhotos).toHaveLength(4)
    expect(b047.groupPhotos[0].category).toBe('facility_group_photo')
    expect(b047.groupPhotos[0]).toMatchObject({
      adopted: true, rehosted: true, linkOnly: false,
      url: '/images/sfc-buildings/official-h-village-group.webp',
      license: PHASE20_LICENSE, permissionStatus: PHASE19_PERMISSION_STATUS,
    })

    // Phase 13 新規ローカル採用（τ館・ε館・Γ館）とPhase 16実写真、中等部・高等部の施設群写真
    for (const [bid, file] of [
      ['B008', 'delta-west-steps.webp'],
      ['B013', 'tau-curved-facade.webp'],
      ['B013', 'tau-glass-corner.webp'],
      ['B013', 'tau-atrium-lounge.webp'],
      ['B013', 'tau-window-room.webp'],
      ['B033', 'epsilon-entrance.webp'],
      ['B039', 'gamma-gymnasium-front.webp'],
      ['B039', 'gamma-gymnasium-side.webp'],
      ['B041', 'mu-media-center.webp'],
      ['B044', 'student-lounge-terrace.webp'],
      ['B057', 'alpha-main-stairs.webp'],
    ] as const) {
      expect(getBuildingMasterEntry(bid)!.individualPhotos.some((p) => p.adopted && p.url === `/images/sfc-buildings/${file}`)).toBe(true)
    }
    expect(JSON.stringify(buildings)).not.toContain('student-lounge-exterior.webp')
    expect(JSON.stringify(buildings)).not.toContain('student-lounge-steps')
    expect(JSON.stringify(buildings).toLowerCase()).not.toContain('subway')
    expect(getBuildingMasterEntry('B013')!.individualPhotos.filter((p) => p.adopted)).toHaveLength(4)
    expect(getBuildingMasterEntry('B013')!.individualPhotos.find((p) => p.id === 'tau-atrium-lounge')).toMatchObject({
      license: 'CC BY 3.0', author: 'Olivier Thereaux', licenseUrl: 'https://creativecommons.org/licenses/by/3.0/',
    })
    for (const bid of JUNIOR_HIGH_IDS) {
      const entry = getBuildingMasterEntry(bid)!
      const adoptedGroup = entry.groupPhotos.filter((p) => p.adopted)
      expect(adoptedGroup.map((p) => p.category)).toEqual(['facility_group_photo', 'facility_group_photo'])
      expect(adoptedGroup.map((p) => p.url)).toEqual([
        '/images/sfc-buildings/junior-high-entrance.webp',
        '/images/sfc-buildings/junior-high-rainbow.webp',
      ])
      expect(adoptedGroup.every((p) => p.targetConfidence === 'group' && p.facilityGroupId === 'junior-high')).toBe(true)
    }

    const b046 = getBuildingMasterEntry('B046')!
    expect(b046.photo.url).toBeNull()
    expect(b046.photo.status).toBe('写真対象外（非建物マーカー）')

    const campusPhotos = SFC_BUILDING_MASTER.meta.campusPhotos ?? []
    expect(campusPhotos).toHaveLength(2)
    expect(campusPhotos.every((p) => p.category === 'campus_overview_photo' && p.adopted)).toBe(true)

    // 同じ写真レコードの重複がない・採用写真はライセンス確認済みでローカルURLを持つ
    const adoptedIds = buildings.flatMap((b) => [...b.individualPhotos, ...b.groupPhotos].filter((p) => p.adopted).map((p) => p.id))
    expect(new Set(adoptedIds).size).toBe(adoptedIds.length)
    for (const p of [...campusPhotos, ...buildings.flatMap((b) => [...b.individualPhotos, ...b.groupPhotos])].filter((p) => p.adopted)) {
      expect(p.url).toMatch(/^\/images\/sfc-buildings\/[A-Za-z0-9-]+\.webp$/)
      expect(p.rehosted).toBe(true)
      expect(p.linkOnly).toBe(false)
      if (p.permissionStatus) {
        expect(p.permissionStatus).toBe(PHASE19_PERMISSION_STATUS)
        expect([PHASE19_LICENSE, PHASE20_LICENSE]).toContain(p.license)
        expect(p.notes).toContain(p.license === PHASE20_LICENSE ? PHASE20_PERMISSION_NOTE : PHASE19_PERMISSION_NOTE)
      } else {
        expect(p.license).toMatch(/CC BY|CC BY-SA|CC0|Public Domain/i)
      }
      expect(p.author && p.author.length > 0).toBe(true)
      expect(p.attribution && p.attribution.length > 0).toBe(true)
      expect(p.sourceUrl).toMatch(/^https:\/\//)
    }
    // 施設群写真が個別建物写真として誤登録されていないこと
    for (const b of buildings) {
      for (const g of b.groupPhotos) {
        expect(['facility_group_photo', 'shared_facility_photo']).toContain(g.category)
      }
      for (const i of b.individualPhotos) {
        expect(i.category.startsWith('individual_')).toBe(true)
      }
    }
    for (const p of buildings.flatMap((b) => [...b.individualPhotos, ...b.groupPhotos]).filter((p) => !p.adopted)) {
      expect(p.url).toBeNull()
      expect(p.rehosted).toBe(false)
      expect(p.linkOnly).toBe(true)
      expect(p.pageUrl).toMatch(/^https:\/\//)
      expect(p.license.length).toBeGreaterThan(0)
    }
  })

  it('Phase 8 の confirmed 15棟の公式名称・施設ID・ラベル座標を維持し、Phase 11で36棟を追加確認する', () => {
    for (const [bid, officialName, facilityId, x, y] of PHASE8_CONFIRMED) {
      expect(CONFIRMED_BUILDING_FACILITIES[bid]).toBe(facilityId)
      expect(CONFIRMED_FACILITY_NAMES[facilityId]).toBe(officialName)
      expect(CONFIRMED_FACILITY_ENTRIES[facilityId].buildingId).toBe(bid)
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.confirmationStatus).toBe('confirmed')
      expect(entry.officialName).toBe(officialName)
      expect(entry.displayName).toBe(officialName)
      expect(entry.stableFacilityId).toBe(facilityId)
      expect(entry.label.x).toBe(x)
      expect(entry.label.y).toBe(y)
      expect(entry.label.text).toBe(officialName)
    }

    const newlyConfirmed = buildings
      .filter((b) => b.confirmationStatus === 'confirmed' && !PHASE8_CONFIRMED.some(([id]) => id === b.buildingId))
      .map((b) => b.buildingId)
    expect(newlyConfirmed).toEqual(NEWLY_CONFIRMED)
    expect(newlyConfirmed).toHaveLength(36)
    expect(SFC_BUILDING_MASTER.meta.phase11NewlyConfirmedCount).toBe(36)
    expect(SFC_BUILDING_MASTER.meta.counts.confirmed).toBe(51)
  })

  it('主要な新規確認・名称訂正の根拠が登録されている', () => {
    const cases: [string, string, string][] = [
      ['B008', 'Δ館（西棟）', '研究棟 Δ（デルタ）館'],
      ['B009', 'Δ館（東棟）', '研究棟 Δ（デルタ）館'],
      ['B016', 'Σ館（厚生棟）', 'Σ館（厚生棟）'],
      ['B042', 'Μ館（メディアセンター・東側）', 'Μ館（メディアセンター）'],
      ['B043', 'グラウンド倉庫', 'グラウンド倉庫'],
      ['B044', '学生ラウンジ', '学生ラウンジ'],
      ['B059', '湘誠弓道場', '湘誠弓道場'],
      ['B066', 'Ζ館', '研究棟 Ζ（ゼータ）館'],
      ['B069', '舘内ハウス（ν棟D棟）', '舘内ハウス'],
      ['B071', 'β1滞在棟1・DFF-W', 'β1滞在棟1・DFF-W'],
    ]
    for (const [bid, displayName, officialName] of cases) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.displayName).toBe(displayName)
      expect(entry.officialName).toBe(officialName)
      expect(entry.sourceRecords.length).toBeGreaterThanOrEqual(3)
      expect(entry.evidence.length).toBeGreaterThan(0)
    }
    const b043 = getBuildingMasterEntry('B043')!
    expect(b043.mismatches.join('\n')).toContain('国際学生寮')
    expect(b043.stableFacilityId).toBeNull()
    expect(b043.confirmationStatus).toBe('confirmed')
  })

  it('getAllBuildingLabelEntries は全80棟の固有ラベルを返す', () => {
    const entries = getAllBuildingLabelEntries()
    expect(entries).toHaveLength(80)
    expect(new Set(entries.map((e) => e.buildingId)).size).toBe(80)
    expect(new Set(entries.map((e) => e.displayName)).size).toBe(80)
    for (const labelEntry of entries) {
      const entry = getBuildingMasterEntry(labelEntry.buildingId)!
      expect(labelEntry.label).toEqual(entry.label)
      expect(labelEntry.label.text).toBe(entry.displayName)
      expect(labelEntry.displayName).not.toContain('名称確認中')
      expect(labelEntry.displayName).not.toMatch(/^B\d{3}$/)
      expect(Number.isFinite(labelEntry.label.x)).toBe(true)
      expect(Number.isFinite(labelEntry.label.y)).toBe(true)
    }
  })

  it('Phase 12: 全80件を7分類に整理し、分類根拠・分類確度と元の確認状態を保持する', () => {
    const expectedCounts = {
      standalone_building: 25,
      building_part: 10,
      corridor: 13,
      ancillary_structure: 6,
      facility_group_component: 19,
      non_building_marker: 7,
    } as const
    const tally: Record<string, number> = {}
    for (const entry of buildings) {
      expect(VALID_CATEGORIES).toContain(entry.entityCategory)
      expect(entry.entityCategoryLabel).toBe(BUILDING_ENTITY_CATEGORY_LABELS[entry.entityCategory])
      expect(entry.classificationBasis.length).toBeGreaterThan(0)
      expect(entry.classificationCheckedAt).toBe('2026-12-22')
      expect(['confirmed', 'provisional', 'unavailable']).toContain(entry.classificationStatus)
      if (entry.classificationStatus === 'confirmed') {
        expect(entry.confirmationStatus).toBe('confirmed')
      }
      tally[entry.entityCategory] = (tally[entry.entityCategory] ?? 0) + 1
    }
    expect(tally).toEqual(expectedCounts)
    expect(SFC_BUILDING_MASTER.meta.classificationCounts).toMatchObject({ ...expectedCounts, unknown: 0 })
    expect(buildings.filter((b) => b.entityCategory === 'non_building_marker').map((b) => b.buildingId)).toEqual(NON_BUILDING_IDS)
    expect(getBuildingMasterEntry('B012')!.entityCategory).toBe('corridor')
    expect(getBuildingMasterEntry('B042')!.entityCategory).toBe('building_part')
    expect(getBuildingMasterEntry('B047')!.entityCategory).toBe('facility_group_component')
    expect(getBuildingMasterEntry('B043')!.entityCategory).toBe('ancillary_structure')
    expect(getBuildingMasterEntry('B048')!.entityCategory).toBe('standalone_building')
  })

  it('Phase 12: 設備のindividual/groupスコープと状態が全80件で整合し、24件の不整合が解消されている', () => {
    const target24 = [
      'B002', 'B007', 'B008', 'B009', 'B013', 'B014', 'B015', 'B017',
      'B019', 'B024', 'B025', 'B030', 'B033', 'B034', 'B035', 'B036',
      'B042', 'B064', 'B065', 'B066', 'B068', 'B069', 'B073', 'B079',
    ]
    const statusTally: Record<string, number> = {}
    const scopeTally: Record<string, number> = {}
    for (const entry of buildings) {
      const ind = entry.individualEquipment
      const grp = entry.groupEquipment
      expect(new Set(ind).size).toBe(ind.length)
      expect(new Set(grp).size).toBe(grp.length)
      expect(entry.equipmentScopeBasis.length).toBeGreaterThan(0)
      expect(entry.fieldConfidence.equipment).toBe(entry.equipmentStatus)
      expect(entry.equipmentStatus === 'group_confirmed' && entry.equipmentScope === 'individual' && ind.length > 0).toBe(false)
      if (ind.length > 0) {
        expect(entry.equipmentScope).toBe('individual')
        expect(['confirmed', 'provisional']).toContain(entry.equipmentStatus)
      } else if (grp.length > 0) {
        expect(entry.equipmentScope).toBe('group')
        expect(entry.equipmentStatus).toBe('group_confirmed')
      } else {
        expect(entry.equipmentScope).toBe('none')
        expect(entry.equipmentStatus).toBe('unavailable')
      }
      statusTally[entry.equipmentStatus] = (statusTally[entry.equipmentStatus] ?? 0) + 1
      scopeTally[entry.equipmentScope] = (scopeTally[entry.equipmentScope] ?? 0) + 1
    }
    expect(statusTally).toEqual({ confirmed: 48, group_confirmed: 22, provisional: 1, unavailable: 9 })
    expect(scopeTally).toEqual({ individual: 49, group: 22, none: 9 })
    expect(SFC_BUILDING_MASTER.meta.equipmentScopeMismatches).toBe(0)
    expect(SFC_BUILDING_MASTER.meta.phase12Summary!.equipmentScopeMismatchesResolved).toBe(24)
    expect(SFC_BUILDING_MASTER.meta.phase12Summary!.equipmentScopeMismatchesRemaining).toBe(0)
    for (const id of target24) {
      const entry = getBuildingMasterEntry(id)!
      expect(entry.equipmentStatus === 'group_confirmed' && entry.equipmentScope === 'individual').toBe(false)
    }
    // 個別確認に修正された代表例
    expect(getBuildingMasterEntry('B007')).toMatchObject({ equipmentStatus: 'confirmed', equipmentScope: 'individual', individualEquipment: ['クラブ室'] })
    expect(getBuildingMasterEntry('B013')).toMatchObject({ equipmentStatus: 'confirmed', equipmentScope: 'individual', individualEquipment: ['大学院研究室', '教員室'] })
    expect(getBuildingMasterEntry('B015')).toMatchObject({ equipmentStatus: 'confirmed', equipmentScope: 'individual', individualEquipment: ['共用教室'] })
    expect(getBuildingMasterEntry('B030')).toMatchObject({ equipmentStatus: 'confirmed', equipmentScope: 'individual', individualEquipment: ['講義室'] })
    expect(getBuildingMasterEntry('B036')).toMatchObject({ equipmentStatus: 'confirmed', equipmentScope: 'individual', individualEquipment: ['講義室', 'IoTデバイス（電子工作・ロボット）ファブ設備'] })
    expect(getBuildingMasterEntry('B079')).toMatchObject({ equipmentStatus: 'confirmed', equipmentScope: 'individual', individualEquipment: ['AED'] })
    // 施設群のみに降格された代表例
    for (const id of ['B002', 'B008', 'B009', 'B014', 'B019', 'B024', 'B025', 'B035', 'B042', 'B064', 'B073']) {
      const entry = getBuildingMasterEntry(id)!
      expect(entry.individualEquipment).toEqual([])
      expect(entry.equipmentScope).toBe('group')
      expect(entry.equipmentStatus).toBe('group_confirmed')
    }
    // 個別設備なし（施設群設備もなし）の項目はunavailable/none
    for (const id of ['B029', 'B076']) {
      expect(getBuildingMasterEntry(id)).toMatchObject({ individualEquipment: [], groupEquipment: [], equipmentScope: 'none', equipmentStatus: 'unavailable' })
    }
  })

  it('Phase 12: 非建物マーカー7件は建物写真・建物設備・階数・公式施設ページを持たない', () => {
    for (const id of NON_BUILDING_IDS) {
      const entry = getBuildingMasterEntry(id)!
      expect(entry.confirmationStatus).toBe('unconfirmed')
      expect(entry.entityCategory).toBe('non_building_marker')
      expect(entry.individualPhotos).toEqual([])
      expect(entry.groupPhotos).toEqual([])
      expect(entry.officialPhotoPageUrl).toBeNull()
      expect(entry.photo.url).toBeNull()
      expect(entry.photo.status).toBe('写真対象外（非建物マーカー）')
      expect(entry.individualEquipment).toEqual([])
      expect(entry.groupEquipment).toEqual([])
      expect(entry.equipmentScope).toBe('none')
      expect(entry.equipmentStatus).toBe('unavailable')
      expect(entry.floors).toContain('建物ではない')
      expect(entry.floorsInfo.confidence).toBe('unavailable')
      expect(entry.officialUrl).toBeNull()
      expect(entry.fieldConfidence.officialUrl).toBe('unavailable')
    }
    expect(SFC_BUILDING_MASTER.meta.floorsStatusCounts).toEqual({ confirmed: 28, group_confirmed: 1, provisional: 1, unavailable: 50 })
  })

  it('Phase 12: sourceRecordsは一意なキーとHTTPS URLを持ち、既存の名称・候補履歴・屋根対応を維持する', () => {
    for (const entry of buildings) {
      expect(entry.sourceRecords.length).toBeGreaterThanOrEqual(1)
      for (const source of entry.sourceRecords) {
        expect(source.name.length).toBeGreaterThan(0)
        expect(source.usedFor.length).toBeGreaterThan(0)
        if (source.url) expect(source.url).toMatch(/^https:\/\//)
        expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25']).toContain(source.checkedAt)
      }
      const keys = entry.sourceRecords.map((s) => s.key).filter(Boolean)
      expect(new Set(keys).size).toBe(keys.length)
      const names = entry.sources.map((s) => s.name)
      expect(new Set(names).size).toBe(names.length)
      if (entry.officialUrl) expect(entry.officialUrl).toMatch(/^https:\/\//)
    }
    const b036 = getBuildingMasterEntry('B036')!
    expect(b036.sourceRecords.some((s) => s.url?.includes('commons.wikimedia.org/wiki/File:Keiosfc-keio.jpg') && s.reliability === 'open_license')).toBe(true)
    expect(getBuildingMasterEntry('B001')!.historicalCandidateNames).toEqual(['Σ館', '中等部・高等部'])
    expect(getBuildingMasterEntry('B043')!.historicalCandidateNames).toEqual(['国際学生寮'])
    const roofTotal = buildings.reduce((n, b) => n + b.roofContourIds.length, 0)
    expect(roofTotal).toBe(81)
    expect(buildings.filter((b) => b.roofContourIds.length !== 1).map((b) => b.buildingId)).toEqual(['B080'])
  })

  it('Phase 14: Task1補正・Task2高信頼リンク11件・教室リンク削減を反映する', () => {
    const movedIds = ['media-exterior-east', 'media-interior-east', 'media-avhall-east', 'media-video-east', 'media-audio-east', 'amenities-studio-east']
    const b042 = getBuildingMasterEntry('B042')!
    expect(b042.individualPhotos).toHaveLength(0)
    expect(b042.groupPhotos).toHaveLength(12)
    for (const id of movedIds) {
      const rec = b042.groupPhotos.find((p) => p.id === id)!
      expect(rec).toMatchObject({ category: 'shared_facility_photo', targetConfidence: 'group' })
      if (id === 'media-exterior-east') {
        // 2026-12-25: 公式写真の利用許可取得によりローカル採用（施設群写真）
        expect(rec).toMatchObject({
          adopted: true, rehosted: true, linkOnly: false,
          url: '/images/sfc-buildings/official-mu-media-east.webp',
          license: PHASE20_LICENSE, permissionStatus: PHASE19_PERMISSION_STATUS,
        })
      } else {
        expect(rec).toMatchObject({ adopted: false, rehosted: false, linkOnly: true, url: null })
      }
    }
    expect(b042.photo.url).toBe('/images/sfc-buildings/official-mu-media-east.webp')
    expect(b042.photo.category).toBe('shared_facility_photo')

    const b044 = getBuildingMasterEntry('B044')!
    expect(b044.individualPhotos.map((p) => p.id)).toEqual(['amenities-student-lounge', 'student-lounge-terrace'])
    expect(b044.individualPhotos.some((p) => p.id === 'student-lounge-exterior')).toBe(false)
    expect(b044.individualPhotos.some((p) => p.id === 'student-lounge-steps')).toBe(false)
    expect(b044.photo).toMatchObject({
      url: '/images/sfc-buildings/student-lounge-terrace.webp',
      status: '写真あり（オープンライセンス採用）',
      sourceUrl: 'https://www.flickr.com/photos/wallslide/2874189778/',
      checkedAt: '2026-12-23',
      category: 'individual_exterior',
      license: 'CC BY 2.0',
      author: 'Jeremy Hall',
      attribution: 'Jeremy Hall (wallslide) / Flickr / CC BY 2.0',
      adoptedCount: 1,
      officialPagePhotoUrl: 'https://www.keio.ac.jp/ja/sfc/amenities/',
    })
    expect(b044.imageLicense).toBe('CC BY 2.0')
    expect(b044.imageAuthor).toBe('Jeremy Hall')
    expect(b044.imageAttribution).toBe('Jeremy Hall (wallslide) / Flickr / CC BY 2.0')
    const terrace = b044.individualPhotos.find((p) => p.id === 'student-lounge-terrace')!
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
    expect(terrace.notes).toContain('公式')
    expect(JSON.stringify(b044)).not.toContain('student-lounge-steps')
    expect(JSON.stringify(b044)).not.toContain('2874191668')
    expect(JSON.stringify(b044)).not.toContain('低層ガラスパビリオン')
    expect(JSON.stringify(SFC_BUILDING_MASTER).toLowerCase()).not.toContain('subway')
    expect(JSON.stringify(SFC_BUILDING_MASTER)).not.toContain('student-lounge-exterior')
    // 旧写真専用の出典レコードはB044から除去され、新出典が追加されている
    expect(b044.sourceRecords.some((s) => s.key === 'phase13-photo-student-lounge-exterior')).toBe(false)
    expect(b044.sourceRecords.some((s) => s.key === 'phase13-photo-student-lounge-steps')).toBe(false)
    expect(b044.sources.some((s) => s.url?.includes('2874191668'))).toBe(false)
    expect(b044.sources.some((s) => s.url?.includes('2873361933'))).toBe(false)
    expect(b044.sourceRecords.find((s) => s.key === 'phase16-photo-student-lounge-terrace')).toMatchObject({
      name: 'Flickr: 学生ラウンジ 外観（Jeremy Hall / CC BY 2.0）',
      url: 'https://www.flickr.com/photos/wallslide/2874189778/',
      checkedAt: '2026-12-23',
      usedFor: '写真（CC BY 2.0）',
      reliability: 'secondary',
    })
    expect(b044.sources.some((s) => s.name === 'Flickr: 学生ラウンジ 外観（Jeremy Hall / CC BY 2.0）')).toBe(true)

    const b043 = getBuildingMasterEntry('B043')!
    expect(b043.individualPhotos.map((p) => p.id)).toEqual(['P14-B043-01', 'P14-B043-02', 'P14-B043-03'])
    expect(b043.individualPhotos.map((p) => p.category)).toEqual(['individual_exterior', 'individual_exterior', 'individual_interior'])
    for (const [index, p] of b043.individualPhotos.entries()) {
      expect(p).toMatchObject({
        adopted: true, rehosted: true, linkOnly: false, url: `/images/sfc-buildings/official-B043-${index + 1}.webp`,
        targetBuildingId: 'B043', targetConfidence: 'confirmed', identificationConfidence: 'high',
        checkedAt: '2026-12-23', licenseUrl: null, license: PHASE19_LICENSE,
        permissionStatus: PHASE19_PERMISSION_STATUS,
        attribution: '郡リース株式会社（KOHRI LEASE Co.,Ltd.） / www.kohri.co.jp',
      })
      expect(p.pageUrl).toBe('https://www.kohri.co.jp/works/20180605_000672.html')
      expect(p.sourceUrl).toBe(p.pageUrl)
      expect(p.originalUrl).toContain('kohri.co.jp')
      expect(p.author).toContain('郡リース')
      expect(p.originalUrl).toBeTruthy()
      expect(p.notes).toContain(PHASE19_PERMISSION_NOTE)
      expect(p.attribution).toContain(p.author)
    }
    // 旧来の権利留保表記は元ライセンスとして来歴保持（現在の採用根拠は権利者許可）。
    expect(b043.individualPhotos[0].notes).toContain('Phase14 Task2確認済み')
    expect(b043.photo).toMatchObject({
      url: '/images/sfc-buildings/official-B043-1.webp',
      status: '写真あり（権利者許可採用）',
      license: PHASE19_LICENSE,
      adoptedCount: 3,
    })
    expect(b043.individualPhotos.every((p) => p.license === PHASE19_LICENSE)).toBe(true)
    expect(b043.individualPhotos.some((p) => p.license.includes('All rights reserved'))).toBe(false)

    const b057 = getBuildingMasterEntry('B057')!
    expect(b057.individualPhotos.map((p) => p.id)).toEqual(['alpha-main-stairs', 'P14-B057-01', 'P14-B057-02'])
    expect(b057.individualPhotos[0]).toMatchObject({
      category: 'individual_exterior',
      url: '/images/sfc-buildings/alpha-main-stairs.webp',
      originalUrl: 'https://live.staticflickr.com/3136/2873356153_5b8550cd91_b.jpg',
      pageUrl: 'https://www.flickr.com/photos/wallslide/2873356153/',
      title: 'α館（本館）正面大階段と校舎外観',
      adopted: true,
      rehosted: true,
      linkOnly: false,
      license: 'CC BY 2.0',
      author: 'Jeremy Hall',
      checkedAt: '2026-12-23',
    })
    expect(b057.individualPhotos.slice(1).every((p) => p.category === 'individual_interior' && p.linkOnly && !p.adopted && p.url === null)).toBe(true)
    expect(b057.individualPhotos.slice(1).every((p) => p.pageUrl === 'https://note.com/kaidannoarufukei/n/n1a33f0e6f6c9' && p.license.includes('All rights reserved'))).toBe(true)
    expect(b057.groupPhotos).toHaveLength(2)
    expect(b057.photo.status).toBe('写真あり（オープンライセンス採用）')
    expect(b057.photo.url).toBe('/images/sfc-buildings/alpha-main-stairs.webp')
    expect(b057.officialPhotoPageUrl).toBe('https://note.com/kaidannoarufukei/n/n1a33f0e6f6c9')
    expect(b057.sourceRecords.find((s) => s.key === 'phase16-photo-alpha-main-stairs')).toMatchObject({
      name: 'Flickr: α館（本館）正面大階段と校舎外観（Jeremy Hall / CC BY 2.0）',
      url: 'https://www.flickr.com/photos/wallslide/2873356153/',
      checkedAt: '2026-12-23',
      usedFor: '写真（CC BY 2.0）',
      reliability: 'secondary',
    })

    const b064 = getBuildingMasterEntry('B064')!
    expect(b064.individualPhotos.map((p) => p.id)).toEqual(['P14-B064-01', 'P14-B064-02'])
    expect(b064.individualPhotos.every((p) => p.category === 'individual_exterior' && p.targetConfidence === 'confirmed')).toBe(true)
    const b068 = getBuildingMasterEntry('B068')!
    expect(b068.individualPhotos.map((p) => p.id)).toEqual(['P14-B068-01', 'P14-B068-02'])
    expect(b068.individualPhotos.every((p) => p.category === 'individual_exterior' && p.targetConfidence === 'confirmed')).toBe(true)
    const raw = JSON.stringify(SFC_BUILDING_MASTER)
    expect(raw).not.toContain('P14-B064-03')
    expect(raw).not.toContain('P14-B068-03')

    const b066 = getBuildingMasterEntry('B066')!
    expect(b066.individualPhotos.map((p) => p.id)).toEqual(['p13-B066-ind-01', 'P14-B066-01', 'P14-B066-02'])
    expect(b066.individualPhotos[0]).toMatchObject({ targetConfidence: 'provisional', linkOnly: true, adopted: false, url: null })
    expect(b066.individualPhotos[1]).toMatchObject({
      category: 'individual_exterior', targetConfidence: 'confirmed', identificationConfidence: 'high',
      url: '/images/sfc-buildings/official-B066-1.webp', adopted: true, rehosted: true, linkOnly: false,
      originalUrl: expect.stringContaining('sakakura.co.jp'), pageUrl: 'https://www.sakakura.co.jp/works/office/4124/',
      license: PHASE19_LICENSE, licenseUrl: null, permissionStatus: PHASE19_PERMISSION_STATUS,
      attribution: '坂倉建築研究所（写真：北嶋俊治 / Archi Photo Toshiharu Kitajima） / www.sakakura.co.jp',
      checkedAt: '2026-12-23',
    })
    expect(b066.individualPhotos[2]).toMatchObject({
      category: 'individual_exterior', targetConfidence: 'confirmed', adopted: true,
      url: '/images/sfc-buildings/official-B066-2.webp', license: PHASE19_LICENSE,
      permissionStatus: PHASE19_PERMISSION_STATUS,
    })
    expect(b066.individualPhotos.filter((p) => p.targetConfidence === 'confirmed')).toHaveLength(2)
    expect(b066.individualPhotos.filter((p) => p.adopted)).toHaveLength(2)
    expect(b066.individualPhotos.filter((p) => p.linkOnly && p.targetConfidence === 'confirmed')).toHaveLength(0)
    const b066Confirmed = b066.individualPhotos.find((p) => p.id === 'P14-B066-01')!
    expect(b066.officialPhotoPageUrl).toBe('https://www.sakakura.co.jp/works/office/4124/')
    expect(b066.officialPhotoPageUrl).not.toContain('fabcampus')
    expect(b066.photo).toMatchObject({
      url: '/images/sfc-buildings/official-B066-1.webp',
      status: '写真あり（権利者許可採用）',
      sourceUrl: 'https://www.sakakura.co.jp/works/office/4124/',
      checkedAt: '2026-12-23',
      category: 'individual_exterior',
      license: PHASE19_LICENSE,
      author: b066Confirmed.author,
      attribution: b066Confirmed.attribution,
      adoptedCount: 2,
      officialPagePhotoUrl: 'https://www.sakakura.co.jp/works/office/4124/',
    })
    expect(b066.imageLicense).toBe(PHASE19_LICENSE)
    expect(b066.imageAuthor).toBe(b066Confirmed.author)
    expect(b066.imageAttribution).toBe(b066Confirmed.attribution)
    expect(String(b066.imageAttribution)).toContain('坂倉建築研究所')
    expect(b066.sourceRecords.find((s) => s.key === 'phase19-photo-B066')).toMatchObject({
      name: 'Phase 19 権利者許可（ユーザー申告）: Ζ館',
      url: 'https://www.sakakura.co.jp/works/office/4124/',
      checkedAt: '2026-12-23',
      reliability: 'secondary',
    })

    const b016 = getBuildingMasterEntry('B016')!
    expect(b016.individualPhotos.find((p) => p.id === 'amenities-sfc-cafeteria')).toMatchObject({
      targetConfidence: 'provisional', linkOnly: true, adopted: false, url: null,
    })
    const b016Kamo = b016.individualPhotos.find((p) => p.id === 'amenities-kamo-lounge')!
    expect(b016Kamo.targetConfidence).toBe('confirmed')
    expect(b016Kamo).toMatchObject({
      adopted: true, rehosted: true, linkOnly: false,
      url: '/images/sfc-buildings/official-B016-1.webp',
      license: PHASE19_LICENSE, licenseUrl: null, permissionStatus: PHASE19_PERMISSION_STATUS,
      attribution: '慶應義塾大学公式サイト', checkedAt: '2026-12-23',
      notes: expect.stringContaining(PHASE19_PERMISSION_NOTE),
    })
    expect(b016.officialPhotoPageUrl).toBe(b016Kamo.pageUrl)
    expect(b016.photo).toMatchObject({
      url: '/images/sfc-buildings/official-B016-1.webp',
      status: '写真あり（権利者許可採用）',
      sourceUrl: b016Kamo.pageUrl,
      checkedAt: '2026-12-23',
      category: 'individual_interior',
      license: PHASE19_LICENSE,
      author: b016Kamo.author,
      attribution: b016Kamo.attribution,
      adoptedCount: 1,
      officialPagePhotoUrl: b016Kamo.pageUrl,
    })
    expect(b016.imageLicense).toBe(PHASE19_LICENSE)
    expect(b016.imageAuthor).toBe(b016Kamo.author)
    expect(b016.imageAttribution).toBe(b016Kamo.attribution)
    expect(b016.panelData.individualPhotoCount).toBe(1)
    const b041 = getBuildingMasterEntry('B041')!
    for (const id of ['media-interior-west', 'media-avhall-west', 'media-video-west', 'media-audio-west', 'amenities-studio-west']) {
      const p = b041.individualPhotos.find((x) => x.id === id)!
      expect(p.targetConfidence).toBe('confirmed')
      expect(p.category).toBe('individual_interior')
    }
    for (const bid of ['B047', 'B049', 'B052', 'B061', 'B063']) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.groupPhotos.find((p) => p.id === `p13-${bid}-grp-03`)!.targetConfidence).toBe('provisional')
      expect(entry.officialPhotoPageUrl).not.toBe('https://h-village.sfc.keio.ac.jp/')
      expect(entry.photo.sourceUrl).not.toBe('https://h-village.sfc.keio.ac.jp/')
      expect([...entry.individualPhotos, ...entry.groupPhotos].some((p) => p.targetConfidence !== 'provisional' && p.pageUrl === 'https://h-village.sfc.keio.ac.jp/')).toBe(false)
    }
    for (const [bid, id] of [
      ['B001', 'jh-041320210510_Y9V2459.jpg'],
      ['B011', 'jh-0412campus-07.jpg'],
      ['B018', 'jh-0402campus-05.jpg'],
      ['B059', 'jh-0414campus-14.jpg'],
    ] as const) {
      expect(getBuildingMasterEntry(bid)!.individualPhotos.find((p) => p.id === id)!.category).toBe('individual_interior')
    }

    const b080 = getBuildingMasterEntry('B080')!
    expect(b080.groupPhotos).toHaveLength(0)
    expect(b080.individualPhotos).toHaveLength(3)
    expect(b080.individualPhotos.some((p) => p.id === 'p13-B080-grp-01')).toBe(false)

    const isClassroom = (p: { pageUrl?: string | null; title?: string }) =>
      Boolean(p.pageUrl?.includes('classroom.sfc.keio.ac.jp')) || String(p.title ?? '').includes('「教室全景」')
    const expectedClassroom: Record<string, number> = { B013: 2, B030: 2, B033: 2, B034: 2, B036: 2, B040: 2, B045: 1, B048: 2 }
    let classroomTotal = 0
    let classroomBuildings = 0
    for (const entry of buildings) {
      const n = entry.individualPhotos.filter(isClassroom).length
      if (n > 0) classroomBuildings++
      classroomTotal += n
      if (expectedClassroom[entry.buildingId] !== undefined) expect(n).toBe(expectedClassroom[entry.buildingId])
      else expect(n).toBe(0)
    }
    expect(classroomTotal).toBe(15)
    expect(classroomBuildings).toBe(8)
    expect(getBuildingMasterEntry('B030')!.individualPhotos.filter(isClassroom).map((p) => p.id)).toEqual(['p13-B030-ind-01', 'p13-B030-ind-02'])
    expect(getBuildingMasterEntry('B036')!.individualPhotos.filter(isClassroom).map((p) => p.id)).toEqual(['p13-B036-ind-01', 'p13-B036-ind-02'])
    expect(getBuildingMasterEntry('B048')!.individualPhotos.filter(isClassroom).map((p) => p.id)).toEqual(['p13-B048-ind-01', 'p13-B048-ind-02'])
    expect(getBuildingMasterEntry('B045')!.individualPhotos).toHaveLength(1)
  })

  it('Phase 16: 全80件から旧AI参考フィールドを除去し、8棟の実写真・15棟の施設群写真・7棟の非建物を正しく区別する', () => {
    for (const entry of buildings) {
      expect(Object.prototype.hasOwnProperty.call(entry, LEGACY_FIELD)).toBe(false)
    }
    const raw = JSON.stringify(SFC_BUILDING_MASTER)
    for (const token of LEGACY_TOKENS) {
      expect(raw).not.toContain(token)
    }
    expect(Object.prototype.hasOwnProperty.call(SFC_BUILDING_MASTER.meta, 'phase15Summary')).toBe(false)

    const actualBuildings = buildings.filter((entry) => !NON_BUILDING_IDS.includes(entry.buildingId))
    expect(actualBuildings).toHaveLength(73)
    const expectedLocalIds = [...VERIFIED_LOCAL_IDS_ALL].sort()
    expect(expectedLocalIds).toHaveLength(8 + PHASE19_AUTHORIZED_IDS.length)
    const localIds = actualBuildings
      .filter((e) => e.individualPhotos.some((p) => p.adopted && p.url === e.photo.url))
      .map((e) => e.buildingId)
    expect(localIds).toEqual(expectedLocalIds)
    for (const bid of expectedLocalIds) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.photo.url).toMatch(/^\/images\/sfc-buildings\/[A-Za-z0-9-]+\.webp$/)
      expect(entry.individualPhotos.some((p) => p.adopted && p.rehosted && !p.linkOnly && p.url === entry.photo.url)).toBe(true)
      expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-25']).toContain(entry.photo.checkedAt)
      if (PHASE19_AUTHORIZED_IDS.includes(bid)) {
        expect(entry.photo.checkedAt).toBe(PHASE19_DATE)
        expect(entry.photo.status).toBe('写真あり（権利者許可採用）')
        expect(entry.photo.license).toBe(PHASE19_LICENSE)
        expect(entry.photo.url).toBe(`/images/sfc-buildings/official-${bid}-1.webp`)
        expect(entry.photo.adoptedCount).toBe(entry.individualPhotos.filter((p) => p.adopted && p.url).length)
      } else {
        expect(entry.photo.status).toBe('写真あり（オープンライセンス採用）')
        if (['B008', 'B041', 'B044', 'B057'].includes(bid)) {
          expect(entry.photo.checkedAt).toBe('2026-12-23')
        }
      }
    }
    const groupLocalIds = buildings
      .filter((e) => e.groupPhotos.some((p) => p.adopted && p.url === e.photo.url))
      .map((e) => e.buildingId)
    expect(groupLocalIds).toEqual(GROUP_LOCAL_IDS)
    for (const bid of GROUP_LOCAL_IDS) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.individualPhotos.some((p) => p.adopted)).toBe(false)
      expect(entry.groupPhotos.some((p) => p.adopted && p.url === entry.photo.url)).toBe(true)
    }
    const noPhotoIds = actualBuildings
      .filter((e) => e.individualPhotos.length === 0 && e.groupPhotos.length === 0)
      .map((e) => e.buildingId)
    expect(noPhotoIds).toEqual(NO_PHOTO_IDS)
    for (const bid of NO_PHOTO_IDS) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.photo.url).toBeNull()
      expect(entry.photo.status).toBe('写真なし（公開資料を調査済み）')
    }
    for (const bid of NON_BUILDING_IDS) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.individualPhotos).toEqual([])
      expect(entry.groupPhotos).toEqual([])
      expect(entry.photo.url).toBeNull()
      expect(entry.photo.status).toBe('写真対象外（非建物マーカー）')
    }

    const localWebpFiles = Object.keys(LOCAL_WEBP_GLOB)
      .map((key) => key.split('/').pop() ?? '')
      .sort()
    expect(localWebpFiles).toEqual(PHASE20_ALL_LOCAL_FILES_WITH_BUS)
    expect(localWebpFiles).toHaveLength(
      21 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_FILES.length + SHUTTLE_BUS_PHOTO_FILES.length,
    )
    for (const file of SHUTTLE_BUS_PHOTO_FILES) {
      expect(localWebpFiles).toContain(file)
    }
    expect(localWebpFiles).not.toContain('student-lounge-steps.webp')
    for (const file of PHASE19_AUTHORIZED_FILES) {
      expect(localWebpFiles).toContain(file)
    }
    const individualUrls = new Set(actualBuildings.flatMap((e) => e.individualPhotos.filter((p) => p.adopted).map((p) => p.url)))
    const groupUrls = new Set(actualBuildings.flatMap((e) => e.groupPhotos.filter((p) => p.adopted).map((p) => p.url)))
    const campusUrls = new Set((SFC_BUILDING_MASTER.meta.campusPhotos ?? []).filter((p) => p.adopted).map((p) => p.url))
    expect(individualUrls.size).toBe(16 + PHASE19_MANIFEST_PHOTOS.length)
    expect(groupUrls.size).toBe(3 + PHASE20_GROUP_FILES.length)
    expect(campusUrls.size).toBe(2)
    for (const url of [...individualUrls, ...groupUrls, ...campusUrls]) {
      expect(localWebpFiles).toContain(String(url).split('/').pop())
    }
    const recursiveKeys = Object.keys(ASSET_RECURSIVE_GLOB).map((k) => k.replace(/\\/g, '/'))
    expect(recursiveKeys.filter((k) => k.toLowerCase().endsWith('.webp'))).toHaveLength(
      21 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_FILES.length + SHUTTLE_BUS_PHOTO_FILES.length,
    )
    expect(recursiveKeys.some((k) => k.includes(LEGACY_TOKENS[4]) || k.includes('ai-reference'))).toBe(false)
    const scriptKeys = Object.keys(SCRIPT_GLOB).map((k) => k.replace(/\\/g, '/'))
    expect(scriptKeys.some((k) => k.includes(['/scripts/', 'phase15', '/'].join('')))).toBe(false)
  })

  it('Phase 16: B008の移設写真・B044の正しい学生ラウンジ写真・B041/B057の新規実写真を検証する', () => {
    const b008 = getBuildingMasterEntry('B008')!
    expect(b008.individualPhotos).toHaveLength(1)
    expect(b008.individualPhotos[0]).toMatchObject({
      id: 'delta-west-steps',
      category: 'individual_exterior',
      url: '/images/sfc-buildings/delta-west-steps.webp',
      originalUrl: 'https://live.staticflickr.com/3062/2874191668_3104662f1b_b.jpg',
      pageUrl: 'https://www.flickr.com/photos/wallslide/2874191668/',
      sourceUrl: 'https://www.flickr.com/photos/wallslide/2874191668/',
      title: 'Δ館（西棟） 外観（ガラスカーテンウォールと大階段）',
      author: 'Jeremy Hall',
      license: 'CC BY 2.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
      attribution: 'Jeremy Hall (wallslide) / Flickr / CC BY 2.0',
      checkedAt: '2026-12-23',
      adopted: true,
      rehosted: true,
      linkOnly: false,
      targetBuildingId: 'B008',
      targetConfidence: 'confirmed',
      identificationConfidence: 'high',
    })
    expect(b008.individualPhotos[0].notes).toContain('ユーザー明示指示')
    expect(b008.individualPhotos[0].notes).toContain('Δ館の階段')
    expect(b008.individualPhotos[0].notes).toContain('SFC30')
    expect(b008.groupPhotos.map((p) => p.id)).toEqual(['p13-B008-grp-01', 'p13-B008-grp-02'])
    expect(b008.groupPhotos.every((p) => p.linkOnly && !p.adopted)).toBe(true)
    expect(b008.photo).toMatchObject({
      url: '/images/sfc-buildings/delta-west-steps.webp',
      status: '写真あり（オープンライセンス採用）',
      sourceUrl: 'https://www.flickr.com/photos/wallslide/2874191668/',
      checkedAt: '2026-12-23',
      category: 'individual_exterior',
      license: 'CC BY 2.0',
      author: 'Jeremy Hall',
      attribution: 'Jeremy Hall (wallslide) / Flickr / CC BY 2.0',
      adoptedCount: 1,
      officialPagePhotoUrl: 'https://sfc30-web.sfc.keio.ac.jp/years-through-photographs/',
    })
    expect(b008.sourceRecords.find((s) => s.key === 'phase16-photo-delta-west-steps')).toMatchObject({
      name: 'Flickr: Δ館（西棟） 外観（Jeremy Hall / CC BY 2.0）',
      url: 'https://www.flickr.com/photos/wallslide/2874191668/',
      checkedAt: '2026-12-23',
      usedFor: '写真（CC BY 2.0）',
      reliability: 'secondary',
    })
    expect(JSON.stringify(b008)).not.toContain('学生ラウンジ')
    expect(JSON.stringify(b008)).not.toContain('student-lounge-steps')
    expect(buildings.filter((e) => JSON.stringify(e).includes('delta-west-steps')).map((e) => e.buildingId)).toEqual(['B008'])

    const b044 = getBuildingMasterEntry('B044')!
    expect(b044.individualPhotos.map((p) => p.id)).toEqual(['amenities-student-lounge', 'student-lounge-terrace'])
    expect(b044.individualPhotos[0]).toMatchObject({ linkOnly: true, adopted: false, url: null, category: 'individual_interior' })
    expect(b044.individualPhotos[1]).toMatchObject({
      id: 'student-lounge-terrace',
      url: '/images/sfc-buildings/student-lounge-terrace.webp',
      originalUrl: 'https://live.staticflickr.com/3155/2874189778_76aacfeef8_b.jpg',
      pageUrl: 'https://www.flickr.com/photos/wallslide/2874189778/',
      title: '学生ラウンジ 外観（サブウェイ区画・屋上鴨池テラス）',
      adopted: true,
      rehosted: true,
      linkOnly: false,
      targetBuildingId: 'B044',
      targetConfidence: 'confirmed',
      identificationConfidence: 'high',
      checkedAt: '2026-12-23',
    })
    expect(b044.groupPhotos.map((p) => p.id)).toEqual(['p13-B044-grp-01'])
    expect(b044.photo.url).toBe('/images/sfc-buildings/student-lounge-terrace.webp')
    expect(b044.officialPhotoPageUrl).toBe('https://www.keio.ac.jp/ja/sfc/amenities/')
    expect(JSON.stringify(b044)).not.toContain('student-lounge-steps')
    expect(JSON.stringify(b044)).not.toContain('2874191668')
    expect(buildings.filter((e) => JSON.stringify(e).includes('2874191668')).map((e) => e.buildingId)).toEqual(['B008'])

    const b041 = getBuildingMasterEntry('B041')!
    expect(b041.individualPhotos[0]).toMatchObject({
      id: 'mu-media-center',
      category: 'individual_exterior',
      url: '/images/sfc-buildings/mu-media-center.webp',
      originalUrl: 'https://live.staticflickr.com/3080/2873358129_99c0d6f0ab_b.jpg',
      pageUrl: 'https://www.flickr.com/photos/wallslide/2873358129/',
      title: 'Μ館（メディアセンター）外観',
      author: 'Jeremy Hall',
      license: 'CC BY 2.0',
      adopted: true,
      rehosted: true,
      linkOnly: false,
      targetBuildingId: 'B041',
      targetConfidence: 'confirmed',
      identificationConfidence: 'high',
      checkedAt: '2026-12-23',
    })
    expect(b041.individualPhotos).toHaveLength(11)
    expect(b041.groupPhotos).toHaveLength(3)
    expect(b041.officialPhotoPageUrl).toBe('https://www.lib.keio.ac.jp/sfc/about/index.html')
    expect(b041.sourceRecords.find((s) => s.key === 'phase16-photo-mu-media-center')).toMatchObject({
      name: 'Flickr: Μ館（メディアセンター）外観（Jeremy Hall / CC BY 2.0）',
      url: 'https://www.flickr.com/photos/wallslide/2873358129/',
      usedFor: '写真（CC BY 2.0）',
      reliability: 'secondary',
    })

    const b057 = getBuildingMasterEntry('B057')!
    expect(b057.individualPhotos[0]).toMatchObject({
      id: 'alpha-main-stairs',
      category: 'individual_exterior',
      url: '/images/sfc-buildings/alpha-main-stairs.webp',
      originalUrl: 'https://live.staticflickr.com/3136/2873356153_5b8550cd91_b.jpg',
      pageUrl: 'https://www.flickr.com/photos/wallslide/2873356153/',
      title: 'α館（本館）正面大階段と校舎外観',
      author: 'Jeremy Hall',
      license: 'CC BY 2.0',
      adopted: true,
      rehosted: true,
      linkOnly: false,
      targetBuildingId: 'B057',
      targetConfidence: 'confirmed',
      identificationConfidence: 'high',
      checkedAt: '2026-12-23',
    })
    expect(b057.individualPhotos.map((p) => p.id)).toEqual(['alpha-main-stairs', 'P14-B057-01', 'P14-B057-02'])
    expect(b057.sourceRecords.find((s) => s.key === 'phase16-photo-alpha-main-stairs')).toMatchObject({
      name: 'Flickr: α館（本館）正面大階段と校舎外観（Jeremy Hall / CC BY 2.0）',
      url: 'https://www.flickr.com/photos/wallslide/2873356153/',
      usedFor: '写真（CC BY 2.0）',
      reliability: 'secondary',
    })
  })

  it('Phase 16/19: 写真モード件数を計算値と一致させ、source/sourceRecordsとATTRIBUTIONの整合を確認する', () => {
    const modeOf = (entry: (typeof buildings)[number]): string => {
      if (NON_BUILDING_IDS.includes(entry.buildingId)) return 'non_building'
      if (entry.photo.url && entry.individualPhotos.some((p) => p.adopted && p.url === entry.photo.url)) return 'local_image'
      if (entry.photo.url && entry.groupPhotos.some((p) => p.adopted && p.url === entry.photo.url)) return 'group_local_image'
      if (entry.individualPhotos.some((p) => p.targetConfidence !== 'provisional')) return 'official_photo_link'
      if (entry.groupPhotos.some((p) => p.targetConfidence !== 'provisional')) return 'group_photo_link'
      return 'no_photo'
    }
    const tally: Record<string, number> = {
      local_image: 0,
      group_local_image: 0,
      official_photo_link: 0,
      group_photo_link: 0,
      no_photo: 0,
      non_building: 0,
    }
    for (const entry of buildings) {
      const mode = modeOf(entry)
      tally[mode] = (tally[mode] ?? 0) + 1
    }
    const authorizedCount = PHASE19_AUTHORIZED_IDS.length
    expect(tally).toEqual({
      local_image: 8 + authorizedCount,
      group_local_image: 15 + PHASE20_GROUP_IDS.length,
      official_photo_link: 20 - authorizedCount,
      group_photo_link: 11 - PHASE20_GROUP_IDS.length,
      no_photo: 19,
      non_building: 7,
    })
    expect(SFC_BUILDING_MASTER.meta.counts.photoModeCounts).toEqual(tally)
    expect(SFC_BUILDING_MASTER.meta.photoSummary!.photoModeCounts).toEqual(tally)
    for (const bid of ['B008', 'B041', 'B044', 'B057']) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.panelData.individualPhotoCount).toBe(entry.individualPhotos.length)
      const sourceNames = entry.sources.map((s) => s.name)
      expect(new Set(sourceNames).size).toBe(sourceNames.length)
      const recordNames = entry.sourceRecords.map((s) => s.name)
      expect([...new Set(recordNames)].sort()).toEqual([...new Set(sourceNames)].sort())
      for (const record of entry.sourceRecords) {
        expect(record.name.length).toBeGreaterThan(0)
        expect(typeof record.usedFor).toBe('string')
        expect(record.usedFor.length).toBeGreaterThan(0)
      }
    }
    for (const bid of PHASE19_AUTHORIZED_IDS) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.panelData.individualPhotoCount).toBe(entry.individualPhotos.filter((p) => p.adopted && p.url).length)
      const sourceNames = entry.sources.map((s) => s.name)
      expect(new Set(sourceNames).size).toBe(sourceNames.length)
      const recordNames = entry.sourceRecords.map((s) => s.name)
      expect([...new Set(recordNames)].sort()).toEqual([...new Set(sourceNames)].sort())
      const phase19Record = entry.sourceRecords.find((s) => s.key === `phase19-photo-${bid}`)
      expect(phase19Record).toMatchObject({
        name: `Phase 19 権利者許可（ユーザー申告）: ${entry.displayName}`,
        checkedAt: PHASE19_DATE,
        usedFor: '写真（権利者許可・ユーザー申告・ローカルWebP採用）',
      })
      expect(entry.sources.some((s) => s.name === phase19Record!.name)).toBe(true)
      expect(entry.sourceRecords.some((s) => s.key === 'phase19-photo-' + bid)).toBe(true)
    }
    const attribution = attributionRaw
    for (const token of LEGACY_TOKENS) {
      expect(attribution).not.toContain(token)
    }
    expect(attribution).not.toContain('student-lounge-steps')
    for (const file of PHASE19_ALL_LOCAL_FILES) {
      expect(attribution).toContain(`\`${file}\``)
    }
    for (const file of PHASE20_GROUP_FILES) {
      expect(attribution).toContain(`\`${file}\``)
    }
    expect(attribution).toContain(PHASE20_LICENSE)
    expect(attribution).toContain('delta-west-steps.webp')
    expect(attribution).toContain('Δ館（西棟） 外観（ガラスカーテンウォールと大階段）')
    expect(attribution).toContain('student-lounge-terrace.webp')
    expect(attribution).toContain('mu-media-center.webp')
    expect(attribution).toContain('alpha-main-stairs.webp')
    expect(attribution).toContain('2874191668')
    expect(attribution).toContain('2874189778')
    expect(attribution).toContain('2873358129')
    expect(attribution).toContain('2873356153')
    expect(attribution).toContain('2026-12-23')
    expect(attribution).toContain('21点')
    expect(attribution).toContain('16点')
    expect(attribution).toContain('Phase 19')
    expect(attribution).toContain(`${21 + PHASE19_MANIFEST_PHOTOS.length + PHASE20_GROUP_FILES.length}点`)
    expect(attribution).toContain(`${16 + PHASE19_MANIFEST_PHOTOS.length}点`)
    expect(attribution).toContain('31点')
    expect(attribution).toContain('権利者許可')
    expect(attribution).toContain(PHASE19_PERMISSION_STATUS)
    expect(attribution).toContain(PHASE19_PERMISSION_VERIFICATION)
    expect(attribution).toContain(PHASE19_LICENSE)
    expect(attribution).toContain(PHASE19_PERMISSION_DECLARATION)
    expect(attribution).toContain('p13-B071-ind-01')
    expect(attribution).toContain('p13-B080-ind-02')
    for (const photo of PHASE19_MANIFEST_PHOTOS) {
      expect(attribution).toContain(`\`${photo.file}\``)
      expect(attribution).toContain(photo.title)
      expect(attribution).toContain(photo.originalAuthor)
      expect(attribution).toContain(photo.sourcePageUrl)
    }
  })

  it('Phase 19: 権利者許可（ユーザー申告）の公式・第三者写真31点を20棟の個別レコードへ統合し、スキップ2件と暫定・施設群を変更しない', () => {
    const permissionRecords: string[] = []
    const authorizedByBuilding = new Map<string, typeof PHASE19_MANIFEST_PHOTOS>()
    for (const photo of PHASE19_MANIFEST_PHOTOS) {
      const entry = getBuildingMasterEntry(photo.buildingId)!
      const record = entry.individualPhotos.find((p) => p.id === photo.recordId)!
      expect(record).toBeTruthy()
      expect(record).toMatchObject({
        id: photo.recordId,
        category: photo.category,
        url: photo.path,
        adopted: true,
        rehosted: true,
        linkOnly: false,
        license: PHASE19_LICENSE,
        licenseUrl: null,
        attribution: photo.attribution,
        checkedAt: PHASE19_DATE,
        targetBuildingId: photo.buildingId,
        targetConfidence: 'confirmed',
        permissionStatus: PHASE19_PERMISSION_STATUS,
        originalUrl: photo.originalUrl,
        pageUrl: photo.sourcePageUrl,
        sourceUrl: photo.sourceUrl,
        title: photo.title,
        author: photo.originalAuthor,
      })
      expect(record.notes).toContain(PHASE19_PERMISSION_NOTE)
      expect(record.notes).toContain(photo.notes)
      expect(record.notes).not.toBe('')
      expect(record.attribution).toBe(photo.attribution)
      expect(record.attribution).not.toContain('出典')
      expect(record.license).not.toContain('出典')
      expect(photo.attribution).not.toContain('出典')
      expect(photo.attribution.length).toBeGreaterThan(0)
      if (photo.originalAttribution === '慶應義塾大学ほか出典元（写真はリンク先で閲覧）') {
        expect(photo.attribution).toBe('慶應義塾大学')
      }
      for (const field of [record.license, record.attribution, record.url ?? '']) {
        expect(field).not.toContain('リンクのみ')
        expect(field).not.toContain('リンク先')
        expect(field).not.toContain('ローカル複製なし')
        expect(field).not.toContain('公式ページで写真を確認可能')
      }
      expect(Object.keys(LOCAL_WEBP_GLOB).some((key) => key.endsWith(`/${photo.file}`))).toBe(true)
      permissionRecords.push(`${photo.buildingId}|${photo.recordId}`)
      if (!authorizedByBuilding.has(photo.buildingId)) authorizedByBuilding.set(photo.buildingId, [])
      authorizedByBuilding.get(photo.buildingId)!.push(photo)
    }
    expect(PHASE19_MANIFEST_PHOTOS).toHaveLength(31)
    expect([...authorizedByBuilding.keys()].sort()).toEqual(EXPECTED_AUTHORIZED_IDS)
    expect(new Set(PHASE19_MANIFEST_PHOTOS.map((p) => p.file)).size).toBe(31)
    expect(PHASE19_MANIFEST_PHOTOS.every((p) => p.permissionStatus === PHASE19_PERMISSION_STATUS)).toBe(true)
    expect(PHASE19_MANIFEST_PHOTOS.every((p) => p.permissionVerification === PHASE19_PERMISSION_VERIFICATION)).toBe(true)
    expect(PHASE19_MANIFEST_PHOTOS.every((p) => p.permissionEvidence === PHASE19_PERMISSION_DECLARATION)).toBe(true)
    expect(PHASE19_MANIFEST_PHOTOS.every((p) => p.license === PHASE19_LICENSE)).toBe(true)
    expect(PHASE19_MANIFEST_PHOTOS.every((p) => !p.attribution.includes('出典'))).toBe(true)
    // 元表記「慶應義塾大学ほか出典元」は参考として保持し、表示用帰属からは除外する。
    const normalizedFromKeioSource = PHASE19_MANIFEST_PHOTOS.filter(
      (p) => p.originalAttribution === '慶應義塾大学ほか出典元（写真はリンク先で閲覧）',
    )
    expect(normalizedFromKeioSource.map((p) => `${p.buildingId}|${p.recordId}`)).toEqual([
      'B030|p13-B030-ind-01',
      'B030|p13-B030-ind-02',
      'B034|p13-B034-ind-01',
      'B034|p13-B034-ind-02',
      'B040|p13-B040-ind-01',
      'B040|p13-B040-ind-02',
      'B045|p13-B045-ind-01',
      'B076|p13-B076-ind-01',
      'B080|p13-B080-ind-01',
    ])
    expect(normalizedFromKeioSource.every((p) => p.attribution === '慶應義塾大学')).toBe(true)
    expect(normalizedFromKeioSource.every((p) => p.originalAttribution.includes('慶應義塾大学ほか出典元'))).toBe(true)
    expect(PHASE19_SKIPPED_KEYS).toEqual(['B071|p13-B071-ind-01', 'B080|p13-B080-ind-02'])

    // 全80棟: ローカル採用写真の帰属・ライセンス（記録/サマリー/画像メタ）に 出典 を含めない。
    for (const entry of buildings) {
      const localPhotoMode =
        (entry.photo.url &&
          entry.individualPhotos.some((p) => p.adopted && p.url === entry.photo.url)) ||
        (entry.photo.url && entry.groupPhotos.some((p) => p.adopted && p.url === entry.photo.url))
      for (const record of [...entry.individualPhotos, ...entry.groupPhotos]) {
        if (!record.adopted) continue
        expect(String(record.attribution ?? '')).not.toContain('出典')
        expect(String(record.license ?? '')).not.toContain('出典')
      }
      if (localPhotoMode) {
        expect(String(entry.photo.attribution ?? '')).not.toContain('出典')
        expect(String(entry.photo.license ?? '')).not.toContain('出典')
        expect(String(entry.imageAttribution ?? '')).not.toContain('出典')
        expect(String(entry.imageLicense ?? '')).not.toContain('出典')
      }
    }
    for (const bid of ['B030', 'B034', 'B040', 'B045', 'B076']) {
      const entry = getBuildingMasterEntry(bid)!
      expect(entry.photo.attribution).toBe('慶應義塾大学')
      expect(entry.imageAttribution).toBe('慶應義塾大学')
      expect(entry.photo.attribution).not.toContain('出典')
      expect(entry.photo.license).not.toContain('出典')
    }
    const b080 = getBuildingMasterEntry('B080')!
    expect(b080.photo.attribution).toBe('慶應義塾大学公式サイト')
    expect(b080.individualPhotos.find((p) => p.id === 'p13-B080-ind-01')!.attribution).toBe('慶應義塾大学')
    expect(b080.individualPhotos.filter((p) => p.adopted).every((p) => !String(p.attribution).includes('出典'))).toBe(true)

    // 全31件だけが permissionStatus を持ち、施設群写真・オープンライセンス写真には付かない。
    for (const entry of buildings) {
      for (const record of entry.individualPhotos) {
        if (record.permissionStatus !== undefined) {
          expect(record.permissionStatus).toBe(PHASE19_PERMISSION_STATUS)
          expect(record.license).toBe(PHASE19_LICENSE)
          expect(record.adopted).toBe(true)
          expect(permissionRecords).toContain(`${entry.buildingId}|${record.id}`)
        } else if (record.adopted) {
          expect(record.license).not.toBe(PHASE19_LICENSE)
          expect(record.license).not.toBe(PHASE20_LICENSE)
        }
      }
      for (const groupRecord of entry.groupPhotos) {
        if (groupRecord.permissionStatus !== undefined) {
          // 2026-12-25追加の施設群写真10件のみ権利者許可を許可する
          expect(PHASE20_GROUP_IDS).toContain(entry.buildingId)
          expect(groupRecord.permissionStatus).toBe(PHASE19_PERMISSION_STATUS)
          expect(groupRecord.license).toBe(PHASE20_LICENSE)
          expect(groupRecord.adopted).toBe(true)
          expect(groupRecord.notes).toContain(PHASE20_PERMISSION_NOTE)
        } else {
          expect(groupRecord.license).not.toBe(PHASE19_LICENSE)
          expect(groupRecord.license).not.toBe(PHASE20_LICENSE)
        }
      }
    }
    expect([...new Set(permissionRecords)].sort()).toEqual(
      PHASE19_MANIFEST_PHOTOS.map((p) => `${p.buildingId}|${p.recordId}`).sort(),
    )

    // 対象20棟のサマリー・画像メタ・ギャラリー件数・個別写真モード
    for (const bid of EXPECTED_AUTHORIZED_IDS) {
      const entry = getBuildingMasterEntry(bid)!
      const photos = authorizedByBuilding.get(bid)!
      const adopted = entry.individualPhotos.filter((p) => p.adopted && p.url)
      expect(adopted).toHaveLength(photos.length)
      expect(adopted.map((p) => p.url)).toEqual(photos.map((p) => p.path))
      expect(entry.photo.url).toBe(photos[0].path)
      expect(entry.photo.status).toBe('写真あり（権利者許可採用）')
      expect(entry.photo.checkedAt).toBe(PHASE19_DATE)
      expect(entry.photo.license).toBe(PHASE19_LICENSE)
      expect(entry.photo.author).toBe(photos[0].originalAuthor)
      expect(entry.photo.attribution).toBe(photos[0].attribution)
      expect(entry.photo.category).toBe(photos[0].category)
      expect(entry.photo.sourceUrl).toBe(photos[0].sourceUrl)
      expect(entry.photo.adoptedCount).toBe(photos.length)
      expect(entry.photo.officialPagePhotoUrl).toBeTruthy()
      expect(entry.photo.category).not.toContain('facility_group')
      expect(entry.photo.category).not.toContain('campus_overview')
      for (const field of [entry.photo.status, entry.photo.license, entry.photo.attribution]) {
        expect(String(field)).not.toContain('公式ページで写真を確認可能')
        expect(String(field)).not.toContain('リンクのみ')
        expect(String(field)).not.toContain('ローカル複製なし')
        expect(String(field)).not.toContain('リンク先')
      }
      expect(entry.imageLicense).toBe(PHASE19_LICENSE)
      expect(entry.imageAuthor).toBe(photos[0].originalAuthor)
      expect(entry.imageAttribution).toBe(photos[0].attribution)
      expect(entry.panelData.individualPhotoCount).toBe(photos.length)
      expect(entry.panelData.groupPhotoCount).toBe(entry.groupPhotos.length)
      expect(entry.groupPhotos.every((p) => !p.adopted)).toBe(true)
      // 同じ source/sourceRecords の名称が一致
      const sourceNames = [...new Set(entry.sources.map((s) => s.name))].sort()
      const recordNames = [...new Set(entry.sourceRecords.map((s) => s.name))].sort()
      expect(sourceNames).toEqual(recordNames)
    }

    // PDFのみ・URLなしの確認済み2件はリンクのみのまま、暫定2件も不変。
    for (const [bid, id] of [['B071', 'p13-B071-ind-01'], ['B080', 'p13-B080-ind-02']] as const) {
      const record = getBuildingMasterEntry(bid)!.individualPhotos.find((p) => p.id === id)!
      expect(record).toMatchObject({
        targetConfidence: 'confirmed', adopted: false, rehosted: false, linkOnly: true, url: null,
      })
      expect(record.permissionStatus).toBeUndefined()
      expect(record.license).not.toBe(PHASE19_LICENSE)
      expect(record.pageUrl).toMatch(/^https:\/\//)
      expect(getBuildingMasterEntry(bid)!.photo.url).toBe(`/images/sfc-buildings/official-${bid}-1.webp`)
    }
    expect(getBuildingMasterEntry('B016')!.individualPhotos.find((p) => p.id === 'amenities-sfc-cafeteria')).toMatchObject({
      targetConfidence: 'provisional', adopted: false, linkOnly: true, url: null,
    })
    expect(getBuildingMasterEntry('B066')!.individualPhotos.find((p) => p.id === 'p13-B066-ind-01')).toMatchObject({
      targetConfidence: 'provisional', adopted: false, linkOnly: true, url: null,
    })

    // B076 はPDF抽出の検証済み画像を採用し、抽出根拠を記録。
    const b076 = getBuildingMasterEntry('B076')!
    const b076Record = b076.individualPhotos.find((p) => p.id === 'p13-B076-ind-01')!
    expect(b076Record).toMatchObject({
      url: '/images/sfc-buildings/official-B076-1.webp',
      adopted: true,
      linkOnly: false,
      permissionStatus: PHASE19_PERMISSION_STATUS,
      license: PHASE19_LICENSE,
      originalUrl: null,
      pageUrl: 'https://www.art-c.keio.ac.jp/site/assets/files/10985/artlet64.pdf',
      targetBuildingId: 'B076',
    })
    expect(b076Record.notes).toContain('抽出')
    expect(b076Record.notes).toContain(PHASE19_PERMISSION_NOTE)
    expect(b076.photo).toMatchObject({
      url: '/images/sfc-buildings/official-B076-1.webp',
      status: '写真あり（権利者許可採用）',
      license: PHASE19_LICENSE,
      adoptedCount: 1,
    })
    expect(b076.individualPhotos).toHaveLength(1)
    expect(b076.groupPhotos).toHaveLength(0)
  })
  it('2026-12-25: 写真のない10棟に公式施設群写真を追加し、B009（出典到達不可）とB004（写真なし）は不変', () => {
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
      const entry = getBuildingMasterEntry(bid)!
      const url = `/images/sfc-buildings/${file}`
      expect(entry.photo).toMatchObject({
        url,
        status: '施設群写真あり（権利者許可採用・個別建物写真なし）',
        license: PHASE20_LICENSE,
        checkedAt: PHASE20_DATE,
        adoptedCount: 1,
      })
      expect(entry.imageLicense).toBe(PHASE20_LICENSE)
      const adopted = entry.groupPhotos.filter((p) => p.adopted)
      expect(adopted).toHaveLength(1)
      expect(adopted[0]).toMatchObject({
        url, adopted: true, rehosted: true, linkOnly: false,
        license: PHASE20_LICENSE, permissionStatus: PHASE19_PERMISSION_STATUS,
        checkedAt: PHASE20_DATE,
      })
      expect(adopted[0].notes).toContain(PHASE20_PERMISSION_NOTE)
      expect(adopted[0].attribution).not.toContain('出典')
      expect(adopted[0].attribution).not.toContain('リンク先')
      expect(entry.photo.attribution).toBe(adopted[0].attribution)
      expect(entry.photo.sourceUrl).toBe(adopted[0].sourceUrl)
      expect(Object.keys(LOCAL_WEBP_GLOB).some((k) => k.endsWith(`/${file}`))).toBe(true)
    }
    // B009: 出典ホスト (sfc30-web) へ到達できずアーカイブにも画像がないため未採用のまま
    const b009 = getBuildingMasterEntry('B009')!
    expect(b009.photo.url).toBeNull()
    expect(b009.groupPhotos.every((p) => !p.adopted && p.linkOnly)).toBe(true)
    // 対照: 従来から写真なしのB004は不変
    const b004 = getBuildingMasterEntry('B004')!
    expect(b004.photo.url).toBeNull()
    expect(b004.photo.status).toBe('写真なし（公開資料を調査済み）')
  })

})
