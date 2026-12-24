// Phase 11: SFCマップ ラベル表示ポリシー・施設群/エリア定義。
// 全80棟に固有の表示ラベルを割り当て、confirmedは公式ラベル、provisionalは位置・用途ラベル、
// unconfirmed（非建物マーカー）は地図に一般表示しない。名称確認中の反復文言は生成しない。
// 候補配列順は有力順ではない。既存Phase 10の衝突回避・選択中ラベル・候補トグルを維持する。

import { SFC_BUILDING_MASTER, type BuildingPhotoRecord } from './sfcBuildingMaster'

export type Phase10LabelKind =
  | 'selected'
  | 'official'
  | 'candidate'
  | 'candidate-group'
  | 'area'
  | 'unknown'

export type Phase10AreaLabelDefinition = {
  areaId: string
  labelKind: 'area' | 'candidate-group'
  officialName: string
  labelText: string
  stableFacilityId: string
  officialFacilityNumber: string
  marker2023: number | null
  memberCandidateBuildingIds: string[]
  suppressedBuildingLabelIds: string[]
  anchor: { x: number; y: number }
  anchorBasis: string
  evidence: string[]
  sourceUrls?: string[]
  sourceFiles?: string[]
  displayWhen: 'candidate_labels_on'
}

const buildings = SFC_BUILDING_MASTER.buildings

function sortIds(ids: Iterable<string>): string[] {
  return [...ids].sort()
}

const confirmedBuildingIds = sortIds(
  buildings.filter((entry) => entry.confirmationStatus === 'confirmed').map((entry) => entry.buildingId),
)

const provisionalEntries = buildings.filter((entry) => entry.confirmationStatus === 'provisional')

const singleCandidateBuildingIds = sortIds(
  provisionalEntries
    .filter((entry) => entry.candidateNames.length === 1)
    .map((entry) => entry.buildingId),
)

const multiCandidateBuildingIds = sortIds(
  provisionalEntries
    .filter((entry) => entry.candidateNames.length !== 1)
    .map((entry) => entry.buildingId),
)

const unconfirmedBuildingIds = sortIds(
  buildings.filter((entry) => entry.confirmationStatus === 'unconfirmed').map((entry) => entry.buildingId),
)

const provisionalBuildingIds = sortIds(provisionalEntries.map((entry) => entry.buildingId))

function provisionalMembersOfGroup(groupId: string): string[] {
  return sortIds(
    provisionalEntries
      .filter((entry) => entry.facilityGroupId === groupId)
      .map((entry) => entry.buildingId),
  )
}

const OFFICIAL_MAP_URL = 'https://www.keio.ac.jp/ja/about/campus/sfc/map/'
const OFFICIAL_AMENITIES_URL = 'https://www.keio.ac.jp/ja/sfc/amenities/'
const BARRIER_PDF_URL = 'https://www.sfc.keio.ac.jp/doc/sfcmap.pdf'
const BARRIER_PDF_FILE =
  'artifacts/sfc-campus-source/52ee5c4df682fb7d54b3e4580c3f4e2ae377abb09afbc6930e9385174dc55f7c.pdf'
const SHARED_SOURCE_FILES = [
  BARRIER_PDF_FILE,
  'artifacts/sfc-2.5d/qa-phase2e/phase2e-geometry-audit.json',
  'artifacts/sfc-2.5d/svg-master/facility-id-map.json',
  'artifacts/sfc-2.5d/phase6c-review/facility-id-correction-candidates.json',
]

const betaMembers = provisionalMembersOfGroup('beta')
const juniorHighMembers = provisionalMembersOfGroup('junior-high')

const BETA_VILLAGE: Phase10AreaLabelDefinition = {
  areaId: 'beta-area-village',
  labelKind: 'area',
  officialName: 'βヴィレッジ',
  labelText: 'βヴィレッジ',
  stableFacilityId: 'beta',
  officialFacilityNumber: '23',
  marker2023: 23,
  memberCandidateBuildingIds: betaMembers,
  suppressedBuildingLabelIds: [],
  anchor: { x: 945.9, y: 554.7 },
  anchorBasis:
    'Phase 2-E候補建物群の重心（候補建物12棟のラベル座標平均。約945.9/554.7）。確定したエリア境界ではなく、βヴィレッジ施設群の代表点。Phase 11では各棟の個別ラベルを維持し、候補ON時のエリア見出しとして重ねて表示する。',
  evidence: [
    '公式キャンパスマップ施設一覧No.23「β（ベータ）ヴィレッジ（β1-4、βドーム、βパビリオン、βスタジオ、DFF-W）」',
    'βヴィレッジ公式サイトで7棟（β1・β2・β3・β4・βドーム・βスタジオ・βパビリオン、DFF-W併設）の構成を確認',
    'Phase 11で各棟を個別の公式名称・位置に照合（β1=B071、β2=B072、β3=B077、β4=B075、βドーム=B070、βスタジオ=B067、βパビリオン=B074）',
  ],
  sourceUrls: [OFFICIAL_MAP_URL, OFFICIAL_AMENITIES_URL, 'https://b-village.sfc.keio.ac.jp/', BARRIER_PDF_URL],
  sourceFiles: [...SHARED_SOURCE_FILES],
  displayWhen: 'candidate_labels_on',
}

const JUNIOR_HIGH_SCHOOL: Phase10AreaLabelDefinition = {
  areaId: 'junior-high-school',
  labelKind: 'area',
  officialName: '中等部・高等部',
  labelText: '中等部・高等部',
  stableFacilityId: 'junior-high',
  officialFacilityNumber: '24',
  marker2023: 24,
  memberCandidateBuildingIds: juniorHighMembers,
  suppressedBuildingLabelIds: [],
  anchor: { x: 285.9, y: 1088.1 },
  anchorBasis:
    'Phase 2-E候補建物群の重心（候補建物9棟のラベル座標平均。約285.9/1088.1）。確定したエリア境界ではなく、中等部・高等部施設群の代表点。Phase 11では各校舎・体育館の個別ラベルを維持し、候補ON時のエリア見出しとして重ねて表示する。',
  evidence: [
    '公式キャンパスマップ施設一覧No.24「湘南藤沢中等部･高等部」および公式案内図682aの中等部・高等部記載',
    '中等部・高等部公式施設案内・2026 SFC GUIDEで本館、共用棟、南校舎、西校舎、教室棟、第1・2体育館、第3体育館、湘誠弓道場、更衣室棟等を確認',
    'Phase 11で各校舎・体育館を個別の公式名称・位置に照合',
  ],
  sourceUrls: [OFFICIAL_MAP_URL, OFFICIAL_AMENITIES_URL, 'https://www.sfc-js.keio.ac.jp/about/campus.html', BARRIER_PDF_URL],
  sourceFiles: [...SHARED_SOURCE_FILES],
  displayWhen: 'candidate_labels_on',
}

export const PHASE10_AREA_LABELS: readonly Phase10AreaLabelDefinition[] = [
  BETA_VILLAGE,
  JUNIOR_HIGH_SCHOOL,
]

const candidateCoverageBySingleCandidateBuilding: Record<string, string[]> = {}
for (const buildingId of singleCandidateBuildingIds) {
  candidateCoverageBySingleCandidateBuilding[buildingId] = [`building:${buildingId}`]
}

const LABEL_STYLES: Readonly<
  Record<
    Phase10LabelKind,
    {
      fill: string
      halo: string
      fontWeight: number
      fontSize: number
      haloWidth: number
      anchor: string
    }
  >
> = {
  selected: { fill: '#fef08a', halo: '#000000', fontWeight: 800, fontSize: 30, haloWidth: 5, anchor: 'middle' },
  official: { fill: '#ffffff', halo: '#000000', fontWeight: 700, fontSize: 30, haloWidth: 5, anchor: 'middle' },
  candidate: { fill: '#fde68a', halo: '#000000', fontWeight: 700, fontSize: 30, haloWidth: 5, anchor: 'middle' },
  'candidate-group': {
    fill: '#fde68a',
    halo: '#000000',
    fontWeight: 700,
    fontSize: 30,
    haloWidth: 5,
    anchor: 'middle',
  },
  area: { fill: '#bae6fd', halo: '#000000', fontWeight: 700, fontSize: 30, haloWidth: 5, anchor: 'middle' },
  unknown: { fill: '#ffffff', halo: '#000000', fontWeight: 700, fontSize: 30, haloWidth: 5, anchor: 'middle' },
}

const candidateOnLabelCount =
  confirmedBuildingIds.length + provisionalBuildingIds.length + PHASE10_AREA_LABELS.length

export const PHASE10_POLICY = {
  defaultShowCandidateLabels: false,
  confirmedBuildingIds,
  provisionalBuildingIds,
  singleCandidateBuildingIds,
  multiCandidateBuildingIds,
  // Phase 11: provisional建物はすべて固有の位置・用途ラベルを候補ON時に表示する。
  individualSingleCandidateBuildingIds: [] as string[],
  candidateCoverageBySingleCandidateBuilding,
  unconfirmedBuildingIds,
  priority: {
    selected: 0,
    official: 1,
    candidate: 2,
    'candidate-group': 2,
    area: 3,
    unknown: 9,
  } as Readonly<Record<Phase10LabelKind, number>>,
  styles: LABEL_STYLES,
  colors: {
    official: '#ffffff',
    candidate: '#fde68a',
    'candidate-group': '#fde68a',
    area: '#bae6fd',
    selected: '#fef08a',
    halo: '#000000',
  },
  fontSize: { min: 12, max: 18 },
  candidateSuffix: '（候補）',
  countsBefore: {
    targetLabels: buildings.length,
    involvingNamePending: 0,
    confirmed: confirmedBuildingIds.length,
    singleCandidate: singleCandidateBuildingIds.length,
    multiCandidate: multiCandidateBuildingIds.length,
    unconfirmed: unconfirmedBuildingIds.length,
  },
  countsAfter: {
    candidateOff: confirmedBuildingIds.length,
    candidateOn: candidateOnLabelCount,
    official: confirmedBuildingIds.length,
    candidateBuildings: provisionalBuildingIds.length,
    candidateGroups: 0,
    areas: PHASE10_AREA_LABELS.length,
    selectedOnlyMax: 1,
    namePendingOnMap: 0,
  },
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * 監査・成果物向けの表示ポリシースナップショット（ファイルIOなし）。
 * 呼び出し側の変更から内部定数を守るため複製を返す。
 */
export function getPhase10LabelPolicySnapshot() {
  return {
    policy: {
      defaultShowCandidateLabels: PHASE10_POLICY.defaultShowCandidateLabels,
      countsBefore: cloneJson(PHASE10_POLICY.countsBefore),
      countsAfter: cloneJson(PHASE10_POLICY.countsAfter),
      priority: cloneJson(PHASE10_POLICY.priority),
      styles: cloneJson(PHASE10_POLICY.styles),
      colors: cloneJson(PHASE10_POLICY.colors),
      fontSize: cloneJson(PHASE10_POLICY.fontSize),
      candidateSuffix: PHASE10_POLICY.candidateSuffix,
    },
    confirmedBuildingIds: [...PHASE10_POLICY.confirmedBuildingIds],
    provisionalBuildingIds: [...PHASE10_POLICY.provisionalBuildingIds],
    singleCandidateBuildingIds: [...PHASE10_POLICY.singleCandidateBuildingIds],
    multiCandidateBuildingIds: [...PHASE10_POLICY.multiCandidateBuildingIds],
    unconfirmedBuildingIds: [...PHASE10_POLICY.unconfirmedBuildingIds],
    individualSingleCandidateBuildingIds: [...PHASE10_POLICY.individualSingleCandidateBuildingIds],
    candidateCoverageBySingleCandidateBuilding: cloneJson(
      PHASE10_POLICY.candidateCoverageBySingleCandidateBuilding,
    ),
    areaLabels: cloneJson(PHASE10_AREA_LABELS),
    displayRules: {
      candidateOff: 'confirmedの公式ラベルのみ表示。provisional/unconfirmedの位置ラベル・エリアラベルは表示しない。',
      candidateOn: 'confirmed公式ラベル＋provisional位置ラベル＋エリア見出し（βヴィレッジ・中等部・高等部）を表示。重複文言なし。',
      selection:
        '選択建物が有効な一般ラベルを持つ場合はそれを先頭優先。持たない場合のみ「選択中」ラベルを1件追加。',
      candidateArrayOrderIsPriority: false,
      duplicateLabelTextAllowed: false,
      forbiddenLabelText: '名称確認中',
    },
  }
}

export type { BuildingPhotoRecord }
