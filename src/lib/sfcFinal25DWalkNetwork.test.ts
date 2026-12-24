import { describe, expect, it } from 'vitest'
import {
  FINAL25D_WALK_NETWORK,
  closestPointOnEdge,
  closestPointOnPolyline,
  getNearestNodeOnEdge,
  getWalkEdge,
  getWalkNode,
  isWalkStatusTraversable,
  summarizeFinal25DWalkNetwork,
  validateFinal25DWalkNetwork,
} from './sfcFinal25DWalkNetwork'

const cloneRaw = (): Record<string, any> => JSON.parse(JSON.stringify(FINAL25D_WALK_NETWORK)) as Record<string, any>

describe('sfcFinal25DWalkNetwork generated data', () => {
  it('has the expected meta, canvas, and node/edge totals', () => {
    const network = FINAL25D_WALK_NETWORK
    expect(network.meta.schemaVersion).toBe('1.0')
    expect(network.meta.phase).toBe('Phase 20')
    expect(network.meta.canvas).toEqual({ w: 1655, h: 1408 })
    expect(network.meta.coordinateSystem).toBe('sfc-final-2.5d screen logical px')
    expect(network.meta.counts.nodeCount).toBe(620)
    expect(network.meta.counts.edgeCount).toBe(807)
    expect(network.nodes).toHaveLength(620)
    expect(network.edges).toHaveLength(807)
    expect(new Set(network.nodes.map((n) => n.id)).size).toBe(620)
    expect(new Set(network.edges.map((e) => e.id)).size).toBe(807)
    expect(network.meta.counts.phase18Comparison).toMatchObject({
      nodeCount: 254,
      edgeCount: 293,
      reachableFromSpawnNodeCount: 152,
    })
    expect(network.meta.counts.phase19PromotedEdgeCount).toBe(85)
    expect(network.meta.counts.phase19AddedNodeCount).toBeGreaterThan(0)
    expect(network.meta.counts.phase19AddedEdgeCount).toBeGreaterThan(0)
    expect(network.meta.counts.phase19OsmWayCount).toBeGreaterThan(0)
  })

  it('preserves candidate/unverified statuses without fabricating confirmed data', () => {
    const summary = summarizeFinal25DWalkNetwork(FINAL25D_WALK_NETWORK)
    expect(summary.nodeStatusCounts).toEqual({ confirmed: 0, candidate: 492, unverified: 128, blocked: 0 })
    expect(summary.edgeStatusCounts).toEqual({ confirmed: 0, candidate: 805, unverified: 2, blocked: 0 })
    expect(summary.confirmedNodeCount).toBe(0)
    expect(summary.confirmedEdgeCount).toBe(0)
    expect(summary.candidateEdgeCount).toBe(805)
    expect(summary.unverifiedEdgeCount).toBe(2)
    expect(summary.blockedEdgeCount).toBe(0)
    expect(summary.traversableEdgeCount).toBe(805)
    expect(FINAL25D_WALK_NETWORK.edges.some((e) => e.status === 'confirmed')).toBe(false)
    expect(FINAL25D_WALK_NETWORK.nodes.some((n) => n.status === 'confirmed')).toBe(false)
  })

  it('keeps WE013 and WE027 null review fields untouched', () => {
    for (const id of ['WE013', 'WE027']) {
      const edge = FINAL25D_WALK_NETWORK.edges.find((e) => e.id === id)
      expect(edge).toBeDefined()
      expect(edge!.reviewId).toBe(`E-${id}`)
      expect(edge!.status).toBe('candidate')
      expect(edge!.walkableForExploration).toBe(true)
      expect(edge!.review).toEqual({
        reviewId: `E-${id}`,
        reviewerDecision: null,
        reviewedAt: null,
        statusAfter: null,
        evidenceReference: '',
        remarks: '',
      })
    }
  })

  it('maps WN003 spawn and computes reachability/components on candidate edges', () => {
    const summary = summarizeFinal25DWalkNetwork(FINAL25D_WALK_NETWORK)
    const spawn = getWalkNode(FINAL25D_WALK_NETWORK, 'WN003')
    expect(spawn).toBeDefined()
    expect(spawn!.status).toBe('candidate')
    expect(spawn!.sourceStatus).toBe('visible_candidate')
    expect(summary.spawnNodeId).toBe('WN003')
    expect(summary.spawnNodeStatus).toBe('candidate')
    expect(summary.reachableFromSpawnNodeCount).toBe(604)
    expect(summary.unreachableNodeCount).toBe(16)
    expect(summary.reachableFromSpawnNodeIds).toHaveLength(604)
    expect(summary.unreachableNodeIds).toHaveLength(16)
    expect(summary.reachableFromSpawnNodeIds).toContain('WN003')
    expect(summary.isolatedNodeCount).toBe(16)
    expect(summary.connectedComponentCount).toBe(4)
    const all = new Set([...summary.reachableFromSpawnNodeIds, ...summary.unreachableNodeIds])
    expect(all.size).toBe(620)
    expect(summary.reachableFromSpawnNodeIds.some((id) => summary.unreachableNodeIds.includes(id))).toBe(false)
    expect(summary.invalidReferenceCount).toBe(0)
    expect(summary.outOfBoundsCount).toBe(0)
  })

  it('has valid endpoints, geometry, bounds, and preserved plane coordinates', () => {
    const network = FINAL25D_WALK_NETWORK
    const nodeIds = new Set(network.nodes.map((n) => n.id))
    const edgeIds = new Set(network.edges.map((e) => e.id))
    for (const node of network.nodes) {
      expect(Number.isFinite(node.x)).toBe(true)
      expect(Number.isFinite(node.y)).toBe(true)
      expect(node.x).toBeGreaterThanOrEqual(0)
      expect(node.x).toBeLessThanOrEqual(1655)
      expect(node.y).toBeGreaterThanOrEqual(0)
      expect(node.y).toBeLessThanOrEqual(1408)
      expect(node.plane).toHaveLength(2)
      expect(node.review).toBeNull()
      expect(node.source).toMatch(/walk-network-candidates|SRC-OSM-2026-12-24/)
      for (const edgeId of node.connectedEdgeIds) expect(edgeIds.has(edgeId)).toBe(true)
    }
    for (const edge of network.edges) {
      expect(nodeIds.has(edge.from)).toBe(true)
      expect(nodeIds.has(edge.to)).toBe(true)
      expect(edge.geometry.length).toBeGreaterThanOrEqual(2)
      expect(edge.geometry.length).toBe(edge.planeGeometry.length)
      for (const [x, y] of edge.geometry) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true)
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x).toBeLessThanOrEqual(1655)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThanOrEqual(1408)
      }
      for (const [x, y] of edge.planeGeometry) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true)
      }
      expect(edge.walkableForExploration).toBe(isWalkStatusTraversable(edge.status))
      if (edge.status !== 'confirmed') expect(edge.walkableForExploration).toBe(edge.status === 'candidate')
    }
    expect(getWalkEdge(network, 'WE001')?.from).toBe('WN001')
    expect(getWalkNode(network, 'NOPE')).toBeUndefined()
    expect(getWalkEdge(network, 'NOPE')).toBeUndefined()
  })

  it('reproduces the protected projection for node and geometry coordinates', () => {
    const theta = (-12 * Math.PI) / 180
    const cos = Math.cos(theta)
    const sin = Math.sin(theta)
    const rotation = (74.7565535803123 * Math.PI) / 180
    const rcos = Math.cos(rotation)
    const rsin = Math.sin(rotation)
    const project = (xSvg: number, ySvg: number) => {
      const bx = 2 * (ySvg * cos - xSvg * sin)
      const by = -2 * 0.78 * (ySvg * sin + xSvg * cos)
      return {
        x: Math.round((bx * rcos - by * rsin - 206.28) * 1000) / 1000,
        y: Math.round((bx * rsin + by * rcos - 203.7) * 1000) / 1000,
      }
    }
    const node = getWalkNode(FINAL25D_WALK_NETWORK, 'WN003')!
    expect(node.plane).toEqual([154, 306.5])
    expect({ x: node.x, y: node.y }).toEqual(project(154, 306.5))
    const edge = getWalkEdge(FINAL25D_WALK_NETWORK, 'WE001')!
    expect(edge.planeGeometry[0]).toEqual([148, 295])
    expect(edge.geometry[0]).toEqual([project(148, 295).x, project(148, 295).y])
  })
})

describe('sfcFinal25DWalkNetwork helpers', () => {
  it('exposes traversable status helper', () => {
    expect(isWalkStatusTraversable('candidate')).toBe(true)
    expect(isWalkStatusTraversable('confirmed')).toBe(true)
    expect(isWalkStatusTraversable('unverified')).toBe(false)
    expect(isWalkStatusTraversable('blocked')).toBe(false)
  })

  it('computes closest points on polylines and edges', () => {
    const line = closestPointOnPolyline(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      { x: 4, y: 3 },
    )
    expect(line).toMatchObject({ x: 4, y: 0, distance: 3, segmentIndex: 0 })
    const second = closestPointOnPolyline(
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      { x: 13, y: 6 },
    )
    expect(second).toMatchObject({ x: 10, y: 6, distance: 3, segmentIndex: 1 })
    const beyond = closestPointOnPolyline(
      [
        [0, 0],
        [10, 0],
      ],
      { x: 20, y: 0 },
    )
    expect(beyond).toMatchObject({ x: 10, y: 0, distance: 10 })
    const edge = getWalkEdge(FINAL25D_WALK_NETWORK, 'WE001')!
    const mid = edge.geometry[0]!
    const snapped = closestPointOnEdge(edge, { x: mid[0], y: mid[1] })
    expect(snapped.distance).toBeCloseTo(0, 6)
    expect(snapped.x).toBeCloseTo(mid[0], 6)
    expect(snapped.y).toBeCloseTo(mid[1], 6)
  })

  it('finds the nearer endpoint node of an edge', () => {
    const network = FINAL25D_WALK_NETWORK
    const nodes = new Map(network.nodes.map((n) => [n.id, n]))
    const edge = getWalkEdge(network, 'WE001')!
    const from = nodes.get(edge.from)!
    const to = nodes.get(edge.to)!
    const nearFrom = getNearestNodeOnEdge(edge, { x: from.x, y: from.y }, nodes)
    expect(nearFrom.nodeId).toBe(edge.from)
    const nearTo = getNearestNodeOnEdge(edge, { x: to.x, y: to.y }, nodes)
    expect(nearTo.nodeId).toBe(edge.to)
  })
})

describe('validateFinal25DWalkNetwork', () => {
  it('accepts the generated raw data and expected canvas bounds', () => {
    const validated = validateFinal25DWalkNetwork(cloneRaw(), { width: 1655, height: 1408 })
    expect(validated.nodes).toHaveLength(620)
    expect(validated.edges).toHaveLength(807)
  })

  it('rejects malformed roots, meta, and canvas expectations', () => {
    expect(() => validateFinal25DWalkNetwork(null)).toThrow(/object/i)
    expect(() => validateFinal25DWalkNetwork([])).toThrow(/object/i)
    const badMeta = cloneRaw()
    badMeta.meta.schemaVersion = ''
    expect(() => validateFinal25DWalkNetwork(badMeta)).toThrow(/schemaVersion/i)
    expect(() => validateFinal25DWalkNetwork(cloneRaw(), { width: 1000, height: 1408 })).toThrow(/canvas/i)
  })

  it('rejects invalid statuses, IDs, endpoints, review types, geometry, and counts', () => {
    const badNodeStatus = cloneRaw()
    badNodeStatus.nodes[0].status = 'maybe'
    expect(() => validateFinal25DWalkNetwork(badNodeStatus)).toThrow(/status/i)

    const badNodeBounds = cloneRaw()
    badNodeBounds.nodes[0].x = 2000
    expect(() => validateFinal25DWalkNetwork(badNodeBounds)).toThrow(/bounds/i)

    const badNodePlane = cloneRaw()
    badNodePlane.nodes[0].plane = [1]
    expect(() => validateFinal25DWalkNetwork(badNodePlane)).toThrow(/plane/i)

    const duplicateNode = cloneRaw()
    duplicateNode.nodes[1].id = duplicateNode.nodes[0].id
    expect(() => validateFinal25DWalkNetwork(duplicateNode)).toThrow(/duplicate/i)

    const badEndpoint = cloneRaw()
    badEndpoint.edges[0].to = 'WN999'
    expect(() => validateFinal25DWalkNetwork(badEndpoint)).toThrow(/endpoint|unknown/i)

    const badEdgeStatus = cloneRaw()
    badEdgeStatus.edges[0].status = 'fine'
    expect(() => validateFinal25DWalkNetwork(badEdgeStatus)).toThrow(/status/i)

    const badWalkable = cloneRaw()
    badWalkable.edges[0].walkableForExploration = false
    expect(() => validateFinal25DWalkNetwork(badWalkable)).toThrow(/walkableForExploration/i)

    const badGeometry = cloneRaw()
    badGeometry.edges[0].geometry[0] = [1]
    expect(() => validateFinal25DWalkNetwork(badGeometry)).toThrow(/geometry/i)

    const badGeometryBounds = cloneRaw()
    badGeometryBounds.edges[0].geometry[0] = [99999, 0]
    expect(() => validateFinal25DWalkNetwork(badGeometryBounds)).toThrow(/bounds/i)

    const badReview = cloneRaw()
    badReview.edges[0].review.remarks = 42
    expect(() => validateFinal25DWalkNetwork(badReview)).toThrow(/review|remarks/i)

    const badReviewId = cloneRaw()
    badReviewId.edges[0].review.reviewId = 'E-OTHER'
    expect(() => validateFinal25DWalkNetwork(badReviewId)).toThrow(/reviewId/i)

    const badCount = cloneRaw()
    badCount.meta.counts.edgeCount = 292
    expect(() => validateFinal25DWalkNetwork(badCount)).toThrow(/count/i)

    const badStatusCount = cloneRaw()
    badStatusCount.meta.counts.edgeStatusCounts.candidate = 1
    expect(() => validateFinal25DWalkNetwork(badStatusCount)).toThrow(/count/i)
  })
})
