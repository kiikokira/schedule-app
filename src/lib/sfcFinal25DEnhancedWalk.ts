// Phase 18: enhanced provisional walk grid. Extends the Phase17 road/path envelope
// with candidate/confirmed walk-network corridors and usable entrance access discs,
// then applies the same blocker and erosion policy. All walkability remains provisional.
// Pure functions only; no DOM/React dependencies.

import type { Final25DMapData } from './sfcFinal25DData'
import type { Final25DWalkGrid, Point } from './sfcFinal25DPlayer'
import { parsePathRings, planeToScreen, pointInRings } from './sfcFinal25DProjection'
import {
  FINAL25D_WALK_NETWORK,
  type Final25DWalkNetworkData,
} from './sfcFinal25DWalkNetwork'
import {
  FINAL25D_ENTRANCES,
  isUsableEntrance,
  type Final25DEntranceData,
} from './sfcFinal25DEntrances'

export const FINAL25D_ENHANCED_CORRIDOR_RADIUS = 14

export type Final25DEnhancedWalkOptions = {
  cell?: number
  radius?: number
  corridorRadius?: number
  network?: Final25DWalkNetworkData
  entrances?: Final25DEntranceData
}

const DEFAULT_CELL = 4
const DEFAULT_RADIUS = 6
const NEAREST_DEFAULT_MAX_DISTANCE = 24
const EROSION_EPSILON = 1e-9

const enhancedWalkGridCache = new WeakMap<Final25DMapData, Map<string, Final25DWalkGrid>>()
const objectIds = new WeakMap<object, number>()
let nextObjectId = 1

function objectCacheId(value: object): number {
  const existing = objectIds.get(value)
  if (existing !== undefined) return existing
  const id = nextObjectId
  nextObjectId += 1
  objectIds.set(value, id)
  return id
}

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

/** Stamp a base-mask disk around a screen-space point (cell centers within radius). */
function stampDisk(
  mask: Uint8Array,
  cols: number,
  rows: number,
  cell: number,
  cx: number,
  cy: number,
  radius: number,
): void {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(radius) || radius <= 0) return
  const radiusSq = radius * radius + EROSION_EPSILON
  const col0 = Math.max(0, Math.floor((cx - radius) / cell))
  const col1 = Math.min(cols - 1, Math.floor((cx + radius) / cell))
  const row0 = Math.max(0, Math.floor((cy - radius) / cell))
  const row1 = Math.min(rows - 1, Math.floor((cy + radius) / cell))
  for (let row = row0; row <= row1; row += 1) {
    const py = (row + 0.5) * cell
    const dy = py - cy
    for (let col = col0; col <= col1; col += 1) {
      const px = (col + 0.5) * cell
      const dx = px - cx
      if (dx * dx + dy * dy <= radiusSq) mask[row * cols + col] = 1
    }
  }
}

function stampPolyline(
  mask: Uint8Array,
  cols: number,
  rows: number,
  cell: number,
  geometry: readonly (readonly [number, number])[],
  radius: number,
): void {
  if (geometry.length === 0) return
  if (geometry.length === 1) {
    const only = geometry[0]!
    if (Number.isFinite(only[0]) && Number.isFinite(only[1])) {
      stampDisk(mask, cols, rows, cell, only[0], only[1], radius)
    }
    return
  }
  const maxSpacing = cell / 2
  for (let i = 0; i < geometry.length - 1; i += 1) {
    const a = geometry[i]!
    const b = geometry[i + 1]!
    if (!Number.isFinite(a[0]) || !Number.isFinite(a[1]) || !Number.isFinite(b[0]) || !Number.isFinite(b[1])) {
      continue
    }
    const length = Math.hypot(b[0] - a[0], b[1] - a[1])
    const steps = Math.max(1, Math.ceil(length / maxSpacing))
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps
      stampDisk(mask, cols, rows, cell, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, radius)
    }
  }
}

function buildEnhancedWalkGrid(
  data: Final25DMapData,
  cell: number,
  radius: number,
  corridorRadius: number,
  network: Final25DWalkNetworkData,
  entrances: Final25DEntranceData,
): Final25DWalkGrid {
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

  // Base Phase17 walkable candidate envelope: roads + paths (screen coordinates).
  fillShapes(data.ground.roads, 1)
  fillShapes(data.ground.paths, 1)

  // Candidate/confirmed walk-network corridors (only when not explicitly excluded).
  for (const edge of network.edges) {
    if (edge.status !== 'confirmed' && edge.status !== 'candidate') continue
    if (edge.walkableForExploration === false) continue
    if (!Array.isArray(edge.geometry) || edge.geometry.length === 0) continue
    stampPolyline(base, cols, rows, cell, edge.geometry, corridorRadius)
  }

  // Usable entrance access discs (unverified/blocked entrances are excluded).
  for (const entrance of entrances.entrances) {
    if (!isUsableEntrance(entrance)) continue
    stampDisk(base, cols, rows, cell, entrance.x, entrance.y, corridorRadius)
  }

  // Hard blockers always override corridors/discs: water, sports facilities,
  // and each building's projected plane footprint.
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
    const eps = 1e-9
    const col0 = Math.max(0, Math.ceil((x - maxDistance) / cell - 0.5 - eps))
    const col1 = Math.min(cols - 1, Math.floor((x + maxDistance) / cell - 0.5 + eps))
    const row0 = Math.max(0, Math.ceil((y - maxDistance) / cell - 0.5 - eps))
    const row1 = Math.min(rows - 1, Math.floor((y + maxDistance) / cell - 0.5 + eps))
    let best: Point | null = null
    let bestDist = Infinity
    for (let row = row0; row <= row1; row += 1) {
      if (row < 0) continue
      for (let col = col0; col <= col1; col += 1) {
        if (col < 0 || standable[row * cols + col] !== 1) continue
        const cx = (col + 0.5) * cell
        const cy = (row + 0.5) * cell
        const dx = cx - x
        const dy = cy - y
        const dist = dx * dx + dy * dy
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

export function createFinal25DEnhancedWalkGrid(
  data: Final25DMapData,
  options?: Final25DEnhancedWalkOptions,
): Final25DWalkGrid {
  const cell = positiveFinite(options?.cell, DEFAULT_CELL)
  const radius = positiveFinite(options?.radius, DEFAULT_RADIUS)
  const corridorRadius = positiveFinite(options?.corridorRadius, FINAL25D_ENHANCED_CORRIDOR_RADIUS)
  const network = options?.network ?? FINAL25D_WALK_NETWORK
  const entrances = options?.entrances ?? FINAL25D_ENTRANCES

  let cache = enhancedWalkGridCache.get(data)
  if (!cache) {
    cache = new Map<string, Final25DWalkGrid>()
    enhancedWalkGridCache.set(data, cache)
  }
  const key = `${cell}:${radius}:${corridorRadius}:${objectCacheId(network)}:${objectCacheId(entrances)}`
  const existing = cache.get(key)
  if (existing) return existing
  const built = buildEnhancedWalkGrid(data, cell, radius, corridorRadius, network, entrances)
  cache.set(key, built)
  return built
}

export function computeFinal25DReachableMask(grid: Final25DWalkGrid, start: Point): Uint8Array {
  const total = grid.cols * grid.rows
  const mask = new Uint8Array(total)
  if (!start || !Number.isFinite(start.x) || !Number.isFinite(start.y)) return mask
  if (!grid.isWalkableAt(start.x, start.y)) return mask
  const startCol = Math.floor(start.x / grid.cell)
  const startRow = Math.floor(start.y / grid.cell)
  if (startCol < 0 || startRow < 0 || startCol >= grid.cols || startRow >= grid.rows) return mask

  const queue = new Int32Array(total)
  let head = 0
  let tail = 0
  const startIndex = startRow * grid.cols + startCol
  mask[startIndex] = 1
  queue[tail++] = startIndex

  while (head < tail) {
    const index = queue[head++]!
    const col = index % grid.cols
    const row = (index - col) / grid.cols
    for (let dr = -1; dr <= 1; dr += 1) {
      const nr = row + dr
      if (nr < 0 || nr >= grid.rows) continue
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dc === 0 && dr === 0) continue
        const nc = col + dc
        if (nc < 0 || nc >= grid.cols) continue
        const nextIndex = nr * grid.cols + nc
        if (mask[nextIndex] === 1) continue
        const cx = (nc + 0.5) * grid.cell
        const cy = (nr + 0.5) * grid.cell
        if (!grid.isWalkableAt(cx, cy)) continue
        mask[nextIndex] = 1
        queue[tail++] = nextIndex
      }
    }
  }
  return mask
}

export function isFinal25DPointReachable(
  mask: Uint8Array,
  grid: Final25DWalkGrid,
  point: Point,
): boolean {
  if (!mask || mask.length !== grid.cols * grid.rows) return false
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false
  if (point.x < 0 || point.y < 0 || point.x >= grid.mapW || point.y >= grid.mapH) return false
  const col = Math.floor(point.x / grid.cell)
  const row = Math.floor(point.y / grid.cell)
  if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) return false
  return mask[row * grid.cols + col] === 1
}
