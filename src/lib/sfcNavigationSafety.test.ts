import { describe, expect, it } from 'vitest'
import {
  BLOCKED_WALK_NETWORK_EDGE_IDS,
  NAVIGATION_ROUTING_ENABLED,
  isBlockedWalkEdge,
  isWalkEdgeAllowedForNavigation,
} from './sfcNavigationSafety'

const EXPECTED_BLOCKED_IDS = [
  'WE054',
  'WE056',
  'WE057',
  'WE078',
  'WE120',
  'WE134',
  'WE147',
  'WE155',
  'WE219',
  'WE228',
  'WE231',
  'WE240',
  'WE245',
  'WE274',
  'WE291',
  'WE154',
] as const

describe('Phase 7 navigation safety guards', () => {
  it('export exactly the 16 Phase 6 blocked walk-network edge IDs', () => {
    expect(BLOCKED_WALK_NETWORK_EDGE_IDS).toEqual(EXPECTED_BLOCKED_IDS)
    expect(BLOCKED_WALK_NETWORK_EDGE_IDS).toHaveLength(16)
    expect(new Set(BLOCKED_WALK_NETWORK_EDGE_IDS).size).toBe(16)
    for (const id of EXPECTED_BLOCKED_IDS) {
      expect(isBlockedWalkEdge(id)).toBe(true)
    }
    expect(isBlockedWalkEdge('WE999')).toBe(false)
    expect(isBlockedWalkEdge('')).toBe(false)
  })

  it('blocks all 16 IDs even when implementation/walkability flags are true', () => {
    for (const edgeId of EXPECTED_BLOCKED_IDS) {
      expect(
        isWalkEdgeAllowedForNavigation({
          edgeId,
          implementationReady: true,
          verifiedWalkable: true,
          walkable: true,
        }),
      ).toBe(false)
      expect(
        isWalkEdgeAllowedForNavigation({
          edgeId,
          implementation_ready: true,
          verified_walkable: true,
          walkable: true,
        }),
      ).toBe(false)
      expect(
        isWalkEdgeAllowedForNavigation({
          edgeId,
          implementationReady: true,
          verifiedWalkable: true,
        }),
      ).toBe(false)
    }
  })

  it('rejects unready, unverified, or walkable=false non-blocked edges', () => {
    expect(isWalkEdgeAllowedForNavigation({ edgeId: 'WE999' })).toBe(false)
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        implementationReady: true,
      }),
    ).toBe(false)
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        verifiedWalkable: true,
      }),
    ).toBe(false)
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        implementationReady: false,
        verifiedWalkable: true,
      }),
    ).toBe(false)
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        implementationReady: true,
        verifiedWalkable: false,
      }),
    ).toBe(false)
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        implementation_ready: true,
        verified_walkable: false,
      }),
    ).toBe(false)
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        implementationReady: true,
        verifiedWalkable: true,
        walkable: false,
      }),
    ).toBe(false)
  })

  it('allows an arbitrary future verified, implementation-ready, non-blocked edge', () => {
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        implementationReady: true,
        verifiedWalkable: true,
      }),
    ).toBe(true)
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        implementationReady: true,
        verifiedWalkable: true,
        walkable: true,
      }),
    ).toBe(true)
    expect(
      isWalkEdgeAllowedForNavigation({
        edgeId: 'WE999',
        implementation_ready: true,
        verified_walkable: true,
      }),
    ).toBe(true)
  })

  it('keeps navigation routing disabled in Phase 7', () => {
    expect(NAVIGATION_ROUTING_ENABLED).toBe(false)
  })
})
