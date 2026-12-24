import { describe, expect, it } from 'vitest'
import { SFC_BUILDING_MASTER } from './sfcBuildingMaster'
import {
  FINAL25D_ENTRANCES,
  findNearbyUsableEntrance,
  getBuildingEntranceRecord,
  getEntranceById,
  getEntranceCatalogAudit,
  getUsableEntrances,
  isEnterableBuilding,
  isUsableEntrance,
  validateEntranceCatalogReferences,
  validateFinal25DEntrances,
  type Final25DBuildingEntranceRecord,
  type Final25DEntrance,
  type Final25DEntranceData,
} from './sfcFinal25DEntrances'
import { FINAL25D_WALK_NETWORK } from './sfcFinal25DWalkNetwork'

const cloneRaw = (): Record<string, any> => JSON.parse(JSON.stringify(FINAL25D_ENTRANCES)) as Record<string, any>
const masterIds = SFC_BUILDING_MASTER.buildings.map((b) => b.buildingId)

describe('sfcFinal25DEntrances generated data', () => {
  it('contains all 80 buildings sorted and all 93 candidate entrances', () => {
    const data = FINAL25D_ENTRANCES
    expect(data.meta.schemaVersion).toBe('1.0')
    expect(data.meta.phase).toBe('Phase 20')
    expect(data.meta.canvas).toEqual({ w: 1626, h: 1462 })
    expect(data.meta.coordinateSystem).toBe('sfc-final-2.5d screen logical px')
    expect(data.buildings).toHaveLength(80)
    expect(data.entrances).toHaveLength(93)
    expect(data.buildings.map((b) => b.buildingId)).toEqual([...masterIds].sort())
    expect(new Set(data.buildings.map((b) => b.buildingId)).size).toBe(80)
    expect(new Set(data.entrances.map((e) => e.id)).size).toBe(93)
    expect(data.meta.counts.totalBuildings).toBe(80)
    expect(data.meta.counts.entrancePointCount).toBe(93)
  })

  it('keeps Phase 20 policy counts: 0 confirmed, 93 candidate, 51/29 buildings, 92/1 connections, 21 indoor maps', () => {
    const counts = FINAL25D_ENTRANCES.meta.counts
    expect(counts.entranceStatusCounts).toEqual({ confirmed: 0, candidate: 93, unverified: 0, blocked: 0 })
    expect(counts.buildingEntranceStateCounts).toEqual({ confirmed: 0, candidate: 51, unverified: 29, blocked: 0 })
    expect(counts.usableEntranceCount).toBe(93)
    expect(counts.buildingsWithUsableEntrance).toBe(51)
    expect(counts.buildingsWithoutUsableEntrance).toBe(29)
    expect(counts.indoorMapsAvailable).toBe(21)
    expect(counts.entrancesWithCandidateNetworkConnection).toBe(92)
    expect(counts.entrancesWithUnverifiedNetworkConnection).toBe(1)
  })

  it('never marks entrances confirmed or indoor maps field-verified', () => {
    const indoorIds = new Set([
      'B013',
      'B016',
      'B030',
      'B033',
      'B036',
      'B039',
      'B040',
      'B041',
      'B042',
      'B044',
      'B045',
      'B048',
      'B057',
      'B067',
      'B070',
      'B071',
      'B072',
      'B074',
      'B075',
      'B077',
      'B080',
    ])
    for (const entrance of FINAL25D_ENTRANCES.entrances) {
      expect(entrance.status).toBe('candidate')
      expect(entrance.sourceStatus).toBe('visible_candidate')
      expect(entrance.confirmed).toBe(false)
      expect(entrance.usableForProvisionalEntry).toBe(true)
      expect(entrance.interiorConnection).toBeNull()
      expect(entrance.direction).toBeNull()
      expect(entrance.connectedToWalkNetwork).toBe(false)
      expect(entrance.sourceImplementationReady).toBe(false)
      expect(entrance.buildingId).toBeTruthy()
      expect(entrance.x).toBeGreaterThanOrEqual(0)
      expect(entrance.x).toBeLessThanOrEqual(1626)
      expect(entrance.y).toBeGreaterThanOrEqual(0)
      expect(entrance.y).toBeLessThanOrEqual(1462)
      expect(entrance.plane).toHaveLength(2)
      expect(entrance.review.reviewId).toBe(entrance.reviewId)
      expect(entrance.review.reviewerDecision).toBeNull()
      expect(entrance.review.reviewedAt).toBeNull()
      expect(entrance.review.statusAfter).toBeNull()
      expect(entrance.phase19?.action).toBe('connection_recomputed_against_phase19_network')
    }
    for (const building of FINAL25D_ENTRANCES.buildings) {
      if (indoorIds.has(building.buildingId)) {
        expect(building.indoor.status).toBe('candidate')
        expect(building.indoor.mapAvailable).toBe(true)
        expect(building.indoor.movementEnabled).toBe(true)
        expect(building.indoor.source).toBe(`src/lib/sfcFinal25DIndoorMaps.json#${building.buildingId}`)
        expect(building.indoor.exitMode).toBe(building.buildingId === 'B075' ? 'unavailable' : 'same_entrance')
      } else {
        expect(building.indoor.status).toBe('unverified')
        expect(building.indoor.mapAvailable).toBe(false)
        expect(building.indoor.movementEnabled).toBe(false)
        expect(building.indoor.source).toBeNull()
      }
      if (building.canEnter) {
        expect(building.entranceState).toBe('candidate')
        expect(building.indoor.exitMode).toBe('same_entrance')
        expect(building.usableEntranceIds.length).toBeGreaterThan(0)
      } else {
        expect(building.entranceState).toBe('unverified')
        expect(building.indoor.exitMode).toBe('unavailable')
        expect(building.entranceIds).toEqual([])
        expect(building.usableEntranceIds).toEqual([])
      }
    }
  })

  it('preserves entrance reviews, source fields, and valid network connections', () => {
    const edgeMap = new Map(FINAL25D_WALK_NETWORK.edges.map((e) => [e.id, e]))
    const nodeMap = new Map(FINAL25D_WALK_NETWORK.nodes.map((n) => [n.id, n]))
    for (const entrance of FINAL25D_ENTRANCES.entrances) {
      expect(entrance.reviewId).toBe(`I-${entrance.id}`)
      expect(entrance.review.reviewId).toBe(`I-${entrance.id}`)
      const edge = edgeMap.get(entrance.nearestWalkNetworkEdgeId)
      expect(edge).toBeDefined()
      expect(entrance.nearestWalkNetworkEdgeStatus).toBe(edge!.status)
      expect(entrance.connectionStatus).toBe(edge!.status)
      expect(entrance.exteriorConnection.edgeId).toBe(edge!.id)
      expect(entrance.exteriorConnection.edgeStatus).toBe(edge!.status)
      expect([edge!.from, edge!.to]).toContain(entrance.exteriorConnection.nodeId)
      expect(entrance.exteriorConnection.nodeId).toBe(entrance.nearestWalkNetworkNodeId)
      expect(nodeMap.has(entrance.nearestWalkNetworkNodeId)).toBe(true)
      expect(Number.isFinite(entrance.exteriorConnection.x)).toBe(true)
      expect(Number.isFinite(entrance.exteriorConnection.y)).toBe(true)
      expect(entrance.distanceToWalkNetworkPt).toBeGreaterThanOrEqual(0)
      expect(entrance.distanceToBuildingFootprintPt).toBeGreaterThanOrEqual(0)
      expect(entrance.source).toBe(`phase6b-walk-tracing/entrance-candidates.json#${entrance.id}`)
    }
    const candidateConnections = FINAL25D_ENTRANCES.entrances.filter((e) => e.connectionStatus === 'candidate')
    const unverifiedConnections = FINAL25D_ENTRANCES.entrances.filter((e) => e.connectionStatus === 'unverified')
    expect(candidateConnections).toHaveLength(92)
    expect(unverifiedConnections).toHaveLength(1)
    expect(unverifiedConnections[0]!.id).toBe('EC024')
  })

  it('keeps building records consistent with entrance lists', () => {
    const entranceMap = new Map(FINAL25D_ENTRANCES.entrances.map((e) => [e.id, e]))
    for (const building of FINAL25D_ENTRANCES.buildings) {
      const own = FINAL25D_ENTRANCES.entrances.filter((e) => e.buildingId === building.buildingId)
      expect(building.entranceIds).toEqual(own.map((e) => e.id))
      expect(building.usableEntranceIds).toEqual(own.filter((e) => e.usableForProvisionalEntry).map((e) => e.id))
      expect(building.canEnter).toBe(building.usableEntranceIds.length > 0)
      for (const id of building.entranceIds) expect(entranceMap.has(id)).toBe(true)
    }
  })
})

describe('sfcFinal25DEntrances lookups and audit', () => {
  it('provides lookup helpers', () => {
    const entrance = getEntranceById(FINAL25D_ENTRANCES, 'EC001')
    expect(entrance).toBeDefined()
    expect(entrance!.buildingId).toBe('B001')
    expect(getEntranceById(FINAL25D_ENTRANCES, 'NOPE')).toBeUndefined()
    expect(getBuildingEntranceRecord(FINAL25D_ENTRANCES, 'B001')?.canEnter).toBe(true)
    expect(getBuildingEntranceRecord(FINAL25D_ENTRANCES, 'NOPE')).toBeUndefined()
    expect(isUsableEntrance(entrance!)).toBe(true)
    expect(getUsableEntrances(FINAL25D_ENTRANCES, 'B001').map((e) => e.id)).toEqual(['EC001', 'EC002'])
    expect(getUsableEntrances(FINAL25D_ENTRANCES, 'B052')).toEqual([])
    expect(isEnterableBuilding(FINAL25D_ENTRANCES, 'B001')).toBe(true)
    expect(isEnterableBuilding(FINAL25D_ENTRANCES, 'B052')).toBe(false)
    expect(isEnterableBuilding(FINAL25D_ENTRANCES, 'NOPE')).toBe(false)
  })

  it('computes the entrance catalog audit with confirmed=0 invariant', () => {
    const audit = getEntranceCatalogAudit(FINAL25D_ENTRANCES)
    expect(audit.totalBuildings).toBe(80)
    expect(audit.totalEntrances).toBe(93)
    expect(audit.entranceStatusCounts).toEqual({ confirmed: 0, candidate: 93, unverified: 0, blocked: 0 })
    expect(audit.buildingEntranceStateCounts).toEqual({ confirmed: 0, candidate: 51, unverified: 29, blocked: 0 })
    expect(audit.confirmedEntranceCount).toBe(0)
    expect(audit.confirmedBuildingCount).toBe(0)
    expect(audit.usableEntranceCount).toBe(93)
    expect(audit.buildingsWithUsableEntrance).toHaveLength(51)
    expect(audit.buildingsWithoutUsableEntrance).toHaveLength(29)
    expect(audit.entrancesWithCandidateNetworkConnection).toBe(92)
    expect(audit.entrancesWithUnverifiedNetworkConnection).toBe(1)
    expect(audit.indoorMapsAvailable).toBe(21)
    expect(audit.confirmedInvariant).toBe(true)
    expect(audit.allReferencesValid).toBe(true)
    expect(audit.buildingsWithoutUsableEntrance).toContain('B052')
    const refs = validateEntranceCatalogReferences(FINAL25D_ENTRANCES, masterIds)
    expect(refs.valid).toBe(true)
    expect(refs.errors).toEqual([])
  })

  it('finds nearby usable entrances only outdoors and within maxDistance', () => {
    const entrance = FINAL25D_ENTRANCES.entrances[0]!
    const hit = findNearbyUsableEntrance({ x: entrance.x, y: entrance.y, mode: 'outdoor' }, FINAL25D_ENTRANCES)
    expect(hit).not.toBeNull()
    expect(hit!.entrance.id).toBe(entrance.id)
    expect(hit!.distance).toBeCloseTo(0, 9)
    expect(hit!.provisional).toBe(true)
    expect(findNearbyUsableEntrance({ x: entrance.x, y: entrance.y, mode: 'indoor' }, FINAL25D_ENTRANCES)).toBeNull()
    expect(findNearbyUsableEntrance({ x: Number.NaN, y: entrance.y, mode: 'outdoor' }, FINAL25D_ENTRANCES)).toBeNull()
    expect(findNearbyUsableEntrance({ x: 5000, y: 5000, mode: 'outdoor' }, FINAL25D_ENTRANCES)).toBeNull()
    expect(findNearbyUsableEntrance({ x: entrance.x, y: entrance.y, mode: 'outdoor' }, FINAL25D_ENTRANCES, -1)).toBeNull()
  })

  it('handles maxDistance boundary inclusive, nearest selection, and source-order tie breaking', () => {
    const base = structuredCloneData(FINAL25D_ENTRANCES)
    const source = base.entrances[0]!
    base.entrances = [
      { ...source, id: 'SYN-A', x: 500, y: 500 },
      { ...source, id: 'SYN-B', x: 510, y: 500 },
    ]
    const exact = findNearbyUsableEntrance({ x: 532, y: 500, mode: 'outdoor' }, base, 32)
    expect(exact?.entrance.id).toBe('SYN-B')
    expect(exact?.distance).toBeCloseTo(22, 9)
    const outside = findNearbyUsableEntrance({ x: 542.001, y: 500, mode: 'outdoor' }, base, 32)
    expect(outside).toBeNull()
    const boundary = findNearbyUsableEntrance({ x: 542, y: 500, mode: 'outdoor' }, base, 32)
    expect(boundary?.entrance.id).toBe('SYN-B')
    expect(boundary?.distance).toBeCloseTo(32, 9)
    const nearest = findNearbyUsableEntrance({ x: 502, y: 500, mode: 'outdoor' }, base, 32)
    expect(nearest?.entrance.id).toBe('SYN-A')

    const tie = structuredCloneData(FINAL25D_ENTRANCES)
    const tieSource = tie.entrances[0]!
    tie.entrances = [
      { ...tieSource, id: 'SYN-FIRST' },
      { ...tieSource, id: 'SYN-SECOND' },
    ]
    const picked = findNearbyUsableEntrance({ x: tieSource.x, y: tieSource.y, mode: 'outdoor' }, tie, 32)
    expect(picked?.entrance.id).toBe('SYN-FIRST')
  })

  it('excludes blocked/unverified entrances and buildings without records', () => {
    const blockedData = structuredCloneData(FINAL25D_ENTRANCES)
    const target = blockedData.entrances[0]!
    target.status = 'blocked'
    target.usableForProvisionalEntry = false
    // Ensure no other entrance is within range of the target position.
    for (let i = 1; i < blockedData.entrances.length; i++) {
      blockedData.entrances[i]!.x = 9000
      blockedData.entrances[i]!.y = 9000
    }
    expect(findNearbyUsableEntrance({ x: target.x, y: target.y, mode: 'outdoor' }, blockedData, 1)).toBeNull()

    const unverifiedData = structuredCloneData(FINAL25D_ENTRANCES)
    const unverifiedTarget = unverifiedData.entrances[0]!
    unverifiedTarget.status = 'unverified'
    unverifiedTarget.usableForProvisionalEntry = false
    for (let i = 1; i < unverifiedData.entrances.length; i++) {
      unverifiedData.entrances[i]!.x = 9000
      unverifiedData.entrances[i]!.y = 9000
    }
    expect(findNearbyUsableEntrance({ x: unverifiedTarget.x, y: unverifiedTarget.y, mode: 'outdoor' }, unverifiedData, 1)).toBeNull()

    const noRecord = structuredCloneData(FINAL25D_ENTRANCES)
    const noRecordTarget = noRecord.entrances[0]!
    for (let i = 1; i < noRecord.entrances.length; i++) {
      noRecord.entrances[i]!.x = 9000
      noRecord.entrances[i]!.y = 9000
    }
    noRecord.buildings = noRecord.buildings.filter((b) => b.buildingId !== noRecordTarget.buildingId)
    expect(findNearbyUsableEntrance({ x: noRecordTarget.x, y: noRecordTarget.y, mode: 'outdoor' }, noRecord, 1)).toBeNull()
  })
})

describe('validateFinal25DEntrances', () => {
  it('accepts generated raw data with master IDs and network', () => {
    const validated = validateFinal25DEntrances(
      cloneRaw(),
      masterIds,
      { width: 1626, height: 1462 },
      FINAL25D_WALK_NETWORK,
    )
    expect(validated.buildings).toHaveLength(80)
    expect(validated.entrances).toHaveLength(93)
  })

  it('rejects malformed roots, buildings, statuses, coordinates, and duplicate IDs', () => {
    expect(() => validateFinal25DEntrances(null, masterIds, { width: 1626, height: 1462 })).toThrow(/object/i)

    const unknownBuilding = cloneRaw()
    unknownBuilding.entrances[0].buildingId = 'B999'
    expect(() => validateFinal25DEntrances(unknownBuilding, masterIds, { width: 1626, height: 1462 })).toThrow(
      /building/i,
    )

    const missingBuilding = cloneRaw()
    missingBuilding.buildings.pop()
    expect(() => validateFinal25DEntrances(missingBuilding, masterIds, { width: 1626, height: 1462 })).toThrow(
      /building/i,
    )

    const duplicateBuilding = cloneRaw()
    duplicateBuilding.buildings[1].buildingId = duplicateBuilding.buildings[0].buildingId
    expect(() => validateFinal25DEntrances(duplicateBuilding, masterIds, { width: 1626, height: 1462 })).toThrow(
      /duplicate|building/i,
    )

    const extraBuilding = cloneRaw()
    extraBuilding.buildings[0].buildingId = 'B999'
    expect(() => validateFinal25DEntrances(extraBuilding, masterIds, { width: 1626, height: 1462 })).toThrow(
      /building/i,
    )

    const badStatus = cloneRaw()
    badStatus.entrances[0].status = 'ready'
    expect(() => validateFinal25DEntrances(badStatus, masterIds, { width: 1626, height: 1462 })).toThrow(/status/i)

    const badBounds = cloneRaw()
    badBounds.entrances[0].x = 9999
    expect(() => validateFinal25DEntrances(badBounds, masterIds, { width: 1626, height: 1462 })).toThrow(/bounds/i)

    const badPlane = cloneRaw()
    badPlane.entrances[0].plane = ['x', 1]
    expect(() => validateFinal25DEntrances(badPlane, masterIds, { width: 1626, height: 1462 })).toThrow(/plane/i)

    const duplicateEntrance = cloneRaw()
    duplicateEntrance.entrances[1].id = duplicateEntrance.entrances[0].id
    expect(() => validateFinal25DEntrances(duplicateEntrance, masterIds, { width: 1626, height: 1462 })).toThrow(
      /duplicate/i,
    )
  })

  it('rejects bad indoor shapes, review fields, flags, connection refs, and counts', () => {
    const badIndoor = cloneRaw()
    badIndoor.buildings[0].indoor.exitMode = 'teleport'
    expect(() => validateFinal25DEntrances(badIndoor, masterIds, { width: 1626, height: 1462 })).toThrow(
      /indoor|exitMode/i,
    )

    const badMapAvailable = cloneRaw()
    badMapAvailable.buildings[0].indoor.mapAvailable = 'no'
    expect(() => validateFinal25DEntrances(badMapAvailable, masterIds, { width: 1626, height: 1462 })).toThrow(
      /indoor|mapAvailable/i,
    )

    const badReview = cloneRaw()
    badReview.entrances[0].review.remarks = 123
    expect(() => validateFinal25DEntrances(badReview, masterIds, { width: 1626, height: 1462 })).toThrow(
      /review|remarks/i,
    )

    const badUsable = cloneRaw()
    badUsable.entrances[0].usableForProvisionalEntry = false
    expect(() => validateFinal25DEntrances(badUsable, masterIds, { width: 1626, height: 1462 })).toThrow(
      /usable/i,
    )

    const badConfirmed = cloneRaw()
    badConfirmed.entrances[0].confirmed = true
    expect(() => validateFinal25DEntrances(badConfirmed, masterIds, { width: 1626, height: 1462 })).toThrow(
      /confirmed/i,
    )

    const badCounts = cloneRaw()
    badCounts.meta.counts.entrancePointCount = 1
    expect(() => validateFinal25DEntrances(badCounts, masterIds, { width: 1626, height: 1462 })).toThrow(/count/i)

    const badCounts2 = cloneRaw()
    badCounts2.meta.counts.entrancesWithCandidateNetworkConnection = 0
    expect(() => validateFinal25DEntrances(badCounts2, masterIds, { width: 1626, height: 1462 })).toThrow(/count/i)
  })

  it('validates network references and status agreement when network is provided', () => {
    const unknownEdge = cloneRaw()
    unknownEdge.entrances[0].nearestWalkNetworkEdgeId = 'WE999'
    unknownEdge.entrances[0].exteriorConnection.edgeId = 'WE999'
    expect(() =>
      validateFinal25DEntrances(unknownEdge, masterIds, { width: 1626, height: 1462 }, FINAL25D_WALK_NETWORK),
    ).toThrow(/network|edge/i)

    const unknownNode = cloneRaw()
    unknownNode.entrances[0].nearestWalkNetworkNodeId = 'WN999'
    unknownNode.entrances[0].exteriorConnection.nodeId = 'WN999'
    expect(() =>
      validateFinal25DEntrances(unknownNode, masterIds, { width: 1626, height: 1462 }, FINAL25D_WALK_NETWORK),
    ).toThrow(/network|node/i)

    const statusMismatch = cloneRaw()
    const target = statusMismatch.entrances[0]
    const edge = FINAL25D_WALK_NETWORK.edges.find((e) => e.id === target.nearestWalkNetworkEdgeId)!
    expect(edge.status).toBe('candidate')
    target.nearestWalkNetworkEdgeStatus = 'unverified'
    target.exteriorConnection.edgeStatus = 'unverified'
    target.connectionStatus = 'unverified'
    expect(() =>
      validateFinal25DEntrances(statusMismatch, masterIds, { width: 1626, height: 1462 }, FINAL25D_WALK_NETWORK),
    ).toThrow(/network|status/i)
  })
})

function structuredCloneData(data: Final25DEntranceData): {
  meta: any
  buildings: Final25DBuildingEntranceRecord[]
  entrances: Final25DEntrance[]
} {
  return JSON.parse(JSON.stringify(data)) as {
    meta: any
    buildings: Final25DBuildingEntranceRecord[]
    entrances: Final25DEntrance[]
  }
}
