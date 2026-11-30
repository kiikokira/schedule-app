// 屋内フロアのデータモデル。部屋・廊下・家具・ポータルを矩形（タイル単位）で定義し、
// 8単位の歩行グリッドへ焼き込む。壁は歩行グリッドから自動生成する。

import type { Point, WalkOptions } from './sfcCampusMovement'

export const INTERIOR_CELL = 8

// 屋内のプレイヤー半径。廊下2タイル(16単位)の中央を通れる大きさにする。
export const INTERIOR_PLAYER_RADIUS = 3

export type FloorMaterial = 'wood' | 'carpet' | 'tile' | 'concrete'

export type RectDef = { x: number; y: number; w: number; h: number }

export type RoomDef = RectDef & { id: string; name: string; material: FloorMaterial }

export type FurnitureKind =
  | 'shelf'
  | 'table'
  | 'chair'
  | 'desk'
  | 'counter'
  | 'sofa'
  | 'pc'
  | 'av-seat'
  | 'stage'
  | 'plant'
  | 'toilet'
  | 'printer'
  | 'console'
  | 'booth'
  | 'screen'
  | 'rack'

export type FurnitureDef = RectDef & { kind: FurnitureKind; solid?: boolean }

export type PortalKind = 'stairs-up' | 'stairs-down' | 'elevator' | 'exit'

export type PortalDef = RectDef & {
  kind: PortalKind
  title: string
  /** 移動先シーンと、そのシーンでの着地点（単位座標）。 */
  to: { scene: string; x: number; y: number }
}

export type FloorDef = {
  id: string
  title: string
  cols: number
  rows: number
  /** 単位座標。 */
  spawn: { x: number; y: number }
  rooms: RoomDef[]
  corridors: RectDef[]
  furniture: FurnitureDef[]
  portals: PortalDef[]
}

export type InteriorFloor = {
  id: string
  title: string
  cell: number
  cols: number
  rows: number
  walkable: Uint8Array
  walls: Uint8Array
  /** 0=なし 1=wood 2=carpet 3=tile 4=concrete */
  material: Uint8Array
  rooms: RoomDef[]
  furniture: FurnitureDef[]
  portals: PortalDef[]
  mapW: number
  mapH: number
  spawn: Point
}

const MATERIAL_CODE: Readonly<Record<FloorMaterial, number>> = {
  wood: 1,
  carpet: 2,
  tile: 3,
  concrete: 4,
}

const TILE_MATERIAL = MATERIAL_CODE.tile

export function buildInteriorFloor(def: FloorDef): InteriorFloor {
  const { cols, rows } = def
  const total = cols * rows
  const walkable = new Uint8Array(total)
  const material = new Uint8Array(total)

  const paint = (rect: RectDef, code: number): void => {
    const x1 = Math.max(0, rect.x)
    const y1 = Math.max(0, rect.y)
    const x2 = Math.min(cols, rect.x + rect.w)
    const y2 = Math.min(rows, rect.y + rect.h)
    for (let y = y1; y < y2; y += 1) {
      for (let x = x1; x < x2; x += 1) {
        walkable[y * cols + x] = 1
        material[y * cols + x] = code
      }
    }
  }

  for (const room of def.rooms) paint(room, MATERIAL_CODE[room.material] ?? TILE_MATERIAL)
  for (const corridor of def.corridors) paint(corridor, TILE_MATERIAL)

  for (const item of def.furniture) {
    const solid = item.solid ?? (item.kind !== 'chair' && item.kind !== 'plant')
    if (!solid) continue
    const x1 = Math.max(0, item.x)
    const y1 = Math.max(0, item.y)
    const x2 = Math.min(cols, item.x + item.w)
    const y2 = Math.min(rows, item.y + item.h)
    for (let y = y1; y < y2; y += 1) {
      for (let x = x1; x < x2; x += 1) walkable[y * cols + x] = 0
    }
  }

  // 壁は「歩けず、4近傍に歩けるタイルがある」タイル。
  const walls = new Uint8Array(total)
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      const i = y * cols + x
      if (walkable[i]) continue
      const up = y > 0 && walkable[i - cols]
      const down = y < rows - 1 && walkable[i + cols]
      const left = x > 0 && walkable[i - 1]
      const right = x < cols - 1 && walkable[i + 1]
      if (up || down || left || right) walls[i] = 1
    }
  }

  return {
    id: def.id,
    title: def.title,
    cell: INTERIOR_CELL,
    cols,
    rows,
    walkable,
    walls,
    material,
    rooms: def.rooms,
    furniture: def.furniture,
    portals: def.portals,
    mapW: cols * INTERIOR_CELL,
    mapH: rows * INTERIOR_CELL,
    spawn: { x: def.spawn.x, y: def.spawn.y },
  }
}

export function interiorWalkOptions(floor: InteriorFloor, radius: number): WalkOptions {
  return {
    blockers: [],
    radius,
    mapW: floor.mapW,
    mapH: floor.mapH,
    grid: {
      cell: floor.cell,
      cols: floor.cols,
      rows: floor.rows,
      walkable: floor.walkable,
    },
  }
}

export function roomAt(floor: InteriorFloor, x: number, y: number): RoomDef | null {
  const col = Math.floor(x / floor.cell)
  const row = Math.floor(y / floor.cell)
  if (col < 0 || row < 0 || col >= floor.cols || row >= floor.rows) return null
  for (const room of floor.rooms) {
    if (col >= room.x && col < room.x + room.w && row >= room.y && row < room.y + room.h) {
      return room
    }
  }
  return null
}
