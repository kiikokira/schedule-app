// Phase 19: schematic indoor maps derived from official 2026 SFC GUIDE floor plans.
// All maps remain candidate / field-unverified. Movement is restricted to the
// schematic corridor grid ('.' / stairs 'S' / elevator 'E'); rooms are display-only.
import rawJson from './sfcFinal25DIndoorMaps.json'

export type Final25DIndoorFacing = 'up' | 'down' | 'left' | 'right'

export type Final25DIndoorRoom = {
  x: number
  y: number
  w: number
  h: number
  label: string
}

export type Final25DIndoorTransition = {
  kind: 'stairs' | 'elevator'
  label: string
  x: number
  y: number
  toFloor: string
  toX: number
  toY: number
}

export type Final25DIndoorExitMarker = {
  x: number
  y: number
  label: string
}

export type Final25DIndoorFloor = {
  id: string
  label: string
  cols: number
  rows: number
  grid: string[]
  rooms: Final25DIndoorRoom[]
  transitions: Final25DIndoorTransition[]
  spawn: { x: number; y: number }
  exitMarker: Final25DIndoorExitMarker | null
}

export type Final25DIndoorMap = {
  buildingId: string
  buildingName: string
  status: 'available'
  verificationStatus: 'candidate'
  confidence: string
  fieldVerified: false
  entranceMapMode: string
  sourceIds: string[]
  note: string
  floors: Final25DIndoorFloor[]
}

export type Final25DIndoorSourceMeta = {
  sourceId: string
  sourceTitle: string
  sourceUrl: string
  page?: number
}

export type Final25DIndoorMapData = {
  meta: {
    schemaVersion: string
    phase: string
    generatedAt: string
    coordinateSystem: string
    statusPolicy: string
    counts: {
      indoorMapBuildingCount: number
      floorCount: number
      fieldVerifiedIndoorMaps: number
      sourcePlanCount: number
    }
    sources: Final25DIndoorSourceMeta[]
  }
  maps: Final25DIndoorMap[]
}

export type Final25DIndoorState = {
  buildingId: string
  floorId: string
  x: number
  y: number
  facing: Final25DIndoorFacing
  moving: boolean
  transitionCount: number
}

export type Final25DIndoorStepResult = {
  state: Final25DIndoorState
  moved: boolean
  blocked: boolean
  transitioned: boolean
  transitionLabel: string | null
}

export const FINAL25D_INDOOR_SPEED = 4.2 // schematic cells per second
const MAX_DT_S = 0.1
const MAX_STEP_CELLS = 0.5

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function validateFloor(
  raw: unknown,
  mapContext: string,
  floorIds: Set<string>,
): Final25DIndoorFloor {
  assert(isRecord(raw), `${mapContext} floor must be an object`)
  assert(isNonEmptyString(raw.id), `${mapContext} floor.id must be non-empty`)
  const id = raw.id
  assert(!floorIds.has(id), `${mapContext} duplicate floor id ${id}`)
  assert(isNonEmptyString(raw.label), `${mapContext} floor ${id} label missing`)
  assert(
    Number.isInteger(raw.cols) && (raw.cols as number) > 0 && Number.isInteger(raw.rows) && (raw.rows as number) > 0,
    `${mapContext} floor ${id} cols/rows invalid`,
  )
  const cols = raw.cols as number
  const rows = raw.rows as number
  assert(Array.isArray(raw.grid) && raw.grid.length === rows, `${mapContext} floor ${id} grid row count mismatch`)
  const grid: string[] = []
  for (let y = 0; y < rows; y += 1) {
    const row = raw.grid[y]
    assert(typeof row === 'string' && row.length === cols, `${mapContext} floor ${id} grid row ${y} width mismatch`)
    assert(/^[.#SE]+$/.test(row), `${mapContext} floor ${id} grid row ${y} has unsupported cell`)
    grid.push(row)
  }
  assert(grid.some((row) => /[.SE]/.test(row)), `${mapContext} floor ${id} has no walkable cell`)

  assert(Array.isArray(raw.rooms), `${mapContext} floor ${id} rooms must be an array`)
  const rooms: Final25DIndoorRoom[] = raw.rooms.map((room: unknown, index: number) => {
    assert(isRecord(room), `${mapContext} floor ${id} room[${index}] must be an object`)
    assert(
      Number.isFinite(room.x) && Number.isFinite(room.y) && Number.isFinite(room.w) && Number.isFinite(room.h),
      `${mapContext} floor ${id} room[${index}] coordinates invalid`,
    )
    const x = room.x as number
    const y = room.y as number
    const w = room.w as number
    const h = room.h as number
    assert(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= cols && y + h <= rows, `${mapContext} floor ${id} room[${index}] out of bounds`)
    assert(isNonEmptyString(room.label), `${mapContext} floor ${id} room[${index}] label missing`)
    return { x, y, w, h, label: room.label }
  })

  assert(Array.isArray(raw.transitions), `${mapContext} floor ${id} transitions must be an array`)
  const transitions: Final25DIndoorTransition[] = raw.transitions.map((t: unknown, index: number) => {
    assert(isRecord(t), `${mapContext} floor ${id} transition[${index}] must be an object`)
    assert(t.kind === 'stairs' || t.kind === 'elevator', `${mapContext} floor ${id} transition[${index}] kind invalid`)
    assert(isNonEmptyString(t.label), `${mapContext} floor ${id} transition[${index}] label missing`)
    assert(
      Number.isInteger(t.x) && Number.isInteger(t.y),
      `${mapContext} floor ${id} transition[${index}] cell must be integer`,
    )
    const tx = t.x as number
    const ty = t.y as number
    assert(tx >= 0 && tx < cols && ty >= 0 && ty < rows, `${mapContext} floor ${id} transition[${index}] out of bounds`)
    const ch = grid[ty]![tx]!
    assert(ch === 'S' || ch === 'E', `${mapContext} floor ${id} transition[${index}] cell not walkable transition`)
    assert(isNonEmptyString(t.toFloor), `${mapContext} floor ${id} transition[${index}] target floor missing`)
    assert(isFiniteNumber(t.toX) && isFiniteNumber(t.toY), `${mapContext} floor ${id} transition[${index}] target point invalid`)
    return {
      kind: t.kind,
      label: t.label,
      x: tx,
      y: ty,
      toFloor: t.toFloor,
      toX: t.toX as number,
      toY: t.toY as number,
    }
  })

  assert(isRecord(raw.spawn), `${mapContext} floor ${id} spawn missing`)
  assert(isFiniteNumber(raw.spawn.x) && isFiniteNumber(raw.spawn.y), `${mapContext} floor ${id} spawn invalid`)
  const spawn = { x: raw.spawn.x as number, y: raw.spawn.y as number }
  const spawnCell = grid[Math.floor(spawn.y)]?.[Math.floor(spawn.x)]
  assert(spawnCell === '.' || spawnCell === 'S' || spawnCell === 'E', `${mapContext} floor ${id} spawn not walkable`)

  let exitMarker: Final25DIndoorExitMarker | null = null
  if (raw.exitMarker !== null && raw.exitMarker !== undefined) {
    assert(isRecord(raw.exitMarker), `${mapContext} floor ${id} exitMarker invalid`)
    assert(isFiniteNumber(raw.exitMarker.x) && isFiniteNumber(raw.exitMarker.y), `${mapContext} floor ${id} exitMarker points invalid`)
    const ex = raw.exitMarker.x as number
    const ey = raw.exitMarker.y as number
    const ch = grid[Math.floor(ey)]?.[Math.floor(ex)]
    assert(ch === '.' || ch === 'S' || ch === 'E', `${mapContext} floor ${id} exitMarker not walkable`)
    assert(isNonEmptyString(raw.exitMarker.label), `${mapContext} floor ${id} exitMarker label missing`)
    exitMarker = { x: ex, y: ey, label: raw.exitMarker.label }
  }

  // Set is mutated after all floors are parsed so forward floor references work.
  floorIds.add(id)
  return { id, label: raw.label, cols, rows, grid, rooms, transitions, spawn, exitMarker }
}

export function validateFinal25DIndoorMaps(raw: unknown): Final25DIndoorMapData {
  assert(isRecord(raw), 'indoor maps data must be an object')
  assert(isRecord(raw.meta), 'indoor maps meta missing')
  assert(isNonEmptyString(raw.meta.schemaVersion), 'indoor maps schemaVersion missing')
  assert(isNonEmptyString(raw.meta.phase), 'indoor maps phase missing')
  assert(isNonEmptyString(raw.meta.generatedAt), 'indoor maps generatedAt missing')
  assert(isNonEmptyString(raw.meta.coordinateSystem), 'indoor maps coordinateSystem missing')
  assert(isNonEmptyString(raw.meta.statusPolicy), 'indoor maps statusPolicy missing')
  assert(Array.isArray(raw.meta.sources) && raw.meta.sources.length > 0, 'indoor maps meta.sources missing')
  const sourceIds = new Set<string>()
  for (const source of raw.meta.sources) {
    assert(isRecord(source), 'indoor source meta must be an object')
    assert(isNonEmptyString(source.sourceId), 'indoor sourceId missing')
    assert(!sourceIds.has(source.sourceId), `duplicate indoor sourceId ${source.sourceId}`)
    sourceIds.add(source.sourceId)
    assert(isNonEmptyString(source.sourceTitle), 'indoor sourceTitle missing')
    assert(isNonEmptyString(source.sourceUrl), 'indoor sourceUrl missing')
  }
  assert(Array.isArray(raw.maps) && raw.maps.length > 0, 'indoor maps array missing')
  const buildingIds = new Set<string>()
  const maps: Final25DIndoorMap[] = raw.maps.map((rawMap: unknown, index: number) => {
    assert(isRecord(rawMap), `indoor map[${index}] must be an object`)
    const context = `indoor map[${index}]`
    assert(isNonEmptyString(rawMap.buildingId), `${context} buildingId missing`)
    assert(!buildingIds.has(rawMap.buildingId), `duplicate indoor map buildingId ${rawMap.buildingId}`)
    buildingIds.add(rawMap.buildingId)
    assert(isNonEmptyString(rawMap.buildingName), `${context} buildingName missing`)
    assert(rawMap.status === 'available', `${context} status must be available`)
    assert(rawMap.verificationStatus === 'candidate', `${context} verificationStatus must stay candidate`)
    assert(isNonEmptyString(rawMap.confidence), `${context} confidence missing`)
    assert(rawMap.fieldVerified === false, `${context} fieldVerified must remain false`)
    assert(isNonEmptyString(rawMap.entranceMapMode), `${context} entranceMapMode missing`)
    assert(Array.isArray(rawMap.sourceIds) && rawMap.sourceIds.length > 0, `${context} sourceIds missing`)
    for (const sid of rawMap.sourceIds) {
      assert(typeof sid === 'string' && sourceIds.has(sid), `${context} unknown sourceId ${String(sid)}`)
    }
    assert(isNonEmptyString(rawMap.note), `${context} note missing`)
    assert(Array.isArray(rawMap.floors) && rawMap.floors.length > 0, `${context} floors missing`)
    const floorIds = new Set<string>()
    const floors = rawMap.floors.map((floor: unknown) => validateFloor(floor, context, floorIds))
    for (const floor of floors) {
      for (const transition of floor.transitions) {
        assert(floorIds.has(transition.toFloor), `${context} floor ${floor.id} transition to unknown floor ${transition.toFloor}`)
        const targetFloor = floors.find((f) => f.id === transition.toFloor)!
        const ch = targetFloor.grid[Math.floor(transition.toY)]?.[Math.floor(transition.toX)]
        assert(ch === '.' || ch === 'S' || ch === 'E', `${context} floor ${floor.id} transition target not walkable`)
      }
    }
    return {
      buildingId: rawMap.buildingId,
      buildingName: rawMap.buildingName,
      status: 'available',
      verificationStatus: 'candidate',
      confidence: rawMap.confidence,
      fieldVerified: false,
      entranceMapMode: rawMap.entranceMapMode,
      sourceIds: [...(rawMap.sourceIds as string[])],
      note: rawMap.note,
      floors,
    }
  })
  const floorCount = maps.reduce((sum, map) => sum + map.floors.length, 0)
  assert(isRecord(raw.meta.counts), 'indoor map meta.counts missing')
  const metaCounts = raw.meta.counts
  assert(metaCounts.indoorMapBuildingCount === maps.length, 'indoor map count mismatch')
  assert(metaCounts.floorCount === floorCount, 'indoor floor count mismatch')
  assert(metaCounts.fieldVerifiedIndoorMaps === 0, 'field verified indoor maps must remain 0')
  return raw as unknown as Final25DIndoorMapData
}

export const FINAL25D_INDOOR_MAPS: Final25DIndoorMapData = validateFinal25DIndoorMaps(rawJson)

export function getFinal25DIndoorMap(
  buildingId: string | null | undefined,
  data: Final25DIndoorMapData = FINAL25D_INDOOR_MAPS,
): Final25DIndoorMap | null {
  if (typeof buildingId !== 'string' || buildingId.length === 0) return null
  return data.maps.find((map) => map.buildingId === buildingId) ?? null
}

export function getFinal25DIndoorFloor(
  map: Final25DIndoorMap | null | undefined,
  floorId: string | null | undefined,
): Final25DIndoorFloor | null {
  if (!map || typeof floorId !== 'string') return null
  return map.floors.find((floor) => floor.id === floorId) ?? null
}

export function isIndoorCellWalkable(floor: Final25DIndoorFloor, cellX: number, cellY: number): boolean {
  if (!Number.isInteger(cellX) || !Number.isInteger(cellY)) return false
  if (cellX < 0 || cellY < 0 || cellX >= floor.cols || cellY >= floor.rows) return false
  const ch = floor.grid[cellY]?.[cellX]
  return ch === '.' || ch === 'S' || ch === 'E'
}

export function isIndoorPositionWalkable(floor: Final25DIndoorFloor, x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false
  return isIndoorCellWalkable(floor, Math.floor(x), Math.floor(y))
}

export function createFinal25DIndoorState(
  buildingId: string,
  data: Final25DIndoorMapData = FINAL25D_INDOOR_MAPS,
): Final25DIndoorState | null {
  const map = getFinal25DIndoorMap(buildingId, data)
  if (!map) return null
  const floor = map.floors[0]!
  return {
    buildingId,
    floorId: floor.id,
    x: floor.spawn.x,
    y: floor.spawn.y,
    facing: 'up',
    moving: false,
    transitionCount: 0,
  }
}

function facingFor(dx: number, dy: number, fallback: Final25DIndoorFacing): Final25DIndoorFacing {
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx > 0) return 'right'
    if (dx < 0) return 'left'
  } else {
    if (dy > 0) return 'down'
    if (dy < 0) return 'up'
  }
  return fallback
}

export function stepFinal25DIndoorState(
  state: Final25DIndoorState,
  input: { dx: number; dy: number },
  dtSeconds: number,
  data: Final25DIndoorMapData = FINAL25D_INDOOR_MAPS,
): Final25DIndoorStepResult {
  const map = getFinal25DIndoorMap(state.buildingId, data)
  if (!map) {
    return { state: { ...state, moving: false }, moved: false, blocked: true, transitioned: false, transitionLabel: null }
  }
  let floor = getFinal25DIndoorFloor(map, state.floorId)
  if (!floor) {
    const first = map.floors[0]!
    return {
      state: { ...state, floorId: first.id, x: first.spawn.x, y: first.spawn.y, moving: false },
      moved: false,
      blocked: true,
      transitioned: false,
      transitionLabel: null,
    }
  }
  const rawDx = Number.isFinite(input?.dx) ? input.dx : 0
  const rawDy = Number.isFinite(input?.dy) ? input.dy : 0
  const mag = Math.hypot(rawDx, rawDy)
  if (mag === 0) {
    return {
      state: state.moving ? { ...state, moving: false } : { ...state },
      moved: false,
      blocked: false,
      transitioned: false,
      transitionLabel: null,
    }
  }
  let nx = rawDx / mag
  let ny = rawDy / mag
  const dt = Number.isFinite(dtSeconds) && dtSeconds > 0 ? Math.min(MAX_DT_S, dtSeconds) : 0
  const distance = Math.min(MAX_STEP_CELLS, FINAL25D_INDOOR_SPEED * dt)
  if (distance <= 0) {
    return { state: { ...state }, moved: false, blocked: false, transitioned: false, transitionLabel: null }
  }
  const stepX = nx * distance
  const stepY = ny * distance
  let x = state.x
  let y = state.y
  let moved = false
  let blocked = false
  // Axis-separated collision lets the player slide along corridor walls.
  const tryX = x + stepX
  if (isIndoorPositionWalkable(floor, tryX, y)) {
    if (tryX !== x) moved = true
    x = tryX
  } else if (stepX !== 0) {
    blocked = true
  }
  const tryY = y + stepY
  if (isIndoorPositionWalkable(floor, x, tryY)) {
    if (tryY !== y) moved = true
    y = tryY
  } else if (stepY !== 0) {
    blocked = true
  }
  const facing = facingFor(rawDx, rawDy, state.facing)
  // Clamp safely inside the grid.
  x = Math.max(0.0001, Math.min(floor.cols - 0.0001, x))
  y = Math.max(0.0001, Math.min(floor.rows - 0.0001, y))
  const cellX = Math.floor(x)
  const cellY = Math.floor(y)
  const transition = floor.transitions.find((t) => t.x === cellX && t.y === cellY)
  if (transition) {
    const targetFloor = getFinal25DIndoorFloor(map, transition.toFloor)
    if (targetFloor && isIndoorPositionWalkable(targetFloor, transition.toX, transition.toY)) {
      return {
        state: {
          buildingId: state.buildingId,
          floorId: targetFloor.id,
          x: transition.toX,
          y: transition.toY,
          facing,
          moving: false,
          transitionCount: state.transitionCount + 1,
        },
        moved: true,
        blocked,
        transitioned: true,
        transitionLabel: transition.label,
      }
    }
  }
  return {
    state: {
      ...state,
      x,
      y,
      facing,
      moving: moved,
    },
    moved,
    blocked,
    transitioned: false,
    transitionLabel: null,
  }
}

export function getIndoorMapAudit(data: Final25DIndoorMapData = FINAL25D_INDOOR_MAPS): {
  buildingIds: string[]
  buildingCount: number
  floorCount: number
  transitionCount: number
  roomLabelCount: number
  fieldVerified: number
} {
  return {
    buildingIds: data.maps.map((map) => map.buildingId),
    buildingCount: data.maps.length,
    floorCount: data.maps.reduce((sum, map) => sum + map.floors.length, 0),
    transitionCount: data.maps.reduce(
      (sum, map) => sum + map.floors.reduce((floorSum, floor) => floorSum + floor.transitions.length, 0),
      0,
    ),
    roomLabelCount: data.maps.reduce(
      (sum, map) => sum + map.floors.reduce((floorSum, floor) => floorSum + floor.rooms.length, 0),
      0,
    ),
    fieldVerified: data.maps.filter((map) => map.fieldVerified).length,
  }
}
