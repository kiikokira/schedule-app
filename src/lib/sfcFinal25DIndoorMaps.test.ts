import { describe, expect, it } from 'vitest'
import { SFC_BUILDING_MASTER } from './sfcBuildingMaster'
import {
  FINAL25D_INDOOR_MAPS,
  FINAL25D_INDOOR_SPEED,
  createFinal25DIndoorState,
  getFinal25DIndoorFloor,
  getFinal25DIndoorMap,
  getIndoorMapAudit,
  isIndoorCellWalkable,
  isIndoorPositionWalkable,
  stepFinal25DIndoorState,
  validateFinal25DIndoorMaps,
  type Final25DIndoorState,
} from './sfcFinal25DIndoorMaps'

const cloneRaw = (): Record<string, any> =>
  JSON.parse(JSON.stringify(FINAL25D_INDOOR_MAPS)) as Record<string, any>

describe('Phase 20 schematic indoor maps data', () => {
  it('covers 21 building records with official guide/facility-plan source metadata', () => {
    const audit = getIndoorMapAudit()
    expect(audit.buildingCount).toBe(21)
    expect([...audit.buildingIds].sort()).toEqual([
      'B013',
      'B016',
      'B030',
      'B033',
      'B036',
      'B039',
      'B040',
      'B041',
      'B042',
      'B044',
      'B045',
      'B048',
      'B057',
      'B067',
      'B070',
      'B071',
      'B072',
      'B074',
      'B075',
      'B077',
      'B080',
    ])
    expect(audit.floorCount).toBe(45)
    expect(audit.transitionCount).toBe(94)
    expect(audit.roomLabelCount).toBe(183)
    expect(audit.fieldVerified).toBe(0)
    expect(FINAL25D_INDOOR_MAPS.meta.phase).toBe('Phase 20')
    expect(FINAL25D_INDOOR_MAPS.meta.counts).toEqual({
      indoorMapBuildingCount: 21,
      floorCount: 45,
      fieldVerifiedIndoorMaps: 0,
      sourcePlanCount: 8,
      transitionCount: 94,
      roomLabelCount: 183,
      enterableIndoorMapBuildingCount: 20,
      mapDataOnlyEntranceUnavailableCount: 1,
    })
    const sourceIds = FINAL25D_INDOOR_MAPS.meta.sources.map((s) => s.sourceId)
    expect(sourceIds).toEqual([
      'SRC-GUIDE-2026-P38',
      'SRC-GUIDE-2026-P39',
      'SRC-GUIDE-2026-P40',
      'SRC-GUIDE-2026-P41',
      'SRC-GUIDE-2009-NMC-P67',
      'SRC-BVILLAGE-B4',
      'SRC-BVILLAGE-STUDIO',
      'SRC-BVILLAGE-PAVILION',
    ])
    for (const source of FINAL25D_INDOOR_MAPS.meta.sources) {
      expect(source.sourceTitle.length).toBeGreaterThan(0)
      expect(source.sourceUrl).toMatch(/^https?:\/\//)
    }
    const masterIds = new Set(SFC_BUILDING_MASTER.buildings.map((b) => b.buildingId))
    for (const map of FINAL25D_INDOOR_MAPS.maps) {
      expect(masterIds.has(map.buildingId)).toBe(true)
      expect(map.status).toBe('available')
      expect(map.verificationStatus).toBe('candidate')
      expect(map.fieldVerified).toBe(false)
      expect(map.sourceIds.length).toBeGreaterThan(0)
      expect(map.floors.length).toBeGreaterThanOrEqual(1)
    }
    const byId = new Map(FINAL25D_INDOOR_MAPS.maps.map((m) => [m.buildingId, m]))
    expect(byId.get('B080')?.floors.map((f) => f.id)).toEqual(['1F', '2F', '3F'])
    expect(byId.get('B080')?.sourceIds).toEqual(['SRC-GUIDE-2009-NMC-P67'])
    expect(byId.get('B077')?.floors.map((f) => f.id)).toEqual(['1F', '2F'])
    expect(byId.get('B077')?.floors.flatMap((f) => f.transitions).every((t) => t.kind === 'stairs')).toBe(true)
    expect(byId.get('B075')?.floors).toHaveLength(1)
    expect(byId.get('B071')?.floors[0]?.rooms.map((r) => r.label)).toContain('多目的スペース')
    expect(byId.get('B072')?.floors[0]?.rooms.map((r) => r.label)).toContain('ダイニングキッチン')
    expect(byId.get('B067')?.sourceIds).toEqual(['SRC-BVILLAGE-STUDIO'])
    expect(byId.get('B070')?.sourceIds).toEqual(['SRC-GUIDE-2026-P41'])
    expect(byId.get('B074')?.sourceIds).toEqual(['SRC-BVILLAGE-PAVILION'])
    expect(byId.get('B075')?.sourceIds).toEqual(['SRC-BVILLAGE-B4'])
  })

  it('validates grid dimensions, spawn, transition targets, source references, and shape', () => {
    const data = FINAL25D_INDOOR_MAPS
    for (const map of data.maps) {
      for (const floor of map.floors) {
        expect(floor.grid).toHaveLength(floor.rows)
        for (const row of floor.grid) expect(row).toHaveLength(floor.cols)
        expect(floor.spawn.x).toBeGreaterThanOrEqual(0)
        expect(floor.spawn.y).toBeGreaterThanOrEqual(0)
        expect(isIndoorCellWalkable(floor, Math.floor(floor.spawn.x), Math.floor(floor.spawn.y))).toBe(true)
        for (const room of floor.rooms) {
          expect(room.label.length).toBeGreaterThan(0)
          expect(room.x + room.w).toBeLessThanOrEqual(floor.cols)
          expect(room.y + room.h).toBeLessThanOrEqual(floor.rows)
        }
        for (const tr of floor.transitions) {
          expect(tr.kind === 'stairs' || tr.kind === 'elevator').toBe(true)
          expect(isIndoorCellWalkable(floor, tr.x, tr.y)).toBe(true)
          const targetFloor = getFinal25DIndoorFloor(map, tr.toFloor)
          expect(targetFloor).not.toBeNull()
          expect(isIndoorCellWalkable(targetFloor!, Math.floor(tr.toX), Math.floor(tr.toY))).toBe(true)
        }
      }
    }
    expect(() => validateFinal25DIndoorMaps(cloneRaw())).not.toThrow()
    expect(() => validateFinal25DIndoorMaps(cloneRaw().maps[0].floors[0].grid[0].slice(1))).toThrow()
    expect(() => validateFinal25DIndoorMaps(cloneRaw().meta.sources)).toThrow()

    const badWidth = cloneRaw()
    badWidth.maps[0].floors[0].grid[0] = '#'
    expect(() => validateFinal25DIndoorMaps(badWidth)).toThrow(/width/i)

    const badChar = cloneRaw()
    badChar.maps[0].floors[0].grid[0] = 'X' + badChar.maps[0].floors[0].grid[0].slice(1)
    expect(() => validateFinal25DIndoorMaps(badChar)).toThrow(/cell/i)

    const badRoom = cloneRaw()
    badRoom.maps[0].floors[0].rooms[0].w = 999
    expect(() => validateFinal25DIndoorMaps(badRoom)).toThrow(/bounds/i)

    const badSpawn = cloneRaw()
    badSpawn.maps[0].floors[0].spawn = { x: 0.5, y: 0.5 }
    expect(() => validateFinal25DIndoorMaps(badSpawn)).toThrow(/spawn/i)

    const badTransition = cloneRaw()
    badTransition.maps[0].floors[0].transitions[0].x = 0
    badTransition.maps[0].floors[0].transitions[0].y = 0
    expect(() => validateFinal25DIndoorMaps(badTransition)).toThrow(/transition/i)

    const badTarget = cloneRaw()
    badTarget.maps[0].floors[0].transitions[0].toFloor = 'NOPE'
    expect(() => validateFinal25DIndoorMaps(badTarget)).toThrow(/unknown floor|target/i)

    const badSource = cloneRaw()
    badSource.maps[0].sourceIds = ['SRC-NOPE']
    expect(() => validateFinal25DIndoorMaps(badSource)).toThrow(/sourceId/i)

    const badField = cloneRaw()
    badField.maps[0].fieldVerified = true
    expect(() => validateFinal25DIndoorMaps(badField)).toThrow(/fieldVerified/i)
  })

  it('looks up maps only for implemented building IDs', () => {
    expect(getFinal25DIndoorMap('B016')?.buildingName).toContain('Σ館')
    expect(getFinal25DIndoorMap('B041')?.floors.map((f) => f.id)).toEqual(['B1F', '1F', '2F', '3F', '4F'])
    expect(getFinal25DIndoorMap('B042')?.floors).toHaveLength(5)
    expect(getFinal25DIndoorMap('B080')?.floors.map((f) => f.id)).toEqual(['1F', '2F', '3F'])
    expect(getFinal25DIndoorMap('B075')?.buildingName).toContain('β4')
    expect(getFinal25DIndoorMap('B001')).toBeNull()
    expect(getFinal25DIndoorMap('')).toBeNull()
    expect(getFinal25DIndoorMap(null)).toBeNull()
    expect(createFinal25DIndoorState('B001')).toBeNull()
    expect(createFinal25DIndoorState('B080')?.floorId).toBe('1F')
  })
})

describe('Phase 19 indoor movement and floor transitions', () => {
  it('moves inside corridor cells and blocks movement into walls or display-only rooms', () => {
    const start = createFinal25DIndoorState('B016')!
    expect(start.floorId).toBe('1F')
    expect(start.x).toBe(12.5)
    expect(start.y).toBe(11.5)
    expect(start.facing).toBe('up')

    // Move up along the central ring corridor (x=12, y=11 -> y=10).
    let state = start
    for (let i = 0; i < 20; i += 1) {
      const res = stepFinal25DIndoorState(state, { dx: 0, dy: -1 }, 1 / 60)
      expect(isIndoorCellWalkable(getFinal25DIndoorFloor(getFinal25DIndoorMap('B016'), res.state.floorId)!, Math.floor(res.state.x), Math.floor(res.state.y))).toBe(true)
      state = res.state
    }
    expect(state.y).toBeLessThan(start.y)
    // At y ~11.9 the torch? Actually x=12.5, moving up should stay on x=12 and reach row 10.
    expect(state.x).toBeCloseTo(12.5, 3)

    // Wall above the top cross corridor (row 1, col 8 is wall) blocks upward movement.
    const floor1F = getFinal25DIndoorFloor(getFinal25DIndoorMap('B016'), '1F')!
    const atTopCorridor: Final25DIndoorState = { ...start, x: 8.5, y: 2.02 }
    const blocked = stepFinal25DIndoorState(atTopCorridor, { dx: 0, dy: -1 }, 0.05)
    expect(blocked.blocked).toBe(true)
    expect(blocked.moved).toBe(false)
    expect(blocked.state.y).toBe(2.02)
    expect(blocked.state.x).toBe(8.5)
    expect(isIndoorCellWalkable(floor1F, 8, 1)).toBe(false)

    // Room area (row 5, col 6) is display-only and blocks entry from the corridor.
    const belowRoom: Final25DIndoorState = { ...start, x: 6.5, y: 6.02 }
    const intoRoom = stepFinal25DIndoorState(belowRoom, { dx: 0, dy: -1 }, 0.05)
    expect(intoRoom.blocked).toBe(true)
    expect(intoRoom.moved).toBe(false)
    expect(intoRoom.state.y).toBe(6.02)
    expect(isIndoorCellWalkable(floor1F, 6, 5)).toBe(false)
  })

  it('normalizes diagonal input and produces frame-rate independent displacement', () => {
    const start = createFinal25DIndoorState('B016')!
    // Start in the wide bottom cross corridor (y=10-12, x=4-20).
    const open: Final25DIndoorState = { ...start, x: 8.5, y: 11.5 }
    let a = open
    for (let i = 0; i < 10; i += 1) a = stepFinal25DIndoorState(a, { dx: 1, dy: 0 }, 0.05).state
    let b = open
    for (let i = 0; i < 20; i += 1) b = stepFinal25DIndoorState(b, { dx: 1, dy: 0 }, 0.025).state
    expect(a.x - open.x).toBeCloseTo(FINAL25D_INDOOR_SPEED * 0.5, 3)
    expect(a.x).toBeCloseTo(b.x, 4)
    expect(a.y).toBeCloseTo(open.y, 4)

    const diagonal = stepFinal25DIndoorState(open, { dx: 1, dy: 1 }, 0.05)
    expect(diagonal.state.x).toBeGreaterThan(open.x)
    expect(diagonal.state.y).toBeGreaterThan(open.y)
    expect(diagonal.state.facing).toBe('right')
    const magnitude = Math.hypot(diagonal.state.x - open.x, diagonal.state.y - open.y)
    expect(magnitude).toBeCloseTo(FINAL25D_INDOOR_SPEED * 0.05, 3)
  })

  it('switches floors via stairs/elevator cells and returns to a walkable cell', () => {
    const map = getFinal25DIndoorMap('B016')!
    const start: Final25DIndoorState = {
      buildingId: 'B016',
      floorId: '1F',
      x: 11.5,
      y: 2.5,
      facing: 'up',
      moving: false,
      transitionCount: 0,
    }
    let res = stepFinal25DIndoorState(start, { dx: 0, dy: -1 }, 0.1)
    let state = res.state
    for (let i = 0; i < 10 && !res.transitioned; i += 1) {
      res = stepFinal25DIndoorState(state, { dx: 0, dy: -1 }, 0.1)
      state = res.state
    }
    expect(res.transitioned).toBe(true)
    expect(res.transitionLabel).toContain('階段')
    expect(state.floorId).toBe('B1F')
    expect(state.transitionCount).toBe(1)
    const b1 = getFinal25DIndoorFloor(map, 'B1F')!
    expect(isIndoorCellWalkable(b1, Math.floor(state.x), Math.floor(state.y))).toBe(true)

    // On B1F, moving down onto cell (11,3) returns to 1F.
    let backRes = stepFinal25DIndoorState(
      { ...state, x: 11.5, y: 2.5 },
      { dx: 0, dy: 1 },
      0.1,
    )
    let backState = backRes.state
    for (let i = 0; i < 10 && !backRes.transitioned; i += 1) {
      backRes = stepFinal25DIndoorState(backState, { dx: 0, dy: 1 }, 0.1)
      backState = backRes.state
    }
    expect(backRes.transitioned).toBe(true)
    expect(backState.floorId).toBe('1F')
    expect(backState.transitionCount).toBe(2)
    expect(isIndoorCellWalkable(getFinal25DIndoorFloor(map, '1F')!, Math.floor(backState.x), Math.floor(backState.y))).toBe(true)
  })

  it('keeps zero/invalid input and dt safe', () => {
    const start = createFinal25DIndoorState('B030')!
    const zero = stepFinal25DIndoorState(start, { dx: 0, dy: 0 }, 0.1)
    expect(zero.moved).toBe(false)
    expect(zero.state.x).toBe(start.x)
    expect(zero.state.y).toBe(start.y)
    const invalidDt = stepFinal25DIndoorState(start, { dx: 1, dy: 0 }, Number.NaN)
    expect(invalidDt.moved).toBe(false)
    const negativeDt = stepFinal25DIndoorState(start, { dx: 1, dy: 0 }, -1)
    expect(negativeDt.moved).toBe(false)
    const badState: Final25DIndoorState = { ...start, floorId: 'NOPE' }
    const recovered = stepFinal25DIndoorState(badState, { dx: 1, dy: 0 }, 0.1)
    expect(recovered.blocked).toBe(true)
    expect(recovered.state.floorId).toBe('1F')
  })

  it('adds Phase 20 beta-village and nursing indoor maps with valid movement and transitions', () => {
    for (const id of ['B067', 'B070', 'B071', 'B072', 'B074', 'B075', 'B077', 'B080']) {
      expect(getFinal25DIndoorMap(id), id).not.toBeNull()
      const start = createFinal25DIndoorState(id)!
      expect(start.floorId, id).toBe('1F')
      const floor = getFinal25DIndoorFloor(getFinal25DIndoorMap(id), start.floorId)!
      expect(isIndoorPositionWalkable(floor, start.x, start.y), id).toBe(true)
      const moved = stepFinal25DIndoorState(start, { dx: 0, dy: -1 }, 1 / 60)
      expect(moved.moved || moved.blocked, id).toBe(true)
    }

    // B077 (β3): official plan has stairs only; 1F -> 2F -> 1F via stairs.
    const b77 = getFinal25DIndoorMap('B077')!
    expect(b77.floors.flatMap((f) => f.transitions).every((t) => t.kind === 'stairs')).toBe(true)
    expect(b77.floors.flatMap((f) => f.transitions).some((t) => t.kind === 'elevator')).toBe(false)
    let s77: Final25DIndoorState = { buildingId: 'B077', floorId: '1F', x: 11.5, y: 2.5, facing: 'up', moving: false, transitionCount: 0 }
    let r77 = stepFinal25DIndoorState(s77, { dx: 0, dy: -1 }, 0.1)
    for (let i = 0; i < 10 && !r77.transitioned; i += 1) r77 = stepFinal25DIndoorState(r77.state, { dx: 0, dy: -1 }, 0.1)
    expect(r77.transitioned).toBe(true)
    expect(r77.state.floorId).toBe('2F')
    s77 = { ...r77.state, x: 11.5, y: 2.5 }
    let back77 = stepFinal25DIndoorState(s77, { dx: 0, dy: 1 }, 0.1)
    for (let i = 0; i < 10 && !back77.transitioned; i += 1) back77 = stepFinal25DIndoorState(back77.state, { dx: 0, dy: 1 }, 0.1)
    expect(back77.transitioned).toBe(true)
    expect(back77.state.floorId).toBe('1F')

    // B080 (nursing): 1F -> 2F -> 3F and back via stairs cells.
    const b80 = getFinal25DIndoorMap('B080')!
    expect(b80.floors.map((f) => f.id)).toEqual(['1F', '2F', '3F'])
    let s80: Final25DIndoorState = { buildingId: 'B080', floorId: '1F', x: 11.5, y: 2.5, facing: 'up', moving: false, transitionCount: 0 }
    let up = stepFinal25DIndoorState(s80, { dx: 0, dy: -1 }, 0.1)
    for (let i = 0; i < 10 && !up.transitioned; i += 1) up = stepFinal25DIndoorState(up.state, { dx: 0, dy: -1 }, 0.1)
    expect(up.state.floorId).toBe('2F')
    s80 = { ...up.state, x: 11.5, y: 2.5 }
    let up2 = stepFinal25DIndoorState(s80, { dx: 0, dy: -1 }, 0.1)
    for (let i = 0; i < 10 && !up2.transitioned; i += 1) up2 = stepFinal25DIndoorState(up2.state, { dx: 0, dy: -1 }, 0.1)
    expect(up2.state.floorId).toBe('3F')
    let down = stepFinal25DIndoorState({ ...up2.state, x: 11.5, y: 2.5 }, { dx: 0, dy: 1 }, 0.1)
    for (let i = 0; i < 10 && !down.transitioned; i += 1) down = stepFinal25DIndoorState(down.state, { dx: 0, dy: 1 }, 0.1)
    expect(down.state.floorId).toBe('2F')
  })
})
