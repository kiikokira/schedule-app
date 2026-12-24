// Phase 18: building entrance catalog, validation, lookup, and nearby-entrance helpers.
// No React/DOM dependencies. Candidate entrances are provisional; confirmed status
// is only accepted with explicit review evidence and indoor maps are never assumed.
import rawJson from './sfcFinal25DEntrances.json'
import { SFC_BUILDING_MASTER } from './sfcBuildingMaster'
import type { Final25DPlayerMode } from './sfcFinal25DPlayer'
import {
  FINAL25D_WALK_NETWORK,
  isWalkStatusTraversable,
  type Final25DReviewRecord,
  type Final25DStatusCounts,
  type Final25DVerificationStatus,
  type Final25DWalkNetworkData,
} from './sfcFinal25DWalkNetwork'

export type Final25DIndoorExitMode = 'same_entrance' | 'unavailable'

export type Final25DIndoorMapInfo = {
  status: Final25DVerificationStatus
  mapAvailable: boolean
  movementEnabled: boolean
  exitMode: Final25DIndoorExitMode
  source: string | null
  note: string
}

export type Final25DBuildingEntranceRecord = {
  buildingId: string
  entranceState: Final25DVerificationStatus
  entranceIds: string[]
  usableEntranceIds: string[]
  canEnter: boolean
  indoor: Final25DIndoorMapInfo
}

export type Final25DEntranceConnection = {
  x: number
  y: number
  edgeId: string
  nodeId: string
  edgeStatus: Final25DVerificationStatus
}

export type Final25DEntrance = {
  id: string
  reviewId: string
  buildingId: string
  status: Final25DVerificationStatus
  sourceStatus: string
  confirmed: boolean
  usableForProvisionalEntry: boolean
  doorType: string
  doorTypeLabelJa: string
  x: number
  y: number
  plane: [number, number]
  exteriorConnection: Final25DEntranceConnection
  interiorConnection: null
  direction: null
  nearestWalkNetworkEdgeId: string
  nearestWalkNetworkNodeId: string
  nearestWalkNetworkEdgeStatus: Final25DVerificationStatus
  connectionStatus: Final25DVerificationStatus
  distanceToWalkNetworkPt: number
  distanceToBuildingFootprintPt: number
  connectedToWalkNetwork: boolean
  sourceImplementationReady: boolean
  source: string
  sourceDate: string
  confidence: string
  sourcePathId: string
  notes: string
  review: Final25DReviewRecord
  sourceIds?: string[]
  phase18Connection?: Record<string, unknown>
  phase19?: Record<string, unknown>
}

export type Final25DEntranceCounts = {
  totalBuildings: number
  entrancePointCount: number
  entranceStatusCounts: Final25DStatusCounts
  buildingEntranceStateCounts: Final25DStatusCounts
  usableEntranceCount: number
  buildingsWithUsableEntrance: number
  buildingsWithoutUsableEntrance: number
  indoorMapsAvailable: number
  entrancesWithCandidateNetworkConnection: number
  entrancesWithUnverifiedNetworkConnection: number
}

export type Final25DEntranceMeta = {
  schemaVersion: string
  phase: string
  generatedAt: string
  sources: string[]
  coordinateSystem: string
  canvas: { w: number; h: number }
  statusPolicy: string
  counts: Final25DEntranceCounts
}

export type Final25DEntranceData = {
  meta: Final25DEntranceMeta
  buildings: Final25DBuildingEntranceRecord[]
  entrances: Final25DEntrance[]
}

export type Final25DMapBounds = { width: number; height: number }

export type Final25DNearbyEntranceResult = {
  entrance: Final25DEntrance
  distance: number
  provisional: boolean
}

export type Final25DEntranceCatalogReferenceResult = {
  valid: boolean
  errors: string[]
}

export type Final25DEntranceCatalogAudit = {
  totalBuildings: number
  totalEntrances: number
  entranceStatusCounts: Final25DStatusCounts
  buildingEntranceStateCounts: Final25DStatusCounts
  confirmedEntranceCount: number
  confirmedBuildingCount: number
  usableEntranceCount: number
  buildingsWithUsableEntrance: string[]
  buildingsWithoutUsableEntrance: string[]
  entrancesWithCandidateNetworkConnection: number
  entrancesWithUnverifiedNetworkConnection: number
  indoorMapsAvailable: number
  confirmedInvariant: boolean
  allReferencesValid: boolean
  referenceErrors: string[]
}

const STATUSES: readonly Final25DVerificationStatus[] = ['confirmed', 'candidate', 'unverified', 'blocked']
const EXIT_MODES: readonly Final25DIndoorExitMode[] = ['same_entrance', 'unavailable']
const ENTRANCE_COUNT_KEYS: readonly (keyof Final25DEntranceCounts)[] = [
  'totalBuildings',
  'entrancePointCount',
  'usableEntranceCount',
  'buildingsWithUsableEntrance',
  'buildingsWithoutUsableEntrance',
  'indoorMapsAvailable',
  'entrancesWithCandidateNetworkConnection',
  'entrancesWithUnverifiedNetworkConnection',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isVerificationStatus(value: unknown): value is Final25DVerificationStatus {
  return typeof value === 'string' && (STATUSES as readonly string[]).includes(value)
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function emptyStatusCounts(): Final25DStatusCounts {
  return { confirmed: 0, candidate: 0, unverified: 0, blocked: 0 }
}

function validateReviewRecord(value: unknown, context: string): Final25DReviewRecord {
  assert(isRecord(value), `${context} review must be an object`)
  assert(isNonEmptyString(value.reviewId), `${context} review.reviewId must be a non-empty string`)
  assert(
    value.reviewerDecision === null || typeof value.reviewerDecision === 'string',
    `${context} review.reviewerDecision must be a string or null`,
  )
  assert(
    value.reviewedAt === null || typeof value.reviewedAt === 'string',
    `${context} review.reviewedAt must be a string or null`,
  )
  assert(
    value.statusAfter === null || typeof value.statusAfter === 'string',
    `${context} review.statusAfter must be a string or null`,
  )
  assert(typeof value.evidenceReference === 'string', `${context} review.evidenceReference must be a string`)
  assert(typeof value.remarks === 'string', `${context} review.remarks must be a string`)
  return value as unknown as Final25DReviewRecord
}

function validateMeta(
  rawMeta: unknown,
  mapBounds: Final25DMapBounds,
): Final25DEntranceMeta {
  assert(isRecord(rawMeta), 'entrance data meta must be an object')
  assert(isNonEmptyString(rawMeta.schemaVersion), 'meta.schemaVersion must be a non-empty string')
  assert(isNonEmptyString(rawMeta.phase), 'meta.phase must be a non-empty string')
  assert(isNonEmptyString(rawMeta.generatedAt), 'meta.generatedAt must be a non-empty string')
  assert(Array.isArray(rawMeta.sources) && rawMeta.sources.length > 0, 'meta.sources must be a non-empty array')
  for (const source of rawMeta.sources) {
    assert(isNonEmptyString(source), 'meta.sources must contain non-empty strings')
  }
  assert(isNonEmptyString(rawMeta.coordinateSystem), 'meta.coordinateSystem must be a non-empty string')
  assert(isNonEmptyString(rawMeta.statusPolicy), 'meta.statusPolicy must be a non-empty string')
  assert(isRecord(rawMeta.canvas), 'meta.canvas must be an object')
  assert(
    isFiniteNumber(rawMeta.canvas.w) && rawMeta.canvas.w > 0 && isFiniteNumber(rawMeta.canvas.h) && rawMeta.canvas.h > 0,
    'meta.canvas width/height must be positive finite numbers',
  )
  assert(
    isFiniteNumber(mapBounds.width) && mapBounds.width > 0 && isFiniteNumber(mapBounds.height) && mapBounds.height > 0,
    'mapBounds width/height must be positive finite numbers',
  )
  assert(
    rawMeta.canvas.w === mapBounds.width && rawMeta.canvas.h === mapBounds.height,
    `meta.canvas (${rawMeta.canvas.w}x${rawMeta.canvas.h}) does not match mapBounds (${mapBounds.width}x${mapBounds.height})`,
  )
  assert(isRecord(rawMeta.counts), 'meta.counts must be an object')
  for (const key of ENTRANCE_COUNT_KEYS) {
    assert(
      typeof rawMeta.counts[key] === 'number' &&
        Number.isFinite(rawMeta.counts[key]) &&
        (rawMeta.counts[key] as number) >= 0,
      `meta.counts.${key} must be a non-negative number`,
    )
  }
  for (const key of ['entranceStatusCounts', 'buildingEntranceStateCounts'] as const) {
    const counts = rawMeta.counts[key]
    assert(isRecord(counts), `meta.counts.${key} must be an object`)
    for (const status of STATUSES) {
      assert(
        typeof counts[status] === 'number' && Number.isFinite(counts[status]) && (counts[status] as number) >= 0,
        `meta.counts.${key}.${status} must be a non-negative number`,
      )
    }
  }
  return rawMeta as unknown as Final25DEntranceMeta
}

function validatePoint2D(value: unknown, context: string): [number, number] {
  assert(Array.isArray(value) && value.length === 2, `${context} must be a 2-element point`)
  assert(isFiniteNumber(value[0]) && isFiniteNumber(value[1]), `${context} must contain finite numbers`)
  return [value[0], value[1]]
}

function validateBuildingRecord(
  rawBuilding: unknown,
  index: number,
): Final25DBuildingEntranceRecord {
  const context = `buildings[${index}]`
  assert(isRecord(rawBuilding), `${context} must be an object`)
  assert(isNonEmptyString(rawBuilding.buildingId), `${context}.buildingId must be a non-empty string`)
  const buildingId = rawBuilding.buildingId
  assert(isVerificationStatus(rawBuilding.entranceState), `building ${buildingId} has invalid entranceState`)
  assert(Array.isArray(rawBuilding.entranceIds), `building ${buildingId}.entranceIds must be an array`)
  const entranceIds: string[] = []
  for (const id of rawBuilding.entranceIds) {
    assert(isNonEmptyString(id), `building ${buildingId}.entranceIds must contain non-empty strings`)
    assert(!entranceIds.includes(id), `building ${buildingId}.entranceIds contains duplicate ID ${id}`)
    entranceIds.push(id)
  }
  assert(Array.isArray(rawBuilding.usableEntranceIds), `building ${buildingId}.usableEntranceIds must be an array`)
  const usableEntranceIds: string[] = []
  for (const id of rawBuilding.usableEntranceIds) {
    assert(isNonEmptyString(id), `building ${buildingId}.usableEntranceIds must contain non-empty strings`)
    assert(!usableEntranceIds.includes(id), `building ${buildingId}.usableEntranceIds contains duplicate ID ${id}`)
    assert(entranceIds.includes(id), `building ${buildingId}.usableEntranceIds references unknown entrance ${id}`)
    usableEntranceIds.push(id)
  }
  assert(typeof rawBuilding.canEnter === 'boolean', `building ${buildingId}.canEnter must be a boolean`)
  assert(
    rawBuilding.canEnter === (usableEntranceIds.length > 0),
    `building ${buildingId}.canEnter does not match usableEntranceIds`,
  )
  assert(isRecord(rawBuilding.indoor), `building ${buildingId}.indoor must be an object`)
  const indoor = rawBuilding.indoor
  assert(isVerificationStatus(indoor.status), `building ${buildingId}.indoor.status has invalid value`)
  assert(typeof indoor.mapAvailable === 'boolean', `building ${buildingId}.indoor.mapAvailable must be a boolean`)
  assert(
    typeof indoor.movementEnabled === 'boolean',
    `building ${buildingId}.indoor.movementEnabled must be a boolean`,
  )
  assert(
    typeof indoor.exitMode === 'string' && (EXIT_MODES as readonly string[]).includes(indoor.exitMode),
    `building ${buildingId}.indoor.exitMode must be same_entrance or unavailable`,
  )
  assert(
    indoor.source === null || typeof indoor.source === 'string',
    `building ${buildingId}.indoor.source must be a string or null`,
  )
  assert(typeof indoor.note === 'string', `building ${buildingId}.indoor.note must be a string`)
  return {
    buildingId,
    entranceState: rawBuilding.entranceState,
    entranceIds,
    usableEntranceIds,
    canEnter: rawBuilding.canEnter,
    indoor: {
      status: indoor.status,
      mapAvailable: indoor.mapAvailable,
      movementEnabled: indoor.movementEnabled,
      exitMode: indoor.exitMode as Final25DIndoorExitMode,
      source: indoor.source as string | null,
      note: indoor.note,
    },
  }
}

function copyEntranceProvenance(raw: Record<string, unknown>): {
  sourceIds?: string[]
  phase18Connection?: Record<string, unknown>
  phase19?: Record<string, unknown>
} {
  const out: {
    sourceIds?: string[]
    phase18Connection?: Record<string, unknown>
    phase19?: Record<string, unknown>
  } = {}
  if (Array.isArray(raw.sourceIds)) {
    const ids = raw.sourceIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    if (ids.length > 0) out.sourceIds = [...ids]
  }
  if (isRecord(raw.phase18Connection)) {
    out.phase18Connection = JSON.parse(JSON.stringify(raw.phase18Connection)) as Record<string, unknown>
  }
  if (isRecord(raw.phase19)) {
    out.phase19 = JSON.parse(JSON.stringify(raw.phase19)) as Record<string, unknown>
  }
  return out
}

function validateEntrance(
  rawEntrance: unknown,
  index: number,
  canvas: { w: number; h: number },
): Final25DEntrance {
  const context = `entrances[${index}]`
  assert(isRecord(rawEntrance), `${context} must be an object`)
  assert(isNonEmptyString(rawEntrance.id), `${context}.id must be a non-empty string`)
  const id = rawEntrance.id
  assert(isNonEmptyString(rawEntrance.reviewId), `entrance ${id}.reviewId must be a non-empty string`)
  assert(isNonEmptyString(rawEntrance.buildingId), `entrance ${id}.buildingId must be a non-empty string`)
  assert(isVerificationStatus(rawEntrance.status), `entrance ${id} has invalid status: ${String(rawEntrance.status)}`)
  assert(isNonEmptyString(rawEntrance.sourceStatus), `entrance ${id}.sourceStatus must be a non-empty string`)
  assert(typeof rawEntrance.confirmed === 'boolean', `entrance ${id}.confirmed must be a boolean`)
  assert(
    rawEntrance.confirmed === (rawEntrance.status === 'confirmed'),
    `entrance ${id}.confirmed must match status`,
  )
  assert(
    typeof rawEntrance.usableForProvisionalEntry === 'boolean',
    `entrance ${id}.usableForProvisionalEntry must be a boolean`,
  )
  assert(
    rawEntrance.usableForProvisionalEntry === isWalkStatusTraversable(rawEntrance.status),
    `entrance ${id}.usableForProvisionalEntry must match status`,
  )
  assert(isNonEmptyString(rawEntrance.doorType), `entrance ${id}.doorType must be a non-empty string`)
  assert(isNonEmptyString(rawEntrance.doorTypeLabelJa), `entrance ${id}.doorTypeLabelJa must be a non-empty string`)
  assert(isFiniteNumber(rawEntrance.x) && isFiniteNumber(rawEntrance.y), `entrance ${id} x/y must be finite numbers`)
  assert(
    rawEntrance.x >= 0 && rawEntrance.x <= canvas.w && rawEntrance.y >= 0 && rawEntrance.y <= canvas.h,
    `entrance ${id} x/y out of bounds (${rawEntrance.x}, ${rawEntrance.y})`,
  )
  const plane = validatePoint2D(rawEntrance.plane, `entrance ${id}.plane`)

  assert(isRecord(rawEntrance.exteriorConnection), `entrance ${id}.exteriorConnection must be an object`)
  const exterior = rawEntrance.exteriorConnection
  assert(
    isFiniteNumber(exterior.x) && isFiniteNumber(exterior.y),
    `entrance ${id}.exteriorConnection x/y must be finite`,
  )
  assert(
    exterior.x >= 0 && exterior.x <= canvas.w && exterior.y >= 0 && exterior.y <= canvas.h,
    `entrance ${id}.exteriorConnection x/y out of bounds`,
  )
  assert(isNonEmptyString(exterior.edgeId), `entrance ${id}.exteriorConnection.edgeId must be a non-empty string`)
  assert(isNonEmptyString(exterior.nodeId), `entrance ${id}.exteriorConnection.nodeId must be a non-empty string`)
  assert(
    isVerificationStatus(exterior.edgeStatus),
    `entrance ${id}.exteriorConnection.edgeStatus has invalid status`,
  )
  assert(rawEntrance.interiorConnection === null, `entrance ${id}.interiorConnection must be null`)
  assert(rawEntrance.direction === null, `entrance ${id}.direction must be null`)
  assert(
    isNonEmptyString(rawEntrance.nearestWalkNetworkEdgeId),
    `entrance ${id}.nearestWalkNetworkEdgeId must be a non-empty string`,
  )
  assert(
    isNonEmptyString(rawEntrance.nearestWalkNetworkNodeId),
    `entrance ${id}.nearestWalkNetworkNodeId must be a non-empty string`,
  )
  assert(
    isVerificationStatus(rawEntrance.nearestWalkNetworkEdgeStatus),
    `entrance ${id}.nearestWalkNetworkEdgeStatus has invalid status`,
  )
  assert(isVerificationStatus(rawEntrance.connectionStatus), `entrance ${id}.connectionStatus has invalid status`)
  assert(
    exterior.edgeId === rawEntrance.nearestWalkNetworkEdgeId,
    `entrance ${id}.exteriorConnection.edgeId must match nearestWalkNetworkEdgeId`,
  )
  assert(
    exterior.nodeId === rawEntrance.nearestWalkNetworkNodeId,
    `entrance ${id}.exteriorConnection.nodeId must match nearestWalkNetworkNodeId`,
  )
  assert(
    exterior.edgeStatus === rawEntrance.nearestWalkNetworkEdgeStatus &&
      rawEntrance.nearestWalkNetworkEdgeStatus === rawEntrance.connectionStatus,
    `entrance ${id} network edge status fields must be consistent`,
  )
  assert(
    isFiniteNumber(rawEntrance.distanceToWalkNetworkPt) && rawEntrance.distanceToWalkNetworkPt >= 0,
    `entrance ${id}.distanceToWalkNetworkPt must be a non-negative finite number`,
  )
  assert(
    isFiniteNumber(rawEntrance.distanceToBuildingFootprintPt) && rawEntrance.distanceToBuildingFootprintPt >= 0,
    `entrance ${id}.distanceToBuildingFootprintPt must be a non-negative finite number`,
  )
  assert(
    typeof rawEntrance.connectedToWalkNetwork === 'boolean',
    `entrance ${id}.connectedToWalkNetwork must be a boolean`,
  )
  assert(
    typeof rawEntrance.sourceImplementationReady === 'boolean',
    `entrance ${id}.sourceImplementationReady must be a boolean`,
  )
  assert(isNonEmptyString(rawEntrance.source), `entrance ${id}.source must be a non-empty string`)
  assert(isNonEmptyString(rawEntrance.sourceDate), `entrance ${id}.sourceDate must be a non-empty string`)
  assert(isNonEmptyString(rawEntrance.confidence), `entrance ${id}.confidence must be a non-empty string`)
  assert(isNonEmptyString(rawEntrance.sourcePathId), `entrance ${id}.sourcePathId must be a non-empty string`)
  assert(isNonEmptyString(rawEntrance.notes), `entrance ${id}.notes must be a non-empty string`)
  const review = validateReviewRecord(rawEntrance.review, `entrance ${id}`)
  assert(
    review.reviewId === rawEntrance.reviewId,
    `entrance ${id} review.reviewId must match reviewId`,
  )
  if (rawEntrance.status === 'confirmed') {
    const after = review.statusAfter
    assert(
      after === 'verified_walkable' || (typeof after === 'string' && after.startsWith('confirmed_')),
      `entrance ${id} confirmed status requires explicit confirmed review evidence`,
    )
  }
  return {
    id,
    reviewId: rawEntrance.reviewId,
    buildingId: rawEntrance.buildingId,
    status: rawEntrance.status,
    sourceStatus: rawEntrance.sourceStatus,
    confirmed: rawEntrance.confirmed,
    usableForProvisionalEntry: rawEntrance.usableForProvisionalEntry,
    doorType: rawEntrance.doorType,
    doorTypeLabelJa: rawEntrance.doorTypeLabelJa,
    x: rawEntrance.x,
    y: rawEntrance.y,
    plane,
    exteriorConnection: {
      x: exterior.x,
      y: exterior.y,
      edgeId: exterior.edgeId,
      nodeId: exterior.nodeId,
      edgeStatus: exterior.edgeStatus,
    },
    interiorConnection: null,
    direction: null,
    nearestWalkNetworkEdgeId: rawEntrance.nearestWalkNetworkEdgeId,
    nearestWalkNetworkNodeId: rawEntrance.nearestWalkNetworkNodeId,
    nearestWalkNetworkEdgeStatus: rawEntrance.nearestWalkNetworkEdgeStatus,
    connectionStatus: rawEntrance.connectionStatus,
    distanceToWalkNetworkPt: rawEntrance.distanceToWalkNetworkPt,
    distanceToBuildingFootprintPt: rawEntrance.distanceToBuildingFootprintPt,
    connectedToWalkNetwork: rawEntrance.connectedToWalkNetwork,
    sourceImplementationReady: rawEntrance.sourceImplementationReady,
    source: rawEntrance.source,
    sourceDate: rawEntrance.sourceDate,
    confidence: rawEntrance.confidence,
    sourcePathId: rawEntrance.sourcePathId,
    notes: rawEntrance.notes,
    review,
    ...copyEntranceProvenance(rawEntrance),
  }
}

function derivedEntranceState(
  entrances: readonly Final25DEntrance[],
): Final25DVerificationStatus {
  if (entrances.length === 0) return 'unverified'
  if (entrances.some((entrance) => entrance.status === 'confirmed')) return 'confirmed'
  if (entrances.some((entrance) => entrance.status === 'candidate')) return 'candidate'
  if (entrances.some((entrance) => entrance.status === 'blocked')) return 'blocked'
  return 'unverified'
}

function computeEntranceCounts(
  buildings: readonly Final25DBuildingEntranceRecord[],
  entrances: readonly Final25DEntrance[],
): Final25DEntranceCounts {
  const entranceStatusCounts = emptyStatusCounts()
  for (const entrance of entrances) entranceStatusCounts[entrance.status]++
  const buildingEntranceStateCounts = emptyStatusCounts()
  for (const building of buildings) buildingEntranceStateCounts[building.entranceState]++
  return {
    totalBuildings: buildings.length,
    entrancePointCount: entrances.length,
    entranceStatusCounts,
    buildingEntranceStateCounts,
    usableEntranceCount: entrances.filter((entrance) => entrance.usableForProvisionalEntry).length,
    buildingsWithUsableEntrance: buildings.filter((building) => building.usableEntranceIds.length > 0).length,
    buildingsWithoutUsableEntrance: buildings.filter((building) => building.usableEntranceIds.length === 0).length,
    indoorMapsAvailable: buildings.filter((building) => building.indoor.mapAvailable).length,
    entrancesWithCandidateNetworkConnection: entrances.filter((entrance) => entrance.connectionStatus === 'candidate')
      .length,
    entrancesWithUnverifiedNetworkConnection: entrances.filter(
      (entrance) => entrance.connectionStatus === 'unverified',
    ).length,
  }
}

export function validateFinal25DEntrances(
  raw: unknown,
  buildingIds: readonly string[],
  mapBounds: Final25DMapBounds,
  network?: Final25DWalkNetworkData,
): Final25DEntranceData {
  assert(isRecord(raw), 'entrance data must be an object')
  assert(Array.isArray(buildingIds) && buildingIds.length > 0, 'buildingIds must be a non-empty array')
  const expectedBuildingIds = new Set<string>()
  for (const id of buildingIds) {
    assert(isNonEmptyString(id), 'buildingIds must contain non-empty strings')
    assert(!expectedBuildingIds.has(id), `duplicate expected building ID: ${id}`)
    expectedBuildingIds.add(id)
  }
  const meta = validateMeta(raw.meta, mapBounds)
  assert(Array.isArray(raw.buildings) && raw.buildings.length > 0, 'entrance data buildings must be a non-empty array')
  assert(Array.isArray(raw.entrances) && raw.entrances.length > 0, 'entrance data entrances must be a non-empty array')

  const buildings = raw.buildings.map((building, index) => validateBuildingRecord(building, index))
  const buildingMap = new Map<string, Final25DBuildingEntranceRecord>()
  for (const building of buildings) {
    assert(!buildingMap.has(building.buildingId), `duplicate building ID: ${building.buildingId}`)
    buildingMap.set(building.buildingId, building)
  }
  assert(
    buildings.length === expectedBuildingIds.size,
    `building records count (${buildings.length}) does not match expected building IDs (${expectedBuildingIds.size})`,
  )
  for (const building of buildings) {
    assert(
      expectedBuildingIds.has(building.buildingId),
      `unknown building ID in catalog: ${building.buildingId}`,
    )
  }
  for (const id of expectedBuildingIds) {
    assert(buildingMap.has(id), `missing building record for ID: ${id}`)
  }

  const entrances = raw.entrances.map((entrance, index) => validateEntrance(entrance, index, meta.canvas))
  const entranceMap = new Map<string, Final25DEntrance>()
  for (const entrance of entrances) {
    assert(!entranceMap.has(entrance.id), `duplicate entrance ID: ${entrance.id}`)
    entranceMap.set(entrance.id, entrance)
    assert(buildingMap.has(entrance.buildingId), `entrance ${entrance.id} references unknown building ${entrance.buildingId}`)
  }

  // Building record consistency with entrance lists.
  for (const building of buildings) {
    const owned = entrances.filter((entrance) => entrance.buildingId === building.buildingId)
    const expectedIds = owned.map((entrance) => entrance.id)
    assert(
      JSON.stringify(building.entranceIds) === JSON.stringify(expectedIds),
      `building ${building.buildingId}.entranceIds does not match entrances (${expectedIds.join(', ')})`,
    )
    const expectedUsable = owned
      .filter((entrance) => entrance.usableForProvisionalEntry)
      .map((entrance) => entrance.id)
    assert(
      JSON.stringify(building.usableEntranceIds) === JSON.stringify(expectedUsable),
      `building ${building.buildingId}.usableEntranceIds does not match usable entrances`,
    )
    assert(
      building.canEnter === (expectedUsable.length > 0),
      `building ${building.buildingId}.canEnter does not match usable entrances`,
    )
    const expectedState = derivedEntranceState(owned)
    assert(
      building.entranceState === expectedState,
      `building ${building.buildingId}.entranceState (${building.entranceState}) must match derived state (${expectedState})`,
    )
    assert(
      building.indoor.exitMode === (building.canEnter ? 'same_entrance' : 'unavailable'),
      `building ${building.buildingId}.indoor.exitMode is inconsistent with canEnter`,
    )
  }

  if (network) {
    const networkEdges = new Map(network.edges.map((edge) => [edge.id, edge]))
    const networkNodes = new Map(network.nodes.map((node) => [node.id, node]))
    for (const entrance of entrances) {
      const edge = networkEdges.get(entrance.nearestWalkNetworkEdgeId)
      assert(edge, `entrance ${entrance.id} references unknown network edge ${entrance.nearestWalkNetworkEdgeId}`)
      const node = networkNodes.get(entrance.nearestWalkNetworkNodeId)
      assert(node, `entrance ${entrance.id} references unknown network node ${entrance.nearestWalkNetworkNodeId}`)
      assert(
        edge.from === node.id || edge.to === node.id,
        `entrance ${entrance.id} nearest network node ${node.id} is not an endpoint of edge ${edge.id}`,
      )
      assert(
        entrance.connectionStatus === edge.status &&
          entrance.nearestWalkNetworkEdgeStatus === edge.status &&
          entrance.exteriorConnection.edgeStatus === edge.status,
        `entrance ${entrance.id} network status (${entrance.connectionStatus}) disagrees with network edge ${edge.id} status (${edge.status})`,
      )
      assert(
        entrance.exteriorConnection.edgeId === edge.id && entrance.exteriorConnection.nodeId === node.id,
        `entrance ${entrance.id} exteriorConnection does not match network references`,
      )
    }
  }

  const computed = computeEntranceCounts(buildings, entrances)
  for (const key of ENTRANCE_COUNT_KEYS) {
    assert(
      meta.counts[key] === computed[key],
      `meta.counts.${key} mismatch: data says ${meta.counts[key]}, computed ${computed[key]}`,
    )
  }
  for (const status of STATUSES) {
    assert(
      meta.counts.entranceStatusCounts[status] === computed.entranceStatusCounts[status],
      `meta.counts.entranceStatusCounts.${status} mismatch: data says ${meta.counts.entranceStatusCounts[status]}, computed ${computed.entranceStatusCounts[status]}`,
    )
    assert(
      meta.counts.buildingEntranceStateCounts[status] === computed.buildingEntranceStateCounts[status],
      `meta.counts.buildingEntranceStateCounts.${status} mismatch: data says ${meta.counts.buildingEntranceStateCounts[status]}, computed ${computed.buildingEntranceStateCounts[status]}`,
    )
  }
  return { meta, buildings, entrances }
}

export const FINAL25D_ENTRANCES: Final25DEntranceData = validateFinal25DEntrances(
  rawJson as unknown,
  SFC_BUILDING_MASTER.buildings.map((building) => building.buildingId),
  { width: 1655, height: 1408 },
  FINAL25D_WALK_NETWORK,
)

export function getEntranceById(data: Final25DEntranceData, id: string): Final25DEntrance | undefined {
  return data.entrances.find((entrance) => entrance.id === id)
}

export function getBuildingEntranceRecord(
  data: Final25DEntranceData,
  buildingId: string,
): Final25DBuildingEntranceRecord | undefined {
  return data.buildings.find((building) => building.buildingId === buildingId)
}

export function isUsableEntrance(entrance: Final25DEntrance): boolean {
  return (entrance.status === 'confirmed' || entrance.status === 'candidate') && entrance.usableForProvisionalEntry === true
}

export function getUsableEntrances(data: Final25DEntranceData, buildingId: string): Final25DEntrance[] {
  const record = getBuildingEntranceRecord(data, buildingId)
  if (!record) return []
  const entranceMap = new Map(data.entrances.map((entrance) => [entrance.id, entrance]))
  const usable: Final25DEntrance[] = []
  for (const id of record.usableEntranceIds) {
    const entrance = entranceMap.get(id)
    if (entrance && entrance.buildingId === buildingId && isUsableEntrance(entrance)) usable.push(entrance)
  }
  return usable
}

export function isEnterableBuilding(data: Final25DEntranceData, buildingId: string): boolean {
  const record = getBuildingEntranceRecord(data, buildingId)
  if (!record || record.canEnter !== true) return false
  return getUsableEntrances(data, buildingId).length > 0
}

export function findNearbyUsableEntrance(
  player: { x: number; y: number; mode: Final25DPlayerMode },
  data: Final25DEntranceData,
  maxDistance = 32,
): Final25DNearbyEntranceResult | null {
  if (!player || player.mode !== 'outdoor') return null
  if (!Number.isFinite(player.x) || !Number.isFinite(player.y)) return null
  if (!Number.isFinite(maxDistance) || maxDistance < 0) return null
  let best: Final25DNearbyEntranceResult | null = null
  for (const entrance of data.entrances) {
    if (!isUsableEntrance(entrance)) continue
    const record = getBuildingEntranceRecord(data, entrance.buildingId)
    if (!record || record.canEnter !== true) continue
    const distance = Math.hypot(player.x - entrance.x, player.y - entrance.y)
    if (!Number.isFinite(distance) || distance > maxDistance) continue
    if (best === null || distance < best.distance) {
      best = { entrance, distance, provisional: entrance.status !== 'confirmed' }
    }
  }
  return best
}

function extractMapBuildingIds(mapData: unknown): string[] | null {
  if (!isRecord(mapData) || !Array.isArray(mapData.buildings)) return null
  const ids: string[] = []
  for (const raw of mapData.buildings) {
    if (!isRecord(raw)) continue
    const id =
      (typeof raw.buildingId === 'string' && raw.buildingId) ||
      (typeof raw.bid === 'string' && raw.bid) ||
      (typeof raw.id === 'string' && raw.id) ||
      ''
    if (id) ids.push(id)
  }
  return ids.length > 0 ? ids : null
}

export function validateEntranceCatalogReferences(
  data: Final25DEntranceData,
  buildingIds?: readonly string[],
): Final25DEntranceCatalogReferenceResult {
  const errors: string[] = []
  const buildingMap = new Map<string, Final25DBuildingEntranceRecord>()
  for (const building of data.buildings) {
    if (buildingMap.has(building.buildingId)) errors.push(`duplicate building record: ${building.buildingId}`)
    buildingMap.set(building.buildingId, building)
  }
  if (buildingIds) {
    const expected = new Set(buildingIds)
    if (expected.size !== buildingMap.size) {
      errors.push(`building record count ${buildingMap.size} does not match expected ${expected.size}`)
    }
    for (const id of expected) {
      if (!buildingMap.has(id)) errors.push(`missing building record: ${id}`)
    }
    for (const id of buildingMap.keys()) {
      if (!expected.has(id)) errors.push(`unexpected building record: ${id}`)
    }
  }
  const entranceMap = new Map<string, Final25DEntrance>()
  for (const entrance of data.entrances) {
    if (entranceMap.has(entrance.id)) errors.push(`duplicate entrance: ${entrance.id}`)
    entranceMap.set(entrance.id, entrance)
    if (!buildingMap.has(entrance.buildingId)) {
      errors.push(`entrance ${entrance.id} references unknown building ${entrance.buildingId}`)
    }
  }
  for (const building of data.buildings) {
    const owned = data.entrances.filter((entrance) => entrance.buildingId === building.buildingId)
    const expectedIds = owned.map((entrance) => entrance.id)
    if (JSON.stringify(building.entranceIds) !== JSON.stringify(expectedIds)) {
      errors.push(`building ${building.buildingId} entranceIds mismatch`)
    }
    for (const id of building.entranceIds) {
      if (!entranceMap.has(id)) errors.push(`building ${building.buildingId} references unknown entrance ${id}`)
    }
    for (const id of building.usableEntranceIds) {
      if (!building.entranceIds.includes(id)) {
        errors.push(`building ${building.buildingId} usableEntranceIds references unlisted entrance ${id}`)
      }
    }
    const expectedUsable = owned
      .filter((entrance) => isUsableEntrance(entrance))
      .map((entrance) => entrance.id)
    if (JSON.stringify(building.usableEntranceIds) !== JSON.stringify(expectedUsable)) {
      errors.push(`building ${building.buildingId} usableEntranceIds mismatch`)
    }
    if (building.canEnter !== (expectedUsable.length > 0)) {
      errors.push(`building ${building.buildingId} canEnter mismatch`)
    }
    if (building.entranceState !== derivedEntranceState(owned)) {
      errors.push(`building ${building.buildingId} entranceState mismatch`)
    }
    if (building.indoor.exitMode !== (building.canEnter ? 'same_entrance' : 'unavailable')) {
      errors.push(`building ${building.buildingId} indoor.exitMode mismatch`)
    }
  }
  return { valid: errors.length === 0, errors }
}

export function getEntranceCatalogAudit(
  data: Final25DEntranceData,
  mapData?: unknown,
): Final25DEntranceCatalogAudit {
  const entranceStatusCounts = emptyStatusCounts()
  for (const entrance of data.entrances) entranceStatusCounts[entrance.status]++
  const buildingEntranceStateCounts = emptyStatusCounts()
  for (const building of data.buildings) buildingEntranceStateCounts[building.entranceState]++
  const buildingsWithUsableEntrance = data.buildings
    .filter((building) => building.usableEntranceIds.length > 0)
    .map((building) => building.buildingId)
  const buildingsWithoutUsableEntrance = data.buildings
    .filter((building) => building.usableEntranceIds.length === 0)
    .map((building) => building.buildingId)
  const confirmedEntranceCount = data.entrances.filter((entrance) => entrance.confirmed).length
  const confirmedBuildingCount = data.buildings.filter((building) => building.entranceState === 'confirmed').length
  const mapBuildingIds = extractMapBuildingIds(mapData)
  const refs = validateEntranceCatalogReferences(data, mapBuildingIds ?? undefined)
  return {
    totalBuildings: data.buildings.length,
    totalEntrances: data.entrances.length,
    entranceStatusCounts,
    buildingEntranceStateCounts,
    confirmedEntranceCount,
    confirmedBuildingCount,
    usableEntranceCount: data.entrances.filter((entrance) => isUsableEntrance(entrance)).length,
    buildingsWithUsableEntrance,
    buildingsWithoutUsableEntrance,
    entrancesWithCandidateNetworkConnection: data.entrances.filter(
      (entrance) => entrance.connectionStatus === 'candidate',
    ).length,
    entrancesWithUnverifiedNetworkConnection: data.entrances.filter(
      (entrance) => entrance.connectionStatus === 'unverified',
    ).length,
    indoorMapsAvailable: data.buildings.filter((building) => building.indoor.mapAvailable).length,
    confirmedInvariant:
      confirmedEntranceCount === 0 &&
      confirmedBuildingCount === 0 &&
      entranceStatusCounts.confirmed === 0 &&
      buildingEntranceStateCounts.confirmed === 0,
    allReferencesValid: refs.valid,
    referenceErrors: refs.errors,
  }
}
