// SFC 2.5Dマップ（Phase 3-C B案）のプレイヤー移動・スポーン・屋内遷移・遮蔽判定。
// DOM/Canvas非依存の純粋関数のみ。投影・形状・建物JSONは変更しない。
// 歩行可能候補は公式2023図の白い通路形状（道路・通路）を暫定の探索範囲とし、
// 水域・運動施設・建物の投影フットプリントを除外して半径分だけ浸食したもの。
// 確認済みの歩行経路・バリアフリー情報ではない。

import type { Final25DMapData } from './sfcFinal25DData'
import {
  parsePathRings,
  planeToScreen,
  pointInRings,
  type Point,
} from './sfcFinal25DProjection'
import type { Final25DGeometry } from './sfcFinal25DPicking'

export type { Point } from './sfcFinal25DProjection'

export type Final25DFacing = 'up' | 'down' | 'left' | 'right'
export type Final25DPlayerMode = 'outdoor' | 'indoor'
export type Final25DSpawnStatus = 'confirmed' | 'provisional' | 'unconfirmed'

export type Final25DSpawnEvidence = {
  kind: 'candidate_node' | 'preset' | 'indoor_init' | 'fallback'
  sourceId: string
  status: Final25DSpawnStatus
  confidence: string | null
  label: string
  source: string
}
export type Final25DIndoorMapState = 'not_verified' | 'available'
export type Final25DTransitionState = 'idle' | 'entering' | 'exiting'

export const FINAL25D_PLAYER_ID = 'sfc-final25d-player'
export const FINAL25D_PLAYER_RADIUS = 6
export const FINAL25D_PLAYER_SPEED = 160 // logical map units per second
export const FINAL25D_WALK_CELL = 4

const FINAL25D_SPAWN_SOURCE_ID = 'phase6b-wn003'
const SPAWN_SNAP_MAX_DISTANCE = 32
const NEAREST_DEFAULT_MAX_DISTANCE = 24
const STEP_MAX_SUBSTEP = 3
const MOVE_EPSILON = 1e-6
const EROSION_EPSILON = 1e-9

/** Phase 6-B の歩行候補ノード WN003（南門付近）。暫定候補であり確認済みではない。 */
export const FINAL25D_SPAWN_CANDIDATE = {
  sourceNodeId: 'WN003',
  label: '南門付近（公式2023図の歩行候補）',
  plane: { x: 154, y: 306.5 },
  status: 'provisional' as const,
  source:
    'artifacts/sfc-2.5d/phase6b-walk-tracing/walk-network-candidates.json#WN003 (visible_candidate, confirmed=false, implementationReady=false)',
}

export type Final25DPlayerState = {
  id: string
  x: number
  y: number
  facing: Final25DFacing
  moving: boolean
  mode: Final25DPlayerMode
  buildingId: string | null
  spawned: boolean
  spawnStatus: Final25DSpawnStatus
  spawnLabel: string
  spawnSourceId: string
  spawnEvidence: Final25DSpawnEvidence
  currentEntranceId: string | null
  currentExitId: string | null
  indoorMapState: Final25DIndoorMapState
  transitionState: Final25DTransitionState
}

export type Final25DWalkGrid = {
  cell: number
  cols: number
  rows: number
  mapW: number
  mapH: number
  radius: number
  /** count of standable cells after blockers + erosion */
  walkableCount: number
  isWalkableAt(x: number, y: number): boolean
  nearestWalkablePoint(x: number, y: number, maxDistance?: number): Point | null
}

export type Final25DIndoorInit = {
  buildingId: string
  x: number
  y: number
  exitPoint: Point
  exitStatus?: Final25DSpawnStatus
  exitSourceId?: string
  exitLabel?: string
}

export type Final25DPlayerInit = {
  initial?: Final25DPlayerState | null
  indoor?: Final25DIndoorInit | null
}

// ---------------------------------------------------------------------------
// Walk grid
// ---------------------------------------------------------------------------

const walkGridCache = new WeakMap<Final25DMapData, Map<string, Final25DWalkGrid>>()

function positiveFinite(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback
}

function fillRings(
  mask: Uint8Array,
  cols: number,
  rows: number,
  cell: number,
  rings: readonly Point[][],
  value: 0 | 1,
): void {
  if (rings.length === 0) return
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of rings) {
    for (const pt of ring) {
      if (pt.x < minX) minX = pt.x
      if (pt.x > maxX) maxX = pt.x
      if (pt.y < minY) minY = pt.y
      if (pt.y > maxY) maxY = pt.y
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
    return
  }
  const col0 = Math.max(0, Math.floor(minX / cell))
  const col1 = Math.min(cols - 1, Math.floor(maxX / cell))
  const row0 = Math.max(0, Math.floor(minY / cell))
  const row1 = Math.min(rows - 1, Math.floor(maxY / cell))
  for (let row = row0; row <= row1; row += 1) {
    for (let col = col0; col <= col1; col += 1) {
      const center = { x: (col + 0.5) * cell, y: (row + 0.5) * cell }
      if (pointInRings(center, rings)) mask[row * cols + col] = value
    }
  }
}

function buildWalkGrid(data: Final25DMapData, cell: number, radius: number): Final25DWalkGrid {
  const mapW = data.meta.canvas.w
  const mapH = data.meta.canvas.h
  const cols = Math.max(1, Math.ceil(mapW / cell))
  const rows = Math.max(1, Math.ceil(mapH / cell))
  const base = new Uint8Array(cols * rows)
  const params = data.meta.projection.params

  const fillShapes = (shapes: readonly { d: string }[], value: 0 | 1): void => {
    for (const shape of shapes) {
      fillRings(base, cols, rows, cell, parsePathRings(shape.d), value)
    }
  }

  // Walkable candidate envelope: roads + paths (screen coordinates). Provisional only.
  fillShapes(data.ground.roads, 1)
  fillShapes(data.ground.paths, 1)

  // Hard blockers cleared from the envelope: water, sports facilities (screen coords),
  // and each building's projected plane footprint (ground footprint, not roof/wall art).
  fillShapes(data.ground.water, 0)
  fillShapes(data.ground.sports_facilities, 0)
  for (const building of data.buildings) {
    const projected = building.planeFootprint.map((ring) =>
      ring.map(([xSvg, ySvg]) => planeToScreen(xSvg, ySvg, params)),
    )
    fillRings(base, cols, rows, cell, projected, 0)
  }

  // Erode so a standable cell needs every cell within `radius` to be base-walkable.
  const reachX = Math.min(Math.max(0, Math.ceil(radius / cell)), cols)
  const reachY = Math.min(Math.max(0, Math.ceil(radius / cell)), rows)
  const radiusSq = radius * radius + EROSION_EPSILON
  const offsets: [number, number][] = []
  for (let dr = -reachY; dr <= reachY; dr += 1) {
    for (let dc = -reachX; dc <= reachX; dc += 1) {
      const dx = dc * cell
      const dy = dr * cell
      if (dx * dx + dy * dy <= radiusSq) offsets.push([dc, dr])
    }
  }

  const standable = new Uint8Array(cols * rows)
  let walkableCount = 0
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (base[row * cols + col] !== 1) continue
      let ok = true
      for (const [dc, dr] of offsets) {
        const nc = col + dc
        const nr = row + dr
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || base[nr * cols + nc] !== 1) {
          ok = false
          break
        }
      }
      if (ok) {
        standable[row * cols + col] = 1
        walkableCount += 1
      }
    }
  }

  const isWalkableAt = (x: number, y: number): boolean => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false
    if (x < 0 || y < 0 || x >= mapW || y >= mapH) return false
    const col = Math.floor(x / cell)
    const row = Math.floor(y / cell)
    if (col < 0 || row < 0 || col >= cols || row >= rows) return false
    return standable[row * cols + col] === 1
  }

  const nearestWalkablePoint = (
    x: number,
    y: number,
    maxDistance: number = NEAREST_DEFAULT_MAX_DISTANCE,
  ): Point | null => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null
    if (!Number.isFinite(maxDistance) || maxDistance <= 0) return null
    // Cell centers must lie in the square [x-maxDistance, x+maxDistance] x [y-maxDistance, y+maxDistance].
    const eps = 1e-9
    const col0 = Math.max(0, Math.ceil((x - maxDistance) / cell - 0.5 - eps))
    const col1 = Math.min(cols - 1, Math.floor((x + maxDistance) / cell - 0.5 + eps))
    const row0 = Math.max(0, Math.ceil((y - maxDistance) / cell - 0.5 - eps))
    const row1 = Math.min(rows - 1, Math.floor((y + maxDistance) / cell - 0.5 + eps))
    let best: Point | null = null
    let bestDist = Infinity
    for (let row = row0; row <= row1; row += 1) {
      for (let col = col0; col <= col1; col += 1) {
        if (standable[row * cols + col] !== 1) continue
        const cx = (col + 0.5) * cell
        const cy = (row + 0.5) * cell
        const dx = cx - x
        const dy = cy - y
        const dist = dx * dx + dy * dy
        // Strict < keeps the earliest row/col on exact distance ties (deterministic).
        if (dist < bestDist) {
          bestDist = dist
          best = { x: cx, y: cy }
        }
      }
    }
    return best
  }

  return {
    cell,
    cols,
    rows,
    mapW,
    mapH,
    radius,
    walkableCount,
    isWalkableAt,
    nearestWalkablePoint,
  }
}

export function createFinal25DWalkGrid(
  data: Final25DMapData,
  options?: { cell?: number; radius?: number },
): Final25DWalkGrid {
  const cell = positiveFinite(options?.cell, FINAL25D_WALK_CELL)
  const radius = positiveFinite(options?.radius, FINAL25D_PLAYER_RADIUS)
  let cache = walkGridCache.get(data)
  if (!cache) {
    cache = new Map<string, Final25DWalkGrid>()
    walkGridCache.set(data, cache)
  }
  const key = `${cell}:${radius}`
  const existing = cache.get(key)
  if (existing) return existing
  const built = buildWalkGrid(data, cell, radius)
  cache.set(key, built)
  return built
}

// ---------------------------------------------------------------------------
// Spawn / player state
// ---------------------------------------------------------------------------

export function resolveFinal25DSpawn(
  data: Final25DMapData,
  grid?: Final25DWalkGrid,
): { x: number; y: number; status: 'provisional'; label: string; sourceId: string } {
  const params = data.meta.projection.params
  const screen = planeToScreen(
    FINAL25D_SPAWN_CANDIDATE.plane.x,
    FINAL25D_SPAWN_CANDIDATE.plane.y,
    params,
  )
  let x = screen.x
  let y = screen.y
  if (grid && !grid.isWalkableAt(x, y)) {
    const snapped = grid.nearestWalkablePoint(x, y, SPAWN_SNAP_MAX_DISTANCE)
    if (snapped) {
      x = snapped.x
      y = snapped.y
    }
  }
  return {
    x,
    y,
    status: 'provisional',
    label: FINAL25D_SPAWN_CANDIDATE.label,
    sourceId: FINAL25D_SPAWN_SOURCE_ID,
  }
}

function isFiniteSpawnStatus(value: unknown): value is Final25DSpawnStatus {
  return value === 'confirmed' || value === 'provisional' || value === 'unconfirmed'
}

function isSpawnEvidence(value: unknown): value is Final25DSpawnEvidence {
  if (typeof value !== 'object' || value === null) return false
  const evidence = value as Record<string, unknown>
  return (
    (evidence.kind === 'candidate_node' ||
      evidence.kind === 'preset' ||
      evidence.kind === 'indoor_init' ||
      evidence.kind === 'fallback') &&
    typeof evidence.sourceId === 'string' &&
    isFiniteSpawnStatus(evidence.status) &&
    (evidence.confidence === null || typeof evidence.confidence === 'string') &&
    typeof evidence.label === 'string' &&
    typeof evidence.source === 'string'
  )
}

function presetSpawnEvidence(initial: Partial<Final25DPlayerState>): Final25DSpawnEvidence {
  const sourceId =
    typeof initial.spawnSourceId === 'string' && initial.spawnSourceId.length > 0
      ? initial.spawnSourceId
      : 'initial-preset'
  return {
    kind: 'preset',
    sourceId,
    status: isFiniteSpawnStatus(initial.spawnStatus) ? initial.spawnStatus : 'unconfirmed',
    confidence: null,
    label:
      typeof initial.spawnLabel === 'string' && initial.spawnLabel.length > 0
        ? initial.spawnLabel
        : FINAL25D_SPAWN_CANDIDATE.label,
    source: 'initial-preset',
  }
}

function normalizeNewStateFields(state: Final25DPlayerState): Final25DPlayerState {
  return {
    ...state,
    id: typeof state.id === 'string' && state.id.length > 0 ? state.id : FINAL25D_PLAYER_ID,
    spawnEvidence: isSpawnEvidence(state.spawnEvidence) ? state.spawnEvidence : presetSpawnEvidence(state),
    currentEntranceId:
      typeof state.currentEntranceId === 'string' && state.currentEntranceId.length > 0
        ? state.currentEntranceId
        : null,
    currentExitId:
      typeof state.currentExitId === 'string' && state.currentExitId.length > 0 ? state.currentExitId : null,
    indoorMapState:
      state.indoorMapState === 'available' || state.indoorMapState === 'not_verified'
        ? state.indoorMapState
        : 'not_verified',
    transitionState:
      state.transitionState === 'entering' ||
      state.transitionState === 'exiting' ||
      state.transitionState === 'idle'
        ? state.transitionState
        : 'idle',
  }
}

function isValidInitialState(initial: Final25DPlayerState, mapW: number, mapH: number): boolean {
  if (typeof initial !== 'object' || initial === null) return false
  if (!Number.isFinite(initial.x) || !Number.isFinite(initial.y)) return false
  if (initial.x < 0 || initial.x > mapW || initial.y < 0 || initial.y > mapH) return false
  if (initial.mode !== 'outdoor' && initial.mode !== 'indoor') return false
  if (
    initial.mode === 'indoor' &&
    !(typeof initial.buildingId === 'string' && initial.buildingId.trim().length > 0)
  ) {
    return false
  }
  if (typeof initial.spawned !== 'boolean') return false
  return true
}

function createDefaultOutdoorState(
  data: Final25DMapData,
  grid?: Final25DWalkGrid,
): Final25DPlayerState {
  const mapW = data.meta.canvas.w
  const mapH = data.meta.canvas.h
  const spawn = resolveFinal25DSpawn(data, grid)
  const spawnValid =
    Number.isFinite(spawn.x) &&
    Number.isFinite(spawn.y) &&
    spawn.x >= 0 &&
    spawn.x <= mapW &&
    spawn.y >= 0 &&
    spawn.y <= mapH
  if (spawnValid) {
    return {
      id: FINAL25D_PLAYER_ID,
      x: spawn.x,
      y: spawn.y,
      facing: 'down',
      moving: false,
      mode: 'outdoor',
      buildingId: null,
      spawned: true,
      spawnStatus: spawn.status,
      spawnLabel: spawn.label,
      spawnSourceId: spawn.sourceId,
      spawnEvidence: {
        kind: 'candidate_node',
        sourceId: spawn.sourceId,
        status: spawn.status,
        confidence: 'medium',
        label: spawn.label,
        source: FINAL25D_SPAWN_CANDIDATE.source,
      },
      currentEntranceId: null,
      currentExitId: null,
      indoorMapState: 'not_verified',
      transitionState: 'idle',
    }
  }
  const snapped = grid ? grid.nearestWalkablePoint(mapW / 2, mapH / 2, mapW) : null
  return {
    id: FINAL25D_PLAYER_ID,
    x: snapped ? snapped.x : mapW / 2,
    y: snapped ? snapped.y : mapH / 2,
    facing: 'down',
    moving: false,
    mode: 'outdoor',
    buildingId: null,
    spawned: true,
    spawnStatus: 'unconfirmed',
    spawnLabel: FINAL25D_SPAWN_CANDIDATE.label,
    spawnSourceId: 'spawn-projection-fallback',
    spawnEvidence: {
      kind: 'fallback',
      sourceId: 'spawn-projection-fallback',
      status: 'unconfirmed',
      confidence: null,
      label: FINAL25D_SPAWN_CANDIDATE.label,
      source: 'spawn-projection-fallback',
    },
    currentEntranceId: null,
    currentExitId: null,
    indoorMapState: 'not_verified',
    transitionState: 'idle',
  }
}

function createInvalidInitialFallbackState(
  data: Final25DMapData,
  grid?: Final25DWalkGrid,
): Final25DPlayerState {
  const base = createDefaultOutdoorState(data, grid)
  return {
    ...base,
    spawnStatus: 'provisional',
    spawnLabel: FINAL25D_SPAWN_CANDIDATE.label,
    spawnSourceId: 'invalid-initial-fallback',
    spawnEvidence: {
      kind: 'fallback',
      sourceId: 'invalid-initial-fallback',
      status: 'provisional',
      confidence: null,
      label: FINAL25D_SPAWN_CANDIDATE.label,
      source: 'invalid-initial-fallback',
    },
    currentEntranceId: null,
    currentExitId: null,
    indoorMapState: 'not_verified',
    transitionState: 'idle',
  }
}

export function createFinal25DPlayerState(
  data: Final25DMapData,
  grid?: Final25DWalkGrid,
  init?: Final25DPlayerInit,
): Final25DPlayerState {
  if (init?.initial != null) {
    const initial = init.initial
    const mapW = data.meta.canvas.w
    const mapH = data.meta.canvas.h
    if (!isValidInitialState(initial, mapW, mapH)) {
      return createInvalidInitialFallbackState(data, grid)
    }
    const normalized = normalizeNewStateFields({ ...initial })
    if (normalized.mode === 'indoor') {
      // Indoor coordinates are validated room/map logical coords, not required to be walkable.
      return normalized
    }
    if (grid && !grid.isWalkableAt(normalized.x, normalized.y)) {
      const snapped = grid.nearestWalkablePoint(normalized.x, normalized.y, SPAWN_SNAP_MAX_DISTANCE)
      if (!snapped) return createInvalidInitialFallbackState(data, grid)
      return {
        ...normalized,
        x: snapped.x,
        y: snapped.y,
        spawnEvidence: {
          ...normalized.spawnEvidence,
          kind: 'fallback',
          sourceId: 'nearest-walkable-fallback',
        },
      }
    }
    return normalized
  }
  if (init?.indoor) {
    const indoor = init.indoor
    const status = indoor.exitStatus ?? 'unconfirmed'
    const sourceId = indoor.exitSourceId ?? 'indoor-unconfirmed'
    const label = indoor.exitLabel ?? `館内（${indoor.buildingId}）`
    return {
      // In this branch init.initial is nullish, so init.initial?.id is always undefined.
      id: FINAL25D_PLAYER_ID,
      x: indoor.x,
      y: indoor.y,
      facing: 'down',
      moving: false,
      mode: 'indoor',
      buildingId: indoor.buildingId,
      spawned: true,
      spawnStatus: status,
      spawnLabel: label,
      spawnSourceId: sourceId,
      spawnEvidence: {
        kind: 'indoor_init',
        sourceId,
        status,
        confidence: null,
        label,
        source: 'indoor-init',
      },
      currentEntranceId: null,
      currentExitId: null,
      indoorMapState: 'not_verified',
      transitionState: 'idle',
    }
  }
  return createDefaultOutdoorState(data, grid)
}

// ---------------------------------------------------------------------------
// Movement / indoor transitions
// ---------------------------------------------------------------------------

export function directionFromVector(dx: number, dy: number): Final25DFacing {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 'down'
  if (dx === 0 && dy === 0) return 'down'
  const ax = Math.abs(dx)
  const ay = Math.abs(dy)
  if (ax >= ay) return dx > 0 ? 'right' : 'left'
  return dy > 0 ? 'down' : 'up'
}

export function stepFinal25DPlayer(
  state: Final25DPlayerState,
  input: { dx: number; dy: number },
  dtSeconds: number,
  grid: Final25DWalkGrid,
  speed: number = FINAL25D_PLAYER_SPEED,
  options?: { cornerAssist?: boolean },
): Final25DPlayerState {
  if (state.mode !== 'outdoor') {
    return { ...state, moving: false }
  }
  const { dx, dy } = input
  const dt = dtSeconds
  if (
    !Number.isFinite(dt) ||
    dt <= 0 ||
    !Number.isFinite(dx) ||
    !Number.isFinite(dy) ||
    (dx === 0 && dy === 0)
  ) {
    return { ...state, moving: false }
  }
  const mag = Math.hypot(dx, dy)
  if (!Number.isFinite(mag) || mag <= 0) {
    return { ...state, moving: false }
  }
  const scale = mag > 1 ? 1 / mag : 1
  const ux = dx * scale
  const uy = dy * scale
  const facing = directionFromVector(ux, uy)

  const effectiveSpeed = Number.isFinite(speed) && speed > 0 ? speed : 0
  const totalDistance = effectiveSpeed * dt
  const deltaX = ux * totalDistance
  const deltaY = uy * totalDistance
  const travel = Math.hypot(deltaX, deltaY)
  if (!Number.isFinite(travel) || travel <= 0) {
    return { ...state, facing, moving: false }
  }

  const substeps = Math.max(1, Math.ceil(travel / STEP_MAX_SUBSTEP))
  const stepX = deltaX / substeps
  const stepY = deltaY / substeps
  const cornerAssist = options?.cornerAssist === true
  let x = state.x
  let y = state.y
  for (let i = 0; i < substeps; i += 1) {
    const beforeX = x
    const beforeY = y
    const nextX = x + stepX
    if (grid.isWalkableAt(nextX, y)) x = nextX
    const nextY = y + stepY
    if (grid.isWalkableAt(x, nextY)) y = nextY

    if (cornerAssist) {
      const lateral = grid.cell / 2
      if (lateral > 0 && Number.isFinite(lateral)) {
        if (stepX === 0 && stepY !== 0 && y === beforeY) {
          // Pure vertical step blocked: try a conservative lateral nudge to clear the corner.
          for (const sign of [-1, 1] as const) {
            const nx = x + sign * lateral
            const ny = y + stepY
            const mx = x + sign * lateral * 0.5
            const my = y + stepY * 0.5
            if (
              grid.isWalkableAt(nx, y) &&
              grid.isWalkableAt(nx, ny) &&
              grid.isWalkableAt(mx, my)
            ) {
              x = nx
              y = ny
              break
            }
          }
        } else if (stepY === 0 && stepX !== 0 && x === beforeX) {
          // Pure horizontal step blocked: mirror the vertical corner assist.
          for (const sign of [-1, 1] as const) {
            const nx = x + stepX
            const ny = y + sign * lateral
            const mx = x + stepX * 0.5
            const my = y + sign * lateral * 0.5
            if (
              grid.isWalkableAt(x, ny) &&
              grid.isWalkableAt(nx, ny) &&
              grid.isWalkableAt(mx, my)
            ) {
              x = nx
              y = ny
              break
            }
          }
        }
      }
    }
  }
  const moved = Math.hypot(x - state.x, y - state.y) > MOVE_EPSILON
  return { ...state, x, y, facing, moving: moved }
}

export function enterFinal25DPlayerIndoor(
  state: Final25DPlayerState,
  buildingId: string,
  x: number,
  y: number,
): Final25DPlayerState {
  return {
    ...state,
    mode: 'indoor',
    buildingId,
    x,
    y,
    moving: false,
    spawned: true,
    currentEntranceId: null,
    currentExitId: null,
    indoorMapState: 'not_verified',
    transitionState: 'idle',
  }
}

function isFinal25DFacing(value: unknown): value is Final25DFacing {
  return value === 'up' || value === 'down' || value === 'left' || value === 'right'
}

export function exitFinal25DPlayer(
  state: Final25DPlayerState,
  exitPoint: Point,
  grid: Final25DWalkGrid,
): Final25DPlayerState {
  if (state.mode !== 'indoor') return { ...state }
  if (!grid.isWalkableAt(exitPoint.x, exitPoint.y)) return { ...state }
  return {
    ...state,
    mode: 'outdoor',
    buildingId: null,
    x: exitPoint.x,
    y: exitPoint.y,
    moving: false,
    spawned: true,
    facing: isFinal25DFacing(state.facing) ? state.facing : 'down',
    currentEntranceId: null,
    currentExitId: null,
    indoorMapState: 'not_verified',
    transitionState: 'idle',
  }
}

// ---------------------------------------------------------------------------
// Building occlusion (depth sorting)
// ---------------------------------------------------------------------------

export function findFinal25DOccludingBuildingIds(
  player: Pick<Final25DPlayerState, 'x' | 'y' | 'mode'>,
  geometry: Final25DGeometry,
): string[] {
  if (player.mode !== 'outdoor') return []
  const pt: Point = { x: player.x, y: player.y }
  const ids: string[] = []
  for (const building of geometry.buildings) {
    if (
      pointInRings(pt, building.roofPolygons) ||
      pointInRings(pt, building.wallPolygons)
    ) {
      ids.push(building.building.bid)
    }
  }
  return ids
}
