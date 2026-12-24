/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'
import mapRaw from '../../public/maps/sfc-final-2.5d.json?raw'
import { validateFinal25DMapData, type Final25DMapData } from './sfcFinal25DData'
import { SFC_BUILDING_MASTER, getBuildingMasterEntry } from './sfcBuildingMaster'
import {
  FINAL25D_PLAYER_ID,
  FINAL25D_SPAWN_CANDIDATE,
  resolveFinal25DSpawn,
  type Final25DPlayerState,
  type Final25DWalkGrid,
  type Point,
} from './sfcFinal25DPlayer'
import {
  computeFinal25DReachableMask,
  createFinal25DEnhancedWalkGrid,
  isFinal25DPointReachable,
} from './sfcFinal25DEnhancedWalk'
import { pointInRings, planeToScreen } from './sfcFinal25DProjection'
import {
  FINAL25D_ENTRANCES,
  getBuildingEntranceRecord,
  getEntranceById,
  getUsableEntrances,
  isUsableEntrance,
  type Final25DEntranceData,
} from './sfcFinal25DEntrances'
import {
  FINAL25D_ENTRANCE_INTERACTION_RADIUS,
  FINAL25D_EXIT_ACCESS_MAX_DISTANCE,
  auditFinal25DEntranceAccess,
  canEnterBuilding,
  enterFinal25DBuilding,
  exitFinal25DBuilding,
  findNearbyEntranceInfo,
  getBuildingEntranceAudit,
  getBuildingNameForDisplay,
  getInteractionInfo,
  resolveEntranceAccessPoint,
  resolveReachableEntranceAccessPoint,
  triggerPlayerInteraction,
} from './sfcFinal25DFacilities'

const data: Final25DMapData = validateFinal25DMapData(JSON.parse(mapRaw) as unknown)
const enhancedGrid = createFinal25DEnhancedWalkGrid(data)
const catalog = FINAL25D_ENTRANCES
const spawnPoint = resolveFinal25DSpawn(data, enhancedGrid)
const reachableMask = computeFinal25DReachableMask(enhancedGrid, spawnPoint)

const usableEntrances = catalog.entrances.filter(isUsableEntrance)
const enterableBuildings = catalog.buildings.filter((b) => b.canEnter && b.usableEntranceIds.length > 0)

function makeOutdoorState(pt: Point, overrides: Partial<Final25DPlayerState> = {}): Final25DPlayerState {
  return {
    id: FINAL25D_PLAYER_ID,
    x: pt.x,
    y: pt.y,
    facing: 'down',
    moving: false,
    mode: 'outdoor',
    buildingId: null,
    spawned: true,
    spawnStatus: 'provisional',
    spawnLabel: FINAL25D_SPAWN_CANDIDATE.label,
    spawnSourceId: 'phase6b-wn003',
    spawnEvidence: {
      kind: 'candidate_node',
      sourceId: 'phase6b-wn003',
      status: 'provisional',
      confidence: 'medium',
      label: FINAL25D_SPAWN_CANDIDATE.label,
      source: FINAL25D_SPAWN_CANDIDATE.source,
    },
    currentEntranceId: null,
    currentExitId: null,
    indoorMapState: 'not_verified',
    transitionState: 'idle',
    ...overrides,
  }
}

function makeIndoorState(
  buildingId: string,
  entranceId: string | null,
  pt: Point = { x: 0, y: 0 },
  overrides: Partial<Final25DPlayerState> = {},
): Final25DPlayerState {
  return {
    ...makeOutdoorState(pt),
    mode: 'indoor',
    buildingId,
    currentEntranceId: entranceId,
    currentExitId: entranceId,
    ...overrides,
  }
}

function cloneCatalog(): Final25DEntranceData {
  return JSON.parse(JSON.stringify(catalog)) as Final25DEntranceData
}

const fakeBlockedGrid: Final25DWalkGrid = {
  ...enhancedGrid,
  isWalkableAt: () => false,
  nearestWalkablePoint: () => null,
}

describe('Final25D facilities display/access helpers', () => {
  it('resolves building display names from the master and never fabricates B-numbers', () => {
    expect(getBuildingNameForDisplay('B013')).toBe(getBuildingMasterEntry('B013')!.displayName)
    expect(getBuildingNameForDisplay('B001')).toBe(getBuildingMasterEntry('B001')!.displayName)
    expect(getBuildingNameForDisplay('B999')).toBe('建物')
    expect(getBuildingNameForDisplay('')).toBe('建物')
    expect(getBuildingNameForDisplay('B999')).not.toMatch(/^B\d{3}$/)
    for (const entry of SFC_BUILDING_MASTER.buildings) {
      expect(getBuildingNameForDisplay(entry.buildingId)).toBe(entry.displayName)
    }
  })

  it('resolves every usable entrance to a walkable access point within 32px', () => {
    let maxDistance = 0
    for (const entrance of usableEntrances) {
      const access = resolveEntranceAccessPoint(entrance, enhancedGrid)
      expect(access, entrance.id).not.toBeNull()
      expect(enhancedGrid.isWalkableAt(access!.x, access!.y)).toBe(true)
      const dist = Math.hypot(access!.x - entrance.x, access!.y - entrance.y)
      expect(dist).toBeLessThanOrEqual(FINAL25D_ENTRANCE_INTERACTION_RADIUS)
      maxDistance = Math.max(maxDistance, dist)
    }
    expect(maxDistance).toBeLessThanOrEqual(32)

    // A directly-walkable entrance point is returned unchanged.
    const spawn = resolveFinal25DSpawn(data, enhancedGrid)
    const anyEntrance = usableEntrances[0]!
    const onRoad = { ...anyEntrance, x: spawn.x, y: spawn.y }
    expect(resolveEntranceAccessPoint(onRoad, enhancedGrid)).toEqual({ x: spawn.x, y: spawn.y })

    // Blocked grid returns null; invalid inputs return null.
    const offRoad = { ...anyEntrance, x: spawn.x + 9999, y: spawn.y }
    expect(resolveEntranceAccessPoint(offRoad, enhancedGrid, FINAL25D_EXIT_ACCESS_MAX_DISTANCE)).toBeNull()
    expect(resolveEntranceAccessPoint(anyEntrance, fakeBlockedGrid)).toBeNull()
    expect(resolveEntranceAccessPoint({ ...anyEntrance, x: Number.NaN }, enhancedGrid)).toBeNull()
    expect(resolveEntranceAccessPoint(offRoad, enhancedGrid, 0)).toBeNull()
  })

  it('findNearbyEntranceInfo returns nearest usable entrance info for outdoor states only', () => {
    const entrance = usableEntrances.find((candidate) => {
      if (enhancedGrid.isWalkableAt(candidate.x, candidate.y)) return false
      const access = resolveEntranceAccessPoint(candidate, enhancedGrid)
      if (!access) return false
      return (
        findNearbyEntranceInfo(
          makeOutdoorState(access),
          catalog,
          enhancedGrid,
          FINAL25D_ENTRANCE_INTERACTION_RADIUS,
        )?.entranceId === candidate.id
      )
    })!
    const access = resolveEntranceAccessPoint(entrance, enhancedGrid)!
    const state = makeOutdoorState(access)
    const info = findNearbyEntranceInfo(state, catalog, enhancedGrid, FINAL25D_ENTRANCE_INTERACTION_RADIUS)
    expect(info).not.toBeNull()
    expect(info!.kind).toBe('entrance')
    expect(info!.entranceId).toBe(entrance.id)
    expect(info!.buildingId).toBe(entrance.buildingId)
    expect(info!.buildingName).toBe(getBuildingNameForDisplay(entrance.buildingId))
    expect(info!.entranceStatus).toBe(entrance.status)
    expect(info!.provisional).toBe(entrance.status !== 'confirmed')
    expect(info!.connectionStatus).toBe(entrance.connectionStatus)
    expect(info!.distance).toBeCloseTo(
      Math.hypot(access.x - entrance.x, access.y - entrance.y),
      9,
    )
    expect(info!.distance).toBeLessThanOrEqual(32)

    // maxDistance boundary is inclusive.
    expect(findNearbyEntranceInfo(state, catalog, enhancedGrid, info!.distance)).not.toBeNull()
    expect(findNearbyEntranceInfo(state, catalog, enhancedGrid, Math.max(0, info!.distance - 0.0001))).toBeNull()

    // Indoor, non-finite coords, and blocked-access grid yield null.
    expect(findNearbyEntranceInfo(makeIndoorState(entrance.buildingId, entrance.id, access), catalog, enhancedGrid)).toBeNull()
    expect(findNearbyEntranceInfo(makeOutdoorState({ x: Number.NaN, y: 0 }), catalog, enhancedGrid)).toBeNull()
    expect(
      findNearbyEntranceInfo(makeOutdoorState({ x: entrance.x, y: entrance.y }), catalog, fakeBlockedGrid),
    ).toBeNull()
  })
})

describe('Final25D building enter/exit decisions', () => {
  const entrance = usableEntrances[0]!
  const access = resolveEntranceAccessPoint(entrance, enhancedGrid)!

  it('canEnterBuilding accepts a nearby candidate entrance and returns its access point', () => {
    const state = makeOutdoorState(access)
    const decision = canEnterBuilding(state, entrance, catalog, enhancedGrid)
    expect(decision).toEqual({ ok: true, accessPoint: access })
  })

  it('rejects busy transitions, bad states, bad entrances, mismatch, blocked/unverified, no access, and too far', () => {
    const goodState = makeOutdoorState(access)
    expect(canEnterBuilding({ ...goodState, transitionState: 'entering' }, entrance, catalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'transition_busy',
    })
    expect(canEnterBuilding({ ...goodState, transitionState: 'exiting' }, entrance, catalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'transition_busy',
    })

    const indoor = makeIndoorState(entrance.buildingId, entrance.id, access)
    expect(canEnterBuilding(indoor, entrance, catalog, enhancedGrid)).toEqual({ ok: false, reason: 'bad_state' })
    expect(canEnterBuilding({ ...goodState, spawned: false }, entrance, catalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'bad_state',
    })
    expect(canEnterBuilding({ ...goodState, x: Number.NaN }, entrance, catalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'bad_state',
    })
    expect(canEnterBuilding({ ...goodState, x: -5 }, entrance, catalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'bad_state',
    })

    const bogusEntrance = { ...entrance, id: 'NO-SUCH-ENTRANCE' }
    expect(canEnterBuilding(goodState, bogusEntrance, catalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'bad_entrance',
    })

    const otherBuilding = catalog.buildings.find((b) => b.buildingId !== entrance.buildingId)!
    const mismatched = { ...entrance, buildingId: otherBuilding.buildingId }
    expect(canEnterBuilding(goodState, mismatched, catalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'building_mismatch',
    })

    // Synthetic unverified/blocked entrance variants in a cloned catalog.
    const unverifiedCatalog = cloneCatalog()
    const unverifiedEntrance = getEntranceById(unverifiedCatalog, entrance.id)!
    unverifiedEntrance.status = 'unverified'
    unverifiedEntrance.confirmed = false
    unverifiedEntrance.usableForProvisionalEntry = false
    expect(canEnterBuilding(goodState, unverifiedEntrance, unverifiedCatalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'unverified_entrance',
    })

    const blockedCatalog = cloneCatalog()
    const blockedEntrance = getEntranceById(blockedCatalog, entrance.id)!
    blockedEntrance.status = 'blocked'
    blockedEntrance.confirmed = false
    blockedEntrance.usableForProvisionalEntry = false
    expect(canEnterBuilding(goodState, blockedEntrance, blockedCatalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'blocked_entrance',
    })

    // A candidate entrance marked not usable is still rejected as unverified/unusable.
    const notUsableCatalog = cloneCatalog()
    const notUsableEntrance = getEntranceById(notUsableCatalog, entrance.id)!
    notUsableEntrance.usableForProvisionalEntry = false
    expect(canEnterBuilding(goodState, notUsableEntrance, notUsableCatalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'unverified_entrance',
    })

    expect(canEnterBuilding(goodState, entrance, catalog, fakeBlockedGrid)).toEqual({
      ok: false,
      reason: 'no_access_point',
    })

    const farX = entrance.x + 60 <= enhancedGrid.mapW ? entrance.x + 60 : entrance.x - 60
    const farState = makeOutdoorState({ x: farX, y: entrance.y })
    expect(canEnterBuilding(farState, entrance, catalog, enhancedGrid)).toEqual({
      ok: false,
      reason: 'too_far',
    })
    expect(canEnterBuilding(goodState, entrance, catalog, enhancedGrid, -1)).toEqual({
      ok: false,
      reason: 'too_far',
    })
  })

  it('enterFinal25DBuilding transitions to indoor with entrance/exit ids and is atomic', () => {
    const state = makeOutdoorState(access, { facing: 'left' })
    const entered = enterFinal25DBuilding(state, entrance, catalog, enhancedGrid)
    expect(entered).not.toBe(state)
    expect(entered.mode).toBe('indoor')
    expect(entered.buildingId).toBe(entrance.buildingId)
    expect(entered.currentEntranceId).toBe(entrance.id)
    expect(entered.currentExitId).toBe(entrance.id)
    expect(entered.indoorMapState).toBe('not_verified')
    expect(entered.transitionState).toBe('idle')
    expect(entered.x).toBe(access.x)
    expect(entered.y).toBe(access.y)
    expect(entered.moving).toBe(false)
    expect(entered.spawned).toBe(true)
    expect(entered.facing).toBe('left')
    expect(entered.id).toBe(state.id)
    expect(entered.spawnEvidence).toEqual(state.spawnEvidence)
    expect(entered.spawnStatus).toBe(state.spawnStatus)
    // Input state is not mutated.
    expect(state.mode).toBe('outdoor')
    expect(state.buildingId).toBeNull()

    // Double enter is rejected unchanged.
    const doubleEnter = enterFinal25DBuilding(entered, entrance, catalog, enhancedGrid)
    expect(doubleEnter).not.toBe(entered)
    expect(doubleEnter).toEqual(entered)

    // Too far and busy transition are rejected unchanged (new object, equal values).
    const farState = makeOutdoorState({ x: entrance.x + 60, y: entrance.y })
    const farResult = enterFinal25DBuilding(farState, entrance, catalog, enhancedGrid)
    expect(farResult).not.toBe(farState)
    expect(farResult).toEqual(farState)

    const busyState = makeOutdoorState(access, { transitionState: 'entering' })
    const busyResult = enterFinal25DBuilding(busyState, entrance, catalog, enhancedGrid)
    expect(busyResult).not.toBe(busyState)
    expect(busyResult).toEqual(busyState)
  })

  it('exitFinal25DBuilding exits through the same usable entrance access point', () => {
    const state = makeOutdoorState(access, { facing: 'right' })
    const entered = enterFinal25DBuilding(state, entrance, catalog, enhancedGrid)
    const exited = exitFinal25DBuilding(entered, catalog, enhancedGrid)
    expect(exited.mode).toBe('outdoor')
    expect(exited.buildingId).toBeNull()
    expect(exited.currentEntranceId).toBeNull()
    expect(exited.currentExitId).toBeNull()
    expect(exited.indoorMapState).toBe('not_verified')
    expect(exited.transitionState).toBe('idle')
    expect(exited.x).toBe(access.x)
    expect(exited.y).toBe(access.y)
    expect(enhancedGrid.isWalkableAt(exited.x, exited.y)).toBe(true)
    expect(exited.moving).toBe(false)
    expect(exited.spawned).toBe(true)
    expect(exited.facing).toBe('right')
    expect(exited.spawnEvidence).toEqual(state.spawnEvidence)
    expect(exited.id).toBe(state.id)

    // Falls back to currentEntranceId when currentExitId is null.
    const fallbackExit = exitFinal25DBuilding(
      makeIndoorState(entrance.buildingId, entrance.id, access, { currentExitId: null }),
      catalog,
      enhancedGrid,
    )
    expect(fallbackExit.mode).toBe('outdoor')
    expect(fallbackExit.buildingId).toBeNull()
    expect(fallbackExit.x).toBe(access.x)
    expect(fallbackExit.y).toBe(access.y)

    // Outdoor, busy, missing entrance id, fake blocked grid, unknown building -> unchanged clone.
    const outdoor = makeOutdoorState(access)
    const fromOutdoor = exitFinal25DBuilding(outdoor, catalog, enhancedGrid)
    expect(fromOutdoor).not.toBe(outdoor)
    expect(fromOutdoor).toEqual(outdoor)

    for (const badState of [
      makeIndoorState(entrance.buildingId, entrance.id, access, { transitionState: 'exiting' }),
      makeIndoorState(entrance.buildingId, null, access, { currentExitId: null }),
      makeIndoorState('B999', entrance.id, access),
      makeIndoorState(entrance.buildingId, entrance.id, access, { currentExitId: 'NO-SUCH' }),
    ]) {
      const rejected = exitFinal25DBuilding(badState, catalog, enhancedGrid)
      expect(rejected).not.toBe(badState)
      expect(rejected).toEqual(badState)
    }

    const blockedExit = exitFinal25DBuilding(
      makeIndoorState(entrance.buildingId, entrance.id, access),
      catalog,
      fakeBlockedGrid,
    )
    expect(blockedExit.mode).toBe('indoor')
    expect(blockedExit.buildingId).toBe(entrance.buildingId)

    // Unverified/blocked exit entrance in cloned catalog is rejected.
    const blockedCatalog = cloneCatalog()
    const blockedEntrance = getEntranceById(blockedCatalog, entrance.id)!
    blockedEntrance.status = 'blocked'
    blockedEntrance.usableForProvisionalEntry = false
    const blockedExitState = makeIndoorState(entrance.buildingId, entrance.id, access)
    const blockedResult = exitFinal25DBuilding(blockedExitState, blockedCatalog, enhancedGrid)
    expect(blockedResult).toEqual(blockedExitState)
  })

  it('enters and exits all 93 usable entrances and all 51 candidate buildings without wall crossing', () => {
    expect(usableEntrances).toHaveLength(93)
    expect(enterableBuildings).toHaveLength(51)

    for (const e of usableEntrances) {
      const point = resolveEntranceAccessPoint(e, enhancedGrid)
      expect(point, e.id).not.toBeNull()
      const outdoor = makeOutdoorState(point!)
      const entered = enterFinal25DBuilding(outdoor, e, catalog, enhancedGrid)
      expect(entered.mode, e.id).toBe('indoor')
      expect(entered.buildingId, e.id).toBe(e.buildingId)
      expect(entered.currentEntranceId, e.id).toBe(e.id)
      expect(entered.currentExitId, e.id).toBe(e.id)

      const exited = exitFinal25DBuilding(entered, catalog, enhancedGrid)
      expect(exited.mode, e.id).toBe('outdoor')
      expect(exited.buildingId, e.id).toBeNull()
      expect(exited.x, e.id).toBe(point!.x)
      expect(exited.y, e.id).toBe(point!.y)
      expect(enhancedGrid.isWalkableAt(exited.x, exited.y), e.id).toBe(true)
      expect(exited.currentEntranceId, e.id).toBeNull()
      expect(exited.currentExitId, e.id).toBeNull()
    }

    for (const building of enterableBuildings) {
      const entrances = getUsableEntrances(catalog, building.buildingId)
      expect(entrances.length, building.buildingId).toBeGreaterThan(0)
      const e = entrances[0]!
      const point = resolveEntranceAccessPoint(e, enhancedGrid)!
      const entered = enterFinal25DBuilding(makeOutdoorState(point), e, catalog, enhancedGrid)
      expect(entered.mode).toBe('indoor')
      expect(entered.buildingId).toBe(building.buildingId)
      const exited = exitFinal25DBuilding(entered, catalog, enhancedGrid)
      expect(exited.mode).toBe('outdoor')
      expect(exited.buildingId).toBeNull()
      expect(enhancedGrid.isWalkableAt(exited.x, exited.y)).toBe(true)
    }
  })
})

describe('Final25D interaction info and triggerPlayerInteraction', () => {
  const entrance = usableEntrances[0]!
  const access = resolveEntranceAccessPoint(entrance, enhancedGrid)!

  it('getInteractionInfo reports outdoor entrance, indoor, and none states', () => {
    const outdoorInfo = getInteractionInfo(makeOutdoorState(access), catalog, enhancedGrid)
    expect(outdoorInfo.kind).toBe('entrance')
    if (outdoorInfo.kind === 'entrance') {
      expect(outdoorInfo.entranceId).toBe(entrance.id)
      expect(outdoorInfo.buildingId).toBe(entrance.buildingId)
    }

    const far = makeOutdoorState({ x: 0, y: 0 })
    expect(getInteractionInfo(far, catalog, enhancedGrid)).toEqual({ kind: 'none' })

    const indoor = makeIndoorState(entrance.buildingId, entrance.id, access)
    const indoorInfo = getInteractionInfo(indoor, catalog, enhancedGrid)
    expect(indoorInfo.kind).toBe('indoor')
    if (indoorInfo.kind === 'indoor') {
      expect(indoorInfo.buildingId).toBe(entrance.buildingId)
      expect(indoorInfo.buildingName).toBe(getBuildingNameForDisplay(entrance.buildingId))
      expect(indoorInfo.entranceId).toBe(entrance.id)
      expect(indoorInfo.indoorMapState).toBe('not_verified')
      expect(indoorInfo.exitAvailable).toBe(true)
      expect(indoorInfo.indoorMapStatus).toBe('unverified')
    }

    const noExitInfo = getInteractionInfo(
      makeIndoorState(entrance.buildingId, null, access, { currentExitId: null }),
      catalog,
      enhancedGrid,
    )
    expect(noExitInfo.kind).toBe('indoor')
    if (noExitInfo.kind === 'indoor') {
      expect(noExitInfo.entranceId).toBeNull()
      expect(noExitInfo.exitAvailable).toBe(false)
    }

    const indoorsMapped = catalog.entrances.find((e) => e.buildingId === 'B016')!
    const mappedAccess = resolveEntranceAccessPoint(indoorsMapped, enhancedGrid)!
    const mappedOutdoor = makeOutdoorState(mappedAccess)
    const mappedEntered = enterFinal25DBuilding(mappedOutdoor, indoorsMapped, catalog, enhancedGrid)
    expect(mappedEntered.mode).toBe('indoor')
    expect(mappedEntered.buildingId).toBe('B016')
    expect(mappedEntered.indoorMapState).toBe('available')
    const mappedInfo = getInteractionInfo(mappedEntered, catalog, enhancedGrid)
    expect(mappedInfo.kind).toBe('indoor')
    if (mappedInfo.kind === 'indoor') {
      expect(mappedInfo.indoorMapState).toBe('available')
      expect(mappedInfo.indoorMapStatus).toBe('official_floorplan_schematic')
      expect(mappedInfo.exitAvailable).toBe(true)
    }
    const mappedExited = exitFinal25DBuilding(mappedEntered, catalog, enhancedGrid)
    expect(mappedExited.mode).toBe('outdoor')
    expect(mappedExited.buildingId).toBeNull()
    expect(mappedExited.indoorMapState).toBe('not_verified')
    expect(enhancedGrid.isWalkableAt(mappedExited.x, mappedExited.y)).toBe(true)

    const unknownBuilding = getInteractionInfo(makeIndoorState('B999', entrance.id, access), catalog, enhancedGrid)
    expect(unknownBuilding.kind).toBe('indoor')
    if (unknownBuilding.kind === 'indoor') {
      expect(unknownBuilding.buildingName).toBe('建物')
      expect(unknownBuilding.exitAvailable).toBe(false)
      expect(unknownBuilding.indoorMapStatus).toBe('unverified')
    }
  })

  it('triggerPlayerInteraction enters then exits atomically and returns none when nothing applies', () => {
    const outdoor = makeOutdoorState(access, { facing: 'up' })
    const enteredResult = triggerPlayerInteraction(outdoor, catalog, enhancedGrid)
    expect(enteredResult.action).toBe('entered')
    expect(enteredResult.changed).toBe(true)
    expect(enteredResult.state.mode).toBe('indoor')
    expect(enteredResult.state.buildingId).toBe(entrance.buildingId)
    expect(enteredResult.state.currentEntranceId).toBe(entrance.id)
    expect(enteredResult.state.currentExitId).toBe(entrance.id)
    expect(enteredResult.state.facing).toBe('up')
    expect(enteredResult.interaction.kind).toBe('indoor')
    expect(outdoor.mode).toBe('outdoor')

    const exitedResult = triggerPlayerInteraction(enteredResult.state, catalog, enhancedGrid)
    expect(exitedResult.action).toBe('exited')
    expect(exitedResult.changed).toBe(true)
    expect(exitedResult.state.mode).toBe('outdoor')
    expect(exitedResult.state.buildingId).toBeNull()
    expect(exitedResult.state.currentEntranceId).toBeNull()
    expect(exitedResult.state.currentExitId).toBeNull()
    expect(exitedResult.state.x).toBe(access.x)
    expect(exitedResult.state.y).toBe(access.y)
    expect(enhancedGrid.isWalkableAt(exitedResult.state.x, exitedResult.state.y)).toBe(true)
    expect(exitedResult.state.spawnEvidence).toEqual(outdoor.spawnEvidence)
    expect(exitedResult.state.facing).toBe('up')
    expect(['entrance', 'none']).toContain(exitedResult.interaction.kind)

    const far = makeOutdoorState({ x: 0, y: 0 })
    const noneResult = triggerPlayerInteraction(far, catalog, enhancedGrid)
    expect(noneResult.action).toBe('none')
    expect(noneResult.changed).toBe(false)
    expect(noneResult.state).toEqual(far)
    expect(noneResult.state).not.toBe(far)
    expect(noneResult.interaction).toEqual({ kind: 'none' })

    // Busy outdoor transition cannot enter.
    const busy = makeOutdoorState(access, { transitionState: 'entering' })
    const busyResult = triggerPlayerInteraction(busy, catalog, enhancedGrid)
    expect(busyResult.action).toBe('none')
    expect(busyResult.changed).toBe(false)
    expect(busyResult.state).toEqual(busy)

    // Indoor exit with no usable access returns none/unchanged interaction.
    const stuckIndoor = makeIndoorState(entrance.buildingId, entrance.id, access)
    const stuckResult = triggerPlayerInteraction(stuckIndoor, catalog, fakeBlockedGrid)
    expect(stuckResult.action).toBe('none')
    expect(stuckResult.changed).toBe(false)
    expect(stuckResult.state).toEqual(stuckIndoor)
    expect(stuckResult.interaction.kind).toBe('indoor')
    if (stuckResult.interaction.kind === 'indoor') {
      expect(stuckResult.interaction.exitAvailable).toBe(false)
    }

    // maxDistance override smaller than distance prevents entry.
    const nonDirectEntrance = usableEntrances.find((candidate) => !enhancedGrid.isWalkableAt(candidate.x, candidate.y))!
    const nonDirectAccess = resolveEntranceAccessPoint(nonDirectEntrance, enhancedGrid)!
    const smallRange = triggerPlayerInteraction(makeOutdoorState(nonDirectAccess), catalog, enhancedGrid, {
      maxDistance: 0.0001,
    })
    expect(smallRange.action).toBe('none')
    expect(smallRange.changed).toBe(false)
  })
})

describe('Final25D facility audits', () => {
  it('getBuildingEntranceAudit matches catalog meta counts and enterable building lists', () => {
    const audit = getBuildingEntranceAudit(catalog)
    expect(audit.totalBuildings).toBe(80)
    expect(audit.confirmed).toBe(catalog.meta.counts.buildingEntranceStateCounts.confirmed)
    expect(audit.candidate).toBe(catalog.meta.counts.buildingEntranceStateCounts.candidate)
    expect(audit.unverified).toBe(catalog.meta.counts.buildingEntranceStateCounts.unverified)
    expect(audit.blocked).toBe(catalog.meta.counts.buildingEntranceStateCounts.blocked)
    expect(audit.confirmed).toBe(0)
    expect(audit.candidate).toBe(51)
    expect(audit.unverified).toBe(29)
    expect(audit.enterableBuildingIds).toHaveLength(51)
    expect(audit.nonEnterableBuildingIds).toHaveLength(29)
    expect(audit.enterableBuildingIds).toEqual(enterableBuildings.map((b) => b.buildingId))
    const all = [...audit.enterableBuildingIds, ...audit.nonEnterableBuildingIds].sort()
    expect(all).toEqual(catalog.buildings.map((b) => b.buildingId).sort())
    for (const id of audit.enterableBuildingIds) {
      const record = getBuildingEntranceRecord(catalog, id)!
      expect(record.canEnter).toBe(true)
      expect(record.usableEntranceIds.length).toBeGreaterThan(0)
    }
  })

  it('auditFinal25DEntranceAccess reports Phase 22 reachable access-point and spawn-reachability counts', () => {
    const spawn = resolveFinal25DSpawn(data, enhancedGrid)
    const audit = auditFinal25DEntranceAccess(catalog, enhancedGrid, spawn)
    expect(audit.usableEntranceCount).toBe(93)
    expect(audit.entrancesWithAccessPoint).toBe(79)
    expect(audit.reachableEntranceIds.length + audit.unreachableUsableEntranceIds.length).toBe(93)
    expect(new Set(audit.reachableEntranceIds).size).toBe(audit.reachableEntranceIds.length)
    expect(new Set(audit.unreachableUsableEntranceIds).size).toBe(audit.unreachableUsableEntranceIds.length)
    expect(audit.buildingsWithUsableEntrance).toBe(51)
    expect(audit.reachableBuildingIds.length + audit.unreachableCandidateBuildingIds.length).toBe(51)
    expect(audit.maxAccessDistance).toBeGreaterThan(0)
    expect(audit.maxAccessDistance).toBeLessThanOrEqual(32)

    const usableIds = new Set(usableEntrances.map((e) => e.id))
    for (const id of [...audit.reachableEntranceIds, ...audit.unreachableUsableEntranceIds]) {
      expect(usableIds.has(id)).toBe(true)
    }
    const candidateBuildingIds = new Set(enterableBuildings.map((b) => b.buildingId))
    for (const id of [...audit.reachableBuildingIds, ...audit.unreachableCandidateBuildingIds]) {
      expect(candidateBuildingIds.has(id)).toBe(true)
    }
    // Phase 22: reachable-cell selection uses the existing spawn-reachable grid
    // within the existing 32px interaction radius. The four Phase 21 algorithm
    // mismatches (EC011/EC012/EC018/EC035) now have safe reachable access points;
    // no network edges or entrance candidates were added.
    expect(audit.reachableEntranceIds).toHaveLength(79)
    expect(audit.unreachableUsableEntranceIds).toHaveLength(14)
    expect(audit.unreachableUsableEntranceIds).toEqual([
      'EC001',
      'EC002',
      'EC003',
      'EC008',
      'EC010',
      'EC013',
      'EC016',
      'EC017',
      'EC019',
      'EC020',
      'EC024',
      'EC025',
      'EC026',
      'EC031',
    ])
    expect(audit.reachableBuildingIds).toHaveLength(45)
    expect(audit.unreachableCandidateBuildingIds).toEqual([
      'B001',
      'B002',
      'B012',
      'B015',
      'B018',
      'B022',
    ])
    expect(audit.reachableEntranceIds).toContain('EC093')
    expect(audit.reachableEntranceIds).toContain('EC081')
    expect(audit.reachableEntranceIds).toContain('EC011')
    expect(audit.reachableEntranceIds).toContain('EC012')
    expect(audit.reachableEntranceIds).toContain('EC018')
    expect(audit.reachableEntranceIds).toContain('EC035')
    expect(audit.reachableEntranceIds).not.toContain('EC010')
    expect(audit.reachableEntranceIds).not.toContain('EC001')

    // Non-walkable spawn makes everything unreachable.
    const none = auditFinal25DEntranceAccess(catalog, enhancedGrid, { x: -100, y: -100 })
    expect(none.reachableEntranceIds).toHaveLength(0)
    expect(none.unreachableUsableEntranceIds).toHaveLength(93)
    expect(none.reachableBuildingIds).toHaveLength(0)
    expect(none.unreachableCandidateBuildingIds).toHaveLength(51)
  })
})

describe('Phase 22 reachable access-point and exit teleport safety', () => {
  const projectedBuildingRings = data.buildings.map((b) =>
    b.planeFootprint.map((ring) =>
      ring.map(([x, y]) => planeToScreen(x, y, data.meta.projection.params)),
    ),
  )
  const isInsideAnyBuildingFootprint = (pt: Point): boolean =>
    projectedBuildingRings.some((rings) => pointInRings(pt, rings))
  const findEntrance = (id: string) => {
    const entrance = getEntranceById(catalog, id)
    if (!entrance) throw new Error(`missing entrance ${id}`)
    return entrance
  }
  const findNonWalkableBuildingCellNear = (entrance: Parameters<typeof resolveReachableEntranceAccessPoint>[0], radius: number) => {
    const cell = enhancedGrid.cell
    const c0 = Math.max(0, Math.floor((entrance.x - radius) / cell))
    const c1 = Math.min(enhancedGrid.cols - 1, Math.floor((entrance.x + radius) / cell))
    const r0 = Math.max(0, Math.floor((entrance.y - radius) / cell))
    const r1 = Math.min(enhancedGrid.rows - 1, Math.floor((entrance.y + radius) / cell))
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        const pt = { x: (c + 0.5) * cell, y: (r + 0.5) * cell }
        if (Math.hypot(pt.x - entrance.x, pt.y - entrance.y) > radius) continue
        if (enhancedGrid.isWalkableAt(pt.x, pt.y)) continue
        if (!isInsideAnyBuildingFootprint(pt)) continue
        return { ...pt, col: c, row: r }
      }
    }
    return null
  }

  it('prefers existing spawn-reachable cells for EC011/EC012/EC018/EC035 and exits to a safe reachable point', () => {
    const expected: Record<string, { x: number; y: number; distance: number }> = {
      EC011: { x: 386, y: 266, distance: 28.65775017338243 },
      EC012: { x: 366, y: 334, distance: 28.242298100544186 },
      EC018: { x: 206, y: 358, distance: 31.933695260649056 },
      EC035: { x: 366, y: 338, distance: 31.73732454067294 },
    }
    for (const [id, exp] of Object.entries(expected)) {
      const entrance = findEntrance(id)
      const legacy = resolveEntranceAccessPoint(entrance, enhancedGrid)
      expect(legacy, id).not.toBeNull()
      expect(isFinal25DPointReachable(reachableMask, enhancedGrid, legacy!), `${id} legacy point`).toBe(false)

      const safe = resolveReachableEntranceAccessPoint(entrance, enhancedGrid, reachableMask)
      expect(safe, id).toEqual({ x: exp.x, y: exp.y })
      expect(enhancedGrid.isWalkableAt(safe!.x, safe!.y), id).toBe(true)
      expect(isFinal25DPointReachable(reachableMask, enhancedGrid, safe!), id).toBe(true)
      expect(Math.hypot(safe!.x - entrance.x, safe!.y - entrance.y), id).toBeCloseTo(exp.distance, 6)
      expect(Math.hypot(safe!.x - entrance.x, safe!.y - entrance.y), id).toBeLessThanOrEqual(
        FINAL25D_ENTRANCE_INTERACTION_RADIUS,
      )

      const info = findNearbyEntranceInfo(
        makeOutdoorState(safe!),
        catalog,
        enhancedGrid,
        FINAL25D_ENTRANCE_INTERACTION_RADIUS,
        reachableMask,
      )
      expect(info?.entranceId, id).toBe(id)

      const entered = enterFinal25DBuilding(
        makeOutdoorState(safe!),
        entrance,
        catalog,
        enhancedGrid,
        { reachableMask },
      )
      expect(entered.mode, id).toBe('indoor')
      expect(entered.currentExitId, id).toBe(id)
      const exited = exitFinal25DBuilding(entered, catalog, enhancedGrid, { reachableMask })
      expect(exited.mode, id).toBe('outdoor')
      expect(exited.buildingId, id).toBeNull()
      expect(exited.x, id).toBe(safe!.x)
      expect(exited.y, id).toBe(safe!.y)
      expect(isFinal25DPointReachable(reachableMask, enhancedGrid, exited), `${id} exit`).toBe(true)

      // Consecutive exit from outdoor state is rejected without double teleport.
      const secondExit = exitFinal25DBuilding(exited, catalog, enhancedGrid, { reachableMask })
      expect(secondExit, id).not.toBe(exited)
      expect(secondExit, id).toEqual(exited)
    }
  })

  it('selects only spawn-reachable walkable access points for all 93 usable entrances', () => {
    const selectedIds: string[] = []
    const unavailableIds: string[] = []
    for (const entrance of usableEntrances) {
      const safe = resolveReachableEntranceAccessPoint(entrance, enhancedGrid, reachableMask)
      if (safe === null) {
        unavailableIds.push(entrance.id)
        expect(
          resolveReachableEntranceAccessPoint(entrance, enhancedGrid, reachableMask, FINAL25D_ENTRANCE_INTERACTION_RADIUS),
          entrance.id,
        ).toBeNull()
        continue
      }
      selectedIds.push(entrance.id)
      expect(enhancedGrid.isWalkableAt(safe.x, safe.y), entrance.id).toBe(true)
      expect(isFinal25DPointReachable(reachableMask, enhancedGrid, safe), entrance.id).toBe(true)
      const distance = Math.hypot(safe.x - entrance.x, safe.y - entrance.y)
      expect(distance, entrance.id).toBeLessThanOrEqual(FINAL25D_ENTRANCE_INTERACTION_RADIUS)
      expect(isInsideAnyBuildingFootprint(safe), `${entrance.id} not in building footprint`).toBe(false)
    }
    expect(selectedIds).toHaveLength(79)
    expect(unavailableIds).toEqual([
      'EC001',
      'EC002',
      'EC003',
      'EC008',
      'EC010',
      'EC013',
      'EC016',
      'EC017',
      'EC019',
      'EC020',
      'EC024',
      'EC025',
      'EC026',
      'EC031',
    ])
  })

  it('rejects exits for entrances with no safe reachable access point and keeps exitAvailable false', () => {
    const unavailableIds = [
      'EC001',
      'EC002',
      'EC003',
      'EC008',
      'EC010',
      'EC013',
      'EC016',
      'EC017',
      'EC019',
      'EC020',
      'EC024',
      'EC025',
      'EC026',
      'EC031',
    ]
    expect(unavailableIds).toHaveLength(14)
    for (const id of unavailableIds) {
      const entrance = findEntrance(id)
      const legacy = resolveEntranceAccessPoint(entrance, enhancedGrid)
      expect(legacy, id).not.toBeNull()
      expect(resolveReachableEntranceAccessPoint(entrance, enhancedGrid, reachableMask), id).toBeNull()
      const indoor = makeIndoorState(entrance.buildingId, entrance.id, { x: 0, y: 0 })
      const exited = exitFinal25DBuilding(indoor, catalog, enhancedGrid, { reachableMask })
      expect(exited, id).not.toBe(indoor)
      expect(exited, id).toEqual(indoor)
      const info = getInteractionInfo(
        indoor,
        catalog,
        enhancedGrid,
        FINAL25D_ENTRANCE_INTERACTION_RADIUS,
        reachableMask,
      )
      expect(info.kind, id).toBe('indoor')
      if (info.kind === 'indoor') expect(info.exitAvailable, id).toBe(false)
      const triggered = triggerPlayerInteraction(indoor, catalog, enhancedGrid, { reachableMask })
      expect(triggered.changed, id).toBe(false)
      expect(triggered.action, id).toBe('none')
      expect(triggered.state.mode, id).toBe('indoor')
      expect(triggered.state, id).toEqual(indoor)
    }
  })

  it('handles multiple entrance candidates of B011 independently and keeps safe exit mapping per entrance', () => {
    const b011 = usableEntrances.filter((e) => e.buildingId === 'B011')
    expect(b011.map((e) => e.id).sort()).toEqual(['EC008', 'EC009', 'EC010', 'EC011', 'EC012'])
    for (const entrance of b011) {
      const safe = resolveReachableEntranceAccessPoint(entrance, enhancedGrid, reachableMask)
      const indoor = makeIndoorState('B011', entrance.id, { x: 0, y: 0 })
      const exited = exitFinal25DBuilding(indoor, catalog, enhancedGrid, { reachableMask })
      if (safe === null) {
        expect(exited, entrance.id).toEqual(indoor)
      } else {
        expect(exited.mode, entrance.id).toBe('outdoor')
        expect(exited.x, entrance.id).toBe(safe.x)
        expect(exited.y, entrance.id).toBe(safe.y)
        expect(isFinal25DPointReachable(reachableMask, enhancedGrid, exited), entrance.id).toBe(true)
      }
    }
    // EC010 has no safe target while EC011 does; selecting EC011 must not reuse EC010's legacy isolated point.
    const ec010 = findEntrance('EC010')
    const ec011 = findEntrance('EC011')
    expect(resolveReachableEntranceAccessPoint(ec010, enhancedGrid, reachableMask)).toBeNull()
    const ec011Safe = resolveReachableEntranceAccessPoint(ec011, enhancedGrid, reachableMask)!
    expect(ec011Safe).not.toEqual(resolveEntranceAccessPoint(ec011, enhancedGrid))
    const ec011Exit = exitFinal25DBuilding(
      makeIndoorState('B011', 'EC011'),
      catalog,
      enhancedGrid,
      { reachableMask },
    )
    expect(ec011Exit.x).toBe(ec011Safe.x)
    expect(ec011Exit.y).toBe(ec011Safe.y)
    // An indoor state originating from the legacy isolated access point also
    // exits to the safe reachable point rather than being stranded.
    const legacyPoint = resolveEntranceAccessPoint(ec011, enhancedGrid)!
    const rescued = exitFinal25DBuilding(
      makeIndoorState('B011', 'EC011', legacyPoint),
      catalog,
      enhancedGrid,
      { reachableMask },
    )
    expect(rescued.mode).toBe('outdoor')
    expect(rescued.x).toBe(ec011Safe.x)
    expect(rescued.y).toBe(ec011Safe.y)
    expect(isFinal25DPointReachable(reachableMask, enhancedGrid, rescued)).toBe(true)
    expect(enhancedGrid.isWalkableAt(rescued.x, rescued.y)).toBe(true)
  })

  it('keeps B075 indoor state safe when no verified usable entrance exists', () => {
    const b075 = catalog.buildings.find((b) => b.buildingId === 'B075')!
    expect(b075.canEnter).toBe(false)
    expect(b075.entranceIds).toEqual([])
    const indoor = makeIndoorState('B075', null, { x: 0, y: 0 })
    const exited = exitFinal25DBuilding(indoor, catalog, enhancedGrid, { reachableMask })
    expect(exited).toEqual(indoor)
    const info = getInteractionInfo(
      indoor,
      catalog,
      enhancedGrid,
      FINAL25D_ENTRANCE_INTERACTION_RADIUS,
      reachableMask,
    )
    expect(info.kind).toBe('indoor')
    if (info.kind === 'indoor') {
      expect(info.exitAvailable).toBe(false)
      expect(info.indoorMapStatus).toBe('official_floorplan_schematic')
    }
    expect(triggerPlayerInteraction(indoor, catalog, enhancedGrid, { reachableMask }).changed).toBe(false)
  })

  it('never accepts a non-walkable building-footprint cell, empty mask, invalid mask, or blocked grid as an exit target', () => {
    const ec011 = findEntrance('EC011')
    const inside = findNonWalkableBuildingCellNear(ec011, FINAL25D_ENTRANCE_INTERACTION_RADIUS)
    expect(inside).not.toBeNull()
    expect(inside!.x).toBeDefined()
    expect(isInsideAnyBuildingFootprint(inside!)).toBe(true)
    expect(enhancedGrid.isWalkableAt(inside!.x, inside!.y)).toBe(false)

    const footprintMask = new Uint8Array(enhancedGrid.cols * enhancedGrid.rows)
    footprintMask[inside!.row * enhancedGrid.cols + inside!.col] = 1
    expect(resolveReachableEntranceAccessPoint(ec011, enhancedGrid, footprintMask)).toBeNull()

    const zeroMask = new Uint8Array(enhancedGrid.cols * enhancedGrid.rows)
    expect(resolveReachableEntranceAccessPoint(ec011, enhancedGrid, zeroMask)).toBeNull()
    expect(resolveReachableEntranceAccessPoint(ec011, enhancedGrid, new Uint8Array(1))).toBeNull()
    expect(resolveReachableEntranceAccessPoint(ec011, fakeBlockedGrid, reachableMask)).toBeNull()

    for (const mask of [footprintMask, zeroMask, new Uint8Array(1)]) {
      const indoor = makeIndoorState(ec011.buildingId, ec011.id)
      const exited = exitFinal25DBuilding(indoor, catalog, enhancedGrid, { reachableMask: mask })
      expect(exited).toEqual(indoor)
      expect(exited.mode).toBe('indoor')
      const info = getInteractionInfo(
        indoor,
        catalog,
        enhancedGrid,
        FINAL25D_ENTRANCE_INTERACTION_RADIUS,
        mask,
      )
      expect(info.kind).toBe('indoor')
      if (info.kind === 'indoor') expect(info.exitAvailable).toBe(false)
    }
    // Directly-walkable and reachable entrance cell is returned unchanged.
    const onRoad = { ...ec011, x: spawnPoint.x, y: spawnPoint.y }
    expect(resolveReachableEntranceAccessPoint(onRoad, enhancedGrid, reachableMask)).toEqual({
      x: spawnPoint.x,
      y: spawnPoint.y,
    })
    expect(resolveReachableEntranceAccessPoint({ ...ec011, x: Number.NaN }, enhancedGrid, reachableMask)).toBeNull()
  })
})

describe('Phase 24 entrance association and legacy safety guards', () => {
  const findEntrance = (id: string) => {
    const entrance = getEntranceById(catalog, id)
    if (!entrance) throw new Error(`missing entrance ${id}`)
    return entrance
  }

  it('prefers a self-associated access point for EC089 and avoids EC088 ambiguity', () => {
    const ec088 = findEntrance('EC088')
    const ec089 = findEntrance('EC089')
    const oldPoint = resolveReachableEntranceAccessPoint(ec089, enhancedGrid, reachableMask)
    expect(oldPoint).toEqual({ x: 978, y: 878 })
    expect(
      findNearbyEntranceInfo(makeOutdoorState(oldPoint!), catalog, enhancedGrid, 32, reachableMask)?.entranceId,
    ).toBe('EC089')

    const newPoint = resolveReachableEntranceAccessPoint(
      ec089,
      enhancedGrid,
      reachableMask,
      FINAL25D_ENTRANCE_INTERACTION_RADIUS,
      catalog,
    )
    expect(newPoint).toEqual({ x: 978, y: 878 })
    expect(enhancedGrid.isWalkableAt(newPoint!.x, newPoint!.y)).toBe(true)
    expect(isFinal25DPointReachable(reachableMask, enhancedGrid, newPoint!)).toBe(true)
    expect(Math.hypot(newPoint!.x - ec089.x, newPoint!.y - ec089.y)).toBeLessThanOrEqual(32)
    expect(
      findNearbyEntranceInfo(makeOutdoorState(newPoint!), catalog, enhancedGrid, 32, reachableMask)?.entranceId,
    ).toBe('EC089')

    const entered = enterFinal25DBuilding(makeOutdoorState(newPoint!), ec089, catalog, enhancedGrid, {
      reachableMask,
    })
    expect(entered.mode).toBe('indoor')
    expect(entered.buildingId).toBe('B074')
    const exited = exitFinal25DBuilding(entered, catalog, enhancedGrid, { reachableMask })
    expect(exited.mode).toBe('outdoor')
    expect(exited.x).toBe(978)
    expect(exited.y).toBe(878)
    expect(isFinal25DPointReachable(reachableMask, enhancedGrid, exited)).toBe(true)
    // EC088 retains its own safe point and remains separate from EC089.
    const ec088Point = resolveReachableEntranceAccessPoint(
      ec088,
      enhancedGrid,
      reachableMask,
      FINAL25D_ENTRANCE_INTERACTION_RADIUS,
      catalog,
    )
    expect(ec088Point).toEqual({ x: 982, y: 866 })
    expect(
      findNearbyEntranceInfo(makeOutdoorState(ec088Point!), catalog, enhancedGrid, 32, reachableMask)?.entranceId,
    ).toBe('EC088')
  })

  it('documents EC071/EC072 shared safe access point as same-building shadowing without cross-building mixing', () => {
    const ec071 = findEntrance('EC071')
    const ec072 = findEntrance('EC072')
    expect(ec071.buildingId).toBe('B049')
    expect(ec072.buildingId).toBe('B049')
    const p71 = resolveReachableEntranceAccessPoint(
      ec071,
      enhancedGrid,
      reachableMask,
      FINAL25D_ENTRANCE_INTERACTION_RADIUS,
      catalog,
    )
    const p72 = resolveReachableEntranceAccessPoint(
      ec072,
      enhancedGrid,
      reachableMask,
      FINAL25D_ENTRANCE_INTERACTION_RADIUS,
      catalog,
    )
    expect(p71).toEqual({ x: 882, y: 586 })
    expect(p72).toEqual({ x: 882, y: 590 })
    expect(enhancedGrid.isWalkableAt(p71!.x, p71!.y)).toBe(true)
    expect(enhancedGrid.isWalkableAt(p72!.x, p72!.y)).toBe(true)
    expect(isFinal25DPointReachable(reachableMask, enhancedGrid, p71!)).toBe(true)
    expect(isFinal25DPointReachable(reachableMask, enhancedGrid, p72!)).toBe(true)
    // EC071 is the nearest interactive entrance at both shared approach cells;
    // EC072 stays in the same building and never mixes with another building.
    expect(
      findNearbyEntranceInfo(makeOutdoorState(p71!), catalog, enhancedGrid, 32, reachableMask)?.entranceId,
    ).toBe('EC071')
    expect(
      findNearbyEntranceInfo(makeOutdoorState(p72!), catalog, enhancedGrid, 32, reachableMask)?.buildingId,
    ).toBe('B049')
    const nearestAtShared = findNearbyEntranceInfo(
      makeOutdoorState(p71!),
      catalog,
      enhancedGrid,
      32,
      reachableMask,
    )
    expect(nearestAtShared?.buildingId).toBe('B049')
    // If EC072 is supplied directly (legacy/synthetic state), it still
    // resolves to a safe same-building access point and exits safely.
    expect(canEnterBuilding(makeOutdoorState(p71!), ec072, catalog, enhancedGrid, 32, reachableMask)).toEqual({
      ok: true,
      accessPoint: p72,
    })
    const exited = exitFinal25DBuilding(
      makeIndoorState('B049', 'EC072', { x: 0, y: 0 }),
      catalog,
      enhancedGrid,
      { reachableMask },
    )
    expect(exited.mode).toBe('outdoor')
    expect(exited.buildingId).toBeNull()
    expect(exited.x).toBe(p72!.x)
    expect(exited.y).toBe(p72!.y)
    expect(ec072.buildingId).toBe(ec071.buildingId)
  })
})
