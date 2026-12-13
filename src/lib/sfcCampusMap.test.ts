import { describe, it, expect } from 'vitest'
import { MAP_W, MAP_H, SPAWN, BLOCKERS, HOTSPOTS, LABELS, AREA_LABELS, findNearbyHotspot, nearestArea } from './sfcCampusMap'
import { CAMPUS_LAYOUT } from './sfcCampusLayout'
import { CAMPUS_AREA_CELLS, CAMPUS_BUILDING_CHARS, CAMPUS_CELL, CAMPUS_COLS, CAMPUS_GRID, CAMPUS_NAMIKI_CELL, CAMPUS_ROWS } from './sfcCampusGrid'
import { cellAt, cellAtPoint, isBlockedCell, isRoadCell } from './sfcCampusGridQuery'
import { isWalkable, nearestWalkable, type WalkOptions } from './sfcCampusMovement'

const o: WalkOptions = { blockers: BLOCKERS, radius: 6, mapW: MAP_W, mapH: MAP_H }

function cellCenter(col: number, row: number): { x: number; y: number } {
  return { x: col * CAMPUS_CELL + CAMPUS_CELL / 2, y: row * CAMPUS_CELL + CAMPUS_CELL / 2 }
}

describe('SFC campus map', () => {
  it('spawns on walkable road', () => {
    expect(isWalkable(SPAWN, o)).toBe(true)
    expect(isRoadCell(cellAtPoint(SPAWN.x, SPAWN.y))).toBe(true)
  })
  it('blocks the pond water and every building cell', () => {
    for (let r = 0; r < CAMPUS_GRID.length; r += 1) {
      for (let c = 0; c < CAMPUS_GRID[r].length; c += 1) {
        const ch = cellAt(c, r)
        if (isBlockedCell(ch)) expect(isWalkable(cellCenter(c, r), o)).toBe(false)
      }
    }
  })
  it('has unique hotspot ids including the new areas', () => {
    const ids = HOTSPOTS.map((h) => h.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain('beta-village')
    expect(ids).toContain('h-village')
    expect(ids).toContain('nursing')
    expect(ids).not.toContain('hospital');
  })
  it('keeps every hotspot reachable from walkable ground within its radius', () => {
    for (const h of HOTSPOTS) {
      const p = nearestWalkable(h, o, 8)
      expect(isWalkable(p, o)).toBe(true)
      expect(Math.hypot(p.x - h.x, p.y - h.y)).toBeLessThanOrEqual(h.r)
    }
  })
  it('puts the kamoike hotspot on the pond', () => {
    const k = HOTSPOTS.find((h) => h.id === 'kamoike')!
    expect(cellAtPoint(k.x, k.y)).toBe('~')
  })
  it('puts the innovation hotspot on a road', () => {
    const h = HOTSPOTS.find((s) => s.id === 'innovation')!
    expect(isRoadCell(cellAtPoint(h.x, h.y))).toBe(true)
  })
  it('moved the dormitory hotspot away from its old site', () => {
    const hotspot = HOTSPOTS.find((h) => h.id === 'dormitory')!
    expect(Math.hypot(hotspot.x - 58 * 8, hotspot.y - 84 * 8)).toBeGreaterThan(50 * 8)
  })
  it('gives the dormitory hotspot no location in its text', () => {
    const h = HOTSPOTS.find((s) => s.id === 'dormitory')!
    expect(h.text).toBe('国際学生寮。留学生と日本人学生が暮らす寮。')
  })
  it('labels each building id once and takes the area labels from the grid table', () => {
    const buildingLabels = LABELS.filter((l) => l.kind === 'building')
    expect(buildingLabels).toHaveLength(CAMPUS_BUILDING_CHARS.length)
    expect(new Set(buildingLabels.map((l) => l.text)).size).toBe(CAMPUS_BUILDING_CHARS.length)
    expect(AREA_LABELS.map((a) => a.text).sort()).toEqual(Object.keys(CAMPUS_AREA_CELLS).sort())
  })
  it('puts the namiki board at the centre of the namiki cell', () => {
    const h = HOTSPOTS.find((s) => s.id === 'namiki-board')!
    expect({ x: h.x, y: h.y }).toEqual(cellCenter(CAMPUS_NAMIKI_CELL.col, CAMPUS_NAMIKI_CELL.row))
    expect(cellAt(CAMPUS_NAMIKI_CELL.col, CAMPUS_NAMIKI_CELL.row)).toBe('=')
  })
  it('finds a hotspot within its radius', () => {
    const h = HOTSPOTS[0]
    expect(findNearbyHotspot(h.x, h.y)?.id).toBe(h.id)
    expect(findNearbyHotspot(-999, -999)).toBeNull()
  })
  it('labels the named buildings and areas including the villages', () => {
    const text = LABELS.map((l) => l.text).join(' ')
    for (const name of [
      'Α本館', 'Μメディアセンター', 'κ館', 'ε館', 'ι館', 'ο館', 'λ館',
      'Θ大講義室棟', 'Ω大講義室棟', 'τ大学院棟', 'Σ館（生協・食堂）', '学生ラウンジ',
      'βヴィレッジ', 'Hヴィレッジ', '看護医療学部校舎', '中等部・高等部',
      '鴨池', '並木道', '大学グラウンド', '南門',
    ]) {
      expect(text).toContain(name)
    }
    expect(text).not.toContain('湘南慶育病院')
  })
  it('names the nearest area', () => {
    const pond = AREA_LABELS.find((a) => a.text === '鴨池')
    expect(pond).toBeTruthy()
    expect(nearestArea(pond!.x, pond!.y)).toBe('鴨池')
  })
  it('keeps the layout size in step with the map', () => {
    expect(MAP_W).toBe(CAMPUS_LAYOUT.width)
    expect(MAP_H).toBe(CAMPUS_LAYOUT.height)
  })
  it('keeps the outer ring blank so the invisible walls hold', () => {
    for (let c = 0; c < CAMPUS_COLS; c += 1) {
      expect(CAMPUS_GRID[0][c]).toBe(' ')
      expect(CAMPUS_GRID[CAMPUS_ROWS - 1][c]).toBe(' ')
      expect(isWalkable(cellCenter(c, 0), o)).toBe(false)
      expect(isWalkable(cellCenter(c, CAMPUS_ROWS - 1), o)).toBe(false)
    }
    for (let r = 0; r < CAMPUS_ROWS; r += 1) {
      expect(CAMPUS_GRID[r][0]).toBe(' ')
      expect(CAMPUS_GRID[r][CAMPUS_COLS - 1]).toBe(' ')
      expect(isWalkable(cellCenter(0, r), o)).toBe(false)
      expect(isWalkable(cellCenter(CAMPUS_COLS - 1, r), o)).toBe(false)
    }
  })
})
