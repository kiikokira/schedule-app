import { describe, it, expect } from 'vitest'
import { CAMPUS_LAYOUT, buildingById } from './sfcCampusLayout'
import { cellAt } from './sfcCampusGridQuery'

const BUILDING_CHARS = new Set('ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''))

const REQUIRED = [
  'Α本館', 'Ω大講義室棟', 'Μメディアセンター', 'κ館', 'ε館', 'ι館', 'ο館', 'λ館',
  'Θ大講義室棟', 'Δ棟', 'τ大学院棟', 'Ψ棟（クラブハウス棟）', 'Φ棟（クラブハウス棟）',
  'Γ館（体育館）', 'Σ館（生協・食堂）', '学生ラウンジ', '看護医療学部校舎',
  'SFCイノベーションビレッジ', 'セミナーハウス', 'ν棟', 'Ζゼータ棟（研究棟）',
  'βヴィレッジ', '中等部・高等部', '湘南藤沢国際学生寮', 'Hヴィレッジ',
]

describe('CAMPUS_LAYOUT', () => {
  it('covers the required SFC buildings', () => {
    const names = CAMPUS_LAYOUT.buildings.map((b) => b.name)
    for (const name of REQUIRED) expect(names).toContain(name)
    expect(names.filter((n) => n !== '')).toHaveLength(REQUIRED.length)
    expect(buildingById('alpha')?.name).toBe('Α本館')
  })
  it('has the village and newly added area buildings', () => {
    expect(buildingById('beta')?.name).toBe('βヴィレッジ')
    expect(buildingById('h-village')?.name).toBe('Hヴィレッジ')
    expect(buildingById('nursing')?.name).toBe('看護医療学部校舎')
    expect(buildingById('junior-high')?.name).toBe('中等部・高等部')
  })
  it('keeps every building on the grid, inside the map and apart from the others', () => {
    for (const b of CAMPUS_LAYOUT.buildings) {
      expect(b.x % 8).toBe(0)
      expect(b.y % 8).toBe(0)
      expect(b.x).toBeGreaterThanOrEqual(0)
      expect(b.y).toBeGreaterThanOrEqual(0)
      expect(b.x + b.w).toBeLessThanOrEqual(CAMPUS_LAYOUT.width)
      expect(b.y + b.h).toBeLessThanOrEqual(CAMPUS_LAYOUT.height)
    }
    const bs = CAMPUS_LAYOUT.buildings
    // 複数矩形を組み合わせた建物は外接矩形が重なることがあるので、
    // 外接矩形ではなく実際のマスが別の建物と接していないことを確認する。
    for (const b of bs) {
      for (const span of b.rows) {
        for (let c = span.col0; c <= span.col1; c += 1) {
          const self = cellAt(c, span.row)
          if (!BUILDING_CHARS.has(self)) continue
          for (let dr = -1; dr <= 1; dr += 1) {
            for (let dc = -1; dc <= 1; dc += 1) {
              const ch = cellAt(c + dc, span.row + dr)
              expect(BUILDING_CHARS.has(ch) && ch !== self).toBe(false)
            }
          }
        }
      }
    }
  })
  it('puts every entrance outside its footprint and inside the map', () => {
    for (const b of CAMPUS_LAYOUT.buildings) {
      const inside = b.entrance.x > b.x && b.entrance.x < b.x + b.w && b.entrance.y > b.y && b.entrance.y < b.y + b.h
      expect(inside).toBe(false)
      expect(b.entrance.x).toBeGreaterThan(0)
      expect(b.entrance.x).toBeLessThan(CAMPUS_LAYOUT.width)
      expect(b.entrance.y).toBeGreaterThan(0)
      expect(b.entrance.y).toBeLessThan(CAMPUS_LAYOUT.height)
    }
  })
  it('uses the full-campus cell map', () => {
    expect(CAMPUS_LAYOUT.width).toBe(300 * 8)
    expect(CAMPUS_LAYOUT.height).toBe(210 * 8)
  })
})
