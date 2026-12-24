// Phase 18: dedicated walk-network data plus schema validation and graph helpers.
// Source geometry/statuses come from Phase 6-B/6-C artifacts; confirmed status
// is only allowed with explicit review evidence. No DOM/React dependencies.
import rawJson from './sfcFinal25DWalkNetwork.json'

export type Final25DVerificationStatus = 'confirmed' | 'candidate' | 'unverified' | 'blocked'

export type Final25DReviewRecord = {
  reviewId: string
  reviewerDecision: string | null
  reviewedAt: string | null
  statusAfter: string | null
  evidenceReference: string
  remarks: string
}

export type Final25DStatusCounts = Record<Final25DVerificationStatus, number>

export type Final25DWalkNode = {
  id: string
  status: Final25DVerificationStatus
  sourceStatus: string
  x: number
  y: number
  plane: [number, number]
  degree: number
  connectedEdgeIds: string[]
  confidence: string
  sourceDate: string
  review: null
  source: string
  sourceIds?: string[]
  phase19?: Record<string, unknown>
}

export type Final25DWalkEdge = {
  id: string
  reviewId: string
  from: string
  to: string
  status: Final25DVerificationStatus
  sourceStatus: string
  walkableForExploration: boolean
  pathType: string
  geometry: [number, number][]
  planeGeometry: [number, number][]
  condition: string | null
  confidence: string
  sourceDate: string
  review: Final25DReviewRecord
  source: string
  sourceIds?: string[]
  phase19?: Record<string, unknown>
}

export type Final25DWalkNetworkCounts = {
  nodeCount: number
  edgeCount: number
  nodeStatusCounts: Final25DStatusCounts
  edgeStatusCounts: Final25DStatusCounts
  confirmedNodeCount: number
  confirmedEdgeCount: number
  candidateEdgeCount: number
  unverifiedEdgeCount: number
  blockedEdgeCount: number
  traversableEdgeCount: number
  reachableFromSpawnNodeCount: number
  unreachableNodeCount: number
  connectedComponentCount: number
  isolatedNodeCount: number
  invalidReferenceCount: number
  outOfBoundsCount: number
  phase18Comparison?: Record<string, unknown>
  phase19PromotedEdgeCount?: number
  phase19PromotedEdgeIds?: string[]
  phase19OsmWayCount?: number
  phase19OsmWayIds?: string[]
  phase19AddedNodeCount?: number
  phase19AddedEdgeCount?: number
  phase19ConnectorCount?: number
  phase19OsmConnectorMaxPx?: number
}

export type Final25DWalkNetworkMeta = {
  schemaVersion: string
  phase: string
  generatedAt: string
  sourceNetwork: string
  sourceDecisions: string
  coordinateSystem: string
  canvas: { w: number; h: number }
  statusPolicy: string
  counts: Final25DWalkNetworkCounts
}

export type Final25DWalkNetworkData = {
  meta: Final25DWalkNetworkMeta
  nodes: Final25DWalkNode[]
  edges: Final25DWalkEdge[]
}

export type Final25DWalkNetworkSummary = Final25DWalkNetworkCounts & {
  spawnNodeId: 'WN003'
  spawnNodeStatus: Final25DVerificationStatus
  reachableFromSpawnNodeIds: string[]
  unreachableNodeIds: string[]
  statusCounts: { nodes: Final25DStatusCounts; edges: Final25DStatusCounts }
}

export type ClosestPointResult = {
  x: number
  y: number
  distance: number
  segmentIndex: number
  t: number
}

const STATUSES: readonly Final25DVerificationStatus[] = ['confirmed', 'candidate', 'unverified', 'blocked']
const SPAWN_NODE_ID = 'WN003'
const COUNT_KEYS: readonly (keyof Final25DWalkNetworkCounts)[] = [
  'nodeCount',
  'edgeCount',
  'confirmedNodeCount',
  'confirmedEdgeCount',
  'candidateEdgeCount',
  'unverifiedEdgeCount',
  'blockedEdgeCount',
  'traversableEdgeCount',
  'reachableFromSpawnNodeCount',
  'unreachableNodeCount',
  'connectedComponentCount',
  'isolatedNodeCount',
  'invalidReferenceCount',
  'outOfBoundsCount',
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

function validateCountsShape(value: unknown): Final25DWalkNetworkCounts {
  assert(isRecord(value), 'meta.counts must be an object')
  for (const key of COUNT_KEYS) {
    assert(
      typeof value[key] === 'number' && Number.isFinite(value[key]) && (value[key] as number) >= 0,
      `meta.counts.${key} must be a non-negative number`,
    )
  }
  for (const key of ['nodeStatusCounts', 'edgeStatusCounts'] as const) {
    const counts = value[key]
    assert(isRecord(counts), `meta.counts.${key} must be an object`)
    for (const status of STATUSES) {
      assert(
        typeof counts[status] === 'number' && Number.isFinite(counts[status]) && (counts[status] as number) >= 0,
        `meta.counts.${key}.${status} must be a non-negative number`,
      )
    }
  }
  return value as unknown as Final25DWalkNetworkCounts
}

function validateMeta(rawMeta: unknown, expected?: { width: number; height: number }): Final25DWalkNetworkMeta {
  assert(isRecord(rawMeta), 'walk network meta must be an object')
  assert(isNonEmptyString(rawMeta.schemaVersion), 'meta.schemaVersion must be a non-empty string')
  assert(isNonEmptyString(rawMeta.phase), 'meta.phase must be a non-empty string')
  assert(isNonEmptyString(rawMeta.generatedAt), 'meta.generatedAt must be a non-empty string')
  assert(isNonEmptyString(rawMeta.sourceNetwork), 'meta.sourceNetwork must be a non-empty string')
  assert(isNonEmptyString(rawMeta.sourceDecisions), 'meta.sourceDecisions must be a non-empty string')
  assert(isNonEmptyString(rawMeta.coordinateSystem), 'meta.coordinateSystem must be a non-empty string')
  assert(isNonEmptyString(rawMeta.statusPolicy), 'meta.statusPolicy must be a non-empty string')
  assert(isRecord(rawMeta.canvas), 'meta.canvas must be an object')
  assert(
    isFiniteNumber(rawMeta.canvas.w) && rawMeta.canvas.w > 0 && isFiniteNumber(rawMeta.canvas.h) && rawMeta.canvas.h > 0,
    'meta.canvas width/height must be positive finite numbers',
  )
  if (expected) {
    assert(
      isFiniteNumber(expected.width) && expected.width > 0 && isFiniteNumber(expected.height) && expected.height > 0,
      'expected canvas bounds must be positive finite numbers',
    )
    assert(
      rawMeta.canvas.w === expected.width && rawMeta.canvas.h === expected.height,
      `meta.canvas (${rawMeta.canvas.w}x${rawMeta.canvas.h}) does not match expected canvas bounds (${expected.width}x${expected.height})`,
    )
  }
  validateCountsShape(rawMeta.counts)
  return rawMeta as unknown as Final25DWalkNetworkMeta
}

function validatePoint2D(value: unknown, context: string): [number, number] {
  assert(Array.isArray(value) && value.length === 2, `${context} must be a 2-element point`)
  assert(isFiniteNumber(value[0]) && isFiniteNumber(value[1]), `${context} must contain finite numbers`)
  return [value[0], value[1]]
}

function copyProvenance(raw: Record<string, unknown>): { sourceIds?: string[]; phase19?: Record<string, unknown> } {
  const out: { sourceIds?: string[]; phase19?: Record<string, unknown> } = {}
  if (Array.isArray(raw.sourceIds)) {
    const ids = raw.sourceIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    if (ids.length > 0) out.sourceIds = [...ids]
  }
  if (isRecord(raw.phase19)) {
    out.phase19 = JSON.parse(JSON.stringify(raw.phase19)) as Record<string, unknown>
  }
  return out
}

function validateNode(rawNode: unknown, index: number, canvas: { w: number; h: number }): Final25DWalkNode {
  const context = `nodes[${index}]`
  assert(isRecord(rawNode), `${context} must be an object`)
  assert(isNonEmptyString(rawNode.id), `${context}.id must be a non-empty string`)
  const id = rawNode.id
  assert(isVerificationStatus(rawNode.status), `node ${id} has invalid status: ${String(rawNode.status)}`)
  assert(isNonEmptyString(rawNode.sourceStatus), `node ${id}.sourceStatus must be a non-empty string`)
  assert(isFiniteNumber(rawNode.x) && isFiniteNumber(rawNode.y), `node ${id} x/y must be finite numbers`)
  assert(
    rawNode.x >= 0 && rawNode.x <= canvas.w && rawNode.y >= 0 && rawNode.y <= canvas.h,
    `node ${id} x/y out of bounds (${rawNode.x}, ${rawNode.y})`,
  )
  const plane = validatePoint2D(rawNode.plane, `node ${id}.plane`)
  assert(
    typeof rawNode.degree === 'number' && Number.isInteger(rawNode.degree) && rawNode.degree >= 0,
    `node ${id}.degree must be a non-negative integer`,
  )
  assert(Array.isArray(rawNode.connectedEdgeIds), `node ${id}.connectedEdgeIds must be an array`)
  for (const edgeId of rawNode.connectedEdgeIds) {
    assert(isNonEmptyString(edgeId), `node ${id}.connectedEdgeIds must contain non-empty strings`)
  }
  assert(isNonEmptyString(rawNode.confidence), `node ${id}.confidence must be a non-empty string`)
  assert(isNonEmptyString(rawNode.sourceDate), `node ${id}.sourceDate must be a non-empty string`)
  assert(rawNode.review === null, `node ${id}.review must be null`)
  assert(isNonEmptyString(rawNode.source), `node ${id}.source must be a non-empty string`)
  return {
    id,
    status: rawNode.status,
    sourceStatus: rawNode.sourceStatus,
    x: rawNode.x,
    y: rawNode.y,
    plane,
    degree: rawNode.degree,
    connectedEdgeIds: [...(rawNode.connectedEdgeIds as string[])],
    confidence: rawNode.confidence,
    sourceDate: rawNode.sourceDate,
    review: null,
    source: rawNode.source,
    ...copyProvenance(rawNode),
  }
}

function validateEdge(
  rawEdge: unknown,
  index: number,
  nodeIds: ReadonlySet<string>,
  canvas: { w: number; h: number },
): Final25DWalkEdge {
  const context = `edges[${index}]`
  assert(isRecord(rawEdge), `${context} must be an object`)
  assert(isNonEmptyString(rawEdge.id), `${context}.id must be a non-empty string`)
  const id = rawEdge.id
  assert(isNonEmptyString(rawEdge.reviewId), `edge ${id}.reviewId must be a non-empty string`)
  assert(isNonEmptyString(rawEdge.from), `edge ${id}.from must be a non-empty string`)
  assert(isNonEmptyString(rawEdge.to), `edge ${id}.to must be a non-empty string`)
  assert(nodeIds.has(rawEdge.from), `edge ${id} references unknown endpoint node ${rawEdge.from}`)
  assert(nodeIds.has(rawEdge.to), `edge ${id} references unknown endpoint node ${rawEdge.to}`)
  assert(isVerificationStatus(rawEdge.status), `edge ${id} has invalid status: ${String(rawEdge.status)}`)
  assert(isNonEmptyString(rawEdge.sourceStatus), `edge ${id}.sourceStatus must be a non-empty string`)
  assert(typeof rawEdge.walkableForExploration === 'boolean', `edge ${id}.walkableForExploration must be a boolean`)
  const expectedWalkable = isWalkStatusTraversable(rawEdge.status)
  assert(
    rawEdge.walkableForExploration === expectedWalkable,
    `edge ${id}.walkableForExploration (${String(rawEdge.walkableForExploration)}) must equal ${expectedWalkable} for status ${rawEdge.status}`,
  )
  assert(isNonEmptyString(rawEdge.pathType), `edge ${id}.pathType must be a non-empty string`)

  assert(Array.isArray(rawEdge.geometry) && rawEdge.geometry.length >= 2, `edge ${id}.geometry must have at least 2 points`)
  const geometry: [number, number][] = rawEdge.geometry.map((point, pointIndex) => {
    const validated = validatePoint2D(point, `edge ${id}.geometry[${pointIndex}]`)
    assert(
      validated[0] >= 0 && validated[0] <= canvas.w && validated[1] >= 0 && validated[1] <= canvas.h,
      `edge ${id}.geometry[${pointIndex}] out of bounds (${validated[0]}, ${validated[1]})`,
    )
    return validated
  })
  assert(
    Array.isArray(rawEdge.planeGeometry) && rawEdge.planeGeometry.length === geometry.length,
    `edge ${id}.planeGeometry must have the same length as geometry`,
  )
  const planeGeometry: [number, number][] = rawEdge.planeGeometry.map((point, pointIndex) =>
    validatePoint2D(point, `edge ${id}.planeGeometry[${pointIndex}]`),
  )
  assert(
    rawEdge.condition === null || typeof rawEdge.condition === 'string',
    `edge ${id}.condition must be a string or null`,
  )
  assert(isNonEmptyString(rawEdge.confidence), `edge ${id}.confidence must be a non-empty string`)
  assert(isNonEmptyString(rawEdge.sourceDate), `edge ${id}.sourceDate must be a non-empty string`)
  const review = validateReviewRecord(rawEdge.review, `edge ${id}`)
  assert(
    review.reviewId === rawEdge.reviewId,
    `edge ${id} review.reviewId (${review.reviewId}) must match reviewId (${rawEdge.reviewId})`,
  )
  if (rawEdge.status === 'confirmed') {
    const after = review.statusAfter
    assert(
      after === 'verified_walkable' || (typeof after === 'string' && after.startsWith('confirmed_')),
      `edge ${id} confirmed status requires explicit confirmed review evidence`,
    )
  }
  assert(isNonEmptyString(rawEdge.source), `edge ${id}.source must be a non-empty string`)
  return {
    id,
    reviewId: rawEdge.reviewId,
    from: rawEdge.from,
    to: rawEdge.to,
    status: rawEdge.status,
    sourceStatus: rawEdge.sourceStatus,
    walkableForExploration: rawEdge.walkableForExploration,
    pathType: rawEdge.pathType,
    geometry,
    planeGeometry,
    condition: rawEdge.condition,
    confidence: rawEdge.confidence,
    sourceDate: rawEdge.sourceDate,
    review,
    source: rawEdge.source,
    ...copyProvenance(rawEdge),
  }
}

export function isWalkStatusTraversable(status: Final25DVerificationStatus): boolean {
  return status === 'confirmed' || status === 'candidate'
}

function summarizeNetworkParts(
  nodes: readonly Final25DWalkNode[],
  edges: readonly Final25DWalkEdge[],
  canvas: { w: number; h: number },
): Final25DWalkNetworkSummary {
  const nodeStatusCounts = emptyStatusCounts()
  const edgeStatusCounts = emptyStatusCounts()
  for (const node of nodes) nodeStatusCounts[node.status]++
  for (const edge of edges) edgeStatusCounts[edge.status]++

  const adjacency = new Map<string, string[]>()
  for (const node of nodes) adjacency.set(node.id, [])
  let traversableEdgeCount = 0
  for (const edge of edges) {
    if (!isWalkStatusTraversable(edge.status)) continue
    traversableEdgeCount++
    adjacency.get(edge.from)?.push(edge.to)
    adjacency.get(edge.to)?.push(edge.from)
  }
  const spawn = nodes.find((node) => node.id === SPAWN_NODE_ID)
  if (!spawn) throw new Error(`spawn node ${SPAWN_NODE_ID} is missing`)
  const reachable = new Set<string>([SPAWN_NODE_ID])
  const queue = [SPAWN_NODE_ID]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const next of adjacency.get(current) ?? []) {
      if (!reachable.has(next)) {
        reachable.add(next)
        queue.push(next)
      }
    }
  }
  const reachableFromSpawnNodeIds = [...reachable].sort()
  const unreachableNodeIds = nodes
    .map((node) => node.id)
    .filter((id) => !reachable.has(id))
    .sort()

  const visited = new Set<string>()
  let connectedComponentCount = 0
  for (const node of nodes) {
    if (visited.has(node.id)) continue
    connectedComponentCount++
    visited.add(node.id)
    const componentQueue = [node.id]
    while (componentQueue.length > 0) {
      const current = componentQueue.shift()!
      for (const next of adjacency.get(current) ?? []) {
        if (!visited.has(next)) {
          visited.add(next)
          componentQueue.push(next)
        }
      }
    }
  }

  const nodeIds = new Set(nodes.map((node) => node.id))
  const edgeIds = new Set(edges.map((edge) => edge.id))
  let invalidReferenceCount = 0
  let outOfBoundsCount = 0
  for (const node of nodes) {
    if (node.x < 0 || node.x > canvas.w || node.y < 0 || node.y > canvas.h) outOfBoundsCount++
    for (const edgeId of node.connectedEdgeIds) {
      if (!edgeIds.has(edgeId)) invalidReferenceCount++
    }
  }
  for (const edge of edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) invalidReferenceCount++
    for (const point of edge.geometry) {
      if (point[0] < 0 || point[0] > canvas.w || point[1] < 0 || point[1] > canvas.h) outOfBoundsCount++
    }
  }

  const counts: Final25DWalkNetworkCounts = {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    nodeStatusCounts,
    edgeStatusCounts,
    confirmedNodeCount: nodeStatusCounts.confirmed,
    confirmedEdgeCount: edgeStatusCounts.confirmed,
    candidateEdgeCount: edgeStatusCounts.candidate,
    unverifiedEdgeCount: edgeStatusCounts.unverified,
    blockedEdgeCount: edgeStatusCounts.blocked,
    traversableEdgeCount,
    reachableFromSpawnNodeCount: reachableFromSpawnNodeIds.length,
    unreachableNodeCount: unreachableNodeIds.length,
    connectedComponentCount,
    isolatedNodeCount: unreachableNodeIds.length,
    invalidReferenceCount,
    outOfBoundsCount,
  }
  return {
    ...counts,
    spawnNodeId: SPAWN_NODE_ID,
    spawnNodeStatus: spawn.status,
    reachableFromSpawnNodeIds,
    unreachableNodeIds,
    statusCounts: { nodes: nodeStatusCounts, edges: edgeStatusCounts },
  }
}

export function validateFinal25DWalkNetwork(
  raw: unknown,
  expected?: { width: number; height: number },
): Final25DWalkNetworkData {
  assert(isRecord(raw), 'walk network data must be an object')
  const meta = validateMeta(raw.meta, expected)
  assert(Array.isArray(raw.nodes) && raw.nodes.length > 0, 'walk network nodes must be a non-empty array')
  assert(Array.isArray(raw.edges) && raw.edges.length > 0, 'walk network edges must be a non-empty array')
  const nodes = raw.nodes.map((node, index) => validateNode(node, index, meta.canvas))
  const nodeIds = new Set<string>()
  for (const node of nodes) {
    assert(!nodeIds.has(node.id), `duplicate node ID: ${node.id}`)
    nodeIds.add(node.id)
  }
  const edges = raw.edges.map((edge, index) => validateEdge(edge, index, nodeIds, meta.canvas))
  const edgeIds = new Set<string>()
  for (const edge of edges) {
    assert(!edgeIds.has(edge.id), `duplicate edge ID: ${edge.id}`)
    edgeIds.add(edge.id)
  }
  for (const node of nodes) {
    for (const edgeId of node.connectedEdgeIds) {
      assert(edgeIds.has(edgeId), `node ${node.id} references unknown edge ${edgeId}`)
    }
  }

  const summary = summarizeNetworkParts(nodes, edges, meta.canvas)
  for (const key of COUNT_KEYS) {
    assert(
      meta.counts[key] === summary[key],
      `meta.counts.${key} mismatch: data says ${meta.counts[key]}, computed ${summary[key]}`,
    )
  }
  for (const status of STATUSES) {
    assert(
      meta.counts.nodeStatusCounts[status] === summary.nodeStatusCounts[status],
      `meta.counts.nodeStatusCounts.${status} mismatch: data says ${meta.counts.nodeStatusCounts[status]}, computed ${summary.nodeStatusCounts[status]}`,
    )
    assert(
      meta.counts.edgeStatusCounts[status] === summary.edgeStatusCounts[status],
      `meta.counts.edgeStatusCounts.${status} mismatch: data says ${meta.counts.edgeStatusCounts[status]}, computed ${summary.edgeStatusCounts[status]}`,
    )
  }
  return { meta, nodes, edges }
}

export function summarizeFinal25DWalkNetwork(network: Final25DWalkNetworkData): Final25DWalkNetworkSummary {
  return summarizeNetworkParts(network.nodes, network.edges, network.meta.canvas)
}

export function getWalkNode(network: Final25DWalkNetworkData, nodeId: string): Final25DWalkNode | undefined {
  return network.nodes.find((node) => node.id === nodeId)
}

export function getWalkEdge(network: Final25DWalkNetworkData, edgeId: string): Final25DWalkEdge | undefined {
  return network.edges.find((edge) => edge.id === edgeId)
}

export function closestPointOnPolyline(
  points: readonly (readonly [number, number])[],
  point: { x: number; y: number },
): ClosestPointResult {
  if (points.length === 0) throw new Error('closestPointOnPolyline: points must not be empty')
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error('closestPointOnPolyline: point must be finite')
  }
  for (const p of points) {
    if (!Array.isArray(p) || p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) {
      throw new Error('closestPointOnPolyline: all points must be finite [x, y] pairs')
    }
  }
  if (points.length === 1) {
    const only = points[0]!
    return {
      x: only[0],
      y: only[1],
      distance: Math.hypot(point.x - only[0], point.y - only[1]),
      segmentIndex: 0,
      t: 0,
    }
  }
  let best: ClosestPointResult | null = null
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!
    const b = points[i + 1]!
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const lengthSq = dx * dx + dy * dy
    let t = lengthSq === 0 ? 0 : ((point.x - a[0]) * dx + (point.y - a[1]) * dy) / lengthSq
    t = Math.max(0, Math.min(1, t))
    const x = a[0] + t * dx
    const y = a[1] + t * dy
    const distance = Math.hypot(point.x - x, point.y - y)
    if (!best || distance < best.distance) {
      best = { x, y, distance, segmentIndex: i, t }
    }
  }
  return best!
}

export function closestPointOnEdge(
  edge: Final25DWalkEdge,
  point: { x: number; y: number },
): ClosestPointResult {
  return closestPointOnPolyline(edge.geometry, point)
}

export function getNearestNodeOnEdge(
  edge: Final25DWalkEdge,
  point: { x: number; y: number },
  nodeMap: ReadonlyMap<string, Final25DWalkNode>,
): { nodeId: string; distance: number } {
  const from = nodeMap.get(edge.from)
  const to = nodeMap.get(edge.to)
  if (!from) throw new Error(`getNearestNodeOnEdge: unknown from node ${edge.from}`)
  if (!to) throw new Error(`getNearestNodeOnEdge: unknown to node ${edge.to}`)
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new Error('getNearestNodeOnEdge: point must be finite')
  }
  const fromDistance = Math.hypot(point.x - from.x, point.y - from.y)
  const toDistance = Math.hypot(point.x - to.x, point.y - to.y)
  return fromDistance <= toDistance
    ? { nodeId: from.id, distance: fromDistance }
    : { nodeId: to.id, distance: toDistance }
}

export const FINAL25D_WALK_NETWORK: Final25DWalkNetworkData = validateFinal25DWalkNetwork(rawJson as unknown)
