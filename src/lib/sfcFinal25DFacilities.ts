// Phase 18: pure building entrance/facility logic. Resolves candidate entrance access
// points, nearby-entrance interaction info, and atomic enter/exit state transitions.
// No DOM/React dependencies. No confirmed status is fabricated; candidate entrances
// remain provisional and indoor maps remain unverified.

import type { Final25DPlayerState, Final25DWalkGrid, Point } from './sfcFinal25DPlayer'
import {
  getBuildingEntranceRecord,
  getEntranceById,
  isEnterableBuilding,
  isUsableEntrance,
  type Final25DEntrance,
  type Final25DEntranceData,
} from './sfcFinal25DEntrances'
import type { Final25DVerificationStatus } from './sfcFinal25DWalkNetwork'
import { getBuildingMasterEntry } from './sfcBuildingMaster'
import { computeFinal25DReachableMask, isFinal25DPointReachable } from './sfcFinal25DEnhancedWalk'

export const FINAL25D_ENTRANCE_INTERACTION_RADIUS = 32
export const FINAL25D_EXIT_ACCESS_MAX_DISTANCE = 96

export type Final25DNearbyEntranceInfo = {
  kind: 'entrance'
  entranceId: string
  buildingId: string
  buildingName: string
  entranceStatus: Final25DVerificationStatus
  provisional: boolean // true unless status==='confirmed'
  connectionStatus: Final25DVerificationStatus
  distance: number
}

export type Final25DIndoorInfo = {
  kind: 'indoor'
  buildingId: string
  buildingName: string
  entranceId: string | null
  indoorMapState: Final25DPlayerState['indoorMapState']
  exitAvailable: boolean
  indoorMapStatus: 'unverified' | 'official_floorplan_schematic'
}

export type Final25DInteractionInfo =
  | Final25DNearbyEntranceInfo
  | Final25DIndoorInfo
  | { kind: 'none' }

export type EnterDecision =
  | { ok: true; accessPoint: Point }
  | {
      ok: false
      reason:
        | 'bad_state'
        | 'bad_entrance'
        | 'unverified_entrance'
        | 'blocked_entrance'
        | 'building_mismatch'
        | 'no_access_point'
        | 'too_far'
        | 'transition_busy'
    }

export type Final25DBuildingEntranceAudit = {
  totalBuildings: number
  confirmed: number
  candidate: number
  unverified: number
  blocked: number
  enterableBuildingIds: string[]
  nonEnterableBuildingIds: string[]
}

export type Final25DEntranceAccessAudit = {
  usableEntranceCount: number
  entrancesWithAccessPoint: number
  reachableEntranceIds: string[]
  unreachableUsableEntranceIds: string[]
  buildingsWithUsableEntrance: number
  reachableBuildingIds: string[]
  unreachableCandidateBuildingIds: string[]
  maxAccessDistance: number
}

export type Final25DInteractionTriggerResult = {
  state: Final25DPlayerState
  changed: boolean
  action: 'entered' | 'exited' | 'none'
  interaction: Final25DInteractionInfo
}

export function getBuildingNameForDisplay(buildingId: string): string {
  if (typeof buildingId !== 'string' || buildingId.length === 0) return '建物'
  const entry = getBuildingMasterEntry(buildingId)
  const name = entry?.displayName
  return typeof name === 'string' && name.length > 0 ? name : '建物'
}

/**
 * Legacy Phase 18 access-point resolver: nearest walkable grid cell within the
 * requested radius (default 96px). This does not consider spawn reachability;
 * use {@link resolveReachableEntranceAccessPoint} for entry/exit safety.
 */
export function resolveEntranceAccessPoint(
  entrance: Final25DEntrance,
  grid: Final25DWalkGrid,
  maxDistance: number = FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
): Point | null {
  if (!entrance || !grid) return null
  if (!Number.isFinite(entrance.x) || !Number.isFinite(entrance.y)) return null
  if (grid.isWalkableAt(entrance.x, entrance.y)) return { x: entrance.x, y: entrance.y }
  if (!Number.isFinite(maxDistance) || maxDistance <= 0) return null
  const nearest = grid.nearestWalkablePoint(entrance.x, entrance.y, maxDistance)
  if (!nearest || !Number.isFinite(nearest.x) || !Number.isFinite(nearest.y)) return null
  if (!grid.isWalkableAt(nearest.x, nearest.y)) return null
  return { x: nearest.x, y: nearest.y }
}

/**
 * Phase 22/24 safe access-point resolver. Requires the selected cell to be
 * both walkable on the enhanced grid and reachable from the spawn component
 * via the precomputed reachable mask. The default radius is the entrance
 * interaction radius (32px), so an exit teleport target is always a nearby
 * spawn-reachable standing point. No non-walkable cell, blocking cell, or
 * isolated walkable component is ever returned. Returns null when no such
 * cell exists.
 *
 * When a catalog is supplied (Phase 24), cells where this entrance is the
 * nearest eligible interactive entrance under the same rules as
 * findNearbyEntranceInfo are preferred deterministically. If no such cell
 * exists (a shadowed candidate such as EC072), the nearest otherwise-safe
 * reachable cell is still returned so exit safety and existing handling are
 * preserved without fabricating a new candidate or moving the entrance.
 */
export function resolveReachableEntranceAccessPoint(
  entrance: Final25DEntrance,
  grid: Final25DWalkGrid,
  reachableMask: Uint8Array,
  maxDistance: number = FINAL25D_ENTRANCE_INTERACTION_RADIUS,
  catalog?: Final25DEntranceData,
): Point | null {
  if (!entrance || !grid) return null
  if (!Number.isFinite(entrance.x) || !Number.isFinite(entrance.y)) return null
  if (!(reachableMask instanceof Uint8Array) || reachableMask.length !== grid.cols * grid.rows) return null
  if (
    grid.isWalkableAt(entrance.x, entrance.y) &&
    isFinal25DPointReachable(reachableMask, grid, { x: entrance.x, y: entrance.y })
  ) {
    return { x: entrance.x, y: entrance.y }
  }
  if (!Number.isFinite(maxDistance) || maxDistance <= 0) return null
  const candidates = collectReachableAccessCandidates(entrance, grid, reachableMask, maxDistance)
  if (candidates.length === 0) return null
  if (!catalog || !Array.isArray(catalog.entrances)) return candidates[0]!.point

  const targetCatalogEntrance = catalog.entrances.find((e) => e.id === entrance.id)
  if (!targetCatalogEntrance || !isUsableEntrance(targetCatalogEntrance)) return candidates[0]!.point
  const targetRecord = getBuildingEntranceRecord(catalog, targetCatalogEntrance.buildingId)
  if (!targetRecord || targetRecord.canEnter !== true) return candidates[0]!.point

  // Any competitor that can be nearer at a candidate cell must be within
  // 2 * maxDistance of this entrance by the triangle inequality.
  const nearbyCompetitors = catalog.entrances.filter((other) => {
    if (other.id === targetCatalogEntrance.id || !isUsableEntrance(other)) return false
    const record = getBuildingEntranceRecord(catalog, other.buildingId)
    if (!record || record.canEnter !== true) return false
    return Math.hypot(other.x - entrance.x, other.y - entrance.y) <= maxDistance * 2 + 1e-9
  })
  const reachableById = new Map<string, boolean>()
  reachableById.set(targetCatalogEntrance.id, true)
  for (const other of nearbyCompetitors) {
    reachableById.set(
      other.id,
      resolveBaseReachableEntranceAccessPoint(other, grid, reachableMask, maxDistance) !== null,
    )
  }

  for (const candidate of candidates) {
    let winnerId: string | null = null
    let winnerDistance = Infinity
    // Same catalog order and strict < tie rule as findNearbyEntranceInfo.
    for (const other of catalog.entrances) {
      if (!isUsableEntrance(other)) continue
      const record = getBuildingEntranceRecord(catalog, other.buildingId)
      if (!record || record.canEnter !== true) continue
      const reachable = reachableById.get(other.id)
      if (reachable !== true) continue
      const distance = Math.hypot(candidate.point.x - other.x, candidate.point.y - other.y)
      if (!Number.isFinite(distance) || distance > maxDistance + 1e-9) continue
      if (distance < winnerDistance) {
        winnerDistance = distance
        winnerId = other.id
      }
    }
    if (winnerId === targetCatalogEntrance.id) return candidate.point
  }
  // Shadowed candidate: no reachable cell makes this entrance nearest, but a
  // safe reachable point still exists for exit/legacy state handling.
  return candidates[0]!.point
}

type ReachableAccessCandidate = { point: Point; distSq: number; cellIndex: number }

function collectReachableAccessCandidates(
  entrance: Final25DEntrance,
  grid: Final25DWalkGrid,
  reachableMask: Uint8Array,
  maxDistance: number,
): ReachableAccessCandidate[] {
  if (!Number.isFinite(maxDistance) || maxDistance <= 0) return []
  const cell = grid.cell
  if (!Number.isFinite(cell) || cell <= 0) return []
  const cols = grid.cols
  const rows = grid.rows
  const eps = 1e-9
  const col0 = Math.max(0, Math.ceil((entrance.x - maxDistance) / cell - 0.5 - eps))
  const col1 = Math.min(cols - 1, Math.floor((entrance.x + maxDistance) / cell - 0.5 + eps))
  const row0 = Math.max(0, Math.ceil((entrance.y - maxDistance) / cell - 0.5 - eps))
  const row1 = Math.min(rows - 1, Math.floor((entrance.y + maxDistance) / cell - 0.5 + eps))
  if (col1 < col0 || row1 < row0) return []
  const maxSq = maxDistance * maxDistance + eps
  const out: ReachableAccessCandidate[] = []
  for (let row = row0; row <= row1; row += 1) {
    for (let col = col0; col <= col1; col += 1) {
      const index = row * cols + col
      if (reachableMask[index] !== 1) continue
      const cx = (col + 0.5) * cell
      const cy = (row + 0.5) * cell
      const dx = cx - entrance.x
      const dy = cy - entrance.y
      const distSq = dx * dx + dy * dy
      if (distSq > maxSq) continue
      if (!grid.isWalkableAt(cx, cy)) continue
      out.push({ point: { x: cx, y: cy }, distSq, cellIndex: index })
    }
  }
  // Strict distance ordering; row-major cellIndex breaks exact-distance ties.
  out.sort((a, b) => a.distSq - b.distSq || a.cellIndex - b.cellIndex)
  return out
}

function resolveBaseReachableEntranceAccessPoint(
  entrance: Final25DEntrance,
  grid: Final25DWalkGrid,
  reachableMask: Uint8Array,
  maxDistance: number,
): Point | null {
  if (!entrance || !grid) return null
  if (!Number.isFinite(entrance.x) || !Number.isFinite(entrance.y)) return null
  if (!(reachableMask instanceof Uint8Array) || reachableMask.length !== grid.cols * grid.rows) return null
  if (
    grid.isWalkableAt(entrance.x, entrance.y) &&
    isFinal25DPointReachable(reachableMask, grid, { x: entrance.x, y: entrance.y })
  ) {
    return { x: entrance.x, y: entrance.y }
  }
  if (!Number.isFinite(maxDistance) || maxDistance <= 0) return null
  return collectReachableAccessCandidates(entrance, grid, reachableMask, maxDistance)[0]?.point ?? null
}

function resolveAccessPointForContext(
  entrance: Final25DEntrance,
  grid: Final25DWalkGrid,
  reachableMask: Uint8Array | undefined,
  legacyMaxDistance: number,
  catalog?: Final25DEntranceData,
): Point | null {
  return reachableMask !== undefined
    ? resolveReachableEntranceAccessPoint(
        entrance,
        grid,
        reachableMask,
        FINAL25D_ENTRANCE_INTERACTION_RADIUS,
        catalog,
      )
    : resolveEntranceAccessPoint(entrance, grid, legacyMaxDistance)
}

export function findNearbyEntranceInfo(
  state: Final25DPlayerState,
  catalog: Final25DEntranceData,
  grid?: Final25DWalkGrid,
  maxDistance: number = FINAL25D_ENTRANCE_INTERACTION_RADIUS,
  reachableMask?: Uint8Array,
): Final25DNearbyEntranceInfo | null {
  if (!state || state.mode !== 'outdoor') return null
  if (!Number.isFinite(state.x) || !Number.isFinite(state.y)) return null
  if (!Number.isFinite(maxDistance) || maxDistance < 0) return null
  if (!catalog || !Array.isArray(catalog.entrances)) return null
  let best: Final25DNearbyEntranceInfo | null = null
  for (const entrance of catalog.entrances) {
    if (!isUsableEntrance(entrance)) continue
    const record = getBuildingEntranceRecord(catalog, entrance.buildingId)
    if (!record || record.canEnter !== true) continue
    const distance = Math.hypot(state.x - entrance.x, state.y - entrance.y)
    if (!Number.isFinite(distance) || distance > maxDistance) continue
    if (
      grid &&
      resolveAccessPointForContext(
        entrance,
        grid,
        reachableMask,
        FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
        catalog,
      ) === null
    ) {
      continue
    }
    if (best === null || distance < best.distance) {
      best = {
        kind: 'entrance',
        entranceId: entrance.id,
        buildingId: entrance.buildingId,
        buildingName: getBuildingNameForDisplay(entrance.buildingId),
        entranceStatus: entrance.status,
        provisional: entrance.status !== 'confirmed',
        connectionStatus: entrance.connectionStatus,
        distance,
      }
    }
  }
  return best
}

export function canEnterBuilding(
  state: Final25DPlayerState,
  entrance: Final25DEntrance,
  catalog: Final25DEntranceData,
  grid: Final25DWalkGrid,
  maxDistance: number = FINAL25D_ENTRANCE_INTERACTION_RADIUS,
  reachableMask?: Uint8Array,
): EnterDecision {
  if (!state || state.transitionState !== 'idle') {
    return { ok: false, reason: 'transition_busy' }
  }
  if (state.mode !== 'outdoor' || state.spawned !== true) {
    return { ok: false, reason: 'bad_state' }
  }
  if (!Number.isFinite(state.x) || !Number.isFinite(state.y)) {
    return { ok: false, reason: 'bad_state' }
  }
  if (!grid || !Number.isFinite(grid.mapW) || !Number.isFinite(grid.mapH)) {
    return { ok: false, reason: 'bad_state' }
  }
  if (state.x < 0 || state.y < 0 || state.x >= grid.mapW || state.y >= grid.mapH) {
    return { ok: false, reason: 'bad_state' }
  }
  if (!entrance || typeof entrance.id !== 'string' || typeof entrance.buildingId !== 'string') {
    return { ok: false, reason: 'bad_entrance' }
  }
  const catalogEntrance = getEntranceById(catalog, entrance.id)
  if (!catalogEntrance) {
    return { ok: false, reason: 'bad_entrance' }
  }
  if (catalogEntrance.buildingId !== entrance.buildingId) {
    return { ok: false, reason: 'building_mismatch' }
  }
  const record = getBuildingEntranceRecord(catalog, catalogEntrance.buildingId)
  if (!record || record.canEnter !== true) {
    return { ok: false, reason: 'bad_entrance' }
  }
  if (!record.usableEntranceIds.includes(catalogEntrance.id)) {
    return { ok: false, reason: 'bad_entrance' }
  }
  if (entrance.status === 'blocked' || catalogEntrance.status === 'blocked') {
    return { ok: false, reason: 'blocked_entrance' }
  }
  if (
    entrance.status === 'unverified' ||
    catalogEntrance.status === 'unverified' ||
    !isUsableEntrance(entrance) ||
    !isUsableEntrance(catalogEntrance)
  ) {
    return { ok: false, reason: 'unverified_entrance' }
  }

  const accessPoint = resolveAccessPointForContext(
    catalogEntrance,
    grid,
    reachableMask,
    FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
    catalog,
  )
  if (!accessPoint) {
    return { ok: false, reason: 'no_access_point' }
  }

  const limit = Number.isFinite(maxDistance) && maxDistance >= 0 ? maxDistance : -1
  const distance = Math.hypot(state.x - catalogEntrance.x, state.y - catalogEntrance.y)
  if (!Number.isFinite(distance) || distance > limit) {
    return { ok: false, reason: 'too_far' }
  }
  return { ok: true, accessPoint }
}

export function enterFinal25DBuilding(
  state: Final25DPlayerState,
  entrance: Final25DEntrance,
  catalog: Final25DEntranceData,
  grid: Final25DWalkGrid,
  options?: { maxDistance?: number; reachableMask?: Uint8Array },
): Final25DPlayerState {
  const decision = canEnterBuilding(
    state,
    entrance,
    catalog,
    grid,
    options?.maxDistance ?? FINAL25D_ENTRANCE_INTERACTION_RADIUS,
    options?.reachableMask,
  )
  if (!decision.ok) return { ...state }
  const record = getBuildingEntranceRecord(catalog, entrance.buildingId)
  return {
    ...state,
    mode: 'indoor',
    buildingId: entrance.buildingId,
    currentEntranceId: entrance.id,
    currentExitId: entrance.id,
    indoorMapState: record?.indoor.mapAvailable ? 'available' : 'not_verified',
    transitionState: 'idle',
    x: decision.accessPoint.x,
    y: decision.accessPoint.y,
    moving: false,
    spawned: true,
  }
}

export function exitFinal25DBuilding(
  state: Final25DPlayerState,
  catalog: Final25DEntranceData,
  grid: Final25DWalkGrid,
  options?: { maxDistance?: number; reachableMask?: Uint8Array },
): Final25DPlayerState {
  if (!state || state.mode !== 'indoor' || state.transitionState !== 'idle') return { ...state }
  if (typeof state.buildingId !== 'string' || state.buildingId.length === 0) return { ...state }
  const exitId =
    typeof state.currentExitId === 'string' && state.currentExitId.length > 0
      ? state.currentExitId
      : state.currentEntranceId
  if (typeof exitId !== 'string' || exitId.length === 0) return { ...state }
  const entrance = getEntranceById(catalog, exitId)
  if (!entrance || entrance.buildingId !== state.buildingId || !isUsableEntrance(entrance)) {
    return { ...state }
  }
  const record = getBuildingEntranceRecord(catalog, state.buildingId)
  if (!record || record.canEnter !== true || !record.usableEntranceIds.includes(entrance.id)) {
    return { ...state }
  }
  const maxDistance =
    options?.maxDistance ??
    (options?.reachableMask !== undefined
      ? FINAL25D_ENTRANCE_INTERACTION_RADIUS
      : FINAL25D_EXIT_ACCESS_MAX_DISTANCE)
  const accessPoint =
    options?.reachableMask !== undefined
      ? resolveReachableEntranceAccessPoint(
          entrance,
          grid,
          options.reachableMask,
          maxDistance,
          catalog,
        )
      : resolveEntranceAccessPoint(entrance, grid, maxDistance)
  if (!accessPoint) return { ...state }
  return {
    ...state,
    mode: 'outdoor',
    buildingId: null,
    currentEntranceId: null,
    currentExitId: null,
    indoorMapState: 'not_verified',
    transitionState: 'idle',
    x: accessPoint.x,
    y: accessPoint.y,
    moving: false,
    spawned: true,
  }
}

export function getInteractionInfo(
  state: Final25DPlayerState,
  catalog: Final25DEntranceData,
  grid: Final25DWalkGrid,
  maxDistance: number = FINAL25D_ENTRANCE_INTERACTION_RADIUS,
  reachableMask?: Uint8Array,
): Final25DInteractionInfo {
  if (!state) return { kind: 'none' }
  if (state.mode === 'indoor') {
    const buildingId = state.buildingId
    if (typeof buildingId !== 'string' || buildingId.length === 0) return { kind: 'none' }
    const exitId =
      typeof state.currentExitId === 'string' && state.currentExitId.length > 0
        ? state.currentExitId
        : state.currentEntranceId
    const entranceId = typeof exitId === 'string' && exitId.length > 0 ? exitId : null
    const record = getBuildingEntranceRecord(catalog, buildingId)
    let exitAvailable = false
    if (entranceId) {
      const entrance = getEntranceById(catalog, entranceId)
      if (
        entrance &&
        entrance.buildingId === buildingId &&
        record &&
        record.canEnter === true &&
        record.usableEntranceIds.includes(entrance.id) &&
        isUsableEntrance(entrance)
      ) {
        exitAvailable =
          resolveAccessPointForContext(
            entrance,
            grid,
            reachableMask,
            FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
            catalog,
          ) !== null
      }
    }
    return {
      kind: 'indoor',
      buildingId,
      buildingName: getBuildingNameForDisplay(buildingId),
      entranceId,
      indoorMapState: state.indoorMapState,
      exitAvailable,
      indoorMapStatus: record?.indoor.mapAvailable ? 'official_floorplan_schematic' : 'unverified',
    }
  }
  const nearby = findNearbyEntranceInfo(state, catalog, grid, maxDistance, reachableMask)
  return nearby ?? { kind: 'none' }
}

export function triggerPlayerInteraction(
  state: Final25DPlayerState,
  catalog: Final25DEntranceData,
  grid: Final25DWalkGrid,
  options?: { maxDistance?: number; reachableMask?: Uint8Array },
): Final25DInteractionTriggerResult {
  const maxDistance = options?.maxDistance ?? FINAL25D_ENTRANCE_INTERACTION_RADIUS
  const reachableMask = options?.reachableMask
  if (!state) {
    return { state, changed: false, action: 'none', interaction: { kind: 'none' } }
  }
  if (state.mode === 'indoor') {
    const next = exitFinal25DBuilding(state, catalog, grid, { reachableMask })
    const changed = next.mode !== state.mode || next.buildingId !== state.buildingId
    return {
      state: next,
      changed,
      action: changed ? 'exited' : 'none',
      interaction: getInteractionInfo(changed ? next : state, catalog, grid, maxDistance, reachableMask),
    }
  }
  if (state.mode !== 'outdoor') {
    return {
      state: { ...state },
      changed: false,
      action: 'none',
      interaction: getInteractionInfo(state, catalog, grid, maxDistance, reachableMask),
    }
  }
  const nearby = findNearbyEntranceInfo(state, catalog, grid, maxDistance, reachableMask)
  if (!nearby) {
    return {
      state: { ...state },
      changed: false,
      action: 'none',
      interaction: getInteractionInfo(state, catalog, grid, maxDistance, reachableMask),
    }
  }
  const entrance = getEntranceById(catalog, nearby.entranceId)
  if (!entrance) {
    return {
      state: { ...state },
      changed: false,
      action: 'none',
      interaction: getInteractionInfo(state, catalog, grid, maxDistance, reachableMask),
    }
  }
  const next = enterFinal25DBuilding(state, entrance, catalog, grid, {
    maxDistance,
    reachableMask,
  })
  const changed =
    next.mode !== state.mode ||
    next.buildingId !== state.buildingId ||
    next.currentEntranceId !== state.currentEntranceId
  return {
    state: next,
    changed,
    action: changed ? 'entered' : 'none',
    interaction: getInteractionInfo(changed ? next : state, catalog, grid, maxDistance, reachableMask),
  }
}

export function getBuildingEntranceAudit(
  catalog: Final25DEntranceData,
): Final25DBuildingEntranceAudit {
  let confirmed = 0
  let candidate = 0
  let unverified = 0
  let blocked = 0
  const enterableBuildingIds: string[] = []
  const nonEnterableBuildingIds: string[] = []
  for (const building of catalog.buildings) {
    switch (building.entranceState) {
      case 'confirmed':
        confirmed += 1
        break
      case 'candidate':
        candidate += 1
        break
      case 'unverified':
        unverified += 1
        break
      case 'blocked':
        blocked += 1
        break
    }
    if (isEnterableBuilding(catalog, building.buildingId)) {
      enterableBuildingIds.push(building.buildingId)
    } else {
      nonEnterableBuildingIds.push(building.buildingId)
    }
  }
  return {
    totalBuildings: catalog.buildings.length,
    confirmed,
    candidate,
    unverified,
    blocked,
    enterableBuildingIds,
    nonEnterableBuildingIds,
  }
}

export function auditFinal25DEntranceAccess(
  catalog: Final25DEntranceData,
  grid: Final25DWalkGrid,
  spawn: { x: number; y: number },
): Final25DEntranceAccessAudit {
  const mask = computeFinal25DReachableMask(grid, spawn)
  const usableEntrances = catalog.entrances.filter((entrance) => {
    if (!isUsableEntrance(entrance)) return false
    const record = getBuildingEntranceRecord(catalog, entrance.buildingId)
    return record?.canEnter === true
  })
  const reachableEntranceIds: string[] = []
  const unreachableUsableEntranceIds: string[] = []
  const reachableBuildings = new Set<string>()
  let entrancesWithAccessPoint = 0
  let maxAccessDistance = 0
  for (const entrance of usableEntrances) {
    // Phase 22: only spawn-reachable access points within the entrance
    // interaction radius count as safe entry/exit locations.
    const accessPoint = resolveReachableEntranceAccessPoint(
      entrance,
      grid,
      mask,
      FINAL25D_ENTRANCE_INTERACTION_RADIUS,
      catalog,
    )
    let reachable = false
    if (accessPoint) {
      entrancesWithAccessPoint += 1
      const distance = Math.hypot(accessPoint.x - entrance.x, accessPoint.y - entrance.y)
      if (Number.isFinite(distance) && distance > maxAccessDistance) maxAccessDistance = distance
      reachable = isFinal25DPointReachable(mask, grid, accessPoint)
    }
    if (reachable) {
      reachableEntranceIds.push(entrance.id)
      reachableBuildings.add(entrance.buildingId)
    } else {
      unreachableUsableEntranceIds.push(entrance.id)
    }
  }
  const buildingRecords = catalog.buildings.filter(
    (building) => building.canEnter === true && building.usableEntranceIds.length > 0,
  )
  const reachableBuildingIds: string[] = []
  const unreachableCandidateBuildingIds: string[] = []
  for (const building of buildingRecords) {
    if (reachableBuildings.has(building.buildingId)) {
      reachableBuildingIds.push(building.buildingId)
    } else {
      unreachableCandidateBuildingIds.push(building.buildingId)
    }
  }
  return {
    usableEntranceCount: usableEntrances.length,
    entrancesWithAccessPoint,
    reachableEntranceIds,
    unreachableUsableEntranceIds,
    buildingsWithUsableEntrance: buildingRecords.length,
    reachableBuildingIds,
    unreachableCandidateBuildingIds,
    maxAccessDistance,
  }
}
