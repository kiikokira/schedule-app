import { describe, it, expect } from 'vitest'
import {
  buildInteriorFloor,
  interiorWalkOptions,
  roomAt,
  INTERIOR_CELL,
  type FloorDef,
} from './sfcInterior'
import { isWalkable } from './sfcCampusMovement'

const def: FloorDef = {
  id: 'test',
  title: 'テスト 1F',
  cols: 20,
  rows: 10,
  spawn: { x: 4 * 8 + 4, y: 5 * 8 + 4 },
  rooms: [
    { id: 'a', name: '部屋A', material: 'wood', x: 2, y: 2, w: 6, h: 6 },
    { id: 'b', name: '部屋B', material: 'carpet', x: 10, y: 2, w: 6, h: 6 },
  ],
  corridors: [{ x: 8, y: 4, w: 2, h: 2 }],
  furniture: [{ kind: 'shelf', x: 3, y: 3, w: 2, h: 1 }],
  portals: [
    { kind: 'exit', title: '出口', x: 12, y: 7, w: 1, h: 1, to: { scene: 'test', x: 96, y: 60 } },
  ],
}

describe('buildInteriorFloor', () => {
  it('rasterizes rooms and corridors into walkable tiles', () => {
    const f = buildInteriorFloor(def)
    expect(f.cell).toBe(INTERIOR_CELL)
    expect(f.mapW).toBe(20 * 8)
    expect(f.mapH).toBe(10 * 8)
    expect(f.walkable[5 * 20 + 4]).toBe(1)
    expect(f.walkable[5 * 20 + 12]).toBe(1)
    expect(f.walkable[5 * 20 + 8]).toBe(1)
    expect(f.walkable[0]).toBe(0)
  })

  it('removes solid furniture and records room materials', () => {
    const f = buildInteriorFloor(def)
    expect(f.walkable[3 * 20 + 3]).toBe(0)
    expect(f.walkable[3 * 20 + 4]).toBe(0)
    expect(f.walkable[5 * 20 + 4]).toBe(1)
    expect(f.material[5 * 20 + 4]).toBe(1)
    expect(f.material[5 * 20 + 12]).toBe(2)
    expect(f.material[5 * 20 + 8]).toBe(3)
  })

  it('keeps decorative furniture walkable', () => {
    const f = buildInteriorFloor({
      ...def,
      furniture: [{ kind: 'plant', x: 3, y: 3, w: 1, h: 1, solid: false }],
    })
    expect(f.walkable[3 * 20 + 3]).toBe(1)
  })

  it('marks walls next to walkable tiles', () => {
    const f = buildInteriorFloor(def)
    expect(f.walls[1 * 20 + 4]).toBe(1)
    expect(f.walls[5 * 20 + 4]).toBe(0)
  })

  it('reports the room at a point and null outside rooms', () => {
    const f = buildInteriorFloor(def)
    expect(roomAt(f, 4 * 8 + 4, 5 * 8 + 4)?.id).toBe('a')
    expect(roomAt(f, 9 * 8 + 4, 5 * 8 + 4)).toBeNull()
    expect(roomAt(f, -10, -10)).toBeNull()
  })

  it('builds walk options that respect walls and furniture', () => {
    const f = buildInteriorFloor(def)
    const o = interiorWalkOptions(f, 5)
    expect(isWalkable({ x: 4 * 8 + 4, y: 5 * 8 + 4 }, o)).toBe(true)
    expect(isWalkable({ x: 3 * 8 + 4, y: 3 * 8 + 4 }, o)).toBe(false)
    expect(isWalkable({ x: 4, y: 4 }, o)).toBe(false)
  })

  it('keeps the given spawn in map units', () => {
    const f = buildInteriorFloor(def)
    expect(f.spawn).toEqual({ x: 36, y: 44 })
  })
})
