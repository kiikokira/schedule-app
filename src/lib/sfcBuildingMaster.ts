// Phase 11: SFC 全80棟の公式ビルディングマスター。
// 原本 `sfcBuildingMaster.json` は公式キャンパスマップ・2023バリアフリーマップ全5ページ・
// 2026 SFC GUIDE・各公式施設ページ・オープンライセンス写真の調査結果を統合したもの。
// production map JSON は変更しない。B### は開発用の建物IDであり、公式名称・表示名として表示しない。

import raw from './sfcBuildingMaster.json'

export type ConfirmationStatus = 'confirmed' | 'provisional' | 'unconfirmed'
export type FieldConfidence = 'confirmed' | 'group_confirmed' | 'provisional' | 'unavailable'
export type BuildingPhotoCategory =
  | 'individual_exterior'
  | 'individual_interior'
  | 'facility_group_photo'
  | 'shared_facility_photo'
  | 'campus_overview_photo'

export type BuildingEntityCategory =
  | 'standalone_building'
  | 'building_part'
  | 'corridor'
  | 'ancillary_structure'
  | 'facility_group_component'
  | 'non_building_marker'
  | 'unknown'

export const BUILDING_ENTITY_CATEGORY_LABELS: Readonly<Record<BuildingEntityCategory, string>> = Object.freeze({
  standalone_building: '独立した建物',
  building_part: '建物の一部・区画',
  corridor: '渡り廊下・通路状構造',
  ancillary_structure: '付属施設',
  facility_group_component: '施設群の構成要素',
  non_building_marker: '非建物マーカー',
  unknown: '分類未確定',
})

/** @deprecated Phase 9 では ConfirmationStatus を使用する。 */
export type BuildingMasterStatus = ConfirmationStatus

export type BuildingCandidateFacility = {
  officialName: string
  stableFacilityId: string
  phase2eStatus: string
}

export type BuildingMasterLabel = {
  text: string
  x: number
  y: number
}

export type BuildingMasterFacilityLabel = BuildingMasterLabel & {
  overview: boolean
}

export type BuildingPhotoRecord = {
  id: string
  category: BuildingPhotoCategory
  /** ローカルに採用・最適化した画像のパス。公式リンクのみの場合は null。 */
  url: string | null
  originalUrl: string | null
  pageUrl: string | null
  sourceUrl: string
  title: string
  author: string | null
  license: string
  licenseUrl?: string | null
  attribution: string
  checkedAt: string
  /** ローカルへ複製・採用した写真のみ true。 */
  adopted: boolean
  rehosted: boolean
  linkOnly: boolean
  targetBuildingId?: string
  targetConfidence?: 'confirmed' | 'group' | 'campus' | 'provisional'
  identificationConfidence?: string
  facilityGroupId?: string
  notes?: string
  /** Phase 19: 権利者許可（ユーザー申告）で採用した写真の権利状態。 */
  permissionStatus?: string
}

export type BuildingMasterPhoto = {
  url: string | null
  status: string
  sourceUrl: string | null
  checkedAt: string
  category?: BuildingPhotoCategory | null
  license?: string | null
  author?: string | null
  attribution?: string | null
  adoptedCount?: number
  officialPagePhotoUrl?: string | null
}

export type BuildingMasterSource = {
  name: string
  url?: string
  file?: string
  page?: string
  checkedAt: string
  usedFor?: string
}

export type BuildingSourceRecord = {
  key: string | null
  name: string
  url?: string
  file?: string
  page?: string
  checkedAt: string
  usedFor: string
  reliability: 'primary' | 'secondary_official' | 'secondary' | 'open_license' | 'internal_audit'
}

export type BuildingFloorsInfo = {
  value: string
  confidence: FieldConfidence
}

export type BuildingLabelData = {
  text: string
  x: number
  y: number
  kind: 'official' | 'candidate' | 'positional' | 'non-building'
  isFormalName: boolean
  unique: boolean
}

export type BuildingPanelData = {
  title: string
  statusLabel: string
  scope: 'individual' | 'group' | 'none'
  hasGroupOverview: boolean
  hasIndividualOverview: boolean
  hasGroupEquipment: boolean
  hasIndividualEquipment: boolean
  individualPhotoCount: number
  groupPhotoCount: number
  hasOfficialPhotoLink: boolean
  officialPhotoPageUrl: string | null
  informationStatus: string
}

export type BuildingFieldConfidence = {
  name: FieldConfidence
  overview: FieldConfidence
  floors: FieldConfidence
  equipment: FieldConfidence
  photo: FieldConfidence
  officialUrl: FieldConfidence
  sources: FieldConfidence
}

export type BuildingMasterEntry = {
  buildingId: string
  polygonId: string
  polygonIds: string[]
  roofContourIds: string[]
  officialName: string | null
  displayName: string
  reading: string
  candidateNames: BuildingCandidateFacility[]
  historicalCandidateNames: string[]
  rejectedCandidateNames: string[]
  aliases: string[]
  officialFacilityNumber: string | null
  stableFacilityId: string | null
  map2023MarkerNumber: number | null
  confirmationStatus: ConfirmationStatus
  confidence: string
  geometryConfidence: string
  buildingType: string
  /** Phase 12: 地図エンティティの分類（建物・付属部分・渡り廊下・非建物マーカー等）。 */
  entityCategory: BuildingEntityCategory
  entityCategoryLabel: string
  classificationStatus: FieldConfidence
  classificationBasis: string
  classificationCheckedAt: string
  facilityGroupId: string
  facilityGroupName: string
  individualOverview: string
  groupOverview: string
  overviewScope: 'individual' | 'group' | 'none'
  overviewStatus: FieldConfidence
  overview: string
  floors: string
  floorsInfo: BuildingFloorsInfo
  individualEquipment: string[]
  groupEquipment: string[]
  equipmentScope: 'individual' | 'group' | 'none'
  equipmentStatus: FieldConfidence
  equipmentScopeBasis: string
  equipment: string
  heightDisplay: string
  photo: BuildingMasterPhoto
  individualPhotos: BuildingPhotoRecord[]
  groupPhotos: BuildingPhotoRecord[]
  officialPhotoPageUrl: string | null
  imageLicense: string | null
  imageAuthor: string | null
  imageAttribution: string | null
  officialUrl: string | null
  additionalUrls: string[]
  relatedOfficialUrls: string[]
  sources: BuildingMasterSource[]
  sourceRecords: BuildingSourceRecord[]
  checkedAt: string
  evidence: string[]
  historicalEvidence: string[]
  sourceUrls: string[]
  sourceFiles: string[]
  confirmationDate: string | null
  mismatches: string[]
  surveyStatus: string | null
  researchDisposition: 'confirmed-name' | 'non-building-marker' | 'positional-label'
  fieldConfidence: BuildingFieldConfidence
  label: BuildingMasterLabel
  labelData: BuildingLabelData
  panelData: BuildingPanelData
  panelEnabled: true
}

export type BuildingMasterData = {
  meta: {
    phase: string
    version: string
    generatedAt: string
    sourceMap: string
    sourceMapSha256: string
    productionMapModified: boolean
    counts: {
      buildingsTotal: number
      confirmed: number
      provisional: number
      unconfirmed: number
      labelsAssigned: number
      panelsEnabled: number
      photosAdded: number
      [key: string]: number
    }
    floorsStatusCounts?: Record<string, number>
    photoSummary?: { photoModeCounts?: Record<string, number>; [key: string]: unknown }
    phase12Summary?: {
      equipmentScopeMismatchesResolved?: number
      equipmentScopeMismatchesRemaining?: number
      [key: string]: unknown
    }
    phase16Summary?: {
      [key: string]: unknown
    }
    phase19Summary?: {
      [key: string]: unknown
    }
    campusPhotos?: BuildingPhotoRecord[]
    [key: string]: unknown
  }
  buildings: BuildingMasterEntry[]
  facilities: {
    stableFacilityId: string
    officialName: string
    officialFacilityNumber: string
    map2023MarkerNumber: number | null
    label: BuildingMasterFacilityLabel
  }[]
}

export const SFC_BUILDING_MASTER = raw as unknown as BuildingMasterData

const byBid = new Map<string, BuildingMasterEntry>(
  SFC_BUILDING_MASTER.buildings.map((entry) => [entry.buildingId, entry]),
)

export const CONFIRMED_BUILDING_FACILITIES: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    SFC_BUILDING_MASTER.buildings
      .filter((entry) => entry.confirmationStatus === 'confirmed' && entry.stableFacilityId !== null)
      .map((entry) => [entry.buildingId, entry.stableFacilityId as string]),
  ),
)

export const CONFIRMED_FACILITY_ENTRIES: Readonly<Record<string, BuildingMasterEntry>> = Object.freeze(
  Object.fromEntries(
    SFC_BUILDING_MASTER.buildings
      .filter((entry) => entry.confirmationStatus === 'confirmed' && entry.stableFacilityId !== null)
      .map((entry) => [entry.stableFacilityId as string, entry]),
  ),
)

export const CONFIRMED_FACILITY_NAMES: Readonly<Record<string, string>> = Object.freeze(
  Object.fromEntries(
    Object.entries(CONFIRMED_FACILITY_ENTRIES).map(([facilityId, entry]) => [
      facilityId,
      entry.officialName as string,
    ]),
  ),
)

export function getBuildingMasterEntry(bid: string): BuildingMasterEntry | null {
  return byBid.get(bid) ?? null
}

export function getConfirmedFacilityEntry(facilityId: string): BuildingMasterEntry | null {
  return CONFIRMED_FACILITY_ENTRIES[facilityId] ?? null
}

export function getBuildingMasterStatus(bid: string): ConfirmationStatus | null {
  return byBid.get(bid)?.confirmationStatus ?? null
}

export function getConfirmedFacilityLabelEntries(): {
  facilityId: string
  label: BuildingMasterFacilityLabel
}[] {
  return SFC_BUILDING_MASTER.facilities
    .filter((facility) => Object.prototype.hasOwnProperty.call(CONFIRMED_FACILITY_NAMES, facility.stableFacilityId))
    .map((facility) => ({ facilityId: facility.stableFacilityId, label: facility.label }))
}

export function getAllBuildingLabelEntries(): {
  buildingId: string
  displayName: string
  confirmationStatus: ConfirmationStatus
  label: BuildingMasterLabel
}[] {
  return SFC_BUILDING_MASTER.buildings.map((entry) => ({
    buildingId: entry.buildingId,
    displayName: entry.displayName,
    confirmationStatus: entry.confirmationStatus,
    label: entry.label,
  }))
}
