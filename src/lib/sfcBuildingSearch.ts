// Phase 11: 全80棟の建物検索。
// 正式名称・表示名・読み方・別名・候補名称・所属施設/エリア名を対象とする。
// 内部ID（B###）・内部スコアは検索対象にしない。候補の配列順は有力順ではない。

import {
  SFC_BUILDING_MASTER,
  type BuildingMasterEntry,
  type ConfirmationStatus,
} from './sfcBuildingMaster'

export type BuildingSearchField =
  | 'officialName'
  | 'displayName'
  | 'reading'
  | 'alias'
  | 'candidateName'
  | 'facilityGroupName'

export type BuildingSearchHit = {
  buildingId: string
  displayName: string
  officialName: string | null
  confirmationStatus: ConfirmationStatus
  reading: string
  aliases: string[]
  candidateNames: string[]
  facilityGroupName: string
  buildingType: string
  entityCategory: BuildingMasterEntry['entityCategory']
  entityCategoryLabel: string
  matchedFields: BuildingSearchField[]
  matchedCandidateNames: string[]
  matchedAliases: string[]
}

const STATUS_ORDER: Readonly<Record<ConfirmationStatus, number>> = {
  confirmed: 0,
  provisional: 1,
  unconfirmed: 2,
}

function normalize(value: string): string {
  return value.normalize('NFKC').toLowerCase().trim()
}

function compareStable(a: BuildingMasterEntry, b: BuildingMasterEntry): number {
  const byStatus = STATUS_ORDER[a.confirmationStatus] - STATUS_ORDER[b.confirmationStatus]
  if (byStatus !== 0) return byStatus
  return a.buildingId < b.buildingId ? -1 : a.buildingId > b.buildingId ? 1 : 0
}

function toHit(
  entry: BuildingMasterEntry,
  matchedFields: BuildingSearchField[],
  matchedCandidateNames: string[],
  matchedAliases: string[],
): BuildingSearchHit {
  return {
    buildingId: entry.buildingId,
    displayName: entry.displayName,
    officialName: entry.officialName,
    confirmationStatus: entry.confirmationStatus,
    reading: entry.reading,
    aliases: entry.aliases,
    candidateNames: entry.candidateNames.map((c) => c.officialName),
    facilityGroupName: entry.facilityGroupName,
    buildingType: entry.buildingType,
    entityCategory: entry.entityCategory,
    entityCategoryLabel: entry.entityCategoryLabel,
    matchedFields,
    matchedCandidateNames,
    matchedAliases,
  }
}

/**
 * 建物を検索する。
 * - 空・空白のみのクエリは全80棟を confirmed → provisional → unconfirmed → buildingId 昇順で返す。
 * - 通常クエリは NFKC 正規化 + 小文字化 + trim した上で、officialName / displayName /
 *   reading / aliases / candidateNames / facilityGroupName の部分一致を調べる。
 *   内部ID B### は対象外。
 * - 候補名称の配列順は有力順ではないため、結果順は常に安定順（status → buildingId）。
 */
export function searchBuildings(
  query: string,
  buildings: readonly BuildingMasterEntry[] = SFC_BUILDING_MASTER.buildings,
): BuildingSearchHit[] {
  const sorted = [...buildings].sort(compareStable)
  const q = normalize(query)

  if (q.length === 0) {
    return sorted.map((entry) => toHit(entry, [], [], []))
  }

  const hits: BuildingSearchHit[] = []
  for (const entry of sorted) {
    const matchedFields: BuildingSearchField[] = []
    const matchedCandidateNames: string[] = []
    const matchedAliases: string[] = []

    if (entry.officialName !== null && normalize(entry.officialName).includes(q)) {
      matchedFields.push('officialName')
    }
    if (normalize(entry.displayName).includes(q)) {
      matchedFields.push('displayName')
    }
    if (entry.reading.length > 0 && normalize(entry.reading).includes(q)) {
      matchedFields.push('reading')
    }
    for (const alias of entry.aliases) {
      if (normalize(alias).includes(q)) matchedAliases.push(alias)
    }
    if (matchedAliases.length > 0) matchedFields.push('alias')
    for (const candidate of entry.candidateNames) {
      if (normalize(candidate.officialName).includes(q)) {
        matchedCandidateNames.push(candidate.officialName)
      }
    }
    if (matchedCandidateNames.length > 0) matchedFields.push('candidateName')
    if (entry.facilityGroupName.length > 0 && normalize(entry.facilityGroupName).includes(q)) {
      matchedFields.push('facilityGroupName')
    }
    if (matchedFields.length === 0) continue

    hits.push(toHit(entry, matchedFields, matchedCandidateNames, matchedAliases))
  }
  return hits
}
