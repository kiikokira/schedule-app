// Phase 7 ナビゲーション安全ガード。
// Phase 6 の歩行ネットワーク調査結果を反映し、未確定のエッジを経路探索に使わせない。
// 経路探索自体はまだ有効化しない（NAVIGATION_ROUTING_ENABLED = false）。

/**
 * Phase 6 で歩行ネットワーク上の通行不可（ブロック）とされた16エッジID。
 * Phase 6 時点で補正候補は0件、WE054/WE291 は依然として歩行可能性が未確認、
 * WE154/WE155 の自動接続は行わない。
 */
export const BLOCKED_WALK_NETWORK_EDGE_IDS = [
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

/** Phase 7 時点では経路探索を有効化しない。 */
export const NAVIGATION_ROUTING_ENABLED = false

const BLOCKED_EDGE_ID_SET: ReadonlySet<string> = new Set(BLOCKED_WALK_NETWORK_EDGE_IDS)

export function isBlockedWalkEdge(edgeId: string): boolean {
  return BLOCKED_EDGE_ID_SET.has(edgeId)
}

export type WalkEdgeNavigationFlags = {
  edgeId: string
  implementationReady?: boolean
  implementation_ready?: boolean
  verifiedWalkable?: boolean
  verified_walkable?: boolean
  walkable?: boolean
}

/**
 * エッジが経路探索に使えるかを判定する。
 * ブロック済みIDは常に false。それ以外も実装完了（implementationReady）と
 * 歩行確認済み（verifiedWalkable）の両方が true で、walkable === false でない場合のみ許可する。
 * 現時点で許可される候補は無い（将来の検証済み非ブロックエッジ用の判定）。
 */
export function isWalkEdgeAllowedForNavigation(edge: WalkEdgeNavigationFlags): boolean {
  if (isBlockedWalkEdge(edge.edgeId)) return false
  const implementationReady = edge.implementationReady === true || edge.implementation_ready === true
  const verifiedWalkable = edge.verifiedWalkable === true || edge.verified_walkable === true
  if (!implementationReady || !verifiedWalkable) return false
  if (edge.walkable === false) return false
  return true
}
