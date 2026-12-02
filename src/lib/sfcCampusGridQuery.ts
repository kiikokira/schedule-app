import { CAMPUS_BUILDING_CHARS, CAMPUS_CELL, CAMPUS_COLS, CAMPUS_GRID, CAMPUS_ROWS, CAMPUS_SPAWN_CELL } from './sfcCampusGrid'
import { isWalkable, type Point, type RectBlocker, type WalkOptions } from './sfcCampusMovement'

export type GridRowSpan = { row: number; col0: number; col1: number }

export type GridBuilding = {
  id: string
  name: string | null
  /** この連結成分のマス数。 */
  cells: number
  c0: number
  c1: number
  r0: number
  r1: number
  /** 建物文字が存在する行ごとの左右端。行番号の昇順。 */
  rows: GridRowSpan[]
  entrance: { x: number; y: number }
}

export const BUILDING_NAMES: Readonly<Record<string, { id: string; name: string }>> = Object.fromEntries(
  CAMPUS_BUILDING_CHARS.map(({ ch, id, name }) => [ch, { id, name }]),
)

const BUILDING_CHARS = new Set(CAMPUS_BUILDING_CHARS.map((b) => b.ch))
const ENTRANCE_SEARCH_RADIUS = 24
const DIR8: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
]

let roadDistanceCache: Int32Array | null = null

export function cellAt(col: number, row: number): string {
  if (col < 0 || row < 0 || col >= CAMPUS_COLS || row >= CAMPUS_ROWS) return '#'
  return CAMPUS_GRID[row][col]
}

export function cellAtPoint(x: number, y: number): string {
  return cellAt(Math.floor(x / CAMPUS_CELL), Math.floor(y / CAMPUS_CELL))
}

export function isRoadCell(ch: string): boolean {
  return ch === '='
}

export function isBuildingChar(ch: string): boolean {
  return BUILDING_CHARS.has(ch)
}

export function isBlockedCell(ch: string): boolean {
  return ch === '#' || ch === '~' || ch === ' ' || BUILDING_CHARS.has(ch)
}

// 各マスから最も近い道路マスまでの8近傍距離（障害物は無視）。入口を道路に寄せるために使う。
function roadDistances(): Int32Array {
  if (roadDistanceCache) return roadDistanceCache
  const dist = new Int32Array(CAMPUS_COLS * CAMPUS_ROWS).fill(-1)
  const queue: number[] = []
  for (let r = 0; r < CAMPUS_ROWS; r += 1) {
    for (let c = 0; c < CAMPUS_COLS; c += 1) {
      if (!isRoadCell(CAMPUS_GRID[r][c])) continue
      dist[r * CAMPUS_COLS + c] = 0
      queue.push(r * CAMPUS_COLS + c)
    }
  }
  for (let head = 0; head < queue.length; head += 1) {
    const key = queue[head]
    const c = key % CAMPUS_COLS
    const r = (key - c) / CAMPUS_COLS
    for (const [dc, dr] of DIR8) {
      const nc = c + dc
      const nr = r + dr
      if (nc < 0 || nr < 0 || nc >= CAMPUS_COLS || nr >= CAMPUS_ROWS) continue
      const next = nr * CAMPUS_COLS + nc
      if (dist[next] >= 0) continue
      dist[next] = dist[key] + 1
      queue.push(next)
    }
  }
  roadDistanceCache = dist
  return dist
}

// 3×3 の全マスが歩行可能なマス（円の当たり判定で通れる中心）。
function hasClearance(col: number, row: number): boolean {
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (isBlockedCell(cellAt(col + dc, row + dr))) return false
    }
  }
  return true
}

let reachableCache: Uint8Array | null = null

// スポーンから 4 近傍で歩いて行けるマス。入口はこの中のマスから選ぶ（囲まれた袋の入口を作らない）。
function reachableFromSpawn(): Uint8Array {
  if (reachableCache) return reachableCache
  const mask = new Uint8Array(CAMPUS_COLS * CAMPUS_ROWS)
  const spawn = spawnCellCenter()
  const start = Math.floor(spawn.y / CAMPUS_CELL) * CAMPUS_COLS + Math.floor(spawn.x / CAMPUS_CELL)
  const queue = [start]
  mask[start] = 1
  for (let head = 0; head < queue.length; head += 1) {
    const key = queue[head]
    const col = key % CAMPUS_COLS
    const row = (key - col) / CAMPUS_COLS
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = col + dc
      const nr = row + dr
      if (nc < 0 || nr < 0 || nc >= CAMPUS_COLS || nr >= CAMPUS_ROWS) continue
      const next = nr * CAMPUS_COLS + nc
      if (mask[next] || !hasClearance(nc, nr)) continue
      mask[next] = 1
      queue.push(next)
    }
  }
  reachableCache = mask
  return mask
}

// 連結成分の外周から歩行可能マスを探し、道路に最も近いものを入口にする。同点は建物に近い方。
function findEntrance(cells: ReadonlyArray<readonly [number, number]>): { x: number; y: number } {
  const roads = roadDistances()
  const seen = new Map<number, number>()
  let frontier: number[] = cells.map(([c, r]) => r * CAMPUS_COLS + c)
  for (const key of frontier) seen.set(key, 0)
  for (let d = 1; d <= ENTRANCE_SEARCH_RADIUS && frontier.length > 0; d += 1) {
    const next: number[] = []
    for (const key of frontier) {
      const c = key % CAMPUS_COLS
      const r = (key - c) / CAMPUS_COLS
      for (const [dc, dr] of DIR8) {
        const nc = c + dc
        const nr = r + dr
        if (nc < 0 || nr < 0 || nc >= CAMPUS_COLS || nr >= CAMPUS_ROWS) continue
        const nk = nr * CAMPUS_COLS + nc
        if (seen.has(nk)) continue
        seen.set(nk, d)
        next.push(nk)
      }
    }
    frontier = next
  }
  const reachable = reachableFromSpawn()
  let best: { key: number; road: number; d: number } | null = null
  for (const [key, d] of seen) {
    if (d < 1) continue
    if (!reachable[key]) continue
    const road = roads[key]
    if (best === null || road < best.road || (road === best.road && d < best.d)) {
      best = { key, road, d }
    }
  }
  if (best === null) throw new Error(`campus building has no walkable entrance near (${cells[0][0]}, ${cells[0][1]})`)
  const c = best.key % CAMPUS_COLS
  const r = (best.key - c) / CAMPUS_COLS
  return { x: c * CAMPUS_CELL + CAMPUS_CELL / 2, y: r * CAMPUS_CELL + CAMPUS_CELL / 2 }
}

// 建物の連結成分ごとに1件。同じ id の成分は面積の大きい順に並べ、先頭が主成分になる。
export function buildingsFromGrid(): GridBuilding[] {
  const seen: boolean[][] = CAMPUS_GRID.map((row) => row.split('').map(() => false))
  const pieces: GridBuilding[] = []
  for (let r = 0; r < CAMPUS_ROWS; r += 1) {
    for (let c = 0; c < CAMPUS_COLS; c += 1) {
      const ch = CAMPUS_GRID[r][c]
      if (seen[r][c] || !BUILDING_CHARS.has(ch)) continue
      const stack: Array<[number, number]> = [[c, r]]
      const cells: Array<[number, number]> = []
      seen[r][c] = true
      let c0 = c
      let c1 = c
      let r0 = r
      let r1 = r
      const spanByRow = new Map<number, { col0: number; col1: number }>()
      while (stack.length > 0) {
        const [cc, rr] = stack.pop()!
        cells.push([cc, rr])
        c0 = Math.min(c0, cc)
        c1 = Math.max(c1, cc)
        r0 = Math.min(r0, rr)
        r1 = Math.max(r1, rr)
        const span = spanByRow.get(rr)
        if (span) {
          span.col0 = Math.min(span.col0, cc)
          span.col1 = Math.max(span.col1, cc)
        } else {
          spanByRow.set(rr, { col0: cc, col1: cc })
        }
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nc = cc + dc
          const nr = rr + dr
          if (nc < 0 || nr < 0 || nc >= CAMPUS_COLS || nr >= CAMPUS_ROWS) continue
          if (seen[nr][nc] || CAMPUS_GRID[nr][nc] !== ch) continue
          seen[nr][nc] = true
          stack.push([nc, nr])
        }
      }
      pieces.push({
        id: BUILDING_NAMES[ch].id,
        name: BUILDING_NAMES[ch].name,
        cells: cells.length,
        c0,
        c1,
        r0,
        r1,
        rows: [...spanByRow.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([row, span]) => ({ row, col0: span.col0, col1: span.col1 })),
        entrance: findEntrance(cells),
      })
    }
  }
  const firstIndex = new Map<string, number>()
  pieces.forEach((p, i) => {
    if (!firstIndex.has(p.id)) firstIndex.set(p.id, i)
  })
  return pieces.sort((a, b) => firstIndex.get(a.id)! - firstIndex.get(b.id)! || b.cells - a.cells)
}

export function blockerRects(): RectBlocker[] {
  const out: RectBlocker[] = []
  type Open = { c0: number; c1: number; r0: number; r1: number }
  let open = new Map<string, Open>()
  for (let r = 0; r <= CAMPUS_ROWS; r += 1) {
    const runs: Array<[number, number]> = []
    if (r < CAMPUS_ROWS) {
      let start = -1
      for (let c = 0; c <= CAMPUS_COLS; c += 1) {
        const blocked = c < CAMPUS_COLS && isBlockedCell(CAMPUS_GRID[r][c])
        if (blocked && start < 0) start = c
        if (!blocked && start >= 0) {
          runs.push([start, c - 1])
          start = -1
        }
      }
    }
    const next = new Map<string, Open>()
    for (const [c0, c1] of runs) {
      const key = `${c0}:${c1}`
      const prev = open.get(key)
      if (prev) {
        prev.r1 = r
        next.set(key, prev)
      } else {
        next.set(key, { c0, c1, r0: r, r1: r })
      }
    }
    for (const [key, rect] of open) {
      if (next.has(key)) continue
      out.push({
        kind: 'rect',
        x: rect.c0 * CAMPUS_CELL,
        y: rect.r0 * CAMPUS_CELL,
        w: (rect.c1 - rect.c0 + 1) * CAMPUS_CELL,
        h: (rect.r1 - rect.r0 + 1) * CAMPUS_CELL,
      })
    }
    open = next
  }
  return out
}

export function roadCellCenters(): Point[] {
  const out: Point[] = []
  for (let r = 0; r < CAMPUS_ROWS; r += 1) {
    for (let c = 0; c < CAMPUS_COLS; c += 1) {
      if (isRoadCell(CAMPUS_GRID[r][c])) {
        out.push({ x: c * CAMPUS_CELL + CAMPUS_CELL / 2, y: r * CAMPUS_CELL + CAMPUS_CELL / 2 })
      }
    }
  }
  return out
}

// 南門の道は外側の空白に接していて歩けないことがあるため、近くの歩行可能な道路マスを出発点にする。
export function spawnCellCenter(): Point {
  const o: WalkOptions = {
    blockers: blockerRects(), radius: 6, mapW: CAMPUS_COLS * CAMPUS_CELL, mapH: CAMPUS_ROWS * CAMPUS_CELL,
  }
  const seed = { x: CAMPUS_SPAWN_CELL.col * CAMPUS_CELL + CAMPUS_CELL / 2, y: CAMPUS_SPAWN_CELL.row * CAMPUS_CELL + CAMPUS_CELL / 2 }
  const dist = (p: Point): number => Math.hypot(p.x - seed.x, p.y - seed.y)
  return roadCellCenters()
    .filter((p) => isWalkable(p, o))
    .reduce((best, p) => (dist(p) < dist(best) ? p : best))
}
