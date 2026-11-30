import { describe, it, expect } from 'vitest'
import { LIBRARY_FLOORS, LIBRARY_SCENE_IDS, floorPoint, type LibrarySceneId } from './sfcLibraryFloors'
import { INTERIOR_PLAYER_RADIUS, interiorWalkOptions, type InteriorFloor } from './sfcInterior'
import { isWalkable } from './sfcCampusMovement'

function reachableTiles(floor: InteriorFloor): Uint8Array {
  const total = floor.cols * floor.rows
  const seen = new Uint8Array(total)
  const options = interiorWalkOptions(floor, INTERIOR_PLAYER_RADIUS)
  const startCol = Math.floor(floor.spawn.x / floor.cell)
  const startRow = Math.floor(floor.spawn.y / floor.cell)
  const stack: number[] = [startRow * floor.cols + startCol]
  while (stack.length > 0) {
    const i = stack.pop()!
    if (seen[i]) continue
    const c = i % floor.cols
    const r = (i - c) / floor.cols
    if (!isWalkable({ x: (c + 0.5) * floor.cell, y: (r + 0.5) * floor.cell }, options)) continue
    seen[i] = 1
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nc = c + dc
      const nr = r + dr
      if (nc < 0 || nr < 0 || nc >= floor.cols || nr >= floor.rows) continue
      stack.push(nr * floor.cols + nc)
    }
  }
  return seen
}

function anyReached(
  floor: InteriorFloor,
  seen: Uint8Array,
  rect: { x: number; y: number; w: number; h: number },
): boolean {
  for (let r = rect.y; r < rect.y + rect.h; r += 1) {
    for (let c = rect.x; c < rect.x + rect.w; c += 1) {
      if (c < 0 || r < 0 || c >= floor.cols || r >= floor.rows) continue
      if (seen[r * floor.cols + c]) return true
    }
  }
  return false
}

describe('library floors', () => {
  it('defines all four floors with a walkable spawn', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      const floor = LIBRARY_FLOORS[id]
      expect(floor.cols).toBe(64)
      expect(floor.rows).toBe(26)
      expect(isWalkable(floor.spawn, interiorWalkOptions(floor, INTERIOR_PLAYER_RADIUS))).toBe(true)
    }
  })

  it('reaches every room and portal from the spawn', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      const floor = LIBRARY_FLOORS[id]
      const seen = reachableTiles(floor)
      for (const room of floor.rooms) {
        expect(anyReached(floor, seen, room), `${id}: ${room.name}`).toBe(true)
      }
      for (const portal of floor.portals) {
        expect(anyReached(floor, seen, portal), `${id}: ${portal.title}`).toBe(true)
      }
    }
  })

  it('connects every portal to a walkable point on the target floor', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      for (const portal of LIBRARY_FLOORS[id].portals) {
        const target = LIBRARY_FLOORS[portal.to.scene as LibrarySceneId]
        if (!target) continue
        expect(
          isWalkable({ x: portal.to.x, y: portal.to.y }, interiorWalkOptions(target, INTERIOR_PLAYER_RADIUS)),
          `${id}: ${portal.title}`,
        ).toBe(true)
      }
    }
  })

  it('lets stairs lead back to the floor they came from', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      for (const portal of LIBRARY_FLOORS[id].portals) {
        if (!portal.kind.startsWith('stairs')) continue
        const target = LIBRARY_FLOORS[portal.to.scene as LibrarySceneId]
        expect(target, `${id}: ${portal.title}`).toBeDefined()
        const back = target.portals.filter((p) => p.kind.startsWith('stairs'))
        expect(back.some((p) => p.to.scene === id), `${id}: ${portal.title}`).toBe(true)
      }
    }
  })

  it('gives each floor the shared stairs and elevator core', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      const floor = LIBRARY_FLOORS[id]
      const hasElevator = floor.portals.some((p) => p.kind === 'elevator')
      const hasStairs = floor.portals.some((p) => p.kind.startsWith('stairs'))
      expect(hasElevator, id).toBe(true)
      expect(hasStairs, id).toBe(true)
      const core = floor.rooms.find((room) => room.id === 'core')
      expect(core?.name).toBe('階段・エレベーター')
    }
  })

  it('has exactly one entrance on the first floor', () => {
    const exits = LIBRARY_FLOORS['mu-1f'].portals.filter((p) => p.kind === 'exit')
    expect(exits.length).toBe(1)
    expect(exits[0].to.scene).toBe('campus')
  })

  it('keeps room names unique within a floor', () => {
    for (const id of LIBRARY_SCENE_IDS) {
      const names = LIBRARY_FLOORS[id].rooms.map((room) => room.name)
      expect(new Set(names).size).toBe(names.length)
    }
  })

  it('returns scene points with the scene id', () => {
    expect(floorPoint('mu-2f', 10, 20)).toEqual({ scene: 'mu-2f', x: 10, y: 20 })
  })
})

describe('indoor passages', () => {
  it('uses a radius small enough for two-tile corridors', () => {
    expect(INTERIOR_PLAYER_RADIUS).toBe(3)
  })
  it('leaves at least two free tiles between the KIC desks', () => {
    const floor = LIBRARY_FLOORS['mu-1f']
    const free = (c: number, r: number): boolean => floor.walkable[r * floor.cols + c] === 1
    expect(free(45, 22)).toBe(true)
    expect(free(46, 22)).toBe(true)
  })
})
